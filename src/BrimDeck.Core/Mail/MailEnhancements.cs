using System.Text;
using System.Text.RegularExpressions;

namespace BrimDeck.Core.Mail;

// M8f + H14: Verification code explicit lifetime auto-hide & fullwidth/zero-width masking,
// ICS calendar event parser, lightweight body formatter, and local-only mail organize state with UIDVALIDITY guard.
public sealed record ParsedIcsEvent(string Summary, DateTimeOffset Start, DateTimeOffset? End, string? Location);

public static partial class MailEnhancements
{
    [GeneratedRegex(
        @"(?:有效(?:时间|期)?(?:为|是)?\s*[:：]?\s*|valid\s+for\s+|expires?\s+in\s+)([0-9]{1,3})\s*(秒(?:钟)?|分钟|小时|seconds?|minutes?|hours?)|([0-9]{1,3})\s*(秒(?:钟)?|分钟|小时)\s*(?:内有效|后失效)",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex LifetimeRegex();

    public static int? ExtractExplicitOtpLifetimeSeconds(string? subject, string? body, string code)
    {
        if (string.IsNullOrWhiteSpace(code)) return null;
        var found = new List<int>();
        string combined = (subject ?? "") + "\n" + (body ?? "");
        foreach (var sentence in combined.Split(['。', '!', '！', '\n', ';', '；']))
        {
            if (sentence.Length > 240 || !sentence.Contains(code, StringComparison.Ordinal)) continue;
            string lower = sentence.ToLowerInvariant();
            if (!(sentence.Contains("验证码") || lower.Contains("verification code") || lower.Contains("one-time") || lower.Contains("otp")))
                continue;

            foreach (Match m in LifetimeRegex().Matches(sentence))
            {
                int codeEnd = sentence.LastIndexOf(code, m.Index, StringComparison.Ordinal);
                if (codeEnd < 0) continue;
                string gap = sentence[(codeEnd + code.Length)..m.Index].Trim(' ', '\t', ',', '，', ':', '：', '.', '。').ToLowerInvariant();
                if (gap is not ("" or "的" or "is" or "will" or "该验证码" or "此验证码" or "验证码" or "this code is" or "请于" or "请在"))
                    return null;

                string numText = m.Groups[1].Success ? m.Groups[1].Value : m.Groups[3].Value;
                string unit = (m.Groups[2].Success ? m.Groups[2].Value : m.Groups[4].Value).ToLowerInvariant();
                if (!int.TryParse(numText, out int n)) return null;
                int mult = unit.StartsWith('分') || unit.StartsWith("minute") ? 60
                         : unit.StartsWith('小') || unit.StartsWith("hour") ? 3600
                         : 1;
                int seconds = n * mult;
                if (seconds <= 0 || seconds > 3600) return null;
                found.Add(seconds);
            }
        }
        if (found.Count == 0) return null;
        return found.All(v => v == found[0]) ? found[0] : null;
    }

    public static string MaskOtp(string text, string code)
    {
        if (string.IsNullOrEmpty(text) || string.IsNullOrEmpty(code)) return text;
        var chars = code.Where(char.IsAsciiLetterOrDigit).ToArray();
        if (chars.Length == 0) return text.Replace(code, "••••••", StringComparison.Ordinal);

        var sb = new StringBuilder();
        for (int i = 0; i < chars.Length; i++)
        {
            if (i > 0) sb.Append(@"[\s\-\uFF0D\u200B\u200C\u200D\uFEFF\u2060]*");
            char c = chars[i];
            char full = (char)(c + 0xFEE0);
            sb.Append('[').Append(Regex.Escape(c.ToString())).Append(Regex.Escape(full.ToString())).Append(']');
        }
        return Regex.Replace(text, sb.ToString(), "••••••", RegexOptions.IgnoreCase);
    }

    public static IReadOnlyList<ParsedIcsEvent> ParseIcsEvents(string icsText)
    {
        var results = new List<ParsedIcsEvent>();
        if (string.IsNullOrWhiteSpace(icsText)) return results;

        // Unfold RFC 5545 folded lines
        string unfolded = icsText.Replace("\r\n ", "").Replace("\r\n\t", "").Replace("\n ", "").Replace("\n\t", "");
        bool inEvent = false;
        string? summary = null, location = null;
        DateTimeOffset? start = null, end = null;

        foreach (var rawLine in unfolded.Split(['\r', '\n'], StringSplitOptions.RemoveEmptyEntries))
        {
            string line = rawLine.Trim();
            if (line.Equals("BEGIN:VEVENT", StringComparison.OrdinalIgnoreCase))
            {
                inEvent = true; summary = null; location = null; start = null; end = null;
                continue;
            }
            if (line.Equals("END:VEVENT", StringComparison.OrdinalIgnoreCase))
            {
                if (inEvent && !string.IsNullOrWhiteSpace(summary) && start is { } st)
                    results.Add(new ParsedIcsEvent(summary.Trim(), st, end, location));
                inEvent = false;
                continue;
            }
            if (!inEvent) continue;

            int colon = line.IndexOf(':');
            if (colon <= 0) continue;
            string key = line[..colon].ToUpperInvariant();
            string value = line[(colon + 1)..];
            if (key == "SUMMARY") summary = value.Replace(@"\,", ",").Replace(@"\n", " ");
            else if (key == "LOCATION") location = value.Replace(@"\,", ",");
            else if (key.StartsWith("DTSTART", StringComparison.Ordinal)) start = ParseIcsTimestamp(value);
            else if (key.StartsWith("DTEND", StringComparison.Ordinal)) end = ParseIcsTimestamp(value);
        }
        return results;
    }

    private static DateTimeOffset? ParseIcsTimestamp(string value)
    {
        value = value.Trim();
        string[] formats = ["yyyyMMdd'T'HHmmss'Z'", "yyyyMMdd'T'HHmmss", "yyyyMMdd"];
        if (DateTime.TryParseExact(value, formats, System.Globalization.CultureInfo.InvariantCulture,
            value.EndsWith('Z') ? System.Globalization.DateTimeStyles.AssumeUniversal | System.Globalization.DateTimeStyles.AdjustToUniversal
                                : System.Globalization.DateTimeStyles.AssumeLocal,
            out var dt))
            return new DateTimeOffset(dt);
        return null;
    }

    public static string FormatBodyLight(string? plain)
    {
        if (string.IsNullOrWhiteSpace(plain)) return "";
        var lines = plain.Replace("\r\n", "\n").Split('\n');
        var outLines = new List<string>();
        int blankRun = 0;
        foreach (var raw in lines)
        {
            string line = raw.TrimEnd();
            if (string.IsNullOrWhiteSpace(line))
            {
                blankRun++;
                if (blankRun <= 1) outLines.Add("");
                continue;
            }
            blankRun = 0;
            if (line.StartsWith("---") || line.StartsWith("___")) outLines.Add("──────────");
            else outLines.Add(line);
        }
        return string.Join("\n", outLines).Trim();
    }
}

public sealed class LocalMailOrganizeState
{
    public uint? UidValidity { get; private set; }
    public HashSet<uint> LocalReadUids { get; } = [];
    public HashSet<uint> LocalTrashUids { get; } = [];

    public bool ValidateFolder(uint uidValidity)
    {
        if (UidValidity is null) { UidValidity = uidValidity; return true; }
        if (UidValidity == uidValidity) return true;
        // UIDVALIDITY changed on server — clear stale local UID flags safely.
        LocalReadUids.Clear();
        LocalTrashUids.Clear();
        UidValidity = uidValidity;
        return false;
    }

    public void MarkRead(uint uid) => LocalReadUids.Add(uid);
    public void MarkUnread(uint uid) => LocalReadUids.Remove(uid);
    public void MoveToTrash(uint uid) => LocalTrashUids.Add(uid);
    public void Restore(uint uid) => LocalTrashUids.Remove(uid);
}
