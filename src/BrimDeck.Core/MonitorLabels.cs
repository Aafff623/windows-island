namespace BrimDeck.Core;

public enum StackedMetricKind
{
    Columns,
    CpuUsage,
    CpuTemp,
    Memory,
    GpuUsage,
    GpuVram,
    GpuTemp,
    Download,
    Upload,
    DownloadTotal,
    UploadTotal,
    DiskRead,
    DiskWrite,
    DiskSpace,
    DiskBusy,
    DiskTemp,
    Power,
    Charge,
    Frames,
}

public sealed record StackedMetricSlot(CompactMonitorItems Item, StackedMetricKind Kind, string Label, string? DriveLetter = null)
{
    public bool IsRatePairWith(StackedMetricSlot other) => (Kind, other.Kind) is
        (StackedMetricKind.Download, StackedMetricKind.Upload)
        or (StackedMetricKind.Upload, StackedMetricKind.Download)
        or (StackedMetricKind.DownloadTotal, StackedMetricKind.UploadTotal)
        or (StackedMetricKind.UploadTotal, StackedMetricKind.DownloadTotal)
        or (StackedMetricKind.DiskRead, StackedMetricKind.DiskWrite)
        or (StackedMetricKind.DiskWrite, StackedMetricKind.DiskRead);

    public bool IsSubMetricOf(StackedMetricSlot primary) =>
        (primary.Kind == StackedMetricKind.CpuUsage && Kind == StackedMetricKind.CpuTemp)
        || (primary.Kind == StackedMetricKind.GpuUsage && Kind is StackedMetricKind.GpuVram or StackedMetricKind.GpuTemp);
}

public sealed record StackedColumn(StackedMetricSlot First, StackedMetricSlot? Second = null)
{
    public bool IsPaired => Second is not null;
    public bool IsCores => First.Kind == StackedMetricKind.Columns;
    public CompactMonitorItems Mask => First.Item | (Second?.Item ?? CompactMonitorItems.None);
}

// Single source of truth for explicit performance monitor labels and two-row stacked column grouping
// shared by MonitorStrip (collapsed), MonitorGauges (expanded), and SettingsMonitor.
public static class MonitorLabels
{
    public const string Cpu = "CPU";
    public const string Gpu = "GPU";
    public const string Ram = "RAM";
    public const string Vram = "VRAM";
    public const string Download = "↓";
    public const string Upload = "↑";
    public const string Frames = "FPS";

    public static string DownloadTotal => Loc.T("↓总", "↓T");
    public static string UploadTotal => Loc.T("↑总", "↑T");
    public static string DiskRead => Loc.T("磁盘读", "RD");
    public static string DiskWrite => Loc.T("磁盘写", "WR");
    public static string Power => Loc.T("功耗", "PWR");
    public static string Charge => Loc.T("电池", "BAT");
    public static string Temp => Loc.T("温度", "TMP");
    public static string DiskBusy => Loc.T("忙", "ACT");

    public static string For(CompactMonitorItems item) => item switch
    {
        CompactMonitorItems.Cpu => Cpu,
        CompactMonitorItems.Gpu => Gpu,
        CompactMonitorItems.Memory => Ram,
        CompactMonitorItems.Download => Download,
        CompactMonitorItems.Upload => Upload,
        CompactMonitorItems.DownloadTotal => DownloadTotal,
        CompactMonitorItems.UploadTotal => UploadTotal,
        CompactMonitorItems.Storage => Loc.T("磁盘", "DISK"),
        CompactMonitorItems.Power => Power,
        CompactMonitorItems.Charge => Charge,
        CompactMonitorItems.Frames => Frames,
        CompactMonitorItems.Columns => Loc.T("核心", "CORE"),
        _ => item.ToString(),
    };

    public static string ForRole(MonitorRole role) => role switch
    {
        MonitorRole.Cpu => Cpu,
        MonitorRole.Efficiency => Loc.T("能效核 (CPU)", "E-cores (CPU)"),
        MonitorRole.Memory => Loc.T("内存 RAM", "Memory RAM"),
        MonitorRole.Gpu => Gpu,
        MonitorRole.Download => Loc.T("↓ 下载", "↓ Download"),
        MonitorRole.Upload => Loc.T("↑ 上传", "↑ Upload"),
        MonitorRole.Storage => Loc.T("磁盘", "Disk"),
        MonitorRole.Power => Loc.T("功耗", "Power"),
        MonitorRole.Battery => Loc.T("电池", "Battery"),
        MonitorRole.Frames => Loc.T("帧率 FPS", "FPS"),
        _ => role.ToString(),
    };

