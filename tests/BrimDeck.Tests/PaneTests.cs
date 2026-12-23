using System.Net;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using BrimDeck.Core;

internal static class PaneTests
{
    private const string ProvidersJson = """
        {"schemaVersion":1,"generatedAt":"2026-12-21T01:27:11Z","providers":[
         {"providerId":"codex","displayName":"Codex","plan":"team","status":"ok","statusCode":200,"stale":false,"error":null,"warning":null,
          "lines":[{"type":"progress","label":"Session","used":0,"limit":100,"format":{"kind":"percent"},"resetsAt":null,"periodDurationMs":18000000,
                    "pace":{"elapsed_percent":null,"not_started":true,"projected_used":null,"run_out_at":null,"settled":false,"state":"unknown","tempo":null},"color":null},
                   {"type":"progress","label":"Weekly","used":34,"limit":100,"format":{"kind":"percent"},"resetsAt":"2026-12-27T03:55:39Z","periodDurationMs":604800000,
                    "pace":{"elapsed_percent":12.7,"not_started":false,"projected_used":100,"run_out_at":1797966217506,"settled":true,"state":"over","tempo":"slow_down"},"color":null},
                   {"type":"text","label":"Extra usage","value":"$0.00 · 0 credits","subtitle":null,"resetsAt":null,"color":null}],
          "fetchedAt":"2026-12-21T01:27:11Z","justResetAt":null,"installState":"installed","installEvidence":["C:\\Users\\x\\.codex"],
          "credentialState":"present","credentialSource":"keyvault","credentialEnvs":[]},
         {"providerId":"tavily","displayName":"Tavily","plan":"Researcher","status":"ok","statusCode":200,"stale":false,"error":null,"warning":null,
          "lines":[{"type":"text","label":"Credits","value":"3/3 keys · 账户额度分别显示（可能共享）","subtitle":null,"resetsAt":null},
                   {"type":"progress","label":"Tavily key 1","used":0,"limit":100,"resetsAt":null,"periodDurationMs":2592000000}],
          "fetchedAt":"2026-12-21T01:27:11Z","justResetAt":null},
         {"providerId":"firecrawl","displayName":"Firecrawl","plan":null,"status":"error","statusCode":503,"stale":false,"error":"HTTP 410 Gone","warning":null,
          "lines":[],"fetchedAt":"2026-12-21T01:27:11Z"},
         {"providerId":"bocha","displayName":"BochaAI","plan":null,"status":"ok","statusCode":200,"stale":true,"error":null,"warning":"last good fetch shown",
          "lines":[{"type":"progress","label":"Requests","used":50,"limit":100,"resetsAt":"2026-12-22T00:00:00Z","periodDurationMs":86400000}],
          "fetchedAt":"2026-12-21T01:27:11Z"},
         {"providerId":"qodercn","displayName":"Qoder CN","plan":null,"status":"no_credentials","statusCode":401,"stale":false,"error":"not signed in","warning":null,
          "lines":[],"fetchedAt":"2026-12-21T01:27:11Z"}
        ],"disabled":["kimi"],"removed":["linkso"],
        "counts":{"active":4,"disabled":1,"removed":1,"ok":3,"error":1,"no_credentials":1,"needs_setup":0,"stale":1},
        "lastRefreshAt":"2026-12-21T01:26:37Z"}
        """;

    private const string LimitsJson = """
        {"schema":"openusage.limits.v1","generatedAt":"2026-12-21T01:27:13Z","providers":{
         "codex":{"displayName":"Codex","plan":"team","fetchedAt":"2026-12-21T01:27:13Z","stale":false,"resources":{
           "Session":{"kind":"consumption","unit":"percent","used":0,"limit":100,"remaining":100,"utilization":0,"windowSeconds":18000},
           "Weekly":{"kind":"consumption","unit":"percent","used":34,"limit":100,"remaining":66,"utilization":0.34,"resetsAt":"2026-12-27T03:55:39Z","windowSeconds":604800},
           "Extra usage":{"kind":"balance","unit":"usd","remaining":7.5,"available":true}}},
         "tavily":{"displayName":"Tavily","plan":"Researcher","fetchedAt":"2026-12-21T01:27:13Z","stale":false,"resources":{
           "Tavily key 1":{"kind":"consumption","unit":"credits","used":26,"windowSeconds":2592000}}},
         "shandianshuo":{"displayName":"闪电说","plan":null,"fetchedAt":"2026-12-21T01:27:13Z","stale":false,"resources":{
           "直接说":{"kind":"consumption","unit":"minutes","used":55,"limit":600,"remaining":545,"utilization":0.09,"resetsAt":"2027-01-03T05:54:42Z","windowSeconds":2592000}}}
        },"errors":[{"providerId":"firecrawl","code":"error","message":"HTTP 410 Gone"}]}
        """;

