using BrimDeck.Core;

internal static class FontTests
{
    public static void Run(string root, Action<string, bool> check)
    {
        string[] bad = ["Inter, Arial", "a;b", "\"Inter\"", "'Inter'", "pack://application:,,,/x#Inter", "./Fonts/#Inter", "C:\\Fonts\\Inter", "a/b", "Inter\u0001",
            "<b>", "x|y", "wild*", "what?", new string('A', UiFonts.MaxNameLength + 1)];
        check("Invalid or multi-family font strings normalize to empty and fall back to default chain",
            bad.All(name => UiFonts.Normalize(name) == "" && UiFonts.Chain(UiFontRole.Panel, name) == UiFonts.DefaultChain(UiFontRole.Panel)));
        check("Symbol/icon families are filtered out while ordinary text families are accepted",
            new[] { "Wingdings", "Webdings 2", "Segoe MDL2 Assets", "Segoe Fluent Icons", "Symbol" }.All(UiFonts.IsSymbolFamily)
            && !new[] { "Segoe UI", "Verdana", "微软雅黑", "Symbolic Sans", "" }.Any(UiFonts.IsSymbolFamily));

        var store = new SettingsStore(Path.Combine(root, "font-setting"), "0.1.0");
        Directory.CreateDirectory(store.DirectoryPath);
        File.WriteAllText(store.FilePath, """{"AppVersion":"0.1.0","Width":900}""");
        bool legacyDefault = store.Load().UiFont == "HarmonyOS Sans SC" && store.Load().Width == 900;
        var chosen = store.Load(); chosen.UiFont = "Inter"; store.Save(chosen);
        bool savedInter = File.ReadAllText(store.FilePath).Contains("\"UiFont\": \"Inter\"") && new SettingsStore(store.DirectoryPath, "0.1.0").Load().UiFont == "Inter";
        File.WriteAllText(store.FilePath, """{"AppVersion":"0.1.0","UiFont":"Inter, Arial"}""");
        bool badCleared = store.Load().UiFont == "";
        File.WriteAllText(store.FilePath, """{"AppVersion":"0.1.0","UiFont":null}""");
        check("UiFont loads the default for legacy files, empty for invalid/null ones, and persists valid selections",
            legacyDefault && savedInter && badCleared && store.Load().UiFont == "");

        File.WriteAllText(store.FilePath, """{"AppVersion":"0.1.0","UiFont":"Inter"}""");
        bool defaultOn = new DeckSettings().SettingsFollowsFont && store.Load().SettingsFollowsFont;
        var follows = store.Load(); follows.SettingsFollowsFont = false; store.Save(follows);
        check("SettingsFollowsFont defaults to true and survives save, load and copy",
            defaultOn && !new SettingsStore(store.DirectoryPath, "0.1.0").Load().SettingsFollowsFont && !follows.Copy().SettingsFollowsFont);
    }
}
