using BrimDeck.Core;

internal static class ReleaseNotesCatalogTests
{
    public static void Run(Action<string, bool> check)
    {
        var entries = new[]
        {
            new ReleaseEntry("1.4.2", ReleaseHistory.Parse(
                "<!-- lang: zh-CN -->\n新功能\n- 通知新增“回弹”形态。\n- Agent 会话支持 WSL。\n- 音乐页新增播放器音量按钮。\n改进\n- CPU、内存、GPU 资源占用降低。\n- 剪贴板支持备注搜索。\n修复\n- 修复黑爵鼠标读不到电量。\n- 修复天气预警重复提醒。\n<!-- lang: en-US -->\nNew\n- New Rebound motion for notices.\nFixes\n- Fixed weather warning repeating.\n")),
            new ReleaseEntry("1.4.1", ReleaseHistory.Parse(
                "<!-- lang: zh-CN -->\n新功能\n- 计划页支持待办。\n")),
        };

        var zh = ReleaseNotesCatalog.Build(entries, "zh-CN");
        check("ReleaseNotesCatalog: only non-empty categories emitted", zh.All(c => c.Count > 0 && c.Modules.Count > 0) && zh.Count == 4);
        check("ReleaseNotesCatalog: category counts match sum of module items", zh.All(c => c.Count == c.Modules.Sum(m => m.Items.Count)));

        var newCat = zh.First(c => c.Id == ReleaseNotesCatalog.CatNew);
        check("ReleaseNotesCatalog: classifies new items across versions with version tags",
            newCat.Count == 4
            && newCat.Modules.Any(m => m.Id == "notices" && m.Items.Any(i => i.Version == "v1.4.2"))
            && newCat.Modules.Any(m => m.Id == "agents")
            && newCat.Modules.Any(m => m.Id == "music")
            && newCat.Modules.Any(m => m.Id == "planner" && m.Items.Any(i => i.Version == "v1.4.1")));

        var perfCat = zh.First(c => c.Id == ReleaseNotesCatalog.CatPerf);
        check("ReleaseNotesCatalog: separates performance improvements from general improvements", perfCat.Count == 1);

        var fixCat = zh.First(c => c.Id == ReleaseNotesCatalog.CatFix);
        check("ReleaseNotesCatalog: routes device and weather fixes accurately",
            fixCat.Count == 2 && fixCat.Modules.Any(m => m.Id == "devices") && fixCat.Modules.Any(m => m.Id == "weather"));

        var en = ReleaseNotesCatalog.Build(entries, "en-US");
        check("ReleaseNotesCatalog: supports English labels and suppresses empty categories",
            en.Count == 2 && en[0].Label == "New features" && en[1].Label == "Bug fixes");

        var bundled = ReleaseNotesCatalog.Build(ReleaseHistory.Shown(ReleaseHistory.Bundled, "1.4.2", false), "zh-CN");
        check("ReleaseNotesCatalog: parses real bundled release notes cleanly", bundled.Count >= 3 && bundled.Sum(c => c.Count) >= 20);

        check("ReleaseNotesCatalog: empty input yields empty catalog", ReleaseNotesCatalog.Build([], "zh-CN").Count == 0);
    }
}