    private const string StatusJson = """
        {"api":{"bound":true,"port":6736},"app":"pane","config":{"autostart":true,"proxy":{"configured":true,"source":"system"}},
         "generatedAt":"2026-12-21T01:27:10Z","providers":{"active":4,"disabled":1,"removed":1,"error":1,"needs_setup":0,"no_credentials":1,"ok":3,"stale":1},
         "refresh":{"ageSecs":33,"lastRefreshAt":"2026-12-21T01:26:37Z","minutes":6},"schemaVersion":1,
         "startedAt":"2026-12-21T01:26:19Z","uptimeSecs":51,"version":"0.13.7"}
        """;

    private const string DoctorJson = """
        {"schemaVersion":1,"app":"pane","version":"0.13.7","healthy":false,"failed":1,"generatedAt":"2026-12-21T01:27:10Z",
         "checks":[{"name":"api_bound","ok":true,"classification":"healthy","detail":"read-only API answering on 127.0.0.1:6736 (v0.13.7)","remediation":null},
                   {"name":"provider_errors","ok":false,"classification":"failed","detail":"error on: firecrawl","remediation":"see /v1/providers"}]}
        """;

    private const string SourcesJson = """
        {"schemaVersion":1,"generatedAt":"2026-12-21T01:27:12Z","detected":1,"total":2,"sources":[
         {"id":"claude-jsonl","tool":"Claude Code","form":"JSONL session logs","collector":"claude_line","state":"detected","root":"C:\\Users\\x\\.claude\\projects","scan_us":509,"feeds":["claude","kimi"]},
         {"id":"codex-jsonl","tool":"Codex","form":"JSONL session logs","collector":"codex_line","state":"not_detected","root":"C:\\Users\\x\\.codex","feeds":["codex"]}]}
        """;

    private const string SpendJson = """
        {"version":6,"days":{
         "2026-12-19":{"codex":{"cost":0,"tokens":0,"models":{"zero":{"cost":0,"tokens":0}}}},
         "2026-12-20":{"codex":{"cost":1.5,"tokens":1000000,"models":{"gpt-5":{"cost":1.5,"tokens":1000000,"estimated":false}}},
                       "kimi":{"cost":0.2,"tokens":100,"models":{"k2":{"cost":0.2,"tokens":100,"estimated":true}}},
                       "moonshot":{"cost":0.3,"tokens":500,"models":{"k2":{"cost":0.3,"tokens":500,"estimated":false}}}},
         "2026-12-21":{"claude":{"cost":2.0,"tokens":2000000,"models":{"opus":{"cost":2.0,"tokens":2000000,"estimated":false}}},
                       "empty":{"cost":0,"tokens":0,"models":{}}}
        },"scopes":{"2026-12-20":{"codex":"native"}}}
        """;

    private static JsonElement Json(string json) { using var doc = JsonDocument.Parse(json); return doc.RootElement.Clone(); }

    internal static async Task Run(string root, Action<string, bool> check)
    {
        ParseChecks(check);
        SpendChecks(root, check);
        await ServiceChecks(root, check);
    }

