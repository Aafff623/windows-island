namespace BrimDeck.Core;

// Structured changelog model powering the Magpie-inspired dual-pane release notes dialog.
// Parses real ReleaseEntry markdown into non-empty categories -> module sub-anchors -> items with source version tags.
public sealed record ReleaseNoteItem(string Version, string Text, string CategoryId, string ModuleId);

public sealed record ReleaseNoteModule(string Id, string Label, IReadOnlyList<ReleaseNoteItem> Items);

public sealed record ReleaseNoteCategory(string Id, string Label, int Count, IReadOnlyList<ReleaseNoteModule> Modules);

public static class ReleaseNotesCatalog
{
    public const string CatNew = "new";
    public const string CatPerf = "perf";
    public const string CatFix = "fix";
    public const string CatImprove = "improve";
    public const string CatUpdate = "update";

    private static readonly string[] CategoryOrder = [CatNew, CatPerf, CatFix, CatImprove, CatUpdate];

    private static readonly string[] ModuleOrder =
    [
        "notices", "agents", "music", "weather", "planner", "clipboard",
        "usage", "devices", "monitor", "appearance", "settings", "other",
    ];

    public static IReadOnlyList<ReleaseNoteCategory> Build(IEnumerable<ReleaseEntry> entries, string language)
    {
        bool en = language.StartsWith("en", StringComparison.OrdinalIgnoreCase);
        var buckets = new Dictionary<string, Dictionary<string, List<ReleaseNoteItem>>>(StringComparer.Ordinal);

        foreach (var entry in entries)
        {
            string displayVer = entry.Version.StartsWith('v') ? entry.Version : "v" + entry.Version;
            string body = entry.Notes.For(language);
            if (string.IsNullOrWhiteSpace(body)) continue;

            string currentHeading = "";
            foreach (var raw in body.Replace("\r\n", "\n").Split('\n'))
            {
                string content = raw.Trim();
                if (content.Length == 0) continue;

                if (content.StartsWith("- ", StringComparison.Ordinal) || content.StartsWith("* ", StringComparison.Ordinal))
                {
                    string text = content[2..].Trim();
                    if (text.Length == 0) continue;

                    string catId = ClassifyCategory(currentHeading, text);
                    string modId = ClassifyModule(text);
                    if (!buckets.TryGetValue(catId, out var modMap))
                        buckets[catId] = modMap = new(StringComparer.Ordinal);
                    if (!modMap.TryGetValue(modId, out var list))
                        modMap[modId] = list = [];
                    list.Add(new ReleaseNoteItem(displayVer, text, catId, modId));
                }
                else
                {
                    currentHeading = content.TrimStart('#').Trim();
                }
            }
        }

        var result = new List<ReleaseNoteCategory>();
        foreach (var catId in CategoryOrder)
        {
            if (!buckets.TryGetValue(catId, out var modMap) || modMap.Count == 0) continue;
            var modules = new List<ReleaseNoteModule>();
            int total = 0;
            foreach (var modId in ModuleOrder)
            {
                if (!modMap.TryGetValue(modId, out var items) || items.Count == 0) continue;
                total += items.Count;
                modules.Add(new ReleaseNoteModule(modId, ModuleLabel(modId, en), items));
            }
            if (total > 0)
                result.Add(new ReleaseNoteCategory(catId, CategoryLabel(catId, en), total, modules));
        }

        return result;
    }

    public static string CategoryLabel(string id, bool en) => id switch
    {
        CatNew => en ? "New features" : "新增功能",
        CatPerf => en ? "Performance" : "性能改进",
        CatFix => en ? "Bug fixes" : "错误修复",
        CatImprove => en ? "Improvements" : "优化调整",
        _ => en ? "Updates" : "更新",
    };

    public static string ModuleLabel(string id, bool en) => id switch
    {
        "notices" => en ? "Notices" : "通知",
        "agents" => en ? "Agent" : "Agent",
        "music" => en ? "Music" : "音乐",
        "weather" => en ? "Weather" : "天气",
        "planner" => en ? "Planner" : "计划",
        "clipboard" => en ? "Clipboard" : "剪贴板",
        "usage" => en ? "Usage" : "用量",
        "devices" => en ? "Devices" : "设备",
        "monitor" => en ? "Monitor" : "监控",
        "appearance" => en ? "Appearance" : "外观",
        "settings" => en ? "Settings" : "设置",
        _ => en ? "Other" : "其他",
    };

