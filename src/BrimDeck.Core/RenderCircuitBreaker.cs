namespace BrimDeck.Core;

// G15: Bounded exponential backoff and circuit breaker for the render/UI recovery loop.
// Trips after 6 consecutive failures (100ms -> 250ms -> 500ms -> 1s -> 2s -> 4s) and clears
// after remaining healthy across a 30s stability window or upon manual reset.
// Clean-room C# implementation inspired by DotIsle render_recovery.h (MIT License).
public sealed record RenderFailureDecision(
    bool Tripped,
    bool NewlyTripped,
    TimeSpan RetryDelay,
    int Failures);

public sealed class RenderCircuitBreaker
{
    public const int DefaultThreshold = 6;
    public static readonly TimeSpan DefaultStabilityWindow = TimeSpan.FromSeconds(30);
    public static readonly TimeSpan[] BackoffSchedule =
    [
        TimeSpan.FromMilliseconds(100),
        TimeSpan.FromMilliseconds(250),
        TimeSpan.FromMilliseconds(500),
        TimeSpan.FromMilliseconds(1000),
        TimeSpan.FromMilliseconds(2000),
        TimeSpan.FromMilliseconds(4000),
    ];

    private readonly int _threshold;
    private readonly TimeSpan _stabilityWindow;
    private int _failures;
    private bool _tripped;
    private DateTimeOffset? _healthySince;
    private string _lastError = "";

    public RenderCircuitBreaker(int threshold = DefaultThreshold, TimeSpan? stabilityWindow = null)
    {
        _threshold = Math.Max(1, threshold);
        _stabilityWindow = stabilityWindow ?? DefaultStabilityWindow;
    }

    public bool IsTripped => _tripped;
    public int Failures => _failures;
    public string LastError => _lastError;

    public RenderFailureDecision RecordFailure(DateTimeOffset now, string detail)
    {
        _healthySince = null;
        bool wasTripped = _tripped;
        _failures++;
        _lastError = detail ?? "";

        if (_failures >= _threshold)
        {
            _tripped = true;
            return new(true, !wasTripped, TimeSpan.Zero, _failures);
        }

        int idx = Math.Clamp(_failures - 1, 0, BackoffSchedule.Length - 1);
        return new(false, false, BackoffSchedule[idx], _failures);
    }

    // Returns true when failures are cleared after staying healthy for the full stability window.
    public bool RecordSuccess(DateTimeOffset now)
    {
        if (_tripped || _failures == 0) return false;
        if (_healthySince is null)
        {
            _healthySince = now;
            return false;
        }
        if (now - _healthySince.Value >= _stabilityWindow)
        {
            _failures = 0;
            _healthySince = null;
            _lastError = "";
            return true;
        }
        return false;
    }

    public bool Reset()
    {
        bool hadFault = _tripped || _failures > 0;
        _failures = 0;
        _tripped = false;
        _healthySince = null;
        _lastError = "";
        return hadFault;
    }
}
