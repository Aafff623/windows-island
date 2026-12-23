using System.Globalization;
using System.Text.Json;

namespace BrimDeck.Core;

public sealed record PaneSpendModel(string Model, double Cost, double Tokens, bool Estimated);

public sealed record PaneSpendProviderDay(string Id, double Cost, double Tokens, IReadOnlyList<PaneSpendModel> Models);

public sealed record PaneSpendDay(DateOnly Day, IReadOnlyList<PaneSpendProviderDay> Providers)
{
    public double Tokens => Providers.Sum(p => p.Tokens);
    public double Cost => Providers.Sum(p => p.Cost);
}

public sealed record PaneSpendProviderTotal(string Id, double Cost, double Tokens, IReadOnlyList<PaneSpendModel> Models, int ActiveDays, int EstimatedDays);

public sealed record PaneSpendModelTotal(string Model, double Cost, double Tokens, bool Estimated);

// Pane's permanent daily spend ledger (%APPDATA%\PaneAafff623\spend_history.json, spend_history.rs). Pane's HTTP API exposes no
// spend endpoint, so BrimDeck reads the same file Pane keeps and applies the same rules: kimi/moonshot alias folding within a day
// (the larger cell wins), zero cells dropped, cost > $0.004 or any tokens kept.
public sealed class PaneSpendLedger
{
    public static PaneSpendLedger Empty { get; } = new();
    public int Version { get; init; }
    public string Path { get; init; } = "";
    public DateTimeOffset? FileTime { get; init; }
    public string Error { get; init; } = "";
    public IReadOnlyList<PaneSpendDay> Days { get; init; } = [];
    private Dictionary<DateOnly, PaneSpendDay>? _byDay;
    public bool Available => Error.Length == 0 && Days.Count > 0;
    public PaneSpendDay? Find(DateOnly day) => (_byDay ??= Days.ToDictionary(d => d.Day)).GetValueOrDefault(day);

    public static string DefaultPath()
    {
        string roaming = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
        foreach (var name in new[] { "PaneAafff623", "Pane", "OpenUsage" })
        {
            string candidate = System.IO.Path.Combine(roaming, name, "spend_history.json");
            if (File.Exists(candidate)) return candidate;
        }
        return System.IO.Path.Combine(roaming, "PaneAafff623", "spend_history.json");
    }

    public static PaneSpendLedger Load(string? path = null)
    {
        path ??= DefaultPath();
        try
        {
            if (!File.Exists(path))
                return new PaneSpendLedger
                {
                    Path = path, Error = Loc.T("未找到 Pane 的本地账本 spend_history.json，请先运行 Pane 并完成一次扫描。",
                        "Pane's local ledger spend_history.json was not found. Run Pane and let it finish a scan first.")
                };
            var info = new FileInfo(path);
            if (info.Length > 64L * 1024 * 1024)
                return new PaneSpendLedger { Path = path, Error = Loc.T("Pane 本地账本过大，未读取。", "Pane's local ledger is too large to read.") };
            var days = Parse(File.ReadAllText(path), out var error, out var version);
            return new PaneSpendLedger { Path = path, FileTime = info.LastWriteTimeUtc, Version = version, Days = days, Error = error };
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or JsonException or ArgumentException or NotSupportedException)
        {
            return new PaneSpendLedger { Path = path, Error = Loc.T("无法读取 Pane 本地账本：" + ex.Message, "Cannot read Pane's local ledger: " + ex.Message) };
        }
    }