    private static void ParseChecks(Action<string, bool> check)
    {
        var providers = PaneApi.ParseProviders(Json(ProvidersJson));
        check("Pane providers parse status, counts, stale, errors and pace",
            providers.Providers.Count == 5 && providers.Counts is { Active: 4, Ok: 3, Error: 1, NoCredentials: 1, Stale: 1, Disabled: 1, Removed: 1 }
            && providers.Disabled.SequenceEqual(["kimi"]) && providers.Removed.SequenceEqual(["linkso"])
            && providers.Providers[0] is { Id: "codex", Plan: "team", StatusCode: 200, CredentialSource: "keyvault", CredentialState: "present", InstallState: "installed" }
            && providers.Providers[0].InstallEvidence.SequenceEqual(["C:\\Users\\x\\.codex"])
            && providers.Providers[0].Lines[0].Pace is { NotStarted: true, State: "unknown" }
            && providers.Providers[0].Lines[1].Pace is { State: "over", Tempo: "slow_down", Settled: true, ProjectedUsed: 100 } && providers.Providers[0].Lines[1].Pace!.RunOutAt is not null
            && providers.Providers[2] is { Id: "firecrawl", Status: "error", Error: "HTTP 410 Gone" }
            && providers.Providers[3] is { Stale: true, Warning: "last good fetch shown" });

        var limits = PaneApi.ParseLimits(Json(LimitsJson));
        check("Pane limits parse structured resources and errors",
            limits.Schema == "openusage.limits.v1" && limits.Providers.Count == 3 && limits.Errors.Single() is { ProviderId: "firecrawl", Code: "error" }
            && limits.Providers[0].Resources.Single(r => r.Label == "Weekly") is { Kind: "consumption", Unit: "percent", Used: 34, Limit: 100, Remaining: 66, WindowSeconds: 604800, ResetsAt: not null }
            && limits.Providers[0].Resources.Single(r => r.Label == "Extra usage") is { Kind: "balance", Unit: "usd", Remaining: 7.5, Available: true, Used: null }
            && limits.Providers[1].Resources.Single() is { Label: "Tavily key 1", Unit: "credits", Used: 26, Limit: null });

        var status = PaneApi.ParseStatus(Json(StatusJson));
        check("Pane status parses runtime facts without proxy address",
            status is { App: "pane", Version: "0.13.7", Port: 6736, Bound: true, RefreshMinutes: 6, AgeSecs: 33, Autostart: true, ProxyConfigured: true, ProxySource: "system" }
            && status.Counts is { Active: 4, Ok: 3, Error: 1, Stale: 1 });
        var doctor = PaneApi.ParseDoctor(Json(DoctorJson));
        check("Pane doctor parses checks with remediation",
            !doctor.Healthy && doctor.Failed == 1 && doctor.Checks.Count == 2
            && doctor.Checks[1] is { Name: "provider_errors", Ok: false, Classification: "failed", Remediation: "see /v1/providers" }
            && doctor.Checks[0].Remediation == "");
        var sources = PaneApi.ParseSources(Json(SourcesJson));
        check("Pane sources parse detected/absent entries",
            sources is { Detected: 1, Total: 2 } && sources.Sources.Count == 2
            && sources.Sources[0] is { Id: "claude-jsonl", Tool: "Claude Code", State: "detected", Collector: "claude_line" } && sources.Sources[0].Feeds.SequenceEqual(["claude", "kimi"])
            && sources.Sources[1].State == "not_detected");

        var metrics = PaneApi.BuildMetrics(providers, limits);
        UsageMetric Find(string id) => metrics.Single(m => m.Id == id);
        check("Pane metrics merge limits and provider lines without duplicates or invented totals",
            Find("codex:Session") is { Kind: MetricKind.Percent, Percent: 0, Window: 300, Label: "Codex · Session", ResetAt: null }
            && Find("codex:Weekly") is { Kind: MetricKind.Percent, Percent: 34, Window: 10080, ResetAt: not null }
            && Find("codex:Extra usage") is { Kind: MetricKind.Balance, Amount: 7.5m, Currency: "USD" } && metrics.Count(m => m.Id == "codex:Extra usage") == 1
            && Find("tavily:Credits") is { Kind: MetricKind.Text, Value: "3/3 keys · 账户额度分别显示（可能共享）" }
            && Find("tavily:Tavily key 1") is { Kind: MetricKind.Text, Value: "26 credits", Window: 43200 }
            && Find("bocha:Requests") is { Kind: MetricKind.Percent, Percent: 50, Window: 1440 }
            && !metrics.Any(m => m.Label.StartsWith("Firecrawl") || m.Label.StartsWith("Qoder CN"))
            && Find("shandianshuo:直接说") is { Kind: MetricKind.Count, Used: 55m, Total: 600m, Unit: "minutes", Window: 43200 });

        // Without /v1/limits, the providers' own lines still give a usable quota column.
        var fallback = PaneApi.BuildMetrics(providers, null);
        check("Pane metrics fall back to provider lines when limits are unavailable",
            fallback.Single(m => m.Id == "codex:Weekly") is { Kind: MetricKind.Percent, Percent: 34, Window: 10080 }
            && fallback.Single(m => m.Id == "codex:Extra usage") is { Kind: MetricKind.Text, Value: "$0.00 · 0 credits" }
            && fallback.Single(m => m.Id == "codex:Session") is { Kind: MetricKind.Percent, Percent: 0, Window: 300 }
            && fallback.Single(m => m.Id == "tavily:Tavily key 1") is { Kind: MetricKind.Percent, Percent: 0, Window: 43200 });
    }

