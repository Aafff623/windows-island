using System.Net.Http;
using System.Text.Json;

namespace BrimDeck.Core;

public sealed partial class UsageService
{
    // Pane owns the sign-ins, refreshes and per-provider parsers. BrimDeck reads Pane's loopback-only, credential-free API:
    // /v1/providers (status, errors, stale, lines with pace), /v1/limits (structured limits), /v1/status, /v1/doctor and
    // /v1/sources. Pane exposes no spend endpoint, so token statistics come from the same local ledger Pane itself reads
    // (spend_history.json). Pane's files and state are never written.
    public string? PaneSpendPath { get; init; }
    private PaneData? _paneLastGood;

    private async Task ReadPaneAsync(ProviderSnapshot snapshot, DateTimeOffset now, CancellationToken ct)
    {
        snapshot.Source = "Pane · 本地 API";
        var spendTask = Task.Run(() => PaneSpendLedger.Load(PaneSpendPath ?? PaneSpendLedger.DefaultPath()), ct);
        var providersTask = FetchPaneAsync(PaneApi.ProvidersUrl, ct);
        var limitsTask = FetchPaneAsync(PaneApi.LimitsUrl, ct);
        var statusTask = FetchPaneAsync(PaneApi.StatusUrl, ct);
        var doctorTask = FetchPaneAsync(PaneApi.DoctorUrl, ct);
        var sourcesTask = FetchPaneAsync(PaneApi.SourcesUrl, ct);
        await Task.WhenAll(providersTask, limitsTask, statusTask, doctorTask, sourcesTask, spendTask).ConfigureAwait(false);
        ct.ThrowIfCancellationRequested();

        var errors = new Dictionary<string, string>(StringComparer.Ordinal);
        PaneProviders? providers = ReadPaneEndpoint(providersTask.Result, "providers", PaneApi.ParseProviders, errors);
        PaneLimits? limits = ReadPaneEndpoint(limitsTask.Result, "limits", PaneApi.ParseLimits, errors);
        PaneStatusInfo? status = ReadPaneEndpoint(statusTask.Result, "status", PaneApi.ParseStatus, errors);
        PaneDoctor? doctor = ReadPaneEndpoint(doctorTask.Result, "doctor", PaneApi.ParseDoctor, errors);
        PaneSources? sources = ReadPaneEndpoint(sourcesTask.Result, "sources", PaneApi.ParseSources, errors);
        var spend = spendTask.Result;

        if (providers is null && limits is null && status is null && doctor is null && sources is null)
        {
            string message = providersTask.Result.Error ?? Loc.T("未检测到 Pane 本地 API。请先启动 Pane。", "Pane's local API was not found. Start Pane first.");
            snapshot.StatusLabel = providersTask.Result.Error is null || providersTask.Result.Unreachable
                ? Loc.T("未连接", "Not connected") : Loc.T("数据不可用", "Data unavailable");
            snapshot.Status = message;
            // Keep the last good reading (dimmed in the Pane page) alongside the failure, and the local ledger when readable.
            snapshot.Pane = _paneLastGood is { } good
                ? good with { Reachable = false, Error = message, AttemptedAt = now, Spend = spend }
                : new PaneData { Reachable = false, Error = message, AttemptedAt = now, Spend = spend, EndpointErrors = errors };
            return;
        }

        var data = new PaneData
        {
            Reachable = true, AttemptedAt = now, ReadAt = now, Providers = providers, Limits = limits, Status = status, Doctor = doctor,
            Sources = sources, Spend = spend, EndpointErrors = errors
        };
        _paneLastGood = data;
        snapshot.Pane = data;
        var metrics = PaneApi.BuildMetrics(providers, limits);
        if (metrics.Count > 0)
        {
            snapshot.Metrics = [.. metrics.Take(100)];
            snapshot.Quotas = [.. snapshot.Metrics.Where(m => m.Kind == MetricKind.Percent && m.Percent is not null)
                .Select(m => new Quota(m.Label, m.Percent!.Value, m.ResetAt, m.Window))];
        }
        snapshot.Scope = "account";
        snapshot.LiveQuota = true;
        snapshot.QuotaTime = now;
        var counts = providers?.Counts ?? status?.Counts;
        if (counts is not null)
        {
            snapshot.Details["Pane active"] = counts.Active.ToString(System.Globalization.CultureInfo.InvariantCulture);
            snapshot.Details["Pane ok"] = counts.Ok.ToString(System.Globalization.CultureInfo.InvariantCulture);
            snapshot.Details["Pane error"] = counts.Error.ToString(System.Globalization.CultureInfo.InvariantCulture);
            snapshot.Details["Pane stale"] = counts.Stale.ToString(System.Globalization.CultureInfo.InvariantCulture);
        }
        string version = status?.Version ?? "";
        string head = version.Length > 0 ? $"Pane {version}" : "Pane";
        if (metrics.Count == 0)
        {
            snapshot.StatusLabel = Loc.T("暂无额度", "No quotas");
            snapshot.Status = Loc.T($"已连接 {head}，但当前没有可用的额度读数。", $"Connected to {head}, but it has no quota readings right now.");
            return;
        }
        snapshot.StatusLabel = Loc.T("已连接", "Connected");
        var parts = new List<string>();
        if (counts is not null)
        {
            parts.Add(Loc.T($"{counts.Ok} 个可用来源", $"{counts.Ok} available sources"));
            if (counts.Error > 0) parts.Add(Loc.T($"{counts.Error} 个错误", $"{counts.Error} errors"));
            if (counts.Stale > 0) parts.Add(Loc.T($"{counts.Stale} 个过期", $"{counts.Stale} stale"));
            if (counts.NoCredentials > 0) parts.Add(Loc.T($"{counts.NoCredentials} 个未登录", $"{counts.NoCredentials} not signed in"));
            if (counts.NeedsSetup > 0) parts.Add(Loc.T($"{counts.NeedsSetup} 个需设置", $"{counts.NeedsSetup} need setup"));
        }
        snapshot.Status = Loc.T($"已连接 {head}", $"Connected to {head}") + (parts.Count > 0 ? " · " + string.Join(" · ", parts) : "");
    }

