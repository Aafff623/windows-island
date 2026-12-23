using System.Globalization;

namespace BrimDeck.Core;

// Dynamic accent color source for the floating island and preview swatch.
// Fixed (default) preserves the user's chosen panel theme and CC Switch warm-orange settings UI.
public enum DynamicColorSource
{
    Fixed = 0,
    Wallpaper = 1,
    Cover = 2,
}

// Lightweight dominant-accent extractor and WCAG contrast clamper (clean-room C# implementation,
// inspired by DotIsle's dynamic color UX, MIT License, Copyright (c) 2026 Heiamer).
public static class DynamicColor
{
    public const string DefaultDarkAccent = "#FB923C";
    public const string DefaultLightAccent = "#C2410C";

    // Extracts a vibrant, representative accent hex color from raw BGRA32 pixels (e.g. a downsampled
    // desktop wallpaper or album cover), clamped to meet minimum WCAG contrast against the target surface.
    public static string ExtractAccent(ReadOnlySpan<byte> bgra, int width, int height, bool darkBackground)
    {
        if (width <= 0 || height <= 0 || bgra.Length < width * height * 4)
            return darkBackground ? DefaultDarkAccent : DefaultLightAccent;

        // 24 hue buckets (15 degrees each) weighted by saturation and pleasant mid-range lightness.
        const int buckets = 24;
        double[] weight = new double[buckets];
        double[] sumR = new double[buckets];
        double[] sumG = new double[buckets];
        double[] sumB = new double[buckets];

        int stride = Math.Max(1, (width * height) / 4096);
        for (int i = 0; i < width * height; i += stride)
        {
            int o = i * 4;
            byte a = bgra[o + 3];
            if (a < 128) continue;
            double b = bgra[o] / 255.0;
            double g = bgra[o + 1] / 255.0;
            double r = bgra[o + 2] / 255.0;

            var (_, s, l) = RgbToHsl(r, g, b);
            // Ignore near-black, near-white, and desaturated grays.
            if (s < 0.16 || l < 0.10 || l > 0.92) continue;

            var (h, _, _) = RgbToHsl(r, g, b);
            int bucket = Math.Clamp((int)(h / 360.0 * buckets) % buckets, 0, buckets - 1);
            double midBoost = 1.0 - Math.Abs(l - 0.5) * 1.4;
            double w = s * s * Math.Max(0.25, midBoost);
            weight[bucket] += w;
            sumR[bucket] += r * w;
            sumG[bucket] += g * w;
            sumB[bucket] += b * w;
        }

        int best = -1;
        double bestWeight = 0;
        for (int i = 0; i < buckets; i++)
        {
            if (weight[i] > bestWeight)
            {
                bestWeight = weight[i];
                best = i;
            }
        }

        if (best < 0 || bestWeight <= 0.001)
            return darkBackground ? DefaultDarkAccent : DefaultLightAccent;

        double avgR = sumR[best] / bestWeight;
        double avgG = sumG[best] / bestWeight;
        double avgB = sumB[best] / bestWeight;
        var (hue, sat, lig) = RgbToHsl(avgR, avgG, avgB);
        sat = Math.Clamp(sat, 0.42, 0.85);
        lig = darkBackground ? Math.Clamp(lig, 0.58, 0.78) : Math.Clamp(lig, 0.28, 0.46);
        var (rr, gg, bb) = HslToRgb(hue, sat, lig);
        string hex = FormatHex(rr, gg, bb);
        return ClampContrast(hex, darkBackground ? "#1C1C1E" : "#FFFFFF", 4.5);
    }

    // Adjusts HSL lightness of hex until WCAG 2.1 contrast against backgroundHex is at least minRatio.
    public static string ClampContrast(string hex, string backgroundHex, double minRatio = 4.5)
    {
        if (!TryParseHex(hex, out var fg)) return hex;
        if (!TryParseHex(backgroundHex, out var bg)) return hex;
        if (ContrastRatio(fg.r, fg.g, fg.b, bg.r, bg.g, bg.b) >= minRatio)
            return FormatHex(fg.r, fg.g, fg.b);

        var (h, s, l) = RgbToHsl(fg.r, fg.g, fg.b);
        double bgLum = RelativeLuminance(bg.r, bg.g, bg.b);
        bool lighten = bgLum < 0.5;
        for (int step = 0; step < 40; step++)
        {
            l = lighten ? Math.Min(0.95, l + 0.02) : Math.Max(0.08, l - 0.02);
            var (r, g, b) = HslToRgb(h, s, l);
            if (ContrastRatio(r, g, b, bg.r, bg.g, bg.b) >= minRatio)
                return FormatHex(r, g, b);
        }
        return lighten ? "#F4F4F5" : "#18181B";
    }

