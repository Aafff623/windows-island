using System.Collections.Concurrent;
using System.Globalization;
using System.IO;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using BrimDeck.Core;

namespace BrimDeck;

// Provider marks for the quota page and vendor marks for the model-price page. Built-in
// agent icons are reused where they exist; every other source gets a steady colored
// initial so no quota or vendor is left without a readable mark.
internal static class ProviderBrandIcons
{
    private static readonly Dictionary<string, string> Agents = new(StringComparer.OrdinalIgnoreCase)
    {
        ["claude"] = "claude", ["codex"] = "codex", ["antigravity"] = "antigravity", ["cursor"] = "cursor",
        ["kimi"] = "kimi", ["kimi-api"] = "kimi", ["opencode"] = "opencode", ["opencode-go"] = "opencode",
        ["commandcode"] = "commandcode", ["commandcode-api"] = "commandcode", ["dsh"] = "dsh", ["deepseek"] = "dsh"
    };
    private static readonly Dictionary<string, (string Name, string Key)> Vendors = new(StringComparer.OrdinalIgnoreCase)
    {
        ["anthropic"] = ("Anthropic", "claude"), ["openai"] = ("OpenAI", "codex"), ["google"] = ("Google", "antigravity"),
        ["cursor"] = ("Cursor", "cursor"), ["moonshotai"] = ("Moonshot", "kimi"), ["moonshot"] = ("Moonshot", "kimi"),
        ["deepseek"] = ("DeepSeek", "deepseek"), ["x-ai"] = ("xAI", "grok"), ["xai"] = ("xAI", "grok"),
        ["qwen"] = ("Qwen", "qwen"), ["alibaba"] = ("Alibaba", "qwen"), ["z-ai"] = ("Z.AI", "zai"), ["zhipu"] = ("Zhipu", "zai"),
        ["mistralai"] = ("Mistral", "mistral"), ["meta-llama"] = ("Meta", "meta"), ["cohere"] = ("Cohere", "cohere"),
        ["microsoft"] = ("Microsoft", "microsoft"), ["xiaomi"] = ("Xiaomi", "mimo"), ["moonshotai-cn"] = ("Moonshot", "kimi"),
        ["meta"] = ("Meta", "meta"), ["minimax"] = ("MiniMax", "minimax"), ["tencent"] = ("Tencent", "tencent"),
        ["nvidia"] = ("NVIDIA", "nvidia"), ["amazon"] = ("Amazon", "amazon"), ["thinkingmachines"] = ("Thinking Machines", "thinkingmachines"),
        ["aion-labs"] = ("Aion Labs", "aion-labs")
    };
    private static readonly ConcurrentDictionary<(string Text, string Color), ImageSource> Badges = new();
    private static readonly ConcurrentDictionary<string, ImageSource> Loaded = new(StringComparer.OrdinalIgnoreCase);
    private static int _preloading;

    // Decodes embedded provider PNG marks on a background thread into frozen BitmapImages so the Usage page never decodes on the UI thread.
    public static void Preload(IEnumerable<ProviderId> ids)
    {
        var keys = ids.Select(ProviderCatalog.Key).Distinct(StringComparer.OrdinalIgnoreCase).ToArray();
        if (keys.Length == 0 || Interlocked.CompareExchange(ref _preloading, 1, 0) != 0) return;
        _ = Task.Run(() =>
        {
            try
            {
                foreach (var key in keys)
                {
                    if (key == "pane") Load("BrimDeck.Brands.pane.png");
                    else if (Agents.TryGetValue(key, out string? agent) && !Loaded.ContainsKey("agent:" + agent) && AppBrandIcons.Read("agent-" + agent) is { } bytes)
                        FromBytes("agent:" + agent, bytes);
                }
            }
            catch { }
            finally { Volatile.Write(ref _preloading, 0); }
        });
    }

    public static ImageSource ForProvider(ProviderId id)
    {
        string key = ProviderCatalog.Key(id);
        if (key == "pane") return Load("BrimDeck.Brands.pane.png") ?? Badge("Pane", AppPresets.ThemeColor(id));
        if (Agents.TryGetValue(key, out string? agent))
        {
            string cacheKey = "agent:" + agent;
            if (Loaded.TryGetValue(cacheKey, out var cached)) return cached;
            if (AppBrandIcons.Read("agent-" + agent) is { } bytes)
                return FromBytes(cacheKey, bytes) ?? Badge(Initial(ProviderCatalog.Name(id)), AppPresets.ThemeColor(id));
        }
        return Badge(Initial(ProviderCatalog.Name(id)), AppPresets.ThemeColor(id));
    }

