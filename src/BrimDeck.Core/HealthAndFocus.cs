namespace BrimDeck.Core;

// H1 + H2: Health dual-mode (Water intake with undo + Sedentary reminder paused during focus)
// and Pomodoro focus timer (collapsed tomato water-level / break teacup progress).
public enum FocusPhase
{
    Idle,
    Focus,
    Break,
}

public sealed record WaterEntry(DateTimeOffset At, int Milliliters);

public sealed class WaterTracker
{
    private readonly List<WaterEntry> _entries = [];

    public int DailyGoalMl { get; set; } = 2000;
    public int CupSizeMl { get; set; } = 250;
    public int IntervalMinutes { get; set; } = 60;
    public TimeOnly WindowStart { get; set; } = new(9, 0);
    public TimeOnly WindowEnd { get; set; } = new(21, 0);
    public IReadOnlyList<WaterEntry> Entries => _entries;

    public int TotalMlForDay(DateOnly day) =>
        _entries.Where(e => DateOnly.FromDateTime(e.At.LocalDateTime) == day).Sum(e => e.Milliliters);

    public double ProgressForDay(DateOnly day) =>
        DailyGoalMl <= 0 ? 0 : Math.Clamp((double)TotalMlForDay(day) / DailyGoalMl, 0, 1);

    public WaterEntry Drink(DateTimeOffset now, int? milliliters = null)
    {
        int ml = Math.Clamp(milliliters ?? CupSizeMl, 10, 2000);
        var entry = new WaterEntry(now, ml);
        _entries.Add(entry);
        return entry;
    }

    public WaterEntry? UndoLast()
    {
        if (_entries.Count == 0) return null;
        var last = _entries[^1];
        _entries.RemoveAt(_entries.Count - 1);
        return last;
    }

    public bool IsDue(DateTimeOffset now)
    {
        var t = TimeOnly.FromDateTime(now.LocalDateTime);
        if (t < WindowStart || t > WindowEnd) return false;
        if (IntervalMinutes <= 0) return false;
        var today = DateOnly.FromDateTime(now.LocalDateTime);
        if (TotalMlForDay(today) >= DailyGoalMl) return false;
        var last = _entries.Where(e => DateOnly.FromDateTime(e.At.LocalDateTime) == today).Select(e => (DateTimeOffset?)e.At).Max();
        return last is null || (now - last.Value).TotalMinutes >= IntervalMinutes;
    }
}

public sealed class SedentaryReminder
{
    private TimeSpan _accumulated;
    private bool _pendingAfterFocus;

    public int ThresholdMinutes { get; set; } = 50;
    public TimeSpan Accumulated => _accumulated;
    public bool PendingAfterFocus => _pendingAfterFocus;
    public double Progress => ThresholdMinutes <= 0 ? 0 : Math.Clamp(_accumulated.TotalMinutes / ThresholdMinutes, 0, 1);

    public bool Tick(TimeSpan elapsed, bool userActive, bool inFocusSession)
    {
        if (!userActive)
        {
            _accumulated = TimeSpan.Zero;
            _pendingAfterFocus = false;
            return false;
        }
        _accumulated += elapsed;
        bool reached = ThresholdMinutes > 0 && _accumulated.TotalMinutes >= ThresholdMinutes;
        if (!reached) return false;
        if (inFocusSession)
        {
            _pendingAfterFocus = true;
            return false;
        }
        _pendingAfterFocus = false;
        return true;
    }

    public bool OnFocusEnded()
    {
        if (!_pendingAfterFocus) return false;
        _pendingAfterFocus = false;
        return true;
    }

    public void Acknowledge()
    {
        _accumulated = TimeSpan.Zero;
        _pendingAfterFocus = false;
    }
}

public sealed class PomodoroTimer
{
    public int FocusMinutes { get; set; } = 25;
    public int BreakMinutes { get; set; } = 5;
    public FocusPhase Phase { get; private set; } = FocusPhase.Idle;
    public TimeSpan Remaining { get; private set; }
    public bool Paused { get; private set; }
    public int CompletedSessions { get; private set; }

    public event Action<FocusPhase>? PhaseFinished;

    public double WaterLevel
    {
        get
        {
            double total = Phase switch
            {
                FocusPhase.Focus => Math.Max(1, FocusMinutes) * 60.0,
                FocusPhase.Break => Math.Max(1, BreakMinutes) * 60.0,
                _ => 1,
            };
            return Phase == FocusPhase.Idle ? 0 : Math.Clamp(1.0 - Remaining.TotalSeconds / total, 0, 1);
        }
    }

    public void StartFocus()
    {
        FocusMinutes = Math.Clamp(FocusMinutes, 1, 180);
        Phase = FocusPhase.Focus;
        Remaining = TimeSpan.FromMinutes(FocusMinutes);
        Paused = false;
    }

    public void StartBreak()
    {
        BreakMinutes = Math.Clamp(BreakMinutes, 1, 60);
        Phase = FocusPhase.Break;
        Remaining = TimeSpan.FromMinutes(BreakMinutes);
        Paused = false;
    }

    public void TogglePause()
    {
        if (Phase == FocusPhase.Idle) return;
        Paused = !Paused;
    }

    public void Reset()
    {
        Phase = FocusPhase.Idle;
        Remaining = TimeSpan.Zero;
        Paused = false;
    }

    public bool Tick(TimeSpan elapsed)
    {
        if (Phase == FocusPhase.Idle || Paused || elapsed <= TimeSpan.Zero) return false;
        Remaining -= elapsed;
        if (Remaining > TimeSpan.Zero) return false;
        var finished = Phase;
        if (finished == FocusPhase.Focus)
        {
            CompletedSessions++;
            StartBreak();
        }
        else
        {
            Reset();
        }
        PhaseFinished?.Invoke(finished);
        return true;
    }
}