    public static IReadOnlyList<PaneSpendDay> Parse(string json, out string error, out int version)
    {
        error = ""; version = 0;
        var days = new List<PaneSpendDay>();
        try
        {
            using var doc = JsonDocument.Parse(json.TrimStart('\uFEFF'));
            var root = doc.RootElement;
            version = (int)(root.Get("version").Number() ?? 0);
            if (version is < 5 or > 6)
            {
                error = Loc.T($"Pane 本地账本版本为 {version}，Windows Island 只识别版本 5 和 6。", $"Pane's local ledger is version {version}; Windows Island reads versions 5 and 6 only.");
                return days;
            }
            if (root.Get("days").ValueKind != JsonValueKind.Object) return days;
            foreach (var dayEntry in root.Get("days").EnumerateObject())
            {
                if (!DateOnly.TryParseExact(dayEntry.Name, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var date)) continue;
                if (dayEntry.Value.ValueKind != JsonValueKind.Object) continue;
                // Same alias fold as Pane's fold_day_aliases: kimi and moonshot are one provider; the larger cell of the day wins.
                var folded = new Dictionary<string, PaneSpendProviderDay>(StringComparer.Ordinal);
                foreach (var providerEntry in dayEntry.Value.EnumerateObject())
                {
                    var cell = providerEntry.Value;
                    if (cell.ValueKind != JsonValueKind.Object) continue;
                    string id = providerEntry.Name == "kimi" ? "moonshot" : providerEntry.Name;
                    var models = new List<PaneSpendModel>();
                    if (cell.Get("models").ValueKind == JsonValueKind.Object)
                    {
                        foreach (var modelEntry in cell.Get("models").EnumerateObject())
                        {
                            var m = modelEntry.Value;
                            double cost = m.Get("cost").Number() ?? 0, tokens = m.Get("tokens").Number() ?? 0;
                            if (cost <= 0 && tokens <= 0) continue;
                            models.Add(new PaneSpendModel(modelEntry.Name, cost, tokens, m.Get("estimated").ValueKind == JsonValueKind.True));
                        }
                    }
                    models.Sort((a, b) => b.Tokens.CompareTo(a.Tokens));
                    double cellCost = cell.Get("cost").Number() ?? 0, cellTokens = cell.Get("tokens").Number() ?? 0;
                    if (cellCost <= 0 && cellTokens <= 0 && models.Count == 0) continue;
                    var row = new PaneSpendProviderDay(id, cellCost, cellTokens, models);
                    if (!folded.TryGetValue(id, out var old) || row.Tokens > old.Tokens) folded[id] = row;
                }
                if (folded.Count == 0) continue;
                var providers = folded.Values.OrderByDescending(p => p.Tokens).ThenBy(p => p.Id, StringComparer.Ordinal).ToList();
                days.Add(new PaneSpendDay(date, providers));
            }
            days.Sort((a, b) => a.Day.CompareTo(b.Day));
        }
        catch (JsonException)
        {
            error = Loc.T("Pane 本地账本无法解析。", "Pane's local ledger could not be parsed.");
        }
        return days;
    }

    public IReadOnlyList<PaneSpendDay> Between(DateOnly from, DateOnly to) => [.. Days.Where(d => d.Day >= from && d.Day <= to)];

    public (double Cost, double Tokens) Totals(DateOnly from, DateOnly to)
    {
        double cost = 0, tokens = 0;
        foreach (var day in Days)
            if (day.Day >= from && day.Day <= to) { cost += day.Cost; tokens += day.Tokens; }
        return (cost, tokens);
    }

    public IReadOnlyList<PaneSpendProviderTotal> Providers(DateOnly from, DateOnly to)
    {
        var totals = new Dictionary<string, (double Cost, double Tokens, Dictionary<string, (double Cost, double Tokens, bool Estimated)> Models, int ActiveDays, int EstimatedDays)>(StringComparer.Ordinal);
        foreach (var day in Days)
        {
            if (day.Day < from || day.Day > to) continue;
            foreach (var provider in day.Providers)
            {
                if (!totals.TryGetValue(provider.Id, out var entry))
                    entry = (0, 0, new Dictionary<string, (double Cost, double Tokens, bool Estimated)>(StringComparer.Ordinal), 0, 0);
                entry.Cost += provider.Cost; entry.Tokens += provider.Tokens;
                if (provider.Tokens > 0 || provider.Cost > 0.004) entry.ActiveDays++;
                if (provider.Models.Any(m => m.Estimated)) entry.EstimatedDays++;
                foreach (var model in provider.Models)
                {
                    entry.Models.TryGetValue(model.Model, out var old);
                    entry.Models[model.Model] = (old.Cost + model.Cost, old.Tokens + model.Tokens, old.Estimated || model.Estimated);
                }
                totals[provider.Id] = entry;
            }
        }
        return [.. totals
            .Where(pair => pair.Value.Cost > 0.004 || pair.Value.Tokens > 0)
            .Select(pair => new PaneSpendProviderTotal(pair.Key, pair.Value.Cost, pair.Value.Tokens,
                [.. pair.Value.Models.Select(m => new PaneSpendModel(m.Key, m.Value.Cost, m.Value.Tokens, m.Value.Estimated)).OrderByDescending(m => m.Cost).ThenByDescending(m => m.Tokens)],
                pair.Value.ActiveDays, pair.Value.EstimatedDays))
            .OrderByDescending(p => p.Cost).ThenByDescending(p => p.Tokens).ThenBy(p => p.Id, StringComparer.Ordinal)];
    }

