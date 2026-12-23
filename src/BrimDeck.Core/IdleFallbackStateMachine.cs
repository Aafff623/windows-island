namespace BrimDeck.Core;

// G07: 4-phase media -> idle state machine with 3-tier waterfall fallback chain and temporary wheel override.
// Clean-room C# implementation inspired by DotIsle's idle_fallback.h (MIT License, Copyright (c) 2026 Heiamer).
public enum IdleFallbackPhase
{
    Playing,
    PausedGrace,
    Debounce,
    Idle,
}

public enum IdleFallbackMode
{
    FallbackChain = 0,
    AutoHide = 1,
    WakeIconOnly = 2,
}

public enum IdleFallbackSource
{
    None,
    AiQuota,
    WirelessBattery,
    SystemMetrics,
}

public sealed record IdleFallbackConfig(
    IdleFallbackMode Mode = IdleFallbackMode.FallbackChain,
    int PauseGraceSeconds = 15,
    int SessionDebounceMs = 1800,
    int AiFailureTolerance = 2,
    int BatteryDisconnectGraceMs = 2000,
    bool AllowWheelSwitch = true);

public sealed record IdleBatteryItem(string Name, int Percent);

public sealed class IdleFallbackInputs
{
    public long NowMs { get; init; }
    public bool HasMediaSession { get; init; }
    public bool MediaPlaying { get; init; }

    public bool AiConfigured { get; init; }
    public bool AiAvailable { get; init; }
    public int AiConsecutiveFailures { get; init; }
    public string AiName { get; init; } = "";
    public int AiRemainingPercent { get; init; } = -1;
    public string AiResetLabel { get; init; } = "";

    public IReadOnlyList<IdleBatteryItem> WirelessBatteries { get; init; } = [];

    public int CpuPercent { get; init; } = -1;
    public int MemPercent { get; init; } = -1;
    public int GpuPercent { get; init; } = -1;
}

public sealed record IdleFallbackDecision(
    IdleFallbackPhase Phase,
    IdleFallbackSource ActiveSource,
    bool StopMediaAnimation,
    bool HideCapsule,
    bool WakeIconOnly,
    string Title,
    string Subtitle,
    int Percent,
    bool LowAlert,
    bool AiReady,
    bool BatteryReady,
    bool SystemReady,
    bool WheelOverridden,
    int AvailableCount);

public sealed class IdleFallbackStateMachine
{
    private IdleFallbackPhase _phase = IdleFallbackPhase.Idle;
    private bool _hadMedia;
    private long _pausedSinceMs;
    private long _lostSessionSinceMs;

    private bool _hadBattery;
    private long _batteryLostSinceMs;
    private IdleBatteryItem? _lastBattery;

    private IdleFallbackSource _wheelOverride = IdleFallbackSource.None;
    private readonly List<IdleFallbackSource> _lastAvailable = [];

