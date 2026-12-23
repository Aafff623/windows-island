using System.Globalization;
using System.Text.Json;

namespace BrimDeck.Core;

// Wire models for Pane's loopback HTTP API (127.0.0.1:6736). Field names follow Pane's own JSON so the parsers stay a direct
// reading of httpapi.rs / limits.rs; nothing here invents a value Pane did not send.
public sealed record PanePace(string State, string Tempo, double? ProjectedUsed, DateTimeOffset? RunOutAt, bool Settled, double? ElapsedPercent, bool NotStarted);

public sealed record PaneLine(string Type, string Label, double? Used, double? Limit, DateTimeOffset? ResetsAt, long? PeriodDurationMs,
    PanePace? Pace, string Value, string Subtitle);

public sealed record PaneProvider(string Id, string DisplayName, string Plan, string Status, int StatusCode, bool Stale, string Error, string Warning,
    IReadOnlyList<PaneLine> Lines, DateTimeOffset? FetchedAt, DateTimeOffset? JustResetAt, string InstallState, IReadOnlyList<string> InstallEvidence,
    string CredentialState, string CredentialSource, IReadOnlyList<string> CredentialEnvs);

public sealed record PaneCounts(int Active, int Disabled, int Removed, int Ok, int Error, int NoCredentials, int NeedsSetup, int Stale);

public sealed record PaneProviders(int SchemaVersion, DateTimeOffset? GeneratedAt, IReadOnlyList<PaneProvider> Providers, IReadOnlyList<string> Disabled,
    IReadOnlyList<string> Removed, PaneCounts Counts, DateTimeOffset? LastRefreshAt);

public sealed record PaneLimitResource(string Label, string Kind, string Unit, double? Used, double? Limit, double? Remaining, double? Utilization,
    DateTimeOffset? ResetsAt, long? WindowSeconds, bool Available);

public sealed record PaneLimitProvider(string Id, string DisplayName, string Plan, DateTimeOffset? FetchedAt, bool Stale, IReadOnlyList<PaneLimitResource> Resources);

public sealed record PaneLimitError(string ProviderId, string Code, string Message);

public sealed record PaneLimits(string Schema, DateTimeOffset? GeneratedAt, IReadOnlyList<PaneLimitProvider> Providers, IReadOnlyList<PaneLimitError> Errors);

public sealed record PaneStatusInfo(string App, string Version, int Port, bool Bound, DateTimeOffset? StartedAt, long UptimeSecs, int RefreshMinutes,
    DateTimeOffset? LastRefreshAt, long? AgeSecs, PaneCounts Counts, bool? Autostart, bool ProxyConfigured, string ProxySource, DateTimeOffset? GeneratedAt);

public sealed record PaneDoctorCheck(string Name, bool Ok, string Classification, string Detail, string Remediation);

public sealed record PaneDoctor(bool Healthy, int Failed, string Version, DateTimeOffset? GeneratedAt, IReadOnlyList<PaneDoctorCheck> Checks);

public sealed record PaneSource(string Id, string Tool, string Form, string Collector, string State, string Root, IReadOnlyList<string> Feeds, long? ScanUs);

public sealed record PaneSources(DateTimeOffset? GeneratedAt, IReadOnlyList<PaneSource> Sources, int Detected, int Total);

// Everything one refresh learned from Pane: the five HTTP endpoints plus Pane's own local spend ledger. Reachable is false when
// the API did not answer; the service then keeps the last good payload alongside the error so the page can show it as old.
public sealed record PaneData
{
    public bool Reachable { get; init; }
    public string Error { get; init; } = "";
    public DateTimeOffset AttemptedAt { get; init; }
    public DateTimeOffset? ReadAt { get; init; }
    public PaneProviders? Providers { get; init; }
    public PaneLimits? Limits { get; init; }
    public PaneStatusInfo? Status { get; init; }
    public PaneDoctor? Doctor { get; init; }
    public PaneSources? Sources { get; init; }
    public PaneSpendLedger Spend { get; init; } = PaneSpendLedger.Empty;
    // Endpoint name → error for the individual endpoints that failed while the API itself answered.
    public IReadOnlyDictionary<string, string> EndpointErrors { get; init; } = new Dictionary<string, string>();
    public bool HasData => Providers is not null || Limits is not null || Status is not null || Doctor is not null || Sources is not null;
}

