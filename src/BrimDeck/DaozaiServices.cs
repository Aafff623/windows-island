using System.IO;
using System.Net;
using System.Net.Http;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Windows.Threading;
using BrimDeck.Core;
using BrimDeck.Core.Mail;
using BrimDeck.Core.Plugins;
using Microsoft.Win32;

namespace BrimDeck;

// Unified runtime host for all Daozai-inspired B1-B3 modules:
// - Background DPAPI state load & debounced atomic persistence (zero UI-thread IO stalls)
// - Deferred H12 loopback MCP HTTP server & H13 Notice Provider v1 HTTP server
// - H14 read-only CalDAV VTODO fetcher & M8g Magpie quota fetcher
// - Single active-only Pomodoro clock shared by collapsed badge and IslandHubWindow
// - M8a P1/P2/P3 registry + PluginHostSupervisor + H18 LocalEventBus
internal sealed class DaozaiServices : IDisposable
{
    private const string StateFileName = "daozai-state.dat";
    private readonly App _app;
    private readonly Dispatcher _dispatcher;
    private readonly string _dataFolder;
    private readonly string _statePath;
    private readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(8) };
    private readonly CancellationTokenSource _cts = new();
    private readonly object _stateLock = new();
    private readonly object _writeLock = new();
    private readonly DispatcherTimer _saveTimer;
    private readonly DispatcherTimer _pomodoroTimer;

    private HttpListener? _mcpListener;
    private HttpListener? _noticeListener;
    private Task _writeChain = Task.CompletedTask;
    private Task? _startupTask;
    private bool _loaded;
    private bool _dirty;
    private bool _started;
    private bool _sessionLocked;
    private bool _disposed;

    public event Action? PomodoroChanged;
    public event Action? StateLoaded;
    public event Action<string, string?>? MessageLightTriggered;

    public PluginRegistry Plugins { get; } = new();
    public PanePluginModule PaneModule { get; }
    public PluginHostSupervisor JsHost { get; } = new();
    public LocalEventBus EventBus { get; } = new();

    public WaterTracker Water { get; } = new();
    public SedentaryReminder Sedentary { get; } = new();
    public PomodoroTimer Pomodoro { get; } = new();
    public StickyNoteStore Notes { get; } = new();
    public List<SpecialDayItem> SpecialDays { get; } = [];
    public FinanceLedger Ledger { get; } = new();
    public LivePayConfig PayConfig { get; set; } = new(
        18000m,
        new TimeOnly(9, 0),
        new TimeOnly(18, 0),
        new HashSet<DayOfWeek> { DayOfWeek.Monday, DayOfWeek.Tuesday, DayOfWeek.Wednesday, DayOfWeek.Thursday, DayOfWeek.Friday },
        [new TimeRange(new TimeOnly(12, 0), new TimeOnly(13, 0))],
        22);
    public bool MaskLivePay { get; set; }
    public HotTopicCache HotTopics { get; } = new();
    public MagpieQuotaSourceConfig MagpieConfig { get; set; } = new();
    public string? LastMagpieJson { get; private set; }
    public string? LastMagpieError { get; private set; }

    public ShibaPetState Shiba { get; } = new();
    public MeritFishCounter MeritFish { get; } = new();
    public Game2048Engine Game2048 { get; } = new();
    public int Best2048Score { get; set; }

    public CalDavTodoCache CalDavTodos { get; } = new();
    public string CalDavUrl { get; set; } = "";
    public string CalDavUser { get; set; } = "";
    public string CalDavPassword { get; set; } = "";
    public LocalMailOrganizeState MailOrganize { get; } = new();

    public string SmartApiEndpoint { get; set; } = "";
    public string SmartApiModel { get; set; } = "gpt-4o-mini";
    public string SmartApiKey { get; set; } = "";

    public MessageLightState MessageLight { get; } = new();
    public LocalMcpDispatcher Mcp { get; }
    public NoticeProviderHub NoticeHub { get; } = new();
    public Dictionary<string, string> RegisteredNoticeTokens { get; } = new(StringComparer.OrdinalIgnoreCase);

    public int McpPort { get; private set; }
    public int NoticePort { get; private set; }
    public MarketChannel MarketChannel { get; set; } = MarketChannel.Stable;

    public DaozaiServices(App app, string dataFolder)
    {
        _app = app;
        _dispatcher = app.Dispatcher;
        _dataFolder = dataFolder;
        _statePath = Path.Combine(dataFolder, StateFileName);

        _saveTimer = new DispatcherTimer(TimeSpan.FromMilliseconds(250), DispatcherPriority.Background, (_, _) => FlushSaveAsync(), _dispatcher)
        {
            IsEnabled = false,
        };
        _pomodoroTimer = new DispatcherTimer(TimeSpan.FromSeconds(1), DispatcherPriority.Background, (_, _) => OnPomodoroTick(), _dispatcher)
        {
            IsEnabled = false,
        };

        // Sync H1/H2 preferences
        Water.DailyGoalMl = app.Settings.HealthWaterGoalMl;
        Water.CupSizeMl = app.Settings.HealthWaterCupMl;
        Water.IntervalMinutes = app.Settings.HealthWaterIntervalMinutes;
        Sedentary.ThresholdMinutes = app.Settings.HealthSedentaryMinutes;
        Pomodoro.FocusMinutes = app.Settings.FocusMinutes;
        Pomodoro.BreakMinutes = app.Settings.BreakMinutes;

        // M8c: auto-create red sticky note when focus session completes + notify sedentary + bus event
        Pomodoro.PhaseFinished += phase =>
        {
            if (phase == FocusPhase.Focus)
            {
                lock (_stateLock) Notes.AddFocusFinishedNote(Pomodoro.FocusMinutes, DateTimeOffset.Now);
                QueueSave();
                if (Sedentary.OnFocusEnded())
                    EventBus.Publish(new LocalBusEvent("health", "sedentary.due", Guid.NewGuid().ToString("N"), DateTimeOffset.Now, "{}"));
                EventBus.Publish(new LocalBusEvent("pomodoro", "focus.finished", Guid.NewGuid().ToString("N"), DateTimeOffset.Now, JsonSerializer.Serialize(new { minutes = Pomodoro.FocusMinutes })));
            }
            SyncPomodoroTimer();
            PomodoroChanged?.Invoke();
        };

        // M8b: Register Pane as a built-in quota.source + status.page module
        PaneModule = new PanePluginModule(async ct =>
        {
            await Task.Yield();
            var deck = app.Decks.FirstOrDefault();
            var pane = deck?.PaneInfo;
            string summary = pane is not null ? "Connected (127.0.0.1:6736)" : "Waiting for 127.0.0.1:6736";
            return new PluginStatusSnapshot("ready", "Pane", summary, null, DateTimeOffset.UtcNow, DateTimeOffset.UtcNow.AddMinutes(2), [("Endpoint", PanePluginModule.DefaultEndpoint)]);
        });
        Plugins.Install(PaneModule.Manifest);
        Plugins.Enable(PaneModule.Manifest.Id, PaneModule.Manifest.Permissions);

        // H12: Local MCP dispatcher connected to live Notes/Agenda/Pomodoro
        Mcp = new LocalMcpDispatcher(
            new McpPermissions(AllowAddTodo: true, AllowListCalendar: true, AllowFocusTimer: true),
            addTodo: (title, due) =>
            {
                StickyNoteItem note;
                lock (_stateLock) note = Notes.Add(title, NoteSourceKind.Pasted, pinned: false, now: DateTimeOffset.Now);
                QueueSave();
                EventBus.Publish(new LocalBusEvent("mcp", "todo.added", Guid.NewGuid().ToString("N"), DateTimeOffset.Now, JsonSerializer.Serialize(new { note.Id, title })));
                return new { id = note.Id, title, due };
            },
            listCalendar: (date, limit) =>
            {
                lock (_stateLock)
                    return SpecialDays.Where(d => d.Date == date || d.YearlyRepeat).Take(limit).Select(d => (object)new { d.Title, date = d.Date.ToString("yyyy-MM-dd"), d.Kind }).ToList();
            },
            focusTimer: action =>
            {
                _dispatcher.BeginInvoke(() =>
                {
                    switch (action)
                    {
                        case "start": StartPomodoroFocus(); break;
                        case "pause": TogglePomodoroPause(); break;
                        case "reset": ResetPomodoro(); break;
                    }
                });
                return new { phase = Pomodoro.Phase.ToString(), remainingSeconds = (int)Pomodoro.Remaining.TotalSeconds, paused = Pomodoro.Paused };
            });

        // H18: Wire built-in bus adapters (Pane, AIGC MCP, Cron)
        EventBus.Subscribe("focus.finished", new SimpleBusAdapter("pane-observer", _ => { }));
        EventBus.Subscribe("notice.arrived", new SimpleBusAdapter("aigc-mcp", _ => { }));
        EventBus.Subscribe("cron.tick", new SimpleBusAdapter("cron-refresh", _ => { }));

        RegisterNoticeSource("aigc-mcp");
        RegisterNoticeSource("pane");
    }

    // Moves DPAPI file load and HTTP.sys listener registration off the startup UI thread.
    public void StartBackgroundServices()
    {
        if (_started || _disposed) return;
        _started = true;
        SystemEvents.SessionSwitch += OnSessionSwitch;
        _startupTask = Task.Run(() =>
        {
            if (_disposed) return;
            Load();
            StartMcpServer();
            StartNoticeServer();
            _dispatcher.BeginInvoke(() => { if (!_disposed) StateLoaded?.Invoke(); });
        });
    }

    public void EnsureLoaded()
    {
        if (_loaded || _startupTask is null) return;
        try { _startupTask.Wait(TimeSpan.FromSeconds(2)); } catch { }
    }

    // Single owner for active-only Pomodoro ticking (stopped completely while Idle or Paused).
    public void StartPomodoroFocus()
    {
        Pomodoro.StartFocus();
        SyncPomodoroTimer();
        PomodoroChanged?.Invoke();
    }

    public void StartPomodoroBreak()
    {
        Pomodoro.StartBreak();
        SyncPomodoroTimer();
        PomodoroChanged?.Invoke();
    }

    public void TogglePomodoroPause()
    {
        Pomodoro.TogglePause();
        SyncPomodoroTimer();
        PomodoroChanged?.Invoke();
    }

    public void ResetPomodoro()
    {
        Pomodoro.Reset();
        SyncPomodoroTimer();
        PomodoroChanged?.Invoke();
    }

    private void SyncPomodoroTimer()
    {
        bool shouldTick = !_disposed && Pomodoro.Phase != FocusPhase.Idle && !Pomodoro.Paused;
        if (shouldTick && !_pomodoroTimer.IsEnabled) _pomodoroTimer.Start();
        else if (!shouldTick && _pomodoroTimer.IsEnabled) _pomodoroTimer.Stop();
    }

    private void OnPomodoroTick()
    {
        if (_disposed || Pomodoro.Phase == FocusPhase.Idle || Pomodoro.Paused)
        {
            _pomodoroTimer.Stop();
            return;
        }
        Pomodoro.Tick(TimeSpan.FromSeconds(1));
        SyncPomodoroTimer();
        PomodoroChanged?.Invoke();
    }

    public string RegisterNoticeSource(string sourceId)
    {
        var token = NoticeHub.RegisterSource(sourceId);
        RegisteredNoticeTokens[sourceId] = token;
        return token;
    }

    public void RevokeNoticeSource(string sourceId)
    {
        NoticeHub.RevokeSource(sourceId);
        RegisteredNoticeTokens.Remove(sourceId);
    }

    private void OnSessionSwitch(object sender, SessionSwitchEventArgs e)
    {
        if (e.Reason == SessionSwitchReason.SessionLock) _sessionLocked = true;
        else if (e.Reason == SessionSwitchReason.SessionUnlock) _sessionLocked = false;
    }

    private static int PickFreePort()
    {
        using var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        return ((IPEndPoint)listener.LocalEndpoint).Port;
    }

    private static void WriteAtomic(string path, byte[] bytes)
    {
        var dir = Path.GetDirectoryName(path);
        if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
        string tmp = path + ".tmp";
        File.WriteAllBytes(tmp, bytes);
        File.Move(tmp, path, overwrite: true);
    }

    private void StartMcpServer()
    {
        try
        {
            if (_disposed) return;
            McpPort = PickFreePort();
            var listener = new HttpListener();
            listener.Prefixes.Add($"http://127.0.0.1:{McpPort}/mcp/");
            listener.Start();
            _mcpListener = listener;
            var json = JsonSerializer.SerializeToUtf8Bytes(new { port = McpPort, url = $"http://127.0.0.1:{McpPort}/mcp/", token = Mcp.TokenHex });
            WriteAtomic(Path.Combine(_dataFolder, "mcp-endpoint.json"), json);
            _ = Task.Run(() => ServeMcpAsync(_cts.Token));
        }
        catch { /* Port/permission fallback without breaking app startup */ }
    }

    private async Task ServeMcpAsync(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested && _mcpListener is { IsListening: true })
        {
            HttpListenerContext ctx;
            try { ctx = await _mcpListener.GetContextAsync().ConfigureAwait(false); }
            catch { break; }

            _ = Task.Run(async () =>
            {
                try
                {
                    using var sr = new StreamReader(ctx.Request.InputStream, Encoding.UTF8);
                    string body = await sr.ReadToEndAsync(ct).ConfigureAwait(false);
                    string token = ctx.Request.Headers["X-BrimDeck-Token"] ?? "";
                    using var doc = JsonDocument.Parse(string.IsNullOrWhiteSpace(body) ? "{}" : body);
                    var root = doc.RootElement;
                    string tool = root.TryGetProperty("tool", out var t) ? t.GetString() ?? "" : "";
                    var args = root.TryGetProperty("arguments", out var a) ? a : doc.RootElement;
                    string? reqId = root.TryGetProperty("request_id", out var r) ? r.GetString() : null;
                    if (string.IsNullOrEmpty(token) && root.TryGetProperty("token", out var tok)) token = tok.GetString() ?? "";

                    var res = Mcp.Dispatch(new McpRequest(tool, args, token, reqId), DateTimeOffset.Now);
                    await WriteJsonAsync(ctx.Response, res.Ok ? 200 : 400, res).ConfigureAwait(false);
                }
                catch (Exception ex)
                {
                    await WriteJsonAsync(ctx.Response, 500, new { ok = false, error = ex.Message }).ConfigureAwait(false);
                }
            }, ct);
        }
    }

    private void StartNoticeServer()
    {
        try
        {
            if (_disposed) return;
            NoticePort = PickFreePort();
            var listener = new HttpListener();
            listener.Prefixes.Add($"http://127.0.0.1:{NoticePort}/notice-v1/");
            listener.Start();
            _noticeListener = listener;
            var json = JsonSerializer.SerializeToUtf8Bytes(new { port = NoticePort, url = $"http://127.0.0.1:{NoticePort}/notice-v1/" });
            WriteAtomic(Path.Combine(_dataFolder, "notice-endpoint.json"), json);
            _ = Task.Run(() => ServeNoticeAsync(_cts.Token));
        }
        catch { }
    }

    private async Task ServeNoticeAsync(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested && _noticeListener is { IsListening: true })
        {
            HttpListenerContext ctx;
            try { ctx = await _noticeListener.GetContextAsync().ConfigureAwait(false); }
            catch { break; }

            _ = Task.Run(async () =>
            {
                try
                {
                    if (ctx.Request.ContentLength64 > NoticeProviderHub.MaxPayloadBytes)
                    {
                        await WriteJsonAsync(ctx.Response, 413, new { ok = false, error = "Payload too large." }).ConfigureAwait(false);
                        return;
                    }
                    using var sr = new StreamReader(ctx.Request.InputStream, Encoding.UTF8);
                    string body = await sr.ReadToEndAsync(ct).ConfigureAwait(false);
                    int byteCount = Encoding.UTF8.GetByteCount(body);
                    string token = ctx.Request.Headers["X-Source-Token"] ?? "";
                    using var doc = JsonDocument.Parse(string.IsNullOrWhiteSpace(body) ? "{}" : body);
                    var root = doc.RootElement;
                    string src = root.TryGetProperty("source_id", out var s) ? s.GetString() ?? "" : "";
                    string kind = root.TryGetProperty("kind", out var k) ? k.GetString() ?? "notify" : "notify";
                    string? title = root.TryGetProperty("title", out var ti) ? ti.GetString() : null;
                    string? text = root.TryGetProperty("body", out var bd) ? bd.GetString() : null;
                    int? ttl = root.TryGetProperty("ttl_seconds", out var tl) && tl.TryGetInt32(out int tv) ? tv : null;

                    var (ok, err) = NoticeHub.Accept(src, token, new NoticeProviderMessage(kind, src, title, text, ttl), byteCount, DateTimeOffset.Now, _sessionLocked);
                    if (ok && kind == "notify")
                    {
                        string eventKey = Guid.NewGuid().ToString("N");
                        bool lightEnabled = _app.Settings.MessageLight;
                        if (lightEnabled)
                            _ = _dispatcher.BeginInvoke(() => MessageLightTriggered?.Invoke(eventKey, src));
                        EventBus.Publish(new LocalBusEvent(src, "notice.arrived", eventKey, DateTimeOffset.Now, body));
                    }
                    await WriteJsonAsync(ctx.Response, ok ? 200 : 403, new { ok, error = err }).ConfigureAwait(false);
                }
                catch (Exception ex)
                {
                    await WriteJsonAsync(ctx.Response, 500, new { ok = false, error = ex.Message }).ConfigureAwait(false);
                }
            }, ct);
        }
    }

    private static async Task WriteJsonAsync(HttpListenerResponse response, int status, object payload)
    {
        try
        {
            var bytes = Encoding.UTF8.GetBytes(JsonSerializer.Serialize(payload));
            response.StatusCode = status;
            response.ContentType = "application/json; charset=utf-8";
            response.ContentLength64 = bytes.Length;
            await response.OutputStream.WriteAsync(bytes).ConfigureAwait(false);
            response.Close();
        }
        catch { }
    }

    public async Task<(bool Ok, string? Error)> FetchMagpieQuotasAsync(CancellationToken ct = default)
    {
        if (!MagpieConfig.IsSafeEndpoint())
            return (false, "Magpie endpoint must be loopback HTTP or HTTPS.");
        try
        {
            var body = await _http.GetStringAsync(MagpieConfig.Endpoint, ct).ConfigureAwait(false);
            LastMagpieJson = body;
            LastMagpieError = null;
            return (true, null);
        }
        catch (Exception ex)
        {
            LastMagpieError = ex.Message;
            return (false, ex.Message);
        }
    }

    public async Task<(bool Ok, string? Error)> SyncCalDavTodosAsync(CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(CalDavUrl))
            return (false, "CalDAV URL is empty.");
        try
        {
            using var req = new HttpRequestMessage(HttpMethod.Get, CalDavUrl.Trim());
            if (!string.IsNullOrEmpty(CalDavUser))
            {
                var creds = Convert.ToBase64String(Encoding.UTF8.GetBytes($"{CalDavUser}:{CalDavPassword}"));
                req.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Basic", creds);
            }
            using var resp = await _http.SendAsync(req, ct).ConfigureAwait(false);
            if (!resp.IsSuccessStatusCode)
            {
                CalDavTodos.ApplySyncResult([], partialFailure: true, $"HTTP {(int)resp.StatusCode}");
                return (false, CalDavTodos.LastWarning);
            }
            string body = await resp.Content.ReadAsStringAsync(ct).ConfigureAwait(false);
            var parsed = CalDavTodoCache.ParseVTodos(body);
            CalDavTodos.ApplySyncResult(parsed, partialFailure: false);
            return (true, null);
        }
        catch (Exception ex)
        {
            CalDavTodos.ApplySyncResult([], partialFailure: true, ex.Message);
            return (false, ex.Message);
        }
    }

    // Debounced async save: keeps existing Save() callers non-blocking on UI and HTTP threads.
    public void Save() => QueueSave();

    public void QueueSave()
    {
        if (_disposed) return;
        _dirty = true;
        if (_dispatcher.CheckAccess())
        {
            _saveTimer.Stop();
            _saveTimer.Start();
        }
        else
        {
            _dispatcher.BeginInvoke(DispatcherPriority.Background, () =>
            {
                if (_disposed || !_dirty) return;
                _saveTimer.Stop();
                _saveTimer.Start();
            });
        }
    }

    private PersistedState CaptureSnapshot()
    {
        lock (_stateLock)
        {
            return new PersistedState(
                Notes.All.ToList(),
                SpecialDays.ToList(),
                Ledger.Entries.ToList(),
                Ledger.MonthlyBudget,
                PayConfig.MonthlySalary,
                MaskLivePay,
                Best2048Score,
                MeritFish.Total,
                SmartApiEndpoint,
                SmartApiModel,
                SmartApiKey,
                CalDavUrl,
                CalDavUser,
                CalDavPassword);
        }
    }

    private void FlushSaveAsync()
    {
        _saveTimer.Stop();
        if (!_dirty) return;
        _dirty = false;
        var model = CaptureSnapshot();
        lock (_writeLock)
        {
            _writeChain = _writeChain.ContinueWith(_ => WriteModel(model), CancellationToken.None, TaskContinuationOptions.None, TaskScheduler.Default);
        }
    }

    private void WriteModel(PersistedState model)
    {
        try
        {
            var raw = JsonSerializer.SerializeToUtf8Bytes(model);
            var protectedBytes = ProtectedData.Protect(raw, null, DataProtectionScope.CurrentUser);
            WriteAtomic(_statePath, protectedBytes);
        }
        catch { }
    }

    public void Flush()
    {
        _saveTimer.Stop();
        if (_dirty)
        {
            _dirty = false;
            WriteModel(CaptureSnapshot());
        }
        Task pending;
        lock (_writeLock) pending = _writeChain;
        try { pending.Wait(TimeSpan.FromSeconds(3)); } catch { }
    }

    private void Load()
    {
        try
        {
            if (!File.Exists(_statePath)) return;
            var protectedBytes = File.ReadAllBytes(_statePath);
            var raw = ProtectedData.Unprotect(protectedBytes, null, DataProtectionScope.CurrentUser);
            var model = JsonSerializer.Deserialize<PersistedState>(raw);
            if (model is null) return;
            lock (_stateLock)
            {
                foreach (var n in model.Notes.AsEnumerable().Reverse())
                    Notes.Add(n.Content, n.Source, n.Pinned, n.CreatedAt);
                SpecialDays.AddRange(model.SpecialDays);
                foreach (var e in model.LedgerEntries)
                    Ledger.Add(e.Date, e.Kind, e.Amount, e.Category, e.Account, e.Note);
                Ledger.MonthlyBudget = model.MonthlyBudget;
                if (model.MonthlySalary > 0) PayConfig = PayConfig with { MonthlySalary = model.MonthlySalary };
                MaskLivePay = model.MaskLivePay;
                Best2048Score = model.Best2048Score;
                SmartApiEndpoint = model.SmartApiEndpoint ?? "";
                SmartApiModel = string.IsNullOrWhiteSpace(model.SmartApiModel) ? "gpt-4o-mini" : model.SmartApiModel;
                SmartApiKey = model.SmartApiKey ?? "";
                CalDavUrl = model.CalDavUrl ?? "";
                CalDavUser = model.CalDavUser ?? "";
                CalDavPassword = model.CalDavPassword ?? "";
            }
        }
        catch { }
        finally { _loaded = true; }
    }

    public void Dispose()
    {
        if (_disposed) return;
        _disposed = true;
        _pomodoroTimer.Stop();
        _saveTimer.Stop();
        if (_started) SystemEvents.SessionSwitch -= OnSessionSwitch;
        if (_loaded || _dirty) Flush();
        _cts.Cancel();
        try { _mcpListener?.Stop(); _mcpListener?.Close(); } catch { }
        try { _noticeListener?.Stop(); _noticeListener?.Close(); } catch { }
        _http.Dispose();
        JsHost.Dispose();
        _cts.Dispose();
    }

    private sealed class SimpleBusAdapter(string id, Action<LocalBusEvent> handler) : ILocalBusAdapter
    {
        public string SourceId => id;
        public void OnEvent(LocalBusEvent evt) => handler(evt);
    }

    private sealed record PersistedState(
        List<StickyNoteItem> Notes,
        List<SpecialDayItem> SpecialDays,
        List<LedgerEntry> LedgerEntries,
        decimal MonthlyBudget,
        decimal MonthlySalary,
        bool MaskLivePay,
        int Best2048Score,
        long MeritTotal,
        string? SmartApiEndpoint,
        string? SmartApiModel,
        string? SmartApiKey,
        string? CalDavUrl,
        string? CalDavUser,
        string? CalDavPassword);
}