    public static string ForSettingRow(CompactMonitorItems item) => item switch
    {
        CompactMonitorItems.Columns => Loc.T("核心柱", "Core columns"),
        CompactMonitorItems.Cpu => Cpu,
        CompactMonitorItems.Memory => Loc.T("内存 RAM", "Memory RAM"),
        CompactMonitorItems.Gpu => Gpu,
        CompactMonitorItems.Download => Loc.T("↓ 下载", "↓ Download"),
        CompactMonitorItems.Upload => Loc.T("↑ 上传", "↑ Upload"),
        CompactMonitorItems.DownloadTotal => Loc.T("↓ 累计下载", "↓ Downloaded"),
        CompactMonitorItems.UploadTotal => Loc.T("↑ 累计上传", "↑ Uploaded"),
        CompactMonitorItems.Storage => Loc.T("磁盘", "Disk"),
        CompactMonitorItems.Power => Loc.T("功耗", "Power"),
        CompactMonitorItems.Charge => Loc.T("电池", "Battery"),
        CompactMonitorItems.Frames => Loc.T("帧率 FPS", "FPS"),
        _ => item.ToString(),
    };

    // Expands visible CompactReading entries (in user order) into explicit labeled slots.
    public static List<StackedMetricSlot> BuildSlots(
        IReadOnlyList<CompactReading> readings,
        CompactMonitorItems shown,
        CompactMonitorItems values,
        CompactMonitorItems usage,
        CompactMonitorItems heat,
        CompactMonitorItems vram,
        IReadOnlyList<(string Letter, bool Rates, bool Space, bool Busy, bool Heat)> driveGroups)
    {
        var slots = new List<StackedMetricSlot>();
        foreach (var reading in readings)
        {
            var item = reading.Item;
            if ((shown & item) == 0) continue;
            switch (item)
            {
                case CompactMonitorItems.Columns:
                    slots.Add(new(item, StackedMetricKind.Columns, Loc.T("核心", "CORE")));
                    break;
                case CompactMonitorItems.Cpu:
                {
                    bool hasVal = (values & item) != 0;
                    if (!hasVal || (usage & item) != 0)
                        slots.Add(new(item, StackedMetricKind.CpuUsage, Cpu));
                    if (hasVal && (heat & item) != 0)
                        slots.Add(new(item, StackedMetricKind.CpuTemp, Temp));
                    break;
                }
                case CompactMonitorItems.Memory:
                    slots.Add(new(item, StackedMetricKind.Memory, Ram));
                    break;
                case CompactMonitorItems.Gpu:
                {
                    bool hasVal = (values & item) != 0;
                    if (!hasVal || (usage & item) != 0)
                        slots.Add(new(item, StackedMetricKind.GpuUsage, Gpu));
                    if (hasVal && (vram & item) != 0)
                        slots.Add(new(item, StackedMetricKind.GpuVram, Vram));
                    if (hasVal && (heat & item) != 0)
                        slots.Add(new(item, StackedMetricKind.GpuTemp, Temp));
                    break;
                }
                case CompactMonitorItems.Download:
                    slots.Add(new(item, StackedMetricKind.Download, Download));
                    break;
                case CompactMonitorItems.Upload:
                    slots.Add(new(item, StackedMetricKind.Upload, Upload));
                    break;
                case CompactMonitorItems.DownloadTotal:
                    slots.Add(new(item, StackedMetricKind.DownloadTotal, DownloadTotal));
                    break;
                case CompactMonitorItems.UploadTotal:
                    slots.Add(new(item, StackedMetricKind.UploadTotal, UploadTotal));
                    break;
                case CompactMonitorItems.Storage:
                    foreach (var group in driveGroups)
                    {
                        string tag = CompactSources.Tag(group.Letter) + ":";
                        if (group.Rates)
                        {
                            slots.Add(new(item, StackedMetricKind.DiskRead, DiskRead, group.Letter));
                            slots.Add(new(item, StackedMetricKind.DiskWrite, DiskWrite, group.Letter));
                        }
                        if (group.Space)
                            slots.Add(new(item, StackedMetricKind.DiskSpace, tag, group.Letter));
                        if (group.Busy)
                            slots.Add(new(item, StackedMetricKind.DiskBusy, tag + DiskBusy, group.Letter));
                        if (group.Heat)
                            slots.Add(new(item, StackedMetricKind.DiskTemp, tag + Temp, group.Letter));
                        if (!group.Rates && !group.Space && !group.Busy && !group.Heat)
                            slots.Add(new(item, StackedMetricKind.DiskSpace, tag, group.Letter));
                    }
                    break;
                case CompactMonitorItems.Power:
                    slots.Add(new(item, StackedMetricKind.Power, Power));
                    break;
                case CompactMonitorItems.Charge:
                    slots.Add(new(item, StackedMetricKind.Charge, Charge));
                    break;
                case CompactMonitorItems.Frames:
                    slots.Add(new(item, StackedMetricKind.Frames, Frames));
                    break;
            }
        }
        return slots;
    }

