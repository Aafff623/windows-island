namespace BrimDeck.Core;

// H7: OLED pixel shift (default off). Moves along the non-docked axis only:
// 0 -> 1 -> 2 -> 3 -> 2 -> 1 -> 0 -> -1 -> -2 -> -3 -> -2 -> -1 -> 0, one pixel every 45s.
// Disabled when docked on the taskbar or during expansion/drag/edit.
public static class OledPixelShift
{
    public const int MaxShiftPx = 3;
    public static readonly TimeSpan StepInterval = TimeSpan.FromSeconds(45);
    public const int CycleSteps = MaxShiftPx * 4;

    public static int OffsetAt(TimeSpan elapsed)
    {
        if (elapsed < TimeSpan.Zero) elapsed = TimeSpan.Zero;
        long step = (long)(elapsed.TotalMilliseconds / StepInterval.TotalMilliseconds);
        long phase = ((step % CycleSteps) + CycleSteps) % CycleSteps;
        if (phase <= MaxShiftPx) return (int)phase;
        if (phase <= MaxShiftPx * 3) return (int)(MaxShiftPx * 2 - phase);
        return (int)(phase - CycleSteps);
    }

    public static (int Dx, int Dy) Shift(
        bool enabled,
        bool sideDocked,
        bool taskbarDocked,
        bool expanded,
        bool dragging,
        bool editing,
        TimeSpan elapsed)
    {
        if (!enabled || taskbarDocked || expanded || dragging || editing) return (0, 0);
        int px = OffsetAt(elapsed);
        return sideDocked ? (0, px) : (px, 0);
    }

    public static (int Dx, int Dy) StepToward((int Dx, int Dy) current, (int Dx, int Dy) target) =>
        (current.Dx + Math.Clamp(target.Dx - current.Dx, -1, 1),
         current.Dy + Math.Clamp(target.Dy - current.Dy, -1, 1));
}
