namespace BrimDeck.Core;

// H8: Shelf drag-handle reordering with 6pt boundary hysteresis, cancel recovery,
// multi-select ordered drag-out, and batch export safety limits.
public static class ShelfReorder
{
    public const double SwapHysteresisPt = 6.0;
    public const string ExportFolderName = "Windows Island 导出";
    public const long MaxBatchImagePixels = 24_000_000;
    public const long MaxBatchSingleFileBytes = 64L * 1024 * 1024;
    public const long MaxBatchTotalBytes = 128L * 1024 * 1024;

    public static int ResolveDropSlot(
        int currentIndex,
        int itemCount,
        int columns,
        double pointerX,
        double pointerY,
        double cellWidth,
        double cellHeight,
        double gapX = 0,
        double gapY = 0)
    {
        if (itemCount <= 1 || columns <= 0 || cellWidth <= 0 || cellHeight <= 0) return Math.Clamp(currentIndex, 0, Math.Max(0, itemCount - 1));
        double strideX = cellWidth + gapX;
        double strideY = cellHeight + gapY;

        int curCol = currentIndex % columns;
        int curRow = currentIndex / columns;

        double rawCol = pointerX / strideX;
        double rawRow = pointerY / strideY;
        int col = Math.Clamp((int)Math.Floor(rawCol), 0, columns - 1);
        int maxRow = (itemCount - 1) / columns;
        int row = Math.Clamp((int)Math.Floor(rawRow), 0, maxRow);

        // Apply 6pt hysteresis when moving across adjacent column/row boundaries
        if (col != curCol)
        {
            double edge = col > curCol ? (curCol + 1) * strideX : curCol * strideX;
            if (Math.Abs(pointerX - edge) < SwapHysteresisPt) col = curCol;
        }
        if (row != curRow)
        {
            double edge = row > curRow ? (curRow + 1) * strideY : curRow * strideY;
            if (Math.Abs(pointerY - edge) < SwapHysteresisPt) row = curRow;
        }

        return Math.Clamp(row * columns + col, 0, itemCount - 1);
    }

    public static List<T> MoveItem<T>(IReadOnlyList<T> items, int fromIndex, int toIndex)
    {
        var list = items.ToList();
        if (fromIndex < 0 || fromIndex >= list.Count) return list;
        int target = Math.Clamp(toIndex, 0, list.Count - 1);
        if (target == fromIndex) return list;
        var item = list[fromIndex];
        list.RemoveAt(fromIndex);
        list.Insert(target, item);
        return list;
    }

    public static List<T> OrderSelectedByShelf<T>(IReadOnlyList<T> shelfOrder, ISet<T> selected) =>
        shelfOrder.Where(selected.Contains).ToList();

    public static string NextUniquePath(string directory, string baseName, string extension)
    {
        string safeExt = extension.StartsWith('.') ? extension : "." + extension;
        string candidate = Path.Combine(directory, baseName + safeExt);
        if (!File.Exists(candidate)) return candidate;
        for (int i = 2; i < 10_000; i++)
        {
            candidate = Path.Combine(directory, $"{baseName} ({i}){safeExt}");
            if (!File.Exists(candidate)) return candidate;
        }
        return Path.Combine(directory, $"{baseName}-{Guid.NewGuid():N}{safeExt}");
    }
}
