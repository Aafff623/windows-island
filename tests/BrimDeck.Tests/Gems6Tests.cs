using BrimDeck.Core;
using BrimDeck.Core.Notices;

internal static class Gems6Tests
{
    public static async Task Run(string root, Action<string, bool> check)
    {
        // 1. G07: IdleFallbackStateMachine (4 phases, debounce, AI tolerance, battery grace, wheel override)
        var sm = new IdleFallbackStateMachine();
        var cfg = new IdleFallbackConfig(PauseGraceSeconds: 15, SessionDebounceMs: 1800, AiFailureTolerance: 2, BatteryDisconnectGraceMs: 2000);
        var play = sm.Evaluate(cfg, new IdleFallbackInputs { NowMs = 1000, HasMediaSession = true, MediaPlaying = true, AiConfigured = true, AiAvailable = true, AiName = "Codex", AiRemainingPercent = 80, CpuPercent = 20, MemPercent = 50 });
        check("G07: Playing phase keeps media animation active", play.Phase == IdleFallbackPhase.Playing && !play.StopMediaAnimation);

        var grace = sm.Evaluate(cfg, new IdleFallbackInputs { NowMs = 2000, HasMediaSession = true, MediaPlaying = false, AiConfigured = true, AiAvailable = true, AiName = "Codex", AiRemainingPercent = 80, CpuPercent = 20, MemPercent = 50 });
        check("G07: Pause enters PausedGrace and stops animation", grace.Phase == IdleFallbackPhase.PausedGrace && grace.StopMediaAnimation);

        var debounce = sm.Evaluate(cfg, new IdleFallbackInputs { NowMs = 3000, HasMediaSession = false, MediaPlaying = false, AiConfigured = true, AiAvailable = true, AiName = "Codex", AiRemainingPercent = 80, CpuPercent = 20, MemPercent = 50 });
        check("G07: Session loss enters Debounce for 1.8s", debounce.Phase == IdleFallbackPhase.Debounce);

        var idleAi = sm.Evaluate(cfg, new IdleFallbackInputs { NowMs = 5000, HasMediaSession = false, AiConfigured = true, AiAvailable = true, AiConsecutiveFailures = 1, AiName = "Codex", AiRemainingPercent = 72, WirelessBatteries = [new("XM5", 65)], CpuPercent = 20, MemPercent = 50 });
        check("G07: AI failure count < 2 stays on AI quota", idleAi.Phase == IdleFallbackPhase.Idle && idleAi.ActiveSource == IdleFallbackSource.AiQuota);

        sm.WheelStep(1);
        var wheeled = sm.Evaluate(cfg, new IdleFallbackInputs { NowMs = 5100, HasMediaSession = false, AiConfigured = true, AiAvailable = true, AiConsecutiveFailures = 1, AiName = "Codex", AiRemainingPercent = 72, WirelessBatteries = [new("XM5", 65)], CpuPercent = 20, MemPercent = 50 });
        check("G07: Wheel overrides idle source temporarily", wheeled.WheelOverridden && wheeled.ActiveSource == IdleFallbackSource.WirelessBattery);

        sm.Evaluate(cfg, new IdleFallbackInputs { NowMs = 5200, HasMediaSession = true, MediaPlaying = true, CpuPercent = 20, MemPercent = 50 });
        var debouncing2 = sm.Evaluate(cfg, new IdleFallbackInputs { NowMs = 30000, HasMediaSession = false, AiConfigured = true, AiAvailable = true, AiConsecutiveFailures = 2, WirelessBatteries = [new("XM5", 18)], CpuPercent = 20, MemPercent = 50 });
        check("G07: Losing session after playing enters Debounce before fallback", debouncing2.Phase == IdleFallbackPhase.Debounce);
        var idleFallbackBat = sm.Evaluate(cfg, new IdleFallbackInputs { NowMs = 32000, HasMediaSession = false, AiConfigured = true, AiAvailable = true, AiConsecutiveFailures = 2, WirelessBatteries = [new("XM5", 18)], CpuPercent = 20, MemPercent = 50 });
        check("G07: AI failure >= 2 falls back to wireless battery with lowAlert", idleFallbackBat.ActiveSource == IdleFallbackSource.WirelessBattery && idleFallbackBat.LowAlert);

        var batGrace = sm.Evaluate(cfg, new IdleFallbackInputs { NowMs = 33000, HasMediaSession = false, WirelessBatteries = [], CpuPercent = 22, MemPercent = 55 });
        check("G07: Battery disconnect waits 2s grace before system metrics", batGrace.ActiveSource == IdleFallbackSource.WirelessBattery);

        var idleSys = sm.Evaluate(cfg, new IdleFallbackInputs { NowMs = 35500, HasMediaSession = false, WirelessBatteries = [], CpuPercent = 22, MemPercent = 55 });
        check("G07: Falls back to system metrics after battery grace", idleSys.ActiveSource == IdleFallbackSource.SystemMetrics);

        // 2. G10: LyricHedger (priority hedge + atomic active-track write)
        var tierWinner = await LyricHedger.RunHedgedTiersAsync<string>(
        [
            async ct => { await Task.Delay(15, ct); return "tier0"; },
            async ct => { await Task.Delay(60, ct); return "tier1"; },
        ], CancellationToken.None, maxInFlight: 4, hedgeDelay: TimeSpan.FromMilliseconds(40));
        check("G10: Hedger returns highest-priority hit", tierWinner == "tier0");

        var fallbackWinner = await LyricHedger.RunHedgedTiersAsync<string>(
        [
            async ct => { await Task.Delay(10, ct); return null; },
            async ct => { await Task.Delay(10, ct); return "tier1"; },
        ], CancellationToken.None, maxInFlight: 4, hedgeDelay: TimeSpan.FromMilliseconds(40));
        check("G10: Hedger falls through immediately on miss", fallbackWinner == "tier1");

        string cacheFile = Path.Combine(root, "lyric-cache.lrc");
        bool wroteActive = LyricHedger.WriteCacheAtomicallyIfActive(cacheFile, "[00:01.00]Hello", 1, 1, () => true);
        bool wroteStale = LyricHedger.WriteCacheAtomicallyIfActive(cacheFile, "[00:01.00]Stale", 2, 1, () => false);
        check("G10: Atomic cache writes when active and refuses stale track", wroteActive && !wroteStale && File.ReadAllText(cacheFile) == "[00:01.00]Hello");

        // 3. G12: NoticeHub read-first eviction preserves unread messages when full
        var hub = new NoticeHub();
        var t0 = new DateTimeOffset(2026, 12, 23, 8, 0, 0, TimeSpan.Zero);
        int cap = hub.MaxCount;
        for (int i = 0; i < cap; i++)
        {
            var r = hub.Receive(new NoticeInput
            {
                Origin = NoticeOrigin.Cli, AppKey = "cli:test", AppName = "Test",
                InstanceKey = $"n-{i}", Title = $"Msg {i}", CreatedAt = t0.AddSeconds(i),
            }, t0.AddSeconds(i));
            if (i == 0 && r.Notice is { } first) hub.MarkViewed(first.Id);
        }
        // Add one more unread message beyond MaxCount
        hub.Receive(new NoticeInput
        {
            Origin = NoticeOrigin.Cli, AppKey = "cli:test", AppName = "Test",
            InstanceKey = "n-overflow", Title = "Overflow", CreatedAt = t0.AddSeconds(cap + 10),
        }, t0.AddSeconds(cap + 10));
        check("G12: Read-first eviction drops oldest viewed notice and keeps unread",
            hub.Notices.Count <= cap && !hub.Notices.Any(n => n.InstanceKey == "n-0") && hub.Notices.Any(n => n.InstanceKey == "n-overflow"));

        // 4. G09: QuickReminderParser (Chinese natural language + 120s previewToken + idempotent commit)
        var parser = new QuickReminderParser();
        var now = new DateTime(2026, 12, 23, 9, 0, 0);
        var p1 = parser.Parse("30分钟后关火", now);
        check("G09: Parses '30分钟后关火' correctly", p1.Ok && p1.Preview is { Title: "关火" } && p1.Preview.RemindAt == new DateTime(2026, 12, 23, 9, 30, 0));
        var past = parser.Parse("今天 08:00 晨会", now);
        check("G09: Rejects past time", !past.Ok);
        var c1 = parser.Commit(p1.Preview!.PreviewToken, "req-1", now.AddSeconds(10));
        var c2 = parser.Commit(p1.Preview!.PreviewToken, "req-1", now.AddSeconds(12));
        check("G09: Idempotent commit prevents duplicate creation", c1.Ok && !c1.Duplicate && c2.Ok && c2.Duplicate);
        var p2 = parser.Parse("明天 09:00 复盘", now);
        var expired = parser.Commit(p2.Preview!.PreviewToken, "req-2", now.AddSeconds(125));
        check("G09: Preview token expires after 120s", !expired.Ok);

        // 5. G15: DiagnosticsSanitizer + ErrorMessageMapper + RenderCircuitBreaker
        string dirtyJson = "{\"Theme\":2,\"ApiKey\":\"sk-1234567890abcdef\",\"Password\":\"secret123\",\"ImapHost\":\"imap.example.com\",\"Note\":\"Bearer eyJhbGciOiJIUzI1NiJ9.payload\",\"Body\":\"private otp 123456\"}";
        string cleanJson = DiagnosticsSanitizer.SanitizeJson(dirtyJson);
        check("G15: Sanitizer strips sensitive keys and redacts bearer/sk tokens",
            cleanJson.Contains("\"Theme\": 2") && !cleanJson.Contains("sk-1234567890abcdef") && !cleanJson.Contains("secret123")
            && !cleanJson.Contains("imap.example.com") && !cleanJson.Contains("eyJhbGciOiJIUzI1NiJ9") && !cleanJson.Contains("private otp"));
        var mappedErr = ErrorMessageMapper.Map("导出诊断包", "Access to the path is denied.");
        check("G15: ErrorMessageMapper maps English error to plain Chinese and keeps raw",
            mappedErr.Summary.Contains("权限") && mappedErr.Raw.Contains("denied"));

        var breaker = new RenderCircuitBreaker();
        var bt0 = new DateTimeOffset(2026, 12, 23, 9, 0, 0, TimeSpan.Zero);
        RenderFailureDecision last = breaker.RecordFailure(bt0, "err1");
        check("G15: Circuit breaker starts backoff at 100ms", !last.Tripped && last.RetryDelay == TimeSpan.FromMilliseconds(100));
        for (int i = 2; i <= 5; i++) last = breaker.RecordFailure(bt0.AddSeconds(i), $"err{i}");
        check("G15: Circuit breaker stays untripped at 5 failures with 2s delay", !last.Tripped && last.RetryDelay == TimeSpan.FromMilliseconds(2000));
        last = breaker.RecordFailure(bt0.AddSeconds(6), "err6");
        check("G15: Circuit breaker trips on 6th failure", last.Tripped && last.NewlyTripped && breaker.IsTripped);
        breaker.Reset();
        breaker.RecordFailure(bt0.AddSeconds(10), "transient");
        breaker.RecordSuccess(bt0.AddSeconds(11));
        bool cleared = breaker.RecordSuccess(bt0.AddSeconds(42));
        check("G15: Circuit breaker clears after 30s stability window", cleared && breaker.Failures == 0);
    }
}