public static class PaneApi
{
    public const string BaseUrl = "http://127.0.0.1:6736";
    public const string ProvidersUrl = BaseUrl + "/v1/providers";
    public const string LimitsUrl = BaseUrl + "/v1/limits";
    public const string StatusUrl = BaseUrl + "/v1/status";
    public const string DoctorUrl = BaseUrl + "/v1/doctor";
    public const string SourcesUrl = BaseUrl + "/v1/sources";

    private static bool Bool(JsonElement e) => e.ValueKind == JsonValueKind.True;
    private static string[] Strings(JsonElement e) => [.. e.Items().Select(x => x.Text()).Where(x => x.Length > 0)];
    private static int Int(JsonElement e) => (int)Math.Clamp(e.Number() ?? 0, int.MinValue, int.MaxValue);
    private static long? Long(JsonElement e) => e.Number() is { } v ? (long)v : null;

    public static PaneProviders ParseProviders(JsonElement root)
    {
        var list = new List<PaneProvider>();
        foreach (var p in root.Get("providers").Items())
        {
            var lines = new List<PaneLine>();
            foreach (var l in p.Get("lines").Items())
            {
                var pace = l.Get("pace");
                PanePace? parsedPace = pace.ValueKind == JsonValueKind.Object
                    ? new PanePace(pace.Get("state").Text(), pace.Get("tempo").Text(), pace.Get("projected_used").Number(), pace.Get("run_out_at").Date(),
                        Bool(pace.Get("settled")), pace.Get("elapsed_percent").Number(), Bool(pace.Get("not_started")))
                    : null;
                lines.Add(new PaneLine(l.Get("type").Text(), l.Get("label").Text(), l.Get("used").Number(), l.Get("limit").Number(), l.Get("resetsAt").Date(),
                    Long(l.Get("periodDurationMs")), parsedPace, l.Get("value").Text(), l.Get("subtitle").Text()));
            }
            list.Add(new PaneProvider(
                p.Get("providerId").Text(), p.Get("displayName").Text(), p.Get("plan").Text(), p.Get("status").Text(), Int(p.Get("statusCode")),
                Bool(p.Get("stale")), p.Get("error").Text(), p.Get("warning").Text(), lines, p.Get("fetchedAt").Date(), p.Get("justResetAt").Date(),
                p.Get("installState").Text(), Strings(p.Get("installEvidence")), p.Get("credentialState").Text(), p.Get("credentialSource").Text(),
                Strings(p.Get("credentialEnvs"))));
        }
        var counts = root.Get("counts");
        return new PaneProviders(Int(root.Get("schemaVersion")), root.Get("generatedAt").Date(), list, Strings(root.Get("disabled")), Strings(root.Get("removed")),
            ParseCounts(counts), root.Get("lastRefreshAt").Date());
    }

    private static PaneCounts ParseCounts(JsonElement c) => new(Int(c.Get("active")), Int(c.Get("disabled")), Int(c.Get("removed")), Int(c.Get("ok")),
        Int(c.Get("error")), Int(c.Get("no_credentials")), Int(c.Get("needs_setup")), Int(c.Get("stale")));

    public static PaneLimits ParseLimits(JsonElement root)
    {
        var providers = new List<PaneLimitProvider>();
        if (root.Get("providers").ValueKind == JsonValueKind.Object)
        {
            foreach (var entry in root.Get("providers").EnumerateObject())
            {
                var p = entry.Value;
                var resources = new List<PaneLimitResource>();
                if (p.Get("resources").ValueKind == JsonValueKind.Object)
                {
                    foreach (var res in p.Get("resources").EnumerateObject())
                    {
                        var r = res.Value;
                        resources.Add(new PaneLimitResource(res.Name, r.Get("kind").Text(), r.Get("unit").Text(), r.Get("used").Number(), r.Get("limit").Number(),
                            r.Get("remaining").Number(), r.Get("utilization").Number(), r.Get("resetsAt").Date(), Long(r.Get("windowSeconds")),
                            Bool(r.Get("available"))));
                    }
                }
                providers.Add(new PaneLimitProvider(entry.Name, p.Get("displayName").Text(), p.Get("plan").Text(), p.Get("fetchedAt").Date(),
                    Bool(p.Get("stale")), resources));
            }
        }
        var errors = root.Get("errors").Items()
            .Select(e => new PaneLimitError(e.Get("providerId").Text(), e.Get("code").Text(), e.Get("message").Text())).ToList();
        return new PaneLimits(root.Get("schema").Text(), root.Get("generatedAt").Date(), providers, errors);
    }

