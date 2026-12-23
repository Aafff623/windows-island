namespace BrimDeck.Core;

// H14: Read-only CalDAV VTODO parser; preserves last good snapshot when a remote list partially fails.
public sealed record CalDavTodoItem(string Uid, string Summary, string Status, DateTimeOffset? Due, int Priority);

public sealed class CalDavTodoCache
{
    private IReadOnlyList<CalDavTodoItem> _lastGood = [];
    public IReadOnlyList<CalDavTodoItem> Items => _lastGood;
    public string? LastWarning { get; private set; }

    public void ApplySyncResult(IReadOnlyList<CalDavTodoItem> fetched, bool partialFailure, string? warning = null)
    {
        if (partialFailure && _lastGood.Count > 0)
        {
            LastWarning = warning ?? "Partial CalDAV sync failure; showing last complete snapshot.";
            return;
        }
        _lastGood = fetched;
        LastWarning = partialFailure ? warning : null;
    }

    public static IReadOnlyList<CalDavTodoItem> ParseVTodos(string icsText)
    {
        var list = new List<CalDavTodoItem>();
        if (string.IsNullOrWhiteSpace(icsText)) return list;
        string unfolded = icsText.Replace("\r\n ", "").Replace("\r\n\t", "").Replace("\n ", "").Replace("\n\t", "");
        bool inTodo = false;
        string uid = "", summary = "", status = "NEEDS-ACTION";
        DateTimeOffset? due = null;
        int priority = 0;

        foreach (var raw in unfolded.Split(['\r', '\n'], StringSplitOptions.RemoveEmptyEntries))
        {
            string line = raw.Trim();
            if (line.Equals("BEGIN:VTODO", StringComparison.OrdinalIgnoreCase))
            {
                inTodo = true; uid = ""; summary = ""; status = "NEEDS-ACTION"; due = null; priority = 0;
                continue;
            }
            if (line.Equals("END:VTODO", StringComparison.OrdinalIgnoreCase))
            {
                if (inTodo && !string.IsNullOrWhiteSpace(summary))
                    list.Add(new CalDavTodoItem(uid.Length > 0 ? uid : Guid.NewGuid().ToString("N"), summary, status, due, priority));
                inTodo = false;
                continue;
            }
            if (!inTodo) continue;

            int colon = line.IndexOf(':');
            if (colon <= 0) continue;
            string key = line[..colon].ToUpperInvariant();
            string val = line[(colon + 1)..];
            if (key == "UID") uid = val;
            else if (key == "SUMMARY") summary = val.Replace(@"\,", ",");
            else if (key == "STATUS") status = val.ToUpperInvariant();
            else if (key == "PRIORITY" && int.TryParse(val, out int p)) priority = p;
            else if (key.StartsWith("DUE", StringComparison.Ordinal) &&
                DateTime.TryParseExact(val.Trim(), ["yyyyMMdd'T'HHmmss'Z'", "yyyyMMdd'T'HHmmss", "yyyyMMdd"],
                    System.Globalization.CultureInfo.InvariantCulture,
                    val.EndsWith('Z') ? System.Globalization.DateTimeStyles.AssumeUniversal | System.Globalization.DateTimeStyles.AdjustToUniversal
                                       : System.Globalization.DateTimeStyles.AssumeLocal, out var dt))
                due = new DateTimeOffset(dt);
        }
        return list;
    }
}