    private static void SpendChecks(string root, Action<string, bool> check)
    {
        var days = PaneSpendLedger.Parse(SpendJson, out var error, out var version);
        var ledger = new PaneSpendLedger { Version = version, Days = days, Error = error };
        var day20 = ledger.Find(new DateOnly(2026, 12, 20))!;
        var today = new DateOnly(2026, 12, 21);
        check("Pane spend ledger parses days, folds kimi/moonshot by larger cell, drops zero cells",
            error == "" && version == 6 && ledger.Days.Count == 2 && ledger.Find(new DateOnly(2026, 12, 19)) is null
            && day20.Providers.Select(p => p.Id).OrderBy(x => x).SequenceEqual(["codex", "moonshot"])
            && day20.Providers.Single(p => p.Id == "moonshot") is { Cost: 0.3, Tokens: 500 } && day20.Providers.Single(p => p.Id == "moonshot").Models.Single() is { Model: "k2", Estimated: false }
            && ledger.Find(today)!.Providers.Count == 1);
        var totals = ledger.Totals(new DateOnly(2026, 12, 20), today);
        var providerTotals = ledger.Providers(new DateOnly(2026, 12, 20), today);
        var models = ledger.Models(new DateOnly(2026, 12, 20), today);
        var streaks = ledger.Streaks(today);
        check("Pane spend aggregates totals, providers, models, peak and streaks",
            Math.Abs(totals.Cost - 3.8) < 1e-9 && Math.Abs(totals.Tokens - 3_000_500) < 1e-9
            && providerTotals.Select(p => p.Id).SequenceEqual(["claude", "codex", "moonshot"])
            && providerTotals.Single(p => p.Id == "codex") is { ActiveDays: 1, EstimatedDays: 0 }
            && providerTotals.Single(p => p.Id == "moonshot") is { ActiveDays: 1 } && providerTotals.Single(p => p.Id == "moonshot").Models.Single().Estimated == false
            && models.Select(m => m.Model).SequenceEqual(["opus", "gpt-5", "k2"]) && Math.Abs(models[2].Tokens - 500) < 1e-9
            && ledger.Peak!.Day == today && streaks == (2, 2, 2)
            && ledger.DayModels(today).Single() is { Model: "opus", Tokens: 2_000_000 });

        var badVersion = PaneSpendLedger.Parse("""{"version":7,"days":{}}""", out var badError, out _);
        var badJson = PaneSpendLedger.Parse("{not json", out var jsonError, out _);
        var missing = PaneSpendLedger.Load(Path.Combine(root, "no-such-pane-dir", "spend_history.json"));
        check("Pane spend ledger reports unsupported versions, bad JSON and missing files instead of guessing",
            badVersion.Count == 0 && badError.Contains("7") && badJson.Count == 0 && jsonError.Length > 0
            && !missing.Available && missing.Error.Length > 0 && missing.Days.Count == 0);

        var path = Path.Combine(root, "pane-spend", "spend_history.json");
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        File.WriteAllText(path, SpendJson);
        var loaded = PaneSpendLedger.Load(path);
        check("Pane spend ledger loads from a file path", loaded.Available && loaded.Version == 6 && loaded.Days.Count == 2 && loaded.FileTime is not null);
    }