    public static string VendorName(string model) => Vendor(model).Name;

    public static ImageSource ForVendor(string model)
    {
        var (name, key) = Vendor(model);
        if (Agents.TryGetValue(key, out string? agent))
        {
            string cacheKey = "agent:" + agent;
            if (Loaded.TryGetValue(cacheKey, out var cached)) return cached;
            if (AppBrandIcons.Read("agent-" + agent) is { } bytes)
                return FromBytes(cacheKey, bytes) ?? Badge(Initial(name), ColorForVendor(key));
        }
        return Badge(Initial(name), ColorForVendor(key));
    }

    private static (string Name, string Key) Vendor(string model)
    {
        string clean = model.TrimStart('~');
        string prefix = clean.Split('/')[0].Trim().ToLowerInvariant();
        if (Vendors.TryGetValue(prefix, out var known)) return known;
        if (!clean.Contains('/'))
        {
            if (prefix.StartsWith("deepseek", StringComparison.Ordinal)) return ("DeepSeek", "deepseek");
            if (prefix.StartsWith("seed-", StringComparison.Ordinal)) return ("ByteDance", "doubao");
            if (prefix.StartsWith("kimi", StringComparison.Ordinal)) return ("Moonshot", "kimi");
            if (prefix.StartsWith("claude", StringComparison.Ordinal)) return ("Anthropic", "claude");
            if (prefix.StartsWith("gpt", StringComparison.Ordinal) || prefix.StartsWith("o1", StringComparison.Ordinal)
                || prefix.StartsWith("o3", StringComparison.Ordinal) || prefix.StartsWith("o4", StringComparison.Ordinal)) return ("OpenAI", "codex");
        }
        string name = prefix.Length > 0 ? char.ToUpperInvariant(prefix[0]) + prefix[1..] : "Other";
        return (name, prefix.Length > 0 ? prefix : "other");
    }

    private static string Initial(string name)
    {
        name = name.Trim();
        if (name.Length == 0) return "?";
        return char.IsHighSurrogate(name[0]) && name.Length > 1 ? name[..2] : name[..1].ToUpperInvariant();
    }

    private static string ColorForVendor(string key)
    {
        string[] palette = ["#9CB9FF", "#98DBB0", "#E5A385", "#E7A0D0", "#E5C890", "#7FD1C4", "#B9A8FF"];
        uint hash = 2166136261;
        foreach (char c in key.ToLowerInvariant()) hash = (hash ^ c) * 16777619;
        return palette[hash % (uint)palette.Length];
    }

    private static ImageSource Badge(string text, string color)
    {
        var key = (text, color);
        if (Badges.TryGetValue(key, out var ready)) return ready;
        const int side = 64;
        var visual = new DrawingVisual();
        using (var dc = visual.RenderOpen())
        {
            var fill = UI.Brush(color);
            dc.DrawRoundedRectangle(fill, null, new Rect(0, 0, side, side), 16, 16);
            var face = new FormattedText(text, CultureInfo.CurrentUICulture, FlowDirection.LeftToRight,
                new Typeface(Fonts.Text, FontStyles.Normal, FontWeights.SemiBold, FontStretches.Normal),
                text.Length > 1 ? 27 : 34, Brushes.White, 1);
            dc.DrawText(face, new Point((side - face.Width) / 2, (side - face.Height) / 2 - 1));
        }
        var bitmap = new RenderTargetBitmap(side, side, 96, 96, PixelFormats.Pbgra32);
        bitmap.Render(visual);
        bitmap.Freeze();
        if (Badges.Count >= 128) Badges.Clear();
        return Badges[key] = bitmap;
    }

    private static ImageSource? Load(string resource)
    {
        if (Loaded.TryGetValue(resource, out var ready)) return ready;
        using var stream = typeof(ProviderBrandIcons).Assembly.GetManifestResourceStream(resource);
        if (stream is null) return null;
        using var copy = new MemoryStream();
        stream.CopyTo(copy);
        return FromBytes(resource, copy.ToArray());
    }

    private static ImageSource? FromBytes(string key, byte[] bytes)
    {
        if (Loaded.TryGetValue(key, out var ready)) return ready;
        using var stream = new MemoryStream(bytes, writable: false);
        var image = new BitmapImage();
        image.BeginInit();
        image.CacheOption = BitmapCacheOption.OnLoad;
        image.StreamSource = stream;
        image.EndInit();
        image.Freeze();
        return Loaded[key] = image;
    }
}
