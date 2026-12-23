using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;

namespace BrimDeck;

// M5 (D1): Colored 36px rounded-square module badge icons for the RIGHT detail header card only.
// Sidebar stays monochrome linear Lucide icons; glyphs reuse LucideIcons (ISC License).
internal sealed record ModuleBadgeSpec(string Glyph, string TopHex, string BottomHex, string DescZh, string DescEn);

internal static class SettingsModuleIcons
{
    public static ModuleBadgeSpec? ForPage(int pageIndex) => pageIndex switch
    {
        3 => new("layout-grid", "#4F86F7", "#2563EB", "追踪 AI 额度与消耗统计", "Track AI quotas and usage"),
        5 => new("music", "#F43F5E", "#E11D48", "播放控制与同步歌词", "Playback controls and synced lyrics"),
        9 => new("activity", "#10B981", "#059669", "收起态性能读数与系统监控", "Collapsed readings and system monitor"),
        12 => new("battery-medium", "#22C55E", "#16A34A", "蓝牙与外设电量状态", "Bluetooth and peripheral batteries"),
        13 => new("clipboard-list", "#F59E0B", "#D97706", "常用语、剪贴板与置物架", "Phrases, clipboard, and shelf"),
        19 => new("bell", "#8B5CF6", "#7C3AED", "桌面与消息提醒", "Desktop and message alerts"),
        22 => new("mail", "#06B6D4", "#0891B2", "只读收件箱与验证码提醒", "Read-only inbox and code alerts"),
        23 => new("calendar-check", "#3B82F6", "#1D4ED8", "日程、待办、便签与纪念日", "Events, to-dos, notes, and special days"),
        24 => new("cloud", "#0EA5E9", "#0284C7", "实况天气、预报与城市列表", "Live weather, forecast, and cities"),
        _ => null,
    };

    private static readonly Dictionary<(string Top, string Bottom), LinearGradientBrush> Gradients = [];
    private static readonly SolidColorBrush BadgeBorderBrush = CreateFrozenBorder();
    private static SolidColorBrush CreateFrozenBorder()
    {
        var b = new SolidColorBrush(Color.FromArgb(40, 255, 255, 255));
        b.Freeze();
        return b;
    }

    public static Border CreateBadge(ModuleBadgeSpec spec, double size = 36)
    {
        var key = (spec.TopHex, spec.BottomHex);
        if (!Gradients.TryGetValue(key, out var grad))
        {
            grad = new LinearGradientBrush(
                (Color)ColorConverter.ConvertFromString(spec.TopHex),
                (Color)ColorConverter.ConvertFromString(spec.BottomHex),
                new Point(0, 0), new Point(1, 1));
            grad.Freeze();
            Gradients[key] = grad;
        }
        var icon = LucideIcons.Draw(spec.Glyph, size * 0.56, "#FFFFFF", 1.9);
        icon.HorizontalAlignment = HorizontalAlignment.Center;
        icon.VerticalAlignment = VerticalAlignment.Center;
        return new Border
        {
            Width = size, Height = size,
            CornerRadius = new CornerRadius(size * 0.25),
            Background = grad,
            BorderBrush = BadgeBorderBrush,
            BorderThickness = new Thickness(1),
            Child = icon,
        };
    }
}