    public static PaneStatusInfo ParseStatus(JsonElement root)
    {
        var api = root.Get("api");
        var refresh = root.Get("refresh");
        var config = root.Get("config");
        var proxy = config.Get("proxy");
        var autostart = config.Get("autostart");
        return new PaneStatusInfo(root.Get("app").Text(), root.Get("version").Text(), Int(api.Get("port")), Bool(api.Get("bound")), root.Get("startedAt").Date(),
            Long(root.Get("uptimeSecs")) ?? 0, Int(refresh.Get("minutes")), refresh.Get("lastRefreshAt").Date(), Long(refresh.Get("ageSecs")),
            ParseCounts(root.Get("providers")), autostart.ValueKind is JsonValueKind.True or JsonValueKind.False ? Bool(autostart) : null,
            Bool(proxy.Get("configured")), proxy.Get("source").Text(), root.Get("generatedAt").Date());
    }

    public static PaneDoctor ParseDoctor(JsonElement root)
    {
        var checks = root.Get("checks").Items().Select(c => new PaneDoctorCheck(c.Get("name").Text(), Bool(c.Get("ok")), c.Get("classification").Text(),
            c.Get("detail").Text(), c.Get("remediation").Text())).ToList();
        return new PaneDoctor(Bool(root.Get("healthy")), Int(root.Get("failed")), root.Get("version").Text(), root.Get("generatedAt").Date(), checks);
    }

    public static PaneSources ParseSources(JsonElement root)
    {
        var sources = root.Get("sources").Items().Select(s => new PaneSource(s.Get("id").Text(), s.Get("tool").Text(), s.Get("form").Text(),
            s.Get("collector").Text(), s.Get("state").Text(), s.Get("root").Text(), Strings(s.Get("feeds")), Long(s.Get("scan_us")))).ToList();
        return new PaneSources(root.Get("generatedAt").Date(), sources, Int(root.Get("detected")), Int(root.Get("total")));
    }

    // The quota rows BrimDeck's usage column shows for Pane. Structured limits win; a provider's own lines fill in what limits
    // leaves out (free-text balances such as Codex's "Extra usage", and every row when /v1/limits could not be read).
    public static List<UsageMetric> BuildMetrics(PaneProviders? providers, PaneLimits? limits)
    {
        var metrics = new List<UsageMetric>();
        var order = new List<(string Id, string Display, string Plan, IReadOnlyList<PaneLine> Lines)>();
        if (providers is not null)
            foreach (var p in providers.Providers)
                if (p.Status == "ok") order.Add((p.Id, p.DisplayName, p.Plan, p.Lines));
        if (order.Count == 0 && limits is not null)
            foreach (var p in limits.Providers) order.Add((p.Id, p.DisplayName, p.Plan, []));

        var limitProviders = limits?.Providers.ToDictionary(p => p.Id, StringComparer.Ordinal) ?? [];
        var seen = new HashSet<string>(StringComparer.Ordinal);
        foreach (var (id, rawDisplay, _, lines) in order)
        {
            seen.Add(id);
            string display = rawDisplay.Trim();
            if (display.Length == 0) display = id;
            limitProviders.TryGetValue(id, out var limit);
            var resources = limit?.Resources.ToDictionary(r => r.Label, StringComparer.Ordinal) ?? [];
            var used = new HashSet<string>(StringComparer.Ordinal);
            foreach (var line in lines.Take(12))
            {
                string label = line.Label.Trim();
                if (label.Length == 0) label = display;
                if (resources.TryGetValue(label, out var resource))
                {
                    used.Add(label);
                    if (FromResource(id, display, label, resource) is { } metric) metrics.Add(metric);
                    continue;
                }
                if (line.Type == "text")
                {
                    string value = line.Value.Trim();
                    if (value.Length == 0) continue;
                    metrics.Add(new UsageMetric(MetricKind.Text, Grouped(display, label))
                    { Id = id + ":" + label, Value = value, Note = line.Subtitle.Trim(), ResetAt = line.ResetsAt });
                }
                else if (line.Type == "progress" && line.Used is { } percent)
                {
                    metrics.Add(new UsageMetric(MetricKind.Percent, Grouped(display, label))
                    { Id = id + ":" + label, Percent = Math.Clamp(percent, 0, 100), ResetAt = line.ResetsAt, Window = WindowMinutes(line.PeriodDurationMs) });
                }
            }
            foreach (var resource in limit?.Resources ?? [])
                if (!used.Contains(resource.Label) && FromResource(id, display, resource.Label, resource) is { } metric) metrics.Add(metric);
        }
        // A provider /v1/limits knows but /v1/providers did not list still contributes its structured rows.
        foreach (var limit in limits?.Providers ?? [])
        {
            if (seen.Contains(limit.Id)) continue;
            string display = limit.DisplayName.Trim();
            if (display.Length == 0) display = limit.Id;
            foreach (var resource in limit.Resources)
                if (FromResource(limit.Id, display, resource.Label, resource) is { } metric) metrics.Add(metric);
        }
        return metrics;
    }

