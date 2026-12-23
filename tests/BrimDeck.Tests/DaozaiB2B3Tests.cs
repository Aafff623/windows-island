using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using BrimDeck.Core;
using BrimDeck.Core.Mail;
using BrimDeck.Core.Plugins;

internal static class DaozaiB2B3Tests
{
    public static async Task Run(string root, Action<string, bool> check)
    {
        // M8a P1: Plugin registry lifecycle (default disabled, permission diff, revoke, uninstall)
        var reg = new PluginRegistry();
        var manifest = new PluginManifest("test.demo", "Demo", "Author", "1.0.0", 1, PluginRuntime.Declarative, "status",
            ["status.page"], ["source.loopback"], []);
        check("B2 M8a install starts disabled", reg.Install(manifest).Ok && reg.Installed.First().Enabled == false);
        check("B2 M8a enable requires confirmed permissions", !reg.Enable("test.demo", []).Ok);
        check("B2 M8a enable succeeds with confirmation", reg.Enable("test.demo", ["source.loopback"]).Ok);
        var updated = manifest with { Permissions = ["source.loopback", "notice"] };
        check("B2 M8a diff detects newly added permission", reg.DiffNewPermissions("test.demo", updated).SequenceEqual(["notice"]));
        reg.Revoke("test.demo");
        check("B2 M8a revoke disables plugin", !reg.Installed.First().Enabled && reg.Installed.First().Revoked);

        // M8b: Pane modularization
        var pane = new PanePluginModule();
        var snap = await pane.RefreshAsync(CancellationToken.None);
        check("B2 M8b PanePluginModule exposes quota.source + status.page",
            pane.Manifest.Owner == "quota" && pane.Manifest.Capabilities.Contains("quota.source") && snap.State == "ready");

        // M8c: Sticky notes & My Days
        var notes = new StickyNoteStore();
        var t0 = new DateTimeOffset(2026, 12, 23, 12, 0, 0, TimeSpan.FromHours(8));
        var n1 = notes.Add("写周报", NoteSourceKind.Manual, pinned: true, now: t0);
        var nf = notes.AddFocusFinishedNote(25, t0.AddMinutes(25));
        check("B2 M8c note colors by source", n1.ColorHex == "#FFE58A" && nf.ColorHex == "#FF8A7A");
        notes.Complete(n1.Id, t0.AddMinutes(30));
        check("B2 M8c undo works within 3s", notes.UndoComplete(t0.AddMinutes(30).AddSeconds(2)));
        notes.Complete(nf.Id, t0);
        check("B2 M8c purge removes >30d completed notes", notes.PurgeExpired(t0.AddDays(31)) == 1);
        var bday = new SpecialDayItem("b1", "生日", new DateOnly(2020, 12, 25), SpecialDayKind.Birthday, true);
        check("B2 M8c yearly special day countdown", bday.DaysFrom(new DateOnly(2026, 12, 23)) == 2);

        // M8f: Mail enhancements (OTP lifetime, fullwidth/zero-width masking, ICS, local-only organize)
        check("B2 M8f OTP explicit lifetime 30s", MailEnhancements.ExtractExplicitOtpLifetimeSeconds("验证码 123456 有效期为30秒", "", "123456") == 30);
        check("B2 M8f OTP ignores unrelated membership lifetime", MailEnhancements.ExtractExplicitOtpLifetimeSeconds("验证码 123456", "会员有效期30分钟", "123456") is null);
        check("B2 M8f OTP masks fullwidth & zero-width", MailEnhancements.MaskOtp("码：１\u200b2-3456", "123456").Contains("••••••"));
        var events = MailEnhancements.ParseIcsEvents("BEGIN:VEVENT\r\nSUMMARY:Design Review\r\nDTSTART:20261224T100000Z\r\nEND:VEVENT\r\n");
        check("B2 M8f ICS event parsed", events.Count == 1 && events[0].Summary == "Design Review");
        var org = new LocalMailOrganizeState();
        org.ValidateFolder(10); org.MarkRead(1);
        check("B2 M8f UIDVALIDITY change clears stale local flags", !org.ValidateFolder(11) && org.LocalReadUids.Count == 0);

        // M3: Lightweight skins (no Glass Lens)
        check("B2 M3 Glass Lens excluded and Cream available",
            IslandSkins.All.All(s => !s.Id.Contains("glass", StringComparison.OrdinalIgnoreCase)) &&
            IslandSkins.Resolve("cream").IsLight &&
            !IslandSkins.ShouldAnimate(IslandSkins.Resolve("star-rain"), visible: true, idle: true));

        // H10: Update resilience
        string target = Path.Combine(root, "app.bin"), backup = Path.Combine(root, "app.bak"), staged = Path.Combine(root, "app.new");
        File.WriteAllText(target, "v1"); File.WriteAllText(staged, "v2");
        string h2 = UpdateResilience.ComputeSha256Hex(staged);
        check("B2 H10 backup + replace + rollback",
            UpdateResilience.BackupAndVerify(target, backup).Ok &&
            UpdateResilience.ReplaceWithRetry(staged, target, h2).Ok &&
            UpdateResilience.ShouldRollback(TimeSpan.FromSeconds(1), 1) &&
            UpdateResilience.RestoreBackup(backup, target) &&
            File.ReadAllText(target) == "v1");

        // H11: Shelf Smart OCR normalization & endpoint validation
        var todos = ShelfSmart.ExtractTodosFromOcr("一 明天20时开会\n- 买牛奶");
        check("B2 H11 OCR fixes 一 bullet and 20时", todos.Count == 2 && todos[0].Contains("20:00") && todos[1] == "买牛奶");
        check("B2 H11 remote endpoint enforces HTTPS or loopback",
            ShelfSmart.ValidateRemoteEndpoint("https://api.example.com/v1").Ok &&
            ShelfSmart.ValidateRemoteEndpoint("http://127.0.0.1:11434/v1").Ok &&
            !ShelfSmart.ValidateRemoteEndpoint("http://example.com/v1").Ok);

        // H12: Local MCP dispatcher (token, permission, idempotency)
        int addedCount = 0;
        var mcp = new LocalMcpDispatcher(
            new McpPermissions(AllowAddTodo: true, AllowListCalendar: true, AllowFocusTimer: true),
            (title, due) => new { id = ++addedCount, title },
            (d, l) => [],
            act => new { action = act });
        using var badDoc = JsonDocument.Parse("""{"title":"Task"}""");
        check("B2 H12 MCP rejects invalid token", !mcp.Dispatch(new McpRequest("add_todo", badDoc.RootElement, "wrong"), t0).Ok);
        check("B2 H12 MCP idempotency prevents duplicate add_todo",
            mcp.Dispatch(new McpRequest("add_todo", badDoc.RootElement, mcp.TokenHex, "req-1"), t0).Ok &&
            mcp.Dispatch(new McpRequest("add_todo", badDoc.RootElement, mcp.TokenHex, "req-1"), t0).Ok &&
            addedCount == 1);

        // H13: Notice provider protocol (token, rate limit 4/s, lock-screen hide)
        var hub = new NoticeProviderHub();
        var srcToken = hub.RegisterSource("pane");
        int okCount = 0;
        for (int i = 0; i < 6; i++)
            if (hub.Accept("pane", srcToken, new NoticeProviderMessage("notify", "pane", "T", "B"), 64, t0).Ok) okCount++;
        check("B2 H13 rate limit caps at 4/s", okCount == 4);
        check("B2 H13 locked session suppresses notify",
            !hub.Accept("pane", srcToken, new NoticeProviderMessage("notify", "pane", "T", "B"), 64, t0.AddSeconds(2), sessionLocked: true).Ok);

        // H14: CalDAV VTODO parser + partial failure preservation
        var cache = new CalDavTodoCache();
        var vtodos = CalDavTodoCache.ParseVTodos("BEGIN:VTODO\r\nUID:1\r\nSUMMARY:Ship B2\r\nSTATUS:NEEDS-ACTION\r\nEND:VTODO\r\n");
        cache.ApplySyncResult(vtodos, partialFailure: false);
        cache.ApplySyncResult([], partialFailure: true, "timeout");
        check("B2 H14 CalDAV keeps last good snapshot on partial failure", cache.Items.Count == 1 && cache.LastWarning == "timeout");

        // B3 M8d: Live pay & ledger
        var cfg = new LivePayConfig(22000m, new TimeOnly(9, 0), new TimeOnly(18, 0),
            new HashSet<DayOfWeek> { DayOfWeek.Wednesday }, [new TimeRange(new TimeOnly(12, 0), new TimeOnly(13, 0))], 22);
        var pay = LivePayCalculator.Compute(cfg, new DateTimeOffset(2026, 12, 23, 14, 0, 0, TimeSpan.FromHours(8)));
        check("B3 M8d live pay subtracts lunch break (4/8 = 500)", pay.EarnedToday == 500m && LivePayCalculator.FormatAmount(pay.EarnedToday, true) == "¥****");
        var ledger = new FinanceLedger { MonthlyBudget = 100 };
        ledger.Add(new DateOnly(2026, 12, 23), LedgerKind.Expense, 120, "Food", "Card");
        var csv = ledger.ExportCsv();
        var ledger2 = new FinanceLedger();
        check("B3 M8d ledger budget alert & CSV roundtrip",
            ledger.MonthlySummary(2026, 12).OverBudget && ledger2.ImportCsv(csv) == 1);

        // B3 M8e + M8g: Hot topics cache & Magpie safe endpoint
        var hot = new HotTopicCache();
        hot.RecordSuccess([new("Item 1", "AIGC", "https://example.com")], t0);
        hot.RecordFailure("offline");
        check("B3 M8e hot topics preserves snapshot on failure", hot.Items.Count == 1 && hot.LastError == "offline");
        check("B3 M8g Magpie default loopback endpoint is safe", new MagpieQuotaSourceConfig().IsSafeEndpoint());

        // B3 M8h: Shiba / Merit Fish / 2048
        var shiba = new ShibaPetState(); shiba.SetWalking(true); shiba.Step(); shiba.SetWalking(false);
        var fish = new MeritFishCounter(); fish.Tap(t0); fish.Tap(t0.AddMilliseconds(500));
        var g = new Game2048Engine(); g.Board[0, 0] = 2; g.Board[0, 1] = 2;
        check("B3 M8h widgets work (shiba freeze, fish combo, 2048 merge)",
            shiba.FrameIndex == 0 && fish.Total == 2 && fish.Combo == 2 && g.Move(MoveDir.Left) && g.Board[0, 0] == 4);

        // B3 H15: Time Island 13 demo scenes
        check("B3 H15 Time Island has 13 isolated demo scenes", TimeIsland.DemoScenes.Count == 13);

        // B3 H17: Market verification
        var payload = Encoding.UTF8.GetBytes("demo-plugin-zip");
        var sha = Convert.ToHexStringLower(SHA256.HashData(payload));
        check("B3 H17 market verifies size + SHA-256 and blocks revoked",
            PluginMarketGovernance.VerifyPackage(new("a.b", "1.0.0", MarketChannel.Stable, payload.Length, sha), payload).Ok &&
            !PluginMarketGovernance.VerifyPackage(new("a.b", "1.0.0", MarketChannel.Stable, payload.Length, sha, Revoked: true), payload).Ok);

        // B3 H18: LocalEventBus idempotency
        var bus = new LocalEventBus();
        int hits = 0;
        bus.Subscribe("focus.finished", new TestAdapter(() => hits++));
        var evt = new LocalBusEvent("timer", "focus.finished", "id-1", t0, "{}");
        check("B3 H18 event bus delivers once per request id", bus.Publish(evt) == 1 && bus.Publish(evt) == 0 && hits == 1);
    }

    private sealed class TestAdapter(Action onHit) : ILocalBusAdapter
    {
        public string SourceId => "test";
        public void OnEvent(LocalBusEvent evt) => onHit();
    }
}
