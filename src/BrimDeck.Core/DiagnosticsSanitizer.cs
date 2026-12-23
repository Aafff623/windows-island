using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace BrimDeck.Core;

// G15: Strict local diagnostics sanitizer stripping sensitive keys (secrets, credentials, mailbox,
// OTP, notification bodies) and redacting inline token patterns before exporting a support ZIP.
// Clean-room C# implementation inspired by DotIsle diagnostics/bundle.go (MIT License).
public static class DiagnosticsSanitizer
{
    private static readonly string[] SensitiveKeyTokens =
    [
        "password",
        "passwd",
        "secret",
        "token",
        "apikey",
        "api_key",
        "authorization",
        "cookie",
        "credential",
        "mailaccount",
        "mailaccounts",
        "imap",
        "smtp",
        "quotatoken",
        "session",
        "notificationhistory",
        "messagebody",
        "body",
        "content",
        "otp",
        "verificationcode",
        "hefenghost",
    ];

    private static readonly Regex AuthHeaderRegex = new(@"(?i)(authorization\s*[:=]\s*)(bearer\s+)?[^\s""']+", RegexOptions.Compiled);
    private static readonly Regex BearerRegex = new(@"(?i)(bearer\s+)[A-Za-z0-9._\-+/=]{8,}", RegexOptions.Compiled);
    private static readonly Regex AssignmentRegex = new(@"(?i)((?:password|passwd|secret|token|api[_-]?key|cookie|credential|otp)\s*[:=]\s*)(""[^""]*""|'[^']*'|[^\s,;]+)", RegexOptions.Compiled);
    private static readonly Regex KeyPrefixRegex = new(@"\b(?:sk-[A-Za-z0-9_\-]{12,}|ghp_[A-Za-z0-9]{12,}|github_pat_[A-Za-z0-9_]{12,})\b", RegexOptions.Compiled);

    public static bool IsSensitiveKey(string? key)
    {
        if (string.IsNullOrWhiteSpace(key)) return false;
        string norm = key.Trim().ToLowerInvariant();
        foreach (var token in SensitiveKeyTokens)
            if (norm.Contains(token, StringComparison.Ordinal)) return true;
        return false;
    }

    public static string SanitizeText(string? text)
    {
        if (string.IsNullOrEmpty(text)) return "";
        string result = AuthHeaderRegex.Replace(text, m => m.Groups[1].Value + "[REDACTED]");
        result = BearerRegex.Replace(result, m => m.Groups[1].Value + "[REDACTED]");
        result = AssignmentRegex.Replace(result, m => m.Groups[1].Value + "[REDACTED]");
        result = KeyPrefixRegex.Replace(result, "[REDACTED]");
        return result;
    }

    public static string SanitizeJson(string? rawJson)
    {
        if (string.IsNullOrWhiteSpace(rawJson)) return "{}";
        try
        {
            var node = JsonNode.Parse(rawJson);
            var clean = SanitizeNode(node);
            return clean?.ToJsonString(new JsonSerializerOptions { WriteIndented = true }) ?? "{}";
        }
        catch (JsonException)
        {
            return JsonSerializer.Serialize(new { redactedRaw = SanitizeText(rawJson) });
        }
    }

    public static JsonNode? SanitizeNode(JsonNode? node)
    {
        switch (node)
        {
            case JsonObject obj:
                var outObj = new JsonObject();
                foreach (var kv in obj)
                {
                    if (IsSensitiveKey(kv.Key)) continue;
                    outObj[kv.Key] = SanitizeNode(kv.Value)?.DeepClone();
                }
                return outObj;
            case JsonArray arr:
                var outArr = new JsonArray();
                foreach (var item in arr)
                    outArr.Add(SanitizeNode(item)?.DeepClone());
                return outArr;
            case System.Text.Json.Nodes.JsonValue val when val.TryGetValue<string>(out var str):
                return System.Text.Json.Nodes.JsonValue.Create(SanitizeText(str));
            default:
                return node?.DeepClone();
        }
    }
}
