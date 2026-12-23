using System.IO;
using System.Text.Json;
using BrimDeck.Core;

namespace BrimDeck;

// Local Settings window UI preferences (density, zoom, sidebar collapsed state), mirroring CC Switch's
// src/lib/interfacePrefs.ts. Stored beside settings.json in settings-ui.json so DeckSettings schema,
// migrations and Profiles.GlobalKeys remain completely untouched.
internal enum SettingsDensity { Compact, Comfortable }

internal sealed class SettingsUiPrefs
{
    public static readonly double[] ZoomLevels = [0.9, 1.0, 1.1, 1.25];
    public static readonly SettingsUiPrefs Current = Load();

    // Default to Comfortable so text and controls are crisp and spacious out of the box at 150% DPI.
    public SettingsDensity Density { get; set; } = SettingsDensity.Comfortable;
    public double Zoom { get; set; } = 1.0;
    public bool SidebarCollapsed { get; set; }

    public bool IsComfortable => Density == SettingsDensity.Comfortable;

    // Typography & spacing metrics derived from CC Switch v7 (src/index.css)
    public double BodySize => IsComfortable ? 14.0 : 13.0;
    public double CaptionSize => IsComfortable ? 13.0 : 12.0;
    public double SectionSize => IsComfortable ? 16.0 : 15.0;
    public double PageTitleSize => IsComfortable ? 20.0 : 18.0;
    public double DialogTitleSize => IsComfortable ? 18.0 : 16.0;
    public double RowMinHeight => IsComfortable ? 58.0 : 48.0;
    public double NavRowHeight => IsComfortable ? 38.0 : 32.0;
    public double ControlHeight => IsComfortable ? 36.0 : 32.0;
    public double ControlSmallHeight => IsComfortable ? 32.0 : 28.0;
    public double RowPaddingY => IsComfortable ? 12.0 : 8.0;

    public double FitZoom(double value) => ZoomLevels.MinBy(level => Math.Abs(level - value));

    public void SetDensity(SettingsDensity density)
    {
        if (Density == density) return;
        Density = density;
        Save();
    }

    public void SetZoom(double zoom)
    {
        var fitted = FitZoom(zoom);
        if (Math.Abs(Zoom - fitted) < 0.001) return;
        Zoom = fitted;
        Save();
    }

    public void StepZoom(int direction)
    {
        int index = Array.IndexOf(ZoomLevels, FitZoom(Zoom));
        int next = Math.Clamp(index + direction, 0, ZoomLevels.Length - 1);
        SetZoom(ZoomLevels[next]);
    }

    public void SetSidebarCollapsed(bool collapsed)
    {
        if (SidebarCollapsed == collapsed) return;
        SidebarCollapsed = collapsed;
        Save();
    }

    private sealed record Stored(string? Density, double? Zoom, bool? SidebarCollapsed);

    private static string FilePath => System.IO.Path.Combine(DataHome.Root, "settings-ui.json");

    private static SettingsUiPrefs Load()
    {
        var prefs = new SettingsUiPrefs();
        try
        {
            if (!File.Exists(FilePath)) return prefs;
            var stored = JsonSerializer.Deserialize<Stored>(File.ReadAllText(FilePath));
            if (stored is null) return prefs;
            if (string.Equals(stored.Density, "compact", StringComparison.OrdinalIgnoreCase)) prefs.Density = SettingsDensity.Compact;
            else if (string.Equals(stored.Density, "comfortable", StringComparison.OrdinalIgnoreCase)) prefs.Density = SettingsDensity.Comfortable;
            if (stored.Zoom is { } zoom && double.IsFinite(zoom)) prefs.Zoom = prefs.FitZoom(zoom);
            if (stored.SidebarCollapsed is { } collapsed) prefs.SidebarCollapsed = collapsed;
        }
        catch { }
        return prefs;
    }

    private void Save()
    {
        try
        {
            Directory.CreateDirectory(DataHome.Root);
            var stored = new Stored(Density == SettingsDensity.Compact ? "compact" : "comfortable", Zoom, SidebarCollapsed);
            File.WriteAllText(FilePath, JsonSerializer.Serialize(stored, new JsonSerializerOptions { WriteIndented = true }));
        }
        catch { }
    }
}
