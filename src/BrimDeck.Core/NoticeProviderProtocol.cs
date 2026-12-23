using System.Security.Cryptography;
using System.Text;

namespace BrimDeck.Core;

// H13: Local Notice Provider Protocol v1 — per-source token, 4/s rate limit, 128KiB payload cap,
// TTL status updates, approval decisions (allow_once / deny / return_to_client), and lock-screen privacy.
public enum NoticeApprovalDecision
{
    AllowOnce,
    Deny,
    ReturnToClient,
}

public sealed record NoticeProviderMessage(
    string Kind, // notify, status_update, status_clear, complete, poll_decision, poll_open, ack_open
    string SourceId,
    string? Title = null,
    string? Body = null,
    int? TtlSeconds = null,
    string? DecisionId = null,
    NoticeApprovalDecision? Decision = null);

public sealed record NoticeSourceStatus(string SourceId, string Text, DateTimeOffset ExpiresAt);

public sealed class NoticeProviderHub
{
    public const int MaxPayloadBytes = 128 * 1024;
    public const int MaxRatePerSecond = 4;

    private readonly Dictionary<string, byte[]> _sourceTokens = new(StringComparer.OrdinalIgnoreCase);
    private readonly Dictionary<string, Queue<DateTimeOffset>> _rateWindows = new(StringComparer.OrdinalIgnoreCase);
    private readonly Dictionary<string, NoticeSourceStatus> _statuses = new(StringComparer.OrdinalIgnoreCase);
    private readonly Dictionary<string, NoticeApprovalDecision> _decisions = new(StringComparer.Ordinal);
    private readonly HashSet<string> _pendingOpens = new(StringComparer.Ordinal);

    public IReadOnlyDictionary<string, NoticeSourceStatus> Statuses => _statuses;

    public string RegisterSource(string sourceId)
    {
        string token = Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(24));
        _sourceTokens[sourceId] = Encoding.UTF8.GetBytes(token);
        return token;
    }

    public bool RevokeSource(string sourceId)
    {
        _statuses.Remove(sourceId);
        _rateWindows.Remove(sourceId);
        return _sourceTokens.Remove(sourceId);
    }

    public (bool Ok, string? Error) Accept(
        string sourceId,
        string token,
        NoticeProviderMessage message,
        int payloadBytes,
        DateTimeOffset now,
        bool sessionLocked = false)
    {
        if (!_sourceTokens.TryGetValue(sourceId, out var expected))
            return (false, "Unknown source.");
        var provided = Encoding.UTF8.GetBytes((token ?? "").Trim().ToLowerInvariant());
        if (!CryptographicOperations.FixedTimeEquals(expected, provided))
            return (false, "Invalid source token.");
        if (payloadBytes > MaxPayloadBytes)
            return (false, $"Payload exceeds {MaxPayloadBytes} bytes.");
        if (sessionLocked && message.Kind is "notify" or "status_update")
            return (false, "Suppressed while session is locked.");

        // Sliding 1-second rate limiter: 4 messages/sec per source
        if (!_rateWindows.TryGetValue(sourceId, out var window))
            _rateWindows[sourceId] = window = new Queue<DateTimeOffset>();
        while (window.Count > 0 && (now - window.Peek()).TotalSeconds >= 1.0)
            window.Dequeue();
        if (window.Count >= MaxRatePerSecond)
            return (false, $"Rate limit exceeded ({MaxRatePerSecond}/s).");
        window.Enqueue(now);

        switch (message.Kind)
        {
            case "status_update":
                int ttl = Math.Clamp(message.TtlSeconds ?? 60, 5, 3600);
                _statuses[sourceId] = new NoticeSourceStatus(sourceId, message.Body ?? message.Title ?? "", now.AddSeconds(ttl));
                break;
            case "status_clear":
            case "complete":
                _statuses.Remove(sourceId);
                break;
            case "ack_open":
                if (message.DecisionId is not null) _pendingOpens.Remove(message.DecisionId);
                break;
        }
        return (true, null);
    }

    public void RecordDecision(string decisionId, NoticeApprovalDecision decision) =>
        _decisions[decisionId] = decision;

    public NoticeApprovalDecision? PollDecision(string decisionId) =>
        _decisions.Remove(decisionId, out var decision) ? decision : null;

    public void PruneExpired(DateTimeOffset now)
    {
        foreach (var k in _statuses.Where(kv => kv.Value.ExpiresAt <= now).Select(kv => kv.Key).ToList())
            _statuses.Remove(k);
    }
}
