using System.IO;
using System.Runtime.InteropServices;
using System.Windows.Threading;
using BrimDeck.Core;
using BrimDeck.Core.Notices;

namespace BrimDeck;

// Lightweight local-only screen time tracker (30s poll via Win32 GetLastInputInfo, persisted beside settings.json).
internal sealed class ScreenTimeTracker : IDisposable
{
    [StructLayout(LayoutKind.Sequential)]
    private struct LASTINPUTINFO
    {
        public uint cbSize;
        public uint dwTime;
    }

    [DllImport("user32.dll")]
    private static extern bool GetLastInputInfo(ref LASTINPUTINFO plii);

    private const int SampleSeconds = 30;
    private readonly App _app;
    private readonly DispatcherTimer _timer;
    private readonly object _gate = new();
    private ScreenTimeLedger _ledger;
    private DateTimeOffset _lastTick;
    private int _ticksSinceSave;
    private bool _disposed;

    public event Action? Changed;

    private static string FilePath => Path.Combine(DataHome.Root, "screen-time.json");

    public ScreenTimeTracker(App app)
    {
        _app = app;
        _ledger = Load();
        _lastTick = DateTimeOffset.Now;
        _timer = new DispatcherTimer(DispatcherPriority.Background, app.Dispatcher)
        {
            Interval = TimeSpan.FromSeconds(SampleSeconds)
        };
        _timer.Tick += (_, _) => Sample();
    }

    public void Start()
    {
        if (_disposed) return;
        _lastTick = DateTimeOffset.Now;
        _timer.Start();
    }

    public (long TodayMs, long YesterdayMs, long[] WeekMs, long ContinuousMs) Snapshot()
    {
        var now = DateTimeOffset.Now;
        lock (_gate)
            return (_ledger.TodayMs(now), _ledger.YesterdayMs(now), _ledger.LastSevenDays(now), _ledger.ContinuousActiveMs);
    }

    private void Sample()
    {
        if (_disposed || _app.Exiting) return;
        var now = DateTimeOffset.Now;
        long elapsedMs = Math.Max(0, (long)(now - _lastTick).TotalMilliseconds);
        _lastTick = now;

        var settings = _app.Settings;
        if (!settings.ScreenTimeEnabled) return;

        bool active = IdleSeconds() < ScreenTimeLedger.IdleThresholdSeconds;
        bool shouldAlert;
        lock (_gate)
        {
            shouldAlert = _ledger.RecordTick(now, elapsedMs, active, settings.BreakReminderEnabled, settings.BreakReminderMinutes);
        }

        _ticksSinceSave++;
        if (_ticksSinceSave >= 4)
        {
            _ticksSinceSave = 0;
            SaveAsync();
        }
        Changed?.Invoke();

        if (shouldAlert && settings.NoticesEnabled)
        {
            int mins = Math.Clamp(settings.BreakReminderMinutes, ScreenTimeLedger.MinBreakMinutes, ScreenTimeLedger.MaxBreakMinutes);
            _app.Notices.Post(new NoticeInput
            {
                Origin = NoticeOrigin.Internal,
                AppKey = NoticeKeys.Internal("screentime"),
                AppName = Loc.T("用机时长", "Screen time"),
                IconRef = "glyph:clock",
                InstanceKey = "screentime:break:" + ScreenTimeLedger.DayKey(now),
                Title = Loc.T($"已连续用机 {mins} 分钟", $"Active for {mins} min"),
                Body = Loc.T("建议起身活动、远眺放松片刻。", "Consider taking a short stretch and resting your eyes."),
                Category = NoticeCategory.Info,
                Level = NoticeLevel.Plain,
                CreatedAt = now,
                Unlisted = true,
            });
        }
    }

    public static double IdleSeconds()
    {
        try
        {
            var info = new LASTINPUTINFO { cbSize = (uint)Marshal.SizeOf<LASTINPUTINFO>() };
            if (!GetLastInputInfo(ref info)) return 0;
            uint elapsed = unchecked((uint)Environment.TickCount - info.dwTime);
            return elapsed / 1000.0;
        }
        catch { return 0; }
    }

    private static ScreenTimeLedger Load()
    {
        try
        {
            if (File.Exists(FilePath))
                return ScreenTimeLedger.LoadJson(File.ReadAllText(FilePath));
        }
        catch { }
        return new ScreenTimeLedger();
    }

    private void SaveAsync()
    {
        string json;
        lock (_gate) json = _ledger.ToJson();
        string path = FilePath;
        Task.Run(() =>
        {
            try
            {
                Directory.CreateDirectory(DataHome.Root);
                string tmp = path + ".tmp";
                File.WriteAllText(tmp, json, new System.Text.UTF8Encoding(false));
                File.Move(tmp, path, true);
            }
            catch { }
        });
    }

    public void SaveNow()
    {
        try
        {
            string json;
            lock (_gate) json = _ledger.ToJson();
            Directory.CreateDirectory(DataHome.Root);
            string tmp = FilePath + ".tmp";
            File.WriteAllText(tmp, json, new System.Text.UTF8Encoding(false));
            File.Move(tmp, FilePath, true);
        }
        catch { }
    }

    public void Dispose()
    {
        if (_disposed) return;
        _disposed = true;
        _timer.Stop();
        SaveNow();
    }
}
