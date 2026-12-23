namespace BrimDeck.Core;

// M8h: Fun plugin widgets — Shiba idle/walk state, 2048 game engine with high score, Merit Fish counter with combo.
public sealed class ShibaPetState
{
    public int FrameIndex { get; private set; }
    public bool IsWalking { get; private set; }

    public void SetWalking(bool walking)
    {
        IsWalking = walking;
        if (!walking) FrameIndex = 0; // Freeze on idle frame to avoid unnecessary redraws
    }

    public void Step()
    {
        if (!IsWalking) return;
        FrameIndex = (FrameIndex + 1) % 4;
    }
}

public sealed class MeritFishCounter
{
    public long Total { get; private set; }
    public int Combo { get; private set; }
    public int StepPerTap { get; set; } = 1;
    public TimeSpan ComboWindow { get; set; } = TimeSpan.FromSeconds(2);
    private DateTimeOffset? _lastTap;

    public long Tap(DateTimeOffset now)
    {
        bool keepCombo = _lastTap is { } prev && (now - prev) <= ComboWindow;
        Combo = keepCombo ? Combo + 1 : 1;
        _lastTap = now;
        Total += Math.Max(1, StepPerTap);
        return Total;
    }
}

public enum MoveDir { Left, Right, Up, Down }

public sealed class Game2048Engine
{
    public int[,] Board { get; } = new int[4, 4];
    public int Score { get; private set; }
    public int HighScore { get; private set; }

    public void Reset(Random? rng = null)
    {
        Array.Clear(Board);
        Score = 0;
        var r = rng ?? Random.Shared;
        Spawn(r);
        Spawn(r);
    }

    public bool Move(MoveDir dir, Random? rng = null)
    {
        bool changed = false;
        for (int i = 0; i < 4; i++)
        {
            int[] line = ReadLine(i, dir);
            int[] merged = MergeLine(line, out int gained);
            if (!line.SequenceEqual(merged))
            {
                WriteLine(i, dir, merged);
                Score += gained;
                HighScore = Math.Max(HighScore, Score);
                changed = true;
            }
        }
        if (changed) Spawn(rng ?? Random.Shared);
        return changed;
    }

    private int[] ReadLine(int i, MoveDir dir) => dir switch
    {
        MoveDir.Left => [Board[i, 0], Board[i, 1], Board[i, 2], Board[i, 3]],
        MoveDir.Right => [Board[i, 3], Board[i, 2], Board[i, 1], Board[i, 0]],
        MoveDir.Up => [Board[0, i], Board[1, i], Board[2, i], Board[3, i]],
        _ => [Board[3, i], Board[2, i], Board[1, i], Board[0, i]],
    };

    private void WriteLine(int i, MoveDir dir, int[] v)
    {
        for (int j = 0; j < 4; j++)
        {
            switch (dir)
            {
                case MoveDir.Left: Board[i, j] = v[j]; break;
                case MoveDir.Right: Board[i, 3 - j] = v[j]; break;
                case MoveDir.Up: Board[j, i] = v[j]; break;
                default: Board[3 - j, i] = v[j]; break;
            }
        }
    }

    private static int[] MergeLine(int[] line, out int gained)
    {
        gained = 0;
        var nz = line.Where(x => x != 0).ToList();
        var res = new int[4];
        int w = 0;
        for (int i = 0; i < nz.Count; i++)
        {
            if (i + 1 < nz.Count && nz[i] == nz[i + 1])
            {
                res[w++] = nz[i] * 2;
                gained += nz[i] * 2;
                i++;
            }
            else res[w++] = nz[i];
        }
        return res;
    }

    private void Spawn(Random rng)
    {
        var empty = new List<(int R, int C)>();
        for (int r = 0; r < 4; r++)
        for (int c = 0; c < 4; c++)
            if (Board[r, c] == 0) empty.Add((r, c));
        if (empty.Count == 0) return;
        var (rr, cc) = empty[rng.Next(empty.Count)];
        Board[rr, cc] = rng.Next(10) == 0 ? 4 : 2;
    }
}
