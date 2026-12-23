using System.Globalization;
using System.Text.Json;

namespace BrimDeck.Core;

// Local-only active screen time ledger (inspired by DotIsle's screenTime widget, MIT License, Copyright (c) 2026 Heiamer).
// Tracks daily active milliseconds (idle >= 5 min pauses counting), keeps a rolling 14-day local history,
// handles local midnight rollover cleanly, and triggers optional break reminders after continuous use.
public sealed class ScreenTimeLedger
{
    public const int IdleThresholdSeconds = 5 * 60;
    public const int MinBreakMinutes = 15;
    public const int MaxBreakMinutes = 180;
    public const int KeepDays = 14;

    public Dictionary<string, long> DailyMs { get; set; } = new(StringComparer.Ordinal);
    public string LastDay { get; set; } = "";
    public long ContinuousActiveMs { get; set; }
    public DateTimeOffset? LastBreakAlertAt { get; set; }

    public static string DayKey(DateTimeOffset time) => time.LocalDateTime.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

    public long TodayMs(DateTimeOffset now)
    {
        string key = DayKey(now);
        return DailyMs.TryGetValue(key, out var ms) ? Math.Max(0, ms) : 0;
    }

    public long YesterdayMs(DateTimeOffset now)
    {
        string key = DayKey(now.AddDays(-1));
        return DailyMs.TryGetValue(key, out var ms) ? Math.Max(0, ms) : 0;
    }

    // Returns active milliseconds for each of the last 7 local days (oldest first, today last).
    public long[] LastSevenDays(DateTimeOffset now)
    {
        var result = new long[7];
        for (int i = 0; i < 7; i++)
        {
            string key = DayKey(now.AddDays(i - 6));
            result[i] = DailyMs.TryGetValue(key, out var ms) ? Math.Max(0, ms) : 0;
        }
        return result;
    }

    // Advances the ledger by one sample tick. Returns true if a break reminder should be emitted now.
    public bool RecordTick(DateTimeOffset now, long elapsedMs, bool isActive, bool breakReminderEnabled, int breakMinutes)
    {
        string today = DayKey(now);
        if (LastDay != today)
        {
            LastDay = today;
            ContinuousActiveMs = 0;
            Prune(now);
        }

        if (!isActive)
        {
            ContinuousActiveMs = 0;
            return false;
        }

        long delta = Math.Clamp(elapsedMs, 0, 5 * 60 * 1000L);
        if (delta == 0) return false;

        DailyMs[today] = TodayMs(now) + delta;
        ContinuousActiveMs += delta;

        if (!breakReminderEnabled) return false;
        int limitMinutes = Math.Clamp(breakMinutes, MinBreakMinutes, MaxBreakMinutes);
        long limitMs = limitMinutes * 60_000L;
        if (ContinuousActiveMs < limitMs) return false;
        if (LastBreakAlertAt is { } last && (now - last).TotalMinutes < limitMinutes) return false;

        LastBreakAlertAt = now;
        ContinuousActiveMs = 0;
        return true;
    }

    public void Prune(DateTimeOffset now)
    {
        var cutoff = now.LocalDateTime.Date.AddDays(-(KeepDays - 1));
        foreach (var key in DailyMs.Keys.ToList())
        {
            if (!DateTime.TryParseExact(key, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var date)
                || date < cutoff)
            {
                DailyMs.Remove(key);
            }
        }
    }

    public static string FormatDuration(long ms)
    {
        if (ms <= 0) return Loc.T("0 分钟", "0 min");
        long totalMinutes = ms / 60_000L;
        if (totalMinutes < 1) return Loc.T("不足 1 分钟", "< 1 min");
        long hours = totalMinutes / 60;
        long minutes = totalMinutes % 60;
        if (hours == 0) return Loc.T($"{minutes} 分钟", $"{minutes}m");
        if (minutes == 0) return Loc.T($"{hours} 小时", $"{hours}h");
        return Loc.T($"{hours} 小时 {minutes} 分钟", $"{hours}h {minutes}m");
    }

    public string ToJson() => JsonSerializer.Serialize(this, new JsonSerializerOptions { WriteIndented = true });

    public static ScreenTimeLedger LoadJson(string? json)
    {
        if (string.IsNullOrWhiteSpace(json)) return new ScreenTimeLedger();
        try
        {
            var ledger = JsonSerializer.Deserialize<ScreenTimeLedger>(json) ?? new ScreenTimeLedger();
            ledger.DailyMs ??= new(StringComparer.Ordinal);
            ledger.LastDay ??= "";
            if (ledger.ContinuousActiveMs < 0) ledger.ContinuousActiveMs = 0;
            return ledger;
        }
        catch (JsonException)
        {
            return new ScreenTimeLedger();
        }
    }
}
