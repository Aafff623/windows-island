using System.Text.RegularExpressions;

namespace BrimDeck.Core;

// H11: Shelf smart actions — OCR Chinese todo normalization (fixes '一' misread for '-', '20时' time phrasing)
// and OpenAI-compatible translation/polish endpoint validator (HTTPS or loopback only; explicit per-request confirmation).
public sealed record SmartOutboundPreview(string Endpoint, string Action, string TextToSend, int CharCount);

public static partial class ShelfSmart
{
    [GeneratedRegex(@"^\s*[一•·\-*]\s*")]
    private static partial Regex BulletRegex();

    [GeneratedRegex(@"(\d{1,2})\s*时\s*(\d{1,2})?\s*分?")]
    private static partial Regex ChineseHourRegex();

    public static IReadOnlyList<string> ExtractTodosFromOcr(string? ocrText)
    {
        if (string.IsNullOrWhiteSpace(ocrText)) return [];
        var items = new List<string>();
        foreach (var raw in ocrText.Replace("\r\n", "\n").Split('\n'))
        {
            string line = raw.Trim();
            if (line.Length < 2) continue;
            // Normalize OCR misreading bullet '-' as '一'
            if (line.StartsWith("一 ", StringComparison.Ordinal) || line.StartsWith("一\t", StringComparison.Ordinal))
                line = "- " + line[2..].TrimStart();
            line = BulletRegex().Replace(line, "");
            line = ChineseHourRegex().Replace(line, m =>
            {
                string h = m.Groups[1].Value.PadLeft(2, '0');
                string min = m.Groups[2].Success ? m.Groups[2].Value.PadLeft(2, '0') : "00";
                return $"{h}:{min}";
            });
            if (line.Length >= 2) items.Add(line);
        }
        return items;
    }

    public static (bool Ok, string? Error) ValidateRemoteEndpoint(string? url)
    {
        if (string.IsNullOrWhiteSpace(url) || !Uri.TryCreate(url.Trim(), UriKind.Absolute, out var uri))
            return (false, "Invalid endpoint URL.");
        if (uri.Scheme.Equals("https", StringComparison.OrdinalIgnoreCase))
            return (true, null);
        if (uri.Scheme.Equals("http", StringComparison.OrdinalIgnoreCase) &&
            (uri.IsLoopback || uri.Host.Equals("localhost", StringComparison.OrdinalIgnoreCase)))
            return (true, null);
        return (false, "Only HTTPS or loopback HTTP endpoints are allowed.");
    }

    public static SmartOutboundPreview BuildConfirmationPreview(string endpoint, string action, string text) =>
        new(endpoint.Trim(), action, text, text.Length);
}
