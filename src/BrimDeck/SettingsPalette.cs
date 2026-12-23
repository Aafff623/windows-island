using System.Windows;
using Microsoft.Win32;
using BrimDeck.Core;

namespace BrimDeck;

// Settings palette ported directly from CC Switch v7 (MIT License, src/index.css).
// The floating usage panel keeps its own visual design.
internal sealed record SettingsPalette(bool Dark)
{
    public string Surface => Dark ? "#1C1C1E" : "#FFFFFF";
    public string Card => Dark ? "#2E2E33" : "#FFFFFF";
    public string CardBorder => Dark ? "#3E3E45" : "#E4E4EA";
    public string Sidebar => Dark ? "#161618" : "#F5F5F7";
    public string Primary => Dark ? "#E4E4E7" : "#18181B";
    public string Secondary => Dark ? "#ABABB3" : "#52525B";
    public string Tertiary => Dark ? "#9A9AA2" : "#65656E";
    public string Divider => Dark ? "#3E3E45" : "#E4E4EA";
    public string RowDivider => Dark ? "#3C3C43" : "#EBEBF0";
    public string Inset => Dark ? "#26262A" : "#EFEFF2";
    public string InsetTrack => Dark ? "#202024" : "#E6E6EB";
    public string Selected => Dark ? "#313136" : "#E4E4EA";
    public string Input => Dark ? "#26262A" : "#FFFFFF";
    public string Popup => Dark ? "#2E2E33" : "#FFFFFF";
    public string Border => Dark ? "#3E3E45" : "#E4E4EA";
    public string InputBorder => Dark ? "#4A4A52" : "#CFCFD6";
    // CC Switch warm orange action palette (--action-bg / --action-hover / --action-text / --action-soft).
    public string Accent => Dark ? "#FB923C" : "#C2410C";
    public string AccentFill => Dark ? "#EA580C" : "#F97316";
    public string AccentHover => Dark ? "#F06D1F" : "#EA620A";
    public string AccentSoft => Dark ? "#1FF97316" : "#FFF1E6";
    public string FocusRing => Dark ? "#D8783A" : "#F97316";
    public string ControlOff => Dark ? "#6F6F77" : "#888890";
    public string Overlay => Dark ? "#8C000000" : "#5C09090B";
    public string NoteSurface => Dark ? "#26262A" : "#F5F5F7";
    public string Negative => Dark ? "#FCA5A5" : "#B91C1C";
    public string NegativeSoft => Dark ? "#3A1414" : "#FEE2E2";
    public string Caution => Dark ? "#FCD34D" : "#A64A00";
    public string CautionSoft => Dark ? "#33260A" : "#FEF3C7";
    public string Positive => Dark ? "#4ADE80" : "#007634";
    public string PositiveSoft => Dark ? "#0F2B1A" : "#E8F7EE";
    public string Link => Accent;

    public void Apply(ResourceDictionary resources)
    {
        void Brush(string key, string color) => resources[key] = UI.Brush(color);
        Brush("SettingsTextPrimary", Primary);
        Brush("SettingsTextSecondary", Secondary);
        Brush("SettingsTextTertiary", Tertiary);
        Brush("SettingsFillHover", Dark ? "#26262A" : "#EFEFF2");
        Brush("SettingsFillPressed", Dark ? "#38383E" : "#E0E0E6");
        Brush("SettingsFillSelected", Dark ? "#36363C" : "#FFFFFF");
        Brush("SettingsNavSelected", Selected);
        Brush("SettingsAccent", AccentFill);
        Brush("SettingsAccentFill", AccentFill);
        Brush("SettingsAccentHover", AccentHover);
        Brush("SettingsAccentText", Accent);
        Brush("SettingsAccentTint", AccentSoft);
        Brush("SettingsAccentTintStrong", Dark ? "#38F97316" : "#FFE0C7");
        Brush("SettingsFocusRing", FocusRing);
        Brush("SettingsSliderAccent", AccentFill);
        Brush("SettingsTrackBrush", Dark ? "#46464F" : "#D4D4DC");
        Brush("SettingsBorder", Border);
        Brush("SettingsBorderStrong", InputBorder);
        Brush("SettingsInput", Input);
        Brush("SettingsPopup", Popup);
        Brush("SettingsSwatchBorder", Dark ? "#65656F" : "#B0B3BE");
        Brush("SettingsScrollThumb", Dark ? "#4A4A52" : "#CFCFD6");
        Brush("SettingsScrollThumbHover", Dark ? "#6F6F77" : "#9A9AA2");
        Brush("SettingsScrollThumbPressed", Dark ? "#9A9AA2" : "#65656E");
        resources[SystemParameters.VerticalScrollBarWidthKey] = 10d;
        resources[SystemParameters.VerticalScrollBarButtonHeightKey] = 48d;
        Brush("SettingsInset", Inset);
        Brush("SettingsSurface", Surface);
        Brush("SettingsSidebar", Sidebar);
        Brush("SettingsCard", Card);
        Brush("SettingsCardBorder", CardBorder);
        Brush("SettingsSwitchOff", ControlOff);
        Brush("SettingsInputBorder", InputBorder);
        Brush("SettingsError", Negative);
        Brush("SettingsErrorSoft", NegativeSoft);
        Brush("SettingsCaution", Caution);
        Brush("SettingsCautionSoft", CautionSoft);
        Brush("SettingsPositive", Positive);
        Brush("SettingsPositiveSoft", PositiveSoft);
        Brush("SettingsOverlay", Overlay);
    }

    public static bool IsDark(SettingsTheme theme)
    {
        if (theme != SettingsTheme.System) return theme == SettingsTheme.Dark;
        try
        {
            using var key = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize");
            return key?.GetValue("AppsUseLightTheme") is int value && value == 0;
        }
        catch (Exception ex) when (ex is System.Security.SecurityException or UnauthorizedAccessException or System.IO.IOException) { return false; }
    }
}
