using BrimDeck.Core;

namespace BrimDeck;

// One settings page as the shell knows it: a stable identity, its titles, the navigation group it belongs to,
// and its Lucide icon name (ISC License, see LucideIcons.cs).
internal sealed record SettingsPageInfo(int Index, string Id, string Zh, string En, string Group, string Icon, bool CanReset, bool InNav = true);

internal sealed record SettingsGroupInfo(string Id, string Zh, string En, string Icon = "sliders-horizontal");

// The ordered registry behind the settings navigation, search and page header.
// Keeps all 25 page indices, IDs and Resettable rules stable while presenting 10 clean top-level sidebar
// items with horizontal capsule sub-tabs (DotIsle-inspired information density in CC Switch palette).
internal static class SettingsRegistry
{
    public static readonly SettingsGroupInfo[] Groups =
    [
        new("basics", "常规", "General", "sliders-horizontal"),
        new("appearance", "外观与主题", "Appearance", "palette"),
        new("ai", "AI 用量", "AI usage", "layout-grid"),
        new("music", "音乐", "Music", "music"),
        new("monitor", "系统监控", "System monitor", "activity"),
        new("phrases", "常用语", "Phrases", "clipboard-list"),
        new("devices", "设备电量", "Device batteries", "battery-medium"),
        new("notices", "通知", "Notices", "bell"),
        new("planner", "计划", "Planner", "calendar-check"),
        new("about", "关于", "About", "info"),
    ];

    public static readonly SettingsPageInfo[] Pages =
    [
        new(0, "general", "常规", "General", "basics", "sliders-horizontal", true),
        new(1, "collapsed", "收起外观", "Collapsed view", "appearance", "panel-top", true),
        new(2, "expanded", "展开外观", "Expanded view", "appearance", "maximize", true),
        new(3, "usage", "配额与统计", "Quotas and usage", "ai", "layout-grid", true),
        new(4, "prices", "模型价格", "Model prices", "ai", "table-2", false),
        new(5, "music-style", "音乐样式", "Music style", "music", "music", true),
        new(6, "players", "播放器", "Players", "music", "square-play", true),
        new(7, "about", "关于 Windows Island", "About Windows Island", "about", "info", false),
        new(8, "theme", "面板主题", "Panel theme", "appearance", "palette", true),
        new(9, "monitor", "显示与读数", "Display and readings", "monitor", "activity", true),
        new(10, "sensors", "增强传感器", "Enhanced sensors", "monitor", "cpu", false),
        new(11, "hotkeys", "快捷键", "Shortcuts", "appearance", "keyboard", true),
        new(12, "devices", "显示与设备", "Display and devices", "devices", "battery-medium", true),
        new(13, "phrases", "常用语", "Phrases", "phrases", "clipboard-list", true),
        new(14, "transfer", "文件中转", "File transfer", "phrases", "inbox", false),
        new(15, "music-gestures", "音乐手势", "Music gestures", "music", "move-horizontal", true),
        new(16, "profiles", "显示器与配置", "Displays and profiles", "appearance", "layers", false),
        new(17, "phrase-layout", "常用语布局", "Phrase layout", "phrases", "columns-2", true),
        new(18, "clipboard-sync", "剪贴板同步", "Clipboard sync", "phrases", "arrow-left-right", false, InNav: false),
        new(19, "notices", "通知与提醒", "Notices & alerts", "notices", "bell", true),
        new(20, "notice-apps", "应用", "Apps", "notices", "app-window", true),
        new(21, "agents", "Agent", "Agents", "notices", "bot", true),
        new(22, "mail", "邮箱", "Mailboxes", "notices", "mail", false),
        new(23, "agenda", "日程与待办", "Events and to-dos", "planner", "calendar-check", true),
        new(24, "weather", "天气", "Weather", "planner", "cloud", false),
    ];

    // The navigation order: pages left out (clipboard sync) stay reachable from their own buttons and search.
    public static readonly int[] NavOrder = [0, 1, 2, 8, 11, 16, 3, 4, 5, 6, 15, 9, 10, 17, 13, 14, 12, 19, 20, 21, 22, 23, 24, 7];

    private static readonly SettingsPageInfo[] ByIndex = Build();

    private static SettingsPageInfo[] Build()
    {
        var all = new SettingsPageInfo[Pages.Length];
        foreach (var page in Pages) all[page.Index] = page with { CanReset = SettingsReset.CanReset(page.Index) };
        return all;
    }

    public static SettingsPageInfo Page(int index) => index >= 0 && index < ByIndex.Length && ByIndex[index] is { } page ? page : ByIndex[0];
    public static SettingsGroupInfo GroupOf(int index) => Groups.First(group => group.Id == Page(index).Group);
    public static int[] PagesInGroup(string groupId) => NavOrder.Where(i => Page(i).Group == groupId).ToArray();
    public static string[] Titles => ByIndex.Select(page => Loc.T(page.Zh, page.En)).ToArray();
    public static string Title(int index) => Loc.T(Page(index).Zh, Page(index).En);
    public static string GroupTitle(string id) { var group = Groups.First(g => g.Id == id); return Loc.T(group.Zh, group.En); }
    public static string Icon(int index) => Page(index).Icon;
}
