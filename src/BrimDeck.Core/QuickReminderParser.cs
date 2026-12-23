using System.Globalization;
using System.Text.RegularExpressions;

namespace BrimDeck.Core;

// G09: Two-phase Chinese natural-language quick reminder parser with 120s expiring previewToken
// and clientRequestId idempotent commit (clean-room C# implementation inspired by DotIsle tasks.cpp, MIT License).
public sealed record QuickReminderPreview(
    string PreviewToken,
    string Title,
    DateTime RemindAt,
    DateTime ExpiresAt,
    string Message);

public sealed record QuickReminderParseResult(
    bool Ok,
    QuickReminderPreview? Preview,
    string ErrorMessage);

public sealed record QuickReminderCommitResult(
    bool Ok,
    bool Duplicate,
    string Title,
    DateTime RemindAt,
    string Message);

public sealed class QuickReminderParser
{
    public static readonly TimeSpan PreviewLifetime = TimeSpan.FromSeconds(120);
    private const int MaxDrafts = 8;
    private const int MaxCommits = 32;
    private const int MaxRelativeMinutes = 10080; // 7 days

    private static readonly Regex RelativeRegex = new(@"^(\d{1,5})\s*(分钟后|小时后)\s*(.+)$", RegexOptions.Compiled);
    private static readonly Regex DayTimeRegex = new(@"^(今天|明天)\s*(\d{1,2}):(\d{2})\s*(.+)$", RegexOptions.Compiled);
    private static readonly Regex DateTimeRegex = new(@"^(\d{4}-\d{2}-\d{2})\s+(\d{1,2}):(\d{2})\s*(.+)$", RegexOptions.Compiled);

    private readonly object _gate = new();
    private readonly List<QuickReminderPreview> _drafts = [];
    private readonly List<(string RequestId, string Title, DateTime RemindAt)> _commits = [];

    public QuickReminderParseResult Parse(string? rawInput, DateTime now)
    {
        string input = (rawInput ?? "").Trim();
        if (input.Length == 0)
            return new(false, null, "请输入提醒内容，例如：30分钟后关火");

        DateTime remindAt;
        string title;

        var rel = RelativeRegex.Match(input);
        if (rel.Success)
        {
            if (!int.TryParse(rel.Groups[1].Value, out int num) || num < 1)
                return new(false, null, "相对时间必须大于 0");
            int minutes = rel.Groups[2].Value == "小时后" ? num * 60 : num;
            if (minutes < 1 || minutes > MaxRelativeMinutes)
                return new(false, null, "相对提醒最多支持 7 天内");
            remindAt = new DateTime(now.Year, now.Month, now.Day, now.Hour, now.Minute, 0, now.Kind).AddMinutes(minutes);
            title = rel.Groups[3].Value.Trim();
        }
        else if (DayTimeRegex.Match(input) is { Success: true } dayMatch)
        {
            int hour = int.Parse(dayMatch.Groups[2].Value, CultureInfo.InvariantCulture);
            int minute = int.Parse(dayMatch.Groups[3].Value, CultureInfo.InvariantCulture);
            if (hour is < 0 or > 23 || minute is < 0 or > 59)
                return new(false, null, "时间请使用 24 小时制（00:00–23:59）");
            var baseDate = now.Date.AddDays(dayMatch.Groups[1].Value == "明天" ? 1 : 0);
            remindAt = baseDate.AddHours(hour).AddMinutes(minute);
            if (remindAt <= now)
                return new(false, null, "提醒时间已经过去");
            title = dayMatch.Groups[4].Value.Trim();
        }
        else if (DateTimeRegex.Match(input) is { Success: true } dateMatch)
        {
            if (!DateTime.TryParseExact(dateMatch.Groups[1].Value, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var date))
                return new(false, null, "日期格式不正确，请使用 YYYY-MM-DD HH:mm");
            int hour = int.Parse(dateMatch.Groups[2].Value, CultureInfo.InvariantCulture);
            int minute = int.Parse(dateMatch.Groups[3].Value, CultureInfo.InvariantCulture);
            if (hour is < 0 or > 23 || minute is < 0 or > 59)
                return new(false, null, "时间请使用 24 小时制（00:00–23:59）");
            remindAt = date.AddHours(hour).AddMinutes(minute);
            if (remindAt <= now)
                return new(false, null, "提醒时间已经过去");
            title = dateMatch.Groups[4].Value.Trim();
        }
        else
        {
            return new(false, null, "支持格式：N分钟后 / N小时后 / 今天 H:mm / 明天 H:mm / YYYY-MM-DD H:mm");
        }

        if (title.Length == 0)
            return new(false, null, "请补充提醒标题");
        if (title.Length > 120) title = title[..120];

        var token = "qr-" + Guid.NewGuid().ToString("N")[..12];
        var preview = new QuickReminderPreview(
            token,
            title,
            remindAt,
            now + PreviewLifetime,
            $"将在 {remindAt:yyyy-MM-dd HH:mm} 提醒：{title}");

        lock (_gate)
        {
            PruneExpiredLocked(now);
            _drafts.Add(preview);
            while (_drafts.Count > MaxDrafts) _drafts.RemoveAt(0);
        }

        return new(true, preview, "");
    }

    public QuickReminderCommitResult Commit(string previewToken, string clientRequestId, DateTime now)
    {
        string requestId = (clientRequestId ?? "").Trim();
        if (requestId.Length == 0)
            return new(false, false, "", default, "缺少提交标识");

        lock (_gate)
        {
            PruneExpiredLocked(now);

            var existing = _commits.FirstOrDefault(c => string.Equals(c.RequestId, requestId, StringComparison.Ordinal));
            if (existing.RequestId is not null)
                return new(true, true, existing.Title, existing.RemindAt, "已创建提醒（幂等去重）");

            int idx = _drafts.FindIndex(d => string.Equals(d.PreviewToken, previewToken, StringComparison.Ordinal));
            if (idx < 0)
                return new(false, false, "", default, "预览已过期，请重新解析");

            var draft = _drafts[idx];
            if (draft.RemindAt <= now)
            {
                _drafts.RemoveAt(idx);
                return new(false, false, "", default, "提醒时间已到，请重新解析");
            }

            _drafts.RemoveAt(idx);
            _commits.Add((requestId, draft.Title, draft.RemindAt));
            while (_commits.Count > MaxCommits) _commits.RemoveAt(0);
            return new(true, false, draft.Title, draft.RemindAt, "已创建提醒");
        }
    }

    private void PruneExpiredLocked(DateTime now) => _drafts.RemoveAll(d => d.ExpiresAt <= now);
}