    private static string Grouped(string display, string label) => display.Length > 0 ? display + " · " + label : label;

    private static int? WindowMinutes(long? periodMs) => periodMs is { } ms && ms > 0 ? (int)Math.Clamp(ms / 60000d, 1, 5_256_000) : null;
    private static int? WindowMinutes(long? seconds, bool fromSeconds) => fromSeconds ? seconds is { } s && s > 0 ? (int)Math.Clamp(s / 60d, 1, 5_256_000) : null : WindowMinutes(seconds);

    private static string Number(double value) => value.ToString("#,0.##", CultureInfo.InvariantCulture);

    private static UsageMetric? FromResource(string id, string display, string label, PaneLimitResource resource)
    {
        string grouped = Grouped(display, label), metricId = id + ":" + label;
        int? window = WindowMinutes(resource.WindowSeconds, fromSeconds: true);
        string unit = resource.Unit.Trim();
        if (resource.Kind == "balance")
        {
            double amount = resource.Remaining ?? resource.Used ?? 0;
            return unit.Equals("usd", StringComparison.OrdinalIgnoreCase)
                ? new UsageMetric(MetricKind.Balance, grouped) { Id = metricId, Amount = (decimal)amount, Currency = "USD", ResetAt = resource.ResetsAt, Window = window }
                : new UsageMetric(MetricKind.Balance, grouped) { Id = metricId, Amount = (decimal)amount, Unit = unit, ResetAt = resource.ResetsAt, Window = window };
        }
        if (resource.Used is not { } used) return null;
        if (unit.Equals("percent", StringComparison.OrdinalIgnoreCase))
            return new UsageMetric(MetricKind.Percent, grouped) { Id = metricId, Percent = Math.Clamp(used, 0, 100), ResetAt = resource.ResetsAt, Window = window };
        if (resource.Limit is { } limit)
        {
            return unit.Equals("usd", StringComparison.OrdinalIgnoreCase)
                ? new UsageMetric(MetricKind.Spend, grouped) { Id = metricId, Amount = (decimal)used, Total = (decimal)limit, Currency = "USD", ResetAt = resource.ResetsAt, Window = window }
                : new UsageMetric(MetricKind.Count, grouped) { Id = metricId, Used = (decimal)used, Total = (decimal)limit, Unit = unit, ResetAt = resource.ResetsAt, Window = window };
        }
        // Consumption without a limit (Tavily credits): a plain reading, never turned into a share of an invented total.
        return new UsageMetric(MetricKind.Text, grouped)
        {
            Id = metricId, Value = Number(used) + (unit.Length > 0 ? " " + unit : ""), ResetAt = resource.ResetsAt, Window = window,
            ResetText = resource.ResetsAt is null ? "" : UIResetText(resource.ResetsAt.Value)
        };
    }

    private static string UIResetText(DateTimeOffset at)
    {
        var remaining = at - DateTimeOffset.Now;
        if (remaining <= TimeSpan.Zero) return Loc.T("待重置", "reset due");
        if (remaining.TotalDays >= 1) return Loc.T($"{(int)remaining.TotalDays} 天 {(int)remaining.Hours} 时后重置", $"resets in {(int)remaining.TotalDays}d {(int)remaining.Hours}h");
        if (remaining.TotalHours >= 1) return Loc.T($"{(int)remaining.Hours} 时 {(int)remaining.Minutes} 分后重置", $"resets in {(int)remaining.Hours}h {(int)remaining.Minutes}m");
        return Loc.T($"{Math.Max(1, (int)Math.Ceiling(remaining.TotalMinutes))} 分后重置", $"resets in {Math.Max(1, (int)Math.Ceiling(remaining.TotalMinutes))}m");
    }
}
