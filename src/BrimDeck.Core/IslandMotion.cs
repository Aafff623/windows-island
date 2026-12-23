namespace BrimDeck.Core;

// M2: Damped spring motion, hover pre-swell, leave grace, and 3-tier expand speed.
// Preserves existing OpeningAnimation, ClickThroughHold, IdleFallbackStateMachine, and CollapsedHover.
public enum ExpandSpeedPreset
{
    Fast,
    Standard,
    Gentle,
}

public struct DampedSpring
{
    public float Position;
    public float Velocity;
    public float Target;
    private float _stiffness;
    private float _damping;

    public DampedSpring(float value, float stiffness, float zeta)
    {
        Position = value;
        Target = value;
        Velocity = 0f;
        _stiffness = 0f;
        _damping = 0f;
        Tune(stiffness, zeta);
    }

    public void Tune(float stiffness, float zeta)
    {
        _stiffness = stiffness;
        _damping = 2f * zeta * MathF.Sqrt(Math.Max(0.0001f, stiffness));
    }

    public void Snap(float value)
    {
        Position = value;
        Target = value;
        Velocity = 0f;
    }

    public void Kick(float velocity) => Velocity += velocity;

    public void Step(float dtSeconds)
    {
        float dt = Math.Clamp(dtSeconds, 0f, 0.1f);
        int substeps = Math.Max(1, (int)MathF.Ceiling(dt * 480f));
        float h = dt / substeps;
        for (int i = 0; i < substeps; i++)
        {
            float accel = -_stiffness * (Position - Target) - _damping * Velocity;
            Velocity += accel * h;
            Position += Velocity * h;
        }
    }

    public readonly bool IsSettled(float scale = 1f) =>
        MathF.Abs(Position - Target) < 0.002f * scale &&
        MathF.Abs(Velocity) < 0.02f * scale;
}

public static class IslandMotionSpec
{
    // Hover pre-swell (waiting period before expansion so OpenDelay feels alive)
    public const float SwellWidthFactor = 1.075f;
    public const float SwellHeightFactor = 1.13f;
    public const float SwellStiffness = 420f;
    public const float SwellZeta = 0.80f;

    // Asymmetric open (underdamped) vs close (critically damped, ~0.18s)
    public const float OpenWidthStiffness = 330f;
    public const float OpenWidthZeta = 0.70f;
    public const float OpenHeightStiffness = 290f;
    public const float OpenHeightZeta = 0.74f;
    public const float CloseStiffness = 620f;
    public const float CloseZeta = 1.00f;

    // Leave grace period before collapsing
    public static readonly TimeSpan LeaveGrace = TimeSpan.FromMilliseconds(120);

    // Drag-in immediate velocity kick (skips hover delay)
    public const float DragKickWidth = 600f;
    public const float DragKickHeight = 260f;

    public static int DelayMsFor(ExpandSpeedPreset preset, int customDefaultMs = 1500) => preset switch
    {
        ExpandSpeedPreset.Fast => 0,
        ExpandSpeedPreset.Standard => customDefaultMs,
        ExpandSpeedPreset.Gentle => Math.Max(customDefaultMs, 1800),
        _ => customDefaultMs,
    };

    public static float RateMultiplier(ExpandSpeedPreset preset) => preset switch
    {
        ExpandSpeedPreset.Fast => 1.35f,
        ExpandSpeedPreset.Gentle => 0.78f,
        _ => 1.0f,
    };
}