    // Groups explicit slots into Daozai Custom-style columns:
    // 1. Always pairs adjacent same-group rate pairs (↓/↑, ↓总/↑总, 磁盘读/磁盘写) and metric sub-readings (CPU/温度, GPU/VRAM).
    // 2. When pairMore is true (or total ungrouped non-core columns > 4), pairs consecutive single slots two-per-column
    //    so every label remains readable without clipping.
    public static List<StackedColumn> GroupColumns(IReadOnlyList<StackedMetricSlot> slots, bool pairMore = false)
    {
        var firstPass = new List<StackedColumn>(slots.Count);
        for (int i = 0; i < slots.Count; i++)
        {
            var cur = slots[i];
            if (cur.Kind == StackedMetricKind.Columns)
            {
                firstPass.Add(new(cur));
                continue;
            }
            if (i + 1 < slots.Count && slots[i + 1].Kind != StackedMetricKind.Columns)
            {
                var next = slots[i + 1];
                if (cur.IsRatePairWith(next) || next.IsSubMetricOf(cur))
                {
                    firstPass.Add(new(cur, next));
                    i++;
                    continue;
                }
            }
            firstPass.Add(new(cur));
        }

        int singleCount = 0;
        foreach (var col in firstPass)
            if (!col.IsCores && !col.IsPaired) singleCount++;

        if (!pairMore && firstPass.Count <= 4) return firstPass;
        if (singleCount < 2) return firstPass;

        var paired = new List<StackedColumn>(firstPass.Count);
        for (int i = 0; i < firstPass.Count; i++)
        {
            var cur = firstPass[i];
            if (!cur.IsCores && !cur.IsPaired && i + 1 < firstPass.Count && !firstPass[i + 1].IsCores && !firstPass[i + 1].IsPaired)
            {
                paired.Add(new(cur.First, firstPass[i + 1].First));
                i++;
                continue;
            }
            paired.Add(cur);
        }
        return paired;
    }

    // Drops whole columns (never partial characters) until total width fits available space.
    public static List<StackedColumn> FitColumns(IReadOnlyList<StackedColumn> columns, Func<StackedColumn, double> widthOf, double gap, double available)
    {
        if (!double.IsFinite(available) || available <= 0 || columns.Count == 0) return [];
        var list = columns.ToList();
        double Total()
        {
            if (list.Count == 0) return 0;
            double sum = 0;
            for (int i = 0; i < list.Count; i++) sum += Math.Max(0, widthOf(list[i]));
            return sum + (list.Count - 1) * gap;
        }
        if (Total() <= available + 1e-9) return list;

        // Drop lowest-priority whole columns in CompactMonitor.LeaveOrder.
        foreach (var drop in CompactMonitor.LeaveOrder)
        {
            bool removed = false;
            for (int i = list.Count - 1; i >= 0; i--)
            {
                if (list[i].First.Item == drop || list[i].Second?.Item == drop)
                {
                    // Prefer dropping a single column holding only `drop`, else remove the paired column containing it.
                    if (list[i].Second is null || list[i].First.Item == drop && list[i].Second!.Item == drop)
                    {
                        list.RemoveAt(i);
                        removed = true;
                        if (Total() <= available + 1e-9) return list;
                    }
                }
            }
            if (Total() <= available + 1e-9) return list;
            if (!removed)
            {
                for (int i = list.Count - 1; i >= 0; i--)
                {
                    if ((list[i].Mask & drop) != 0)
                    {
                        list.RemoveAt(i);
                        if (Total() <= available + 1e-9) return list;
                    }
                }
            }
        }
        while (list.Count > 0 && Total() > available + 1e-9) list.RemoveAt(list.Count - 1);
        return list;
    }
}
