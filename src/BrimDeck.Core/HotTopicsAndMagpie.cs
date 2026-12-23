namespace BrimDeck.Core;

// M8e + M8g: Hot topics summary cache (preserves last snapshot on failure, tracks source & TTL)
// and Magpie quota source definition (loopback endpoint verified from plugin audit, or user HTTPS source).
public sealed record HotTopicItem(string Title, string Source, string Url, string? Summary = null);

public sealed class HotTopicCache
{
    private IReadOnlyList<HotTopicItem> _items = [];
    public IReadOnlyList<HotTopicItem> Items => _items;
    public DateTimeOffset? UpdatedAt { get; private set; }
    public string? LastError { get; private set; }
    public TimeSpan Ttl { get; set; } = TimeSpan.FromMinutes(30);

    public bool IsStale(DateTimeOffset now) =>
        UpdatedAt is not { } at || (now - at) > Ttl;

    public void RecordSuccess(IReadOnlyList<HotTopicItem> fresh, DateTimeOffset now)
    {
        _items = fresh;
        UpdatedAt = now;
        LastError = null;
    }

    public void RecordFailure(string error) =>
        // Intentionally keeps _items and UpdatedAt untouched so stale data stays visible.
        LastError = error;
}

public sealed record MagpieQuotaSourceConfig(
    string Endpoint = "http://127.0.0.1:3425/v1/magpie/quotas/cards",
    string AccountFilter = "auto",
    int RefreshSeconds = 60)
{
    public bool IsSafeEndpoint()
    {
        if (!Uri.TryCreate(Endpoint, UriKind.Absolute, out var uri)) return false;
        if (uri.Scheme.Equals("https", StringComparison.OrdinalIgnoreCase)) return true;
        return uri.Scheme.Equals("http", StringComparison.OrdinalIgnoreCase) &&
               (uri.IsLoopback || uri.Host.Equals("localhost", StringComparison.OrdinalIgnoreCase));
    }
}