    public static string ClassifyCategory(string heading, string text)
    {
        string h = heading.ToLowerInvariant();
        string t = text.ToLowerInvariant();

        if (ContainsAny(h, "修复", "fix", "bug", "修正", "解决")) return CatFix;
        if (ContainsAny(h, "性能", "perf", "performance")) return CatPerf;
        if (ContainsAny(h, "新功能", "新增", "new", "feature")) return CatNew;
        if (ContainsAny(h, "改进", "优化", "调整", "improv", "polish", "change"))
        {
            if (ContainsAny(t, "cpu", "内存", "gpu", "帧率", "占用降低", "lower cpu", "memory", "frame rate", "省电", "节省", "更快", "更流畅"))
                return CatPerf;
            return CatImprove;
        }

        if (ContainsAny(t, "修复", "修正", "fix", "fixed", "解决", "bug")) return CatFix;
        if (ContainsAny(t, "cpu", "内存", "gpu", "占用降低", "lower cpu", "frame rate", "帧率")) return CatPerf;
        if (ContainsAny(t, "优化", "改进", "调整", "improv", "polish")) return CatImprove;
        if (ContainsAny(t, "新增", "支持", "new ", "added", "supports")) return CatNew;
        return CatUpdate;
    }

    public static string ClassifyModule(string text)
    {
        string t = text.ToLowerInvariant();
        if (ContainsAny(t, "agent", "codex", "opencode", "deepseek", "wsl", "hook", "brim ", "mimo", "workbuddy", "trae", "cursor", "qwenwork", "grok", "审批"))
            return "agents";
        if (ContainsAny(t, "通知", "微信", "邮箱", "邮件", "qq mail", "qq 邮箱", "未读", "回弹", "辉光", "notice", "wechat", "mail", "email", "unread", "rebound", "glow"))
            return "notices";
        if (ContainsAny(t, "音乐", "播放器", "歌词", "进度条", "音量", "cloudy", "qq music", "qq 音乐", "酷狗", "网易", "纯音乐", "music", "player", "lyric", "volume", "instrumental"))
            return "music";
        if (ContainsAny(t, "天气", "预警", "点阵天空", "降雨", "降水", "实况", "小米", "weather", "dot matrix", "dot-matrix", "warning", "forecast", "xiaomi"))
            return "weather";
        if (ContainsAny(t, "计划", "日程", "待办", "便签", "caldav", ".ics", "plan page", "event", "to-do", "todo", "daily note"))
            return "planner";
        if (ContainsAny(t, "剪贴板", "常用语", "中转", "表情", "符号", "截图", "clipboard", "emoji", "symbol", "shelf", "file transfer", "screenshot"))
            return "clipboard";
        if (ContainsAny(t, "配额", "用量", "余额", "quota", "usage"))
            return "usage";
        if (ContainsAny(t, "电池", "电量", "黑爵", "鼠标", "键盘", "耳机", "mchose", "ajazz", "battery", "headset", "mouse", "keyboard", "device"))
            return "devices";
        if (ContainsAny(t, "cpu", "gpu", "内存", "硬盘", "温度", "帧率", "资源占用", "回收内存", "free memory", "resource use", "memory", "drive", "temperature", "frame rate"))
            return "monitor";
        if (ContainsAny(t, "透明度", "主题", "把手", "指示条", "刘海", "胶囊", "收起栏", "收起形态", "模糊", "圆角", "tooltip", "blurry", "transparency", "theme", "handle", "indicator", "notch", "capsule", "collapsed", "expanded panel", "flicker"))
            return "appearance";
        if (ContainsAny(t, "设置", "数据位置", "数据存储", "数据文件夹", "卸载", "备份", "setting", "data folder", "uninstall", "backup"))
            return "settings";
        return "other";
    }

    private static bool ContainsAny(string haystack, params string[] needles)
    {
        foreach (var needle in needles)
            if (haystack.Contains(needle, StringComparison.Ordinal)) return true;
        return false;
    }
}
