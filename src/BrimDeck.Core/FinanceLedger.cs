using System.Globalization;
using System.Text;

namespace BrimDeck.Core;

// M8d: Live pay calculator ("实时工资") + personal income/expense ledger ("通用记账") with CSV import/export.
public sealed record TimeRange(TimeOnly Start, TimeOnly End)
{
    public double DurationMinutes => End > Start ? (End - Start).TotalMinutes : 0;
}

public sealed record LivePayConfig(
    decimal MonthlySalary,
    TimeOnly WorkStart,
    TimeOnly WorkEnd,
    IReadOnlySet<DayOfWeek> WorkDays,
    IReadOnlyList<TimeRange> Breaks,
    int WorkDaysPerMonth = 22);

public sealed record LivePaySnapshot(bool IsWorkDay, decimal EarnedToday, TimeSpan UntilOffWork, double Progress);

public static class LivePayCalculator
{
    public static LivePaySnapshot Compute(LivePayConfig cfg, DateTimeOffset localNow, bool maskSensitive = false)
    {
        bool isWorkDay = cfg.WorkDays.Contains(localNow.DayOfWeek);
        if (!isWorkDay || cfg.MonthlySalary <= 0 || cfg.WorkEnd <= cfg.WorkStart || cfg.WorkDaysPerMonth <= 0)
            return new LivePaySnapshot(isWorkDay, 0m, TimeSpan.Zero, 0);

        double totalMinutes = (cfg.WorkEnd - cfg.WorkStart).TotalMinutes - cfg.Breaks.Sum(b => b.DurationMinutes);
        if (totalMinutes <= 0) return new LivePaySnapshot(true, 0m, TimeSpan.Zero, 0);

        var t = TimeOnly.FromDateTime(localNow.DateTime);
        double elapsed = 0;
        if (t >= cfg.WorkEnd) elapsed = totalMinutes;
        else if (t > cfg.WorkStart)
        {
            elapsed = (t - cfg.WorkStart).TotalMinutes;
            foreach (var b in cfg.Breaks)
            {
                if (t <= b.Start) continue;
                var overlapEnd = t < b.End ? t : b.End;
                if (overlapEnd > b.Start) elapsed -= (overlapEnd - b.Start).TotalMinutes;
            }
            elapsed = Math.Clamp(elapsed, 0, totalMinutes);
        }

        double progress = elapsed / totalMinutes;
        decimal daily = cfg.MonthlySalary / cfg.WorkDaysPerMonth;
        decimal earned = Math.Round(daily * (decimal)progress, 2);
        var remaining = t < cfg.WorkEnd ? cfg.WorkEnd - t : TimeSpan.Zero;
        return new LivePaySnapshot(true, earned, remaining, progress);
    }

    public static string FormatAmount(decimal amount, bool maskSensitive) =>
        maskSensitive ? "¥****" : $"¥{amount:0.00}";
}

public enum LedgerKind { Expense, Income }

public sealed record LedgerEntry(string Id, DateOnly Date, LedgerKind Kind, decimal Amount, string Category, string Account, string Note = "");

public sealed class FinanceLedger
{
    private readonly List<LedgerEntry> _entries = [];
    public decimal MonthlyBudget { get; set; }
    public IReadOnlyList<LedgerEntry> Entries => _entries;

    public LedgerEntry Add(DateOnly date, LedgerKind kind, decimal amount, string category, string account, string note = "")
    {
        var entry = new LedgerEntry(Guid.NewGuid().ToString("N")[..12], date, kind, Math.Abs(amount), category.Trim(), account.Trim(), note.Trim());
        _entries.Add(entry);
        return entry;
    }

    public (decimal Income, decimal Expense, decimal Net, bool OverBudget) MonthlySummary(int year, int month)
    {
        var slice = _entries.Where(e => e.Date.Year == year && e.Date.Month == month).ToList();
        decimal inc = slice.Where(e => e.Kind == LedgerKind.Income).Sum(e => e.Amount);
        decimal exp = slice.Where(e => e.Kind == LedgerKind.Expense).Sum(e => e.Amount);
        return (inc, exp, inc - exp, MonthlyBudget > 0 && exp > MonthlyBudget);
    }

    public string ExportCsv()
    {
        var sb = new StringBuilder("date,kind,amount,category,account,note\n");
        foreach (var e in _entries)
            sb.AppendLine($"{e.Date:yyyy-MM-dd},{e.Kind},{e.Amount.ToString(CultureInfo.InvariantCulture)},{Esc(e.Category)},{Esc(e.Account)},{Esc(e.Note)}");
        return sb.ToString();
    }

    public int ImportCsv(string csv)
    {
        int count = 0;
        foreach (var raw in (csv ?? "").Split(['\r', '\n'], StringSplitOptions.RemoveEmptyEntries).Skip(1))
        {
            var parts = raw.Split(',');
            if (parts.Length < 5) continue;
            if (!DateOnly.TryParse(parts[0], out var date)) continue;
            if (!Enum.TryParse<LedgerKind>(parts[1], true, out var kind)) continue;
            if (!decimal.TryParse(parts[2], NumberStyles.Number, CultureInfo.InvariantCulture, out var amt)) continue;
            Add(date, kind, amt, parts[3].Trim('"'), parts[4].Trim('"'), parts.Length > 5 ? parts[5].Trim('"') : "");
            count++;
        }
        return count;
    }

    private static string Esc(string v) => v.Contains(',') || v.Contains('"') ? $"\"{v.Replace("\"", "\"\"")}\"" : v;
}
