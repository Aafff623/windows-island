namespace BrimDeck.Core;

// M8c: Sticky notes ("便签本"), My Days ("我的日子"), and optional input-status lamp.
public enum NoteSourceKind
{
    Manual,    // Warm yellow #FFE58A
    Focus,     // Soft red #FF8A7A (auto-created on focus.finished)
    Pasted,    // Sky blue #8FD3F5
}

public sealed record StickyNoteItem(
    string Id,
    string Content,
    NoteSourceKind Source,
    bool Pinned,
    bool Completed,
    DateTimeOffset CreatedAt,
    DateTimeOffset? CompletedAt)
{
    public string ColorHex => Source switch
    {
        NoteSourceKind.Focus => "#FF8A7A",
        NoteSourceKind.Pasted => "#8FD3F5",
        _ => "#FFE58A",
    };
}

public sealed class StickyNoteStore
{
    public static readonly TimeSpan UndoWindow = TimeSpan.FromSeconds(3);
    public static readonly TimeSpan RetentionWindow = TimeSpan.FromDays(30);

    private readonly List<StickyNoteItem> _notes = [];
    private StickyNoteItem? _lastCompleted;
    private DateTimeOffset _lastCompletedAt;

    public IReadOnlyList<StickyNoteItem> All => _notes;

    public StickyNoteItem Add(string content, NoteSourceKind source = NoteSourceKind.Manual, bool pinned = false, DateTimeOffset? now = null)
    {
        var item = new StickyNoteItem(
            Guid.NewGuid().ToString("N")[..12],
            (content ?? "").Trim(),
            source,
            pinned,
            Completed: false,
            CreatedAt: now ?? DateTimeOffset.UtcNow,
            CompletedAt: null);
        _notes.Insert(0, item);
        return item;
    }

    public StickyNoteItem AddFocusFinishedNote(int minutes, DateTimeOffset? now = null) =>
        Add($"专注完成 · {minutes} 分钟", NoteSourceKind.Focus, pinned: false, now: now);

    public bool TogglePin(string id)
    {
        int i = _notes.FindIndex(n => n.Id == id);
        if (i < 0) return false;
        _notes[i] = _notes[i] with { Pinned = !_notes[i].Pinned };
        return true;
    }

    public bool Complete(string id, DateTimeOffset now)
    {
        int i = _notes.FindIndex(n => n.Id == id);
        if (i < 0) return false;
        _lastCompleted = _notes[i];
        _lastCompletedAt = now;
        _notes[i] = _notes[i] with { Completed = true, CompletedAt = now };
        return true;
    }

    public bool UndoComplete(DateTimeOffset now)
    {
        if (_lastCompleted is null || (now - _lastCompletedAt) > UndoWindow) return false;
        int i = _notes.FindIndex(n => n.Id == _lastCompleted.Id);
        if (i < 0) return false;
        _notes[i] = _lastCompleted with { Completed = false, CompletedAt = null };
        _lastCompleted = null;
        return true;
    }

    public int PurgeExpired(DateTimeOffset now) =>
        _notes.RemoveAll(n => n.Completed && n.CompletedAt is { } done && (now - done) > RetentionWindow);

    public IReadOnlyList<StickyNoteItem> Search(string? query, bool includeCompleted = false)
    {
        var q = (query ?? "").Trim();
        return _notes
            .Where(n => includeCompleted || !n.Completed)
            .Where(n => q.Length == 0 || n.Content.Contains(q, StringComparison.OrdinalIgnoreCase))
            .OrderByDescending(n => n.Pinned)
            .ThenByDescending(n => n.CreatedAt)
            .ToList();
    }
}

public enum SpecialDayKind
{
    Countdown,
    Anniversary,
    Birthday,
}

public sealed record SpecialDayItem(string Id, string Title, DateOnly Date, SpecialDayKind Kind, bool YearlyRepeat)
{
    public int DaysFrom(DateOnly today)
    {
        var target = YearlyRepeat ? NextOccurrence(today) : Date;
        return target.DayNumber - today.DayNumber;
    }

    private DateOnly NextOccurrence(DateOnly today)
    {
        int day = Math.Min(Date.Day, DateTime.DaysInMonth(today.Year, Date.Month));
        var candidate = new DateOnly(today.Year, Date.Month, day);
        if (candidate < today)
        {
            int nextYear = today.Year + 1;
            candidate = new DateOnly(nextYear, Date.Month, Math.Min(Date.Day, DateTime.DaysInMonth(nextYear, Date.Month)));
        }
        return candidate;
    }
}

public sealed record InputStatusSnapshot(bool? ChineseIme, bool? CapsLock, bool? NumLock, bool? ScrollLock);