    private static async Task ServiceChecks(string root, Action<string, bool> check)
    {
        var spendPath = Path.Combine(root, "pane-spend", "spend_history.json");
        var settings = new DeckSettings { Apps = [new AppEntry { QuotaSource = ProviderId.Pane, UsageSource = ProviderId.Pane, Enabled = true }] };
        using var handler = new PaneHandler();
        using var http = new HttpClient(handler);
        var now = DateTimeOffset.Parse("2026-12-21T02:00:00Z");
        using var service = new UsageService(new PaneDesktop(), http: http, clock: () => now) { PaneSpendPath = spendPath };

        var snapshots = await service.RefreshAsync(settings);
        var pane = snapshots.Single(s => s.Id == ProviderId.Pane);
        check("UsageService reads Pane API and ledger into one snapshot",
            pane.Pane is { Reachable: true, ReadAt: not null } && pane.Pane.Providers!.Providers.Count == 5 && pane.Pane.Limits!.Providers.Count == 3
            && pane.Pane.Status!.Version == "0.13.7" && pane.Pane.Doctor!.Checks.Count == 2 && pane.Pane.Sources!.Detected == 1 && pane.Pane.Spend.Available
            && pane.LiveQuota && pane.QuotaTime is not null && pane.StatusLabel == "已连接" && pane.Status.Contains("0.13.7") && pane.Status.Contains("1 个错误")
            && pane.Metrics.Any(m => m.Id == "codex:Weekly" && m.Percent == 34) && pane.Quotas.Any(q => q.Label == "Codex · Weekly")
            && pane.Details["Pane ok"] == "3");

        // Pane stops answering: no crash, the failure is stated, and the last good payload plus the local ledger stay viewable as old.
        handler.Down = true;
        now = now.AddMinutes(1);
        var down = (await service.RefreshAsync(settings)).Single(s => s.Id == ProviderId.Pane);
        check("UsageService degrades to an error state and last good Pane data when Pane is not running",
            down.Metrics.Count == 0 && down.StatusLabel == "未连接" && down.Status.Contains("Pane")
            && down.Pane is { Reachable: false } && down.Pane.Error.Length > 0 && down.Pane.Providers!.Providers.Count == 5 && down.Pane.ReadAt is not null
            && down.Pane.Spend.Available && down.Pane.AttemptedAt != down.Pane.ReadAt);

        // Partial failure: providers answers, limits fails.
        handler.Down = false; handler.FailLimits = true;
        var partial = (await service.RefreshAsync(settings)).Single(s => s.Id == ProviderId.Pane);
        check("UsageService keeps provider lines when one Pane endpoint fails",
            partial.Pane is { Reachable: true } && partial.Pane.Limits is null && partial.Pane.EndpointErrors.ContainsKey("limits")
            && partial.Metrics.Any(m => m.Id == "codex:Weekly" && m.Percent == 34) && partial.StatusLabel == "已连接");

        // Unrecognized payload is not shown as success.
        handler.FailLimits = false; handler.Garbage = true;
        var garbage = (await service.RefreshAsync(settings)).Single(s => s.Id == ProviderId.Pane);
        check("UsageService reports unrecognized Pane JSON instead of faking a reading",
            garbage.Metrics.Count == 0 && garbage.Pane is { Reachable: false } && garbage.StatusLabel == "数据不可用");
    }

    private sealed class PaneDesktop : IDesktopSources
    {
        public string? ReadCursorToken(string database) => null;
        public Task<IReadOnlyList<LocalEndpoint>> FindAntigravityAsync(CancellationToken cancellation) => Task.FromResult<IReadOnlyList<LocalEndpoint>>([]);
    }

    private sealed class PaneHandler : HttpMessageHandler
    {
        public bool Down, FailLimits, Garbage;
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            if (Down) throw new HttpRequestException("connection refused");
            string path = request.RequestUri!.AbsolutePath;
            if (Garbage) return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent("<html>not json</html>", Encoding.UTF8, "application/json") });
            if (FailLimits && path == "/v1/limits") return Task.FromResult(new HttpResponseMessage(HttpStatusCode.InternalServerError) { Content = new StringContent("{\"error\":\"boom\"}", Encoding.UTF8, "application/json") });
            string body = path switch
            {
                "/v1/providers" => ProvidersJson,
                "/v1/limits" => LimitsJson,
                "/v1/status" => StatusJson,
                "/v1/doctor" => DoctorJson,
                "/v1/sources" => SourcesJson,
                _ => "{}"
            };
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(body, Encoding.UTF8, "application/json") });
        }
    }
}