    public static double ContrastRatio(string foregroundHex, string backgroundHex)
    {
        if (!TryParseHex(foregroundHex, out var fg) || !TryParseHex(backgroundHex, out var bg)) return 1.0;
        return ContrastRatio(fg.r, fg.g, fg.b, bg.r, bg.g, bg.b);
    }

    public static double ContrastRatio(double r1, double g1, double b1, double r2, double g2, double b2)
    {
        double l1 = RelativeLuminance(r1, g1, b1);
        double l2 = RelativeLuminance(r2, g2, b2);
        double hi = Math.Max(l1, l2);
        double lo = Math.Min(l1, l2);
        return (hi + 0.05) / (lo + 0.05);
    }

    public static double RelativeLuminance(double r, double g, double b)
    {
        static double Linear(double c) => c <= 0.03928 ? c / 12.92 : Math.Pow((c + 0.055) / 1.055, 2.4);
        return 0.2126 * Linear(r) + 0.7152 * Linear(g) + 0.0722 * Linear(b);
    }

    public static bool TryParseHex(string? hex, out (double r, double g, double b) rgb)
    {
        rgb = default;
        if (string.IsNullOrWhiteSpace(hex)) return false;
        var span = hex.AsSpan().Trim();
        if (span.StartsWith("#")) span = span[1..];
        if (span.Length != 6) return false;
        if (!byte.TryParse(span[0..2], NumberStyles.HexNumber, CultureInfo.InvariantCulture, out var r)
            || !byte.TryParse(span[2..4], NumberStyles.HexNumber, CultureInfo.InvariantCulture, out var g)
            || !byte.TryParse(span[4..6], NumberStyles.HexNumber, CultureInfo.InvariantCulture, out var b))
            return false;
        rgb = (r / 255.0, g / 255.0, b / 255.0);
        return true;
    }

    public static string FormatHex(double r, double g, double b)
    {
        byte R = (byte)Math.Clamp((int)Math.Round(r * 255.0), 0, 255);
        byte G = (byte)Math.Clamp((int)Math.Round(g * 255.0), 0, 255);
        byte B = (byte)Math.Clamp((int)Math.Round(b * 255.0), 0, 255);
        return $"#{R:X2}{G:X2}{B:X2}";
    }

    public static (double h, double s, double l) RgbToHsl(double r, double g, double b)
    {
        double max = Math.Max(r, Math.Max(g, b));
        double min = Math.Min(r, Math.Min(g, b));
        double d = max - min;
        double l = (max + min) * 0.5;
        if (d < 1e-6) return (0, 0, l);
        double s = l > 0.5 ? d / (2.0 - max - min) : d / (max + min);
        double h;
        if (Math.Abs(max - r) < 1e-6) h = ((g - b) / d + (g < b ? 6 : 0)) / 6.0;
        else if (Math.Abs(max - g) < 1e-6) h = ((b - r) / d + 2) / 6.0;
        else h = ((r - g) / d + 4) / 6.0;
        return (h * 360.0, s, l);
    }

    public static (double r, double g, double b) HslToRgb(double h, double s, double l)
    {
        if (s <= 1e-6) return (l, l, l);
        double q = l < 0.5 ? l * (1 + s) : l + s - l * s;
        double p = 2 * l - q;
        double hk = ((h % 360.0) + 360.0) % 360.0 / 360.0;
        return (HueToChannel(p, q, hk + 1.0 / 3.0), HueToChannel(p, q, hk), HueToChannel(p, q, hk - 1.0 / 3.0));
    }

    private static double HueToChannel(double p, double q, double t)
    {
        if (t < 0) t += 1;
        if (t > 1) t -= 1;
        if (t < 1.0 / 6.0) return p + (q - p) * 6.0 * t;
        if (t < 0.5) return q;
        if (t < 2.0 / 3.0) return p + (q - p) * (2.0 / 3.0 - t) * 6.0;
        return p;
    }
}