    public IdleFallbackDecision Evaluate(IdleFallbackConfig cfg, IdleFallbackInputs input)
    {
        long now = input.NowMs;
        int pauseGraceMs = Math.Clamp(cfg.PauseGraceSeconds, 0, 120) * 1000;
        int debounceMs = Math.Clamp(cfg.SessionDebounceMs, 0, 5000);
        int aiTolerance = Math.Max(1, cfg.AiFailureTolerance);
        int batteryGraceMs = Math.Clamp(cfg.BatteryDisconnectGraceMs, 0, 10000);

        // 1. Media -> Idle 4-phase transition
        if (input.HasMediaSession && input.MediaPlaying)
        {
            if (_phase != IdleFallbackPhase.Playing) ResetWheelOverride();
            _phase = IdleFallbackPhase.Playing;
            _hadMedia = true;
            _pausedSinceMs = 0;
            _lostSessionSinceMs = 0;
        }
        else if (input.HasMediaSession && !input.MediaPlaying)
        {
            _lostSessionSinceMs = 0;
            if (_phase == IdleFallbackPhase.Playing || (_phase == IdleFallbackPhase.Debounce && _hadMedia))
            {
                _phase = pauseGraceMs > 0 ? IdleFallbackPhase.PausedGrace : IdleFallbackPhase.Idle;
                _pausedSinceMs = now;
            }
            else if (_phase == IdleFallbackPhase.PausedGrace)
            {
                if (now - _pausedSinceMs >= pauseGraceMs)
                    _phase = IdleFallbackPhase.Idle;
            }
            _hadMedia = true;
        }
        else
        {
            // No media session present
            if (_hadMedia && _phase is IdleFallbackPhase.Playing or IdleFallbackPhase.PausedGrace)
            {
                _phase = debounceMs > 0 ? IdleFallbackPhase.Debounce : IdleFallbackPhase.Idle;
                _lostSessionSinceMs = now;
            }
            else if (_phase == IdleFallbackPhase.Debounce)
            {
                if (now - _lostSessionSinceMs >= debounceMs)
                {
                    _phase = IdleFallbackPhase.Idle;
                    _hadMedia = false;
                }
            }
            else
            {
                _phase = IdleFallbackPhase.Idle;
                _hadMedia = false;
            }
        }

        // 2. Evaluate 3-tier waterfall source readiness
        bool aiReady = input.AiConfigured && input.AiAvailable && input.AiConsecutiveFailures < aiTolerance;

        var validBattery = input.WirelessBatteries
            .Where(b => b.Percent is >= 0 and <= 100 && !string.IsNullOrWhiteSpace(b.Name))
            .OrderBy(b => b.Percent)
            .FirstOrDefault();

        bool batteryReady = false;
        IdleBatteryItem? batteryShown = null;
        if (validBattery is not null)
        {
            _hadBattery = true;
            _lastBattery = validBattery;
            _batteryLostSinceMs = 0;
            batteryReady = true;
            batteryShown = validBattery;
        }
        else if (_hadBattery && _lastBattery is not null)
        {
            if (_batteryLostSinceMs == 0) _batteryLostSinceMs = now;
            if (now - _batteryLostSinceMs < batteryGraceMs)
            {
                batteryReady = true;
                batteryShown = _lastBattery;
            }
            else
            {
                _hadBattery = false;
                _lastBattery = null;
                _batteryLostSinceMs = 0;
            }
        }

        bool systemReady = input.CpuPercent >= 0 || input.MemPercent >= 0 || input.GpuPercent >= 0;

        _lastAvailable.Clear();
        if (aiReady) _lastAvailable.Add(IdleFallbackSource.AiQuota);
        if (batteryReady) _lastAvailable.Add(IdleFallbackSource.WirelessBattery);
        if (systemReady) _lastAvailable.Add(IdleFallbackSource.SystemMetrics);

        bool stopMediaAnim = _phase != IdleFallbackPhase.Playing;
        if (_phase != IdleFallbackPhase.Idle)
        {
            return new IdleFallbackDecision(
                Phase: _phase,
                ActiveSource: IdleFallbackSource.None,
                StopMediaAnimation: stopMediaAnim,
                HideCapsule: false,
                WakeIconOnly: false,
                Title: "",
                Subtitle: "",
                Percent: -1,
                LowAlert: false,
                AiReady: aiReady,
                BatteryReady: batteryReady,
                SystemReady: systemReady,
                WheelOverridden: false,
                AvailableCount: _lastAvailable.Count);
        }

        if (cfg.Mode == IdleFallbackMode.AutoHide)
            return new IdleFallbackDecision(_phase, IdleFallbackSource.None, true, true, false, "", "", -1, false, aiReady, batteryReady, systemReady, false, _lastAvailable.Count);

        if (cfg.Mode == IdleFallbackMode.WakeIconOnly)
            return new IdleFallbackDecision(_phase, IdleFallbackSource.None, true, false, true, "", "", -1, false, aiReady, batteryReady, systemReady, false, _lastAvailable.Count);

        // FallbackChain: pick wheel override if still available, else first ready tier
        bool wheelOverridden = false;
        IdleFallbackSource chosen = _lastAvailable.Count > 0 ? _lastAvailable[0] : IdleFallbackSource.None;
        if (cfg.AllowWheelSwitch && _wheelOverride != IdleFallbackSource.None && _lastAvailable.Contains(_wheelOverride))
        {
            chosen = _wheelOverride;
            wheelOverridden = chosen != (_lastAvailable.Count > 0 ? _lastAvailable[0] : IdleFallbackSource.None);
        }
        else if (_wheelOverride != IdleFallbackSource.None && !_lastAvailable.Contains(_wheelOverride))
        {
            _wheelOverride = IdleFallbackSource.None;
        }

        return chosen switch
        {
            IdleFallbackSource.AiQuota => new IdleFallbackDecision(
                _phase, chosen, true, false, false,
                input.AiRemainingPercent >= 0 ? $"{input.AiName} · {input.AiRemainingPercent}%" : input.AiName,
                input.AiResetLabel,
                input.AiRemainingPercent,
                input.AiRemainingPercent is >= 0 and < 15,
                aiReady, batteryReady, systemReady, wheelOverridden, _lastAvailable.Count),
            IdleFallbackSource.WirelessBattery when batteryShown is not null => new IdleFallbackDecision(
                _phase, chosen, true, false, false,
                $"{batteryShown.Name} · {batteryShown.Percent}%",
                "",
                batteryShown.Percent,
                batteryShown.Percent < 20,
                aiReady, batteryReady, systemReady, wheelOverridden, _lastAvailable.Count),
            IdleFallbackSource.SystemMetrics => new IdleFallbackDecision(
                _phase, chosen, true, false, false,
                $"CPU {Math.Max(0, input.CpuPercent)}% · RAM {Math.Max(0, input.MemPercent)}%",
                input.GpuPercent >= 0 ? $"GPU {input.GpuPercent}%" : "",
                input.CpuPercent,
                false,
                aiReady, batteryReady, systemReady, wheelOverridden, _lastAvailable.Count),
            _ => new IdleFallbackDecision(_phase, IdleFallbackSource.None, true, false, false, "", "", -1, false, aiReady, batteryReady, systemReady, false, 0),
        };
    }

    public void WheelStep(int delta)
    {
        if (delta == 0 || _lastAvailable.Count <= 1) return;
        IdleFallbackSource current = _wheelOverride != IdleFallbackSource.None && _lastAvailable.Contains(_wheelOverride)
            ? _wheelOverride
            : _lastAvailable[0];
        int index = _lastAvailable.IndexOf(current);
        int step = delta > 0 ? 1 : -1;
        int next = (index + step + _lastAvailable.Count) % _lastAvailable.Count;
        _wheelOverride = _lastAvailable[next];
    }

    public void ResetWheelOverride() => _wheelOverride = IdleFallbackSource.None;

    public void Reset()
    {
        _phase = IdleFallbackPhase.Idle;
        _hadMedia = false;
        _pausedSinceMs = 0;
        _lostSessionSinceMs = 0;
        _hadBattery = false;
        _batteryLostSinceMs = 0;
        _lastBattery = null;
        _wheelOverride = IdleFallbackSource.None;
        _lastAvailable.Clear();
    }
}