    public IReadOnlyList<PaneSpendModelTotal> Models(DateOnly from, DateOnly to)
    {
        var totals = new Dictionary<string, (double Cost, double Tokens, bool Estimated)>(StringComparer.Ordinal);
        foreach (var day in Days)
        {
            if (day.Day < from || day.Day > to) continue;
            foreach (var provider in day.Providers)
                foreach (var model in provider.Models)
                {
                    totals.TryGetValue(model.Model, out var old);
                    totals[model.Model] = (old.Cost + model.Cost, old.Tokens + model.Tokens, old.Estimated || model.Estimated);
                }
        }
        return [.. totals.Where(pair => pair.Value.Cost > 0 || pair.Value.Tokens > 0)
            .Select(pair => new PaneSpendModelTotal(pair.Key, pair.Value.Cost, pair.Value.Tokens, pair.Value.Estimated))
            .OrderByDescending(m => m.Tokens).ThenByDescending(m => m.Cost).ThenBy(m => m.Model, StringComparer.Ordinal)];
    }

    // Model totals for one day across every provider, as Pane's aggregateModelDayTokens does for the trend chart.
    public IReadOnlyList<PaneSpendModelTotal> DayModels(DateOnly day)
    {
        var totals = new Dictionary<string, (double Cost, double Tokens, bool Estimated)>(StringComparer.Ordinal);
        if (Find(day) is not { } found) return [];
        foreach (var provider in found.Providers)
            foreach (var model in provider.Models)
            {
                totals.TryGetValue(model.Model, out var old);
                totals[model.Model] = (old.Cost + model.Cost, old.Tokens + model.Tokens, old.Estimated || model.Estimated);
            }
        return [.. totals.Select(pair => new PaneSpendModelTotal(pair.Key, pair.Value.Cost, pair.Value.Tokens, pair.Value.Estimated))];
    }

    public PaneSpendDay? Peak => Days.Where(d => d.Tokens > 0).OrderByDescending(d => d.Tokens).ThenBy(d => d.Day).FirstOrDefault();

    // Current streak walks back from today; a zero day breaks it. The longest streak scans the retained ledger, as Pane's
    // statsStreaks does.
    public (int Current, int Longest, int ActiveDays) Streaks(DateOnly today)
    {
        int current = 0;
        for (var cursor = today; (Find(cursor)?.Tokens ?? 0) > 0; cursor = cursor.AddDays(-1)) current++;
        var known = Days.Where(d => d.Tokens > 0).Select(d => d.Day).OrderBy(d => d).ToList();
        int longest = 0, run = 0;
        if (known.Count > 0)
        {
            var start = known[0];
            // Guard against a stray old date turning the walk into millions of iterations.
            if ((today.DayNumber - start.DayNumber) > 4000) start = today.AddDays(-4000);
            for (var day = start; day <= today; day = day.AddDays(1))
            {
                if ((Find(day)?.Tokens ?? 0) > 0) { run++; longest = Math.Max(longest, run); }
                else run = 0;
            }
        }
        return (current, longest, known.Count);
    }
}
