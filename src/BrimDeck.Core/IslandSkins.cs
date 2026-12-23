namespace BrimDeck.Core;

// M3: Lightweight island skins (Default Dark / Cream / Floating Cloud / Star Rain).
// Glass Lens (D3D12 screen capture + WGSL shaders) is explicitly excluded.
// Palette mapping avoids rewriting every control; animated skins stop redrawing when idle or hidden.
public sealed record IslandSkinTokens(
    string Id,
    string NameZh,
    string NameEn,
    string PaperHex,
    string InkHex,
    string MutedInkHex,
    string AccentHex,
    bool IsLight,
    bool UsesDynamicTint,
    bool UsesParticles,
    double TintFadeSeconds = 0.45);

public static class IslandSkins
{
    public const string DefaultId = "default";
    public const string CreamId = "cream";
    public const string FloatingCloudId = "floating-cloud";
    public const string StarRainId = "star-rain";

    public static readonly IReadOnlyList<IslandSkinTokens> All =
    [
        new(DefaultId, "默认深色", "Default dark", "#0E1116", "#F8FAFC", "#94A3B8", "#3B82F6", false, false, false),
        new(CreamId, "奶油暖白", "Cream", "#FFF3E4", "#3E2D20", "#846A56", "#F08A24", true, false, false),
        new(FloatingCloudId, "悬浮云", "Floating cloud", "#1D2430", "#F8FAFC", "#B8C4D6", "#60A5FA", false, true, false, 0.45),
        new(StarRainId, "星雨", "Star rain", "#090B10", "#F1F5F9", "#94A3B8", "#93C5FD", false, false, true),
    ];

    public static IslandSkinTokens Resolve(string? id) =>
        All.FirstOrDefault(s => string.Equals(s.Id, id, StringComparison.OrdinalIgnoreCase)) ?? All[0];

    public static int StarRainParticleCount(double widthPx) =>
        Math.Clamp((int)Math.Floor(widthPx / 5.5), 6, 33);

    public static bool ShouldAnimate(IslandSkinTokens skin, bool visible, bool idle) =>
        visible && !idle && (skin.UsesParticles || skin.UsesDynamicTint);
}
