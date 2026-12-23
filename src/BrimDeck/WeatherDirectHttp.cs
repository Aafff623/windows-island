using System.Net.Http;

namespace BrimDeck;

// M6 (D5): Direct-first HTTP fetch helper for IP geolocation so VPN/system proxies don't mislead location
// unless direct connections to the geolocation providers fail.
internal static class WeatherDirectHttp
{
    private static readonly HttpClient DirectClient = new(new SocketsHttpHandler
    {
        UseProxy = false,
        PooledConnectionLifetime = TimeSpan.FromMinutes(2),
    }) { Timeout = TimeSpan.FromSeconds(5) };

    private static readonly HttpClient ProxiedClient = new(new SocketsHttpHandler
    {
        UseProxy = true,
        PooledConnectionLifetime = TimeSpan.FromMinutes(2),
    }) { Timeout = TimeSpan.FromSeconds(6) };

    public static async Task<string?> GetDirectFirstAsync(
        IReadOnlyList<(string Url, Action<HttpRequestMessage>? Configure)> sources,
        CancellationToken token)
    {
        // Pass 1: try every source directly without proxy
        foreach (var (url, configure) in sources)
        {
            var body = await TryGetAsync(DirectClient, url, configure, token).ConfigureAwait(false);
            if (!string.IsNullOrWhiteSpace(body)) return body;
        }
        // Pass 2: fallback to system proxy only if all direct attempts failed
        foreach (var (url, configure) in sources)
        {
            var body = await TryGetAsync(ProxiedClient, url, configure, token).ConfigureAwait(false);
            if (!string.IsNullOrWhiteSpace(body)) return body;
        }
        return null;
    }

    private static async Task<string?> TryGetAsync(
        HttpClient client,
        string url,
        Action<HttpRequestMessage>? configure,
        CancellationToken token)
    {
        try
        {
            using var req = new HttpRequestMessage(HttpMethod.Get, url);
            configure?.Invoke(req);
            using var resp = await client.SendAsync(req, token).ConfigureAwait(false);
            if (!resp.IsSuccessStatusCode) return null;
            return await resp.Content.ReadAsStringAsync(token).ConfigureAwait(false);
        }
        catch (OperationCanceledException) when (token.IsCancellationRequested) { throw; }
        catch { return null; }
    }
}