    private sealed record PaneResponse(JsonDocument? Document, string? Error, bool Unreachable);

    private async Task<PaneResponse> FetchPaneAsync(string url, CancellationToken ct)
    {
        try
        {
            using var request = new HttpRequestMessage(HttpMethod.Get, url);
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
            timeout.CancelAfter(TimeSpan.FromSeconds(3));
            var document = await SendAsync(_http, request, timeout.Token).ConfigureAwait(false);
            return new(document, null, false);
        }
        catch (JsonException)
        {
            return new(null, Loc.T("Pane 返回的数据无法识别。", "The data returned by Pane is not recognized."), false);
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            return new(null, Loc.T("读取 Pane 本地 API 超时。", "Reading Pane's local API timed out."), true);
        }
        catch (HttpRequestException ex) when (ex.StatusCode is { } code)
        {
            return new(null, Loc.T($"Pane 本地 API 返回 HTTP {(int)code}。", $"Pane's local API returned HTTP {(int)code}."), false);
        }
        catch (HttpRequestException)
        {
            return new(null, Loc.T("未检测到 Pane 本地 API。请先启动 Pane。", "Pane's local API was not found. Start Pane first."), true);
        }
    }

    private static T? ReadPaneEndpoint<T>(PaneResponse response, string name, Func<JsonElement, T> parse, Dictionary<string, string> errors) where T : class
    {
        if (response.Document is null)
        {
            if (response.Error is not null) errors[name] = response.Error;
            return null;
        }
        using (response.Document)
        {
            try { return parse(response.Document.RootElement); }
            catch (Exception ex) when (ex is JsonException or InvalidOperationException or FormatException)
            {
                errors[name] = Loc.T("Pane 返回的数据无法识别。", "The data returned by Pane is not recognized.");
                return null;
            }
        }
    }
}
