using System.IO;
using System.Runtime.InteropServices;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using BrimDeck.Core;

namespace BrimDeck;

// Reads the desktop wallpaper path (or an image file/bytes) and extracts a WCAG-safe dynamic accent color.
internal static class WallpaperColor
{
    private const uint SPI_GETDESKWALLPAPER = 0x0073;

    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool SystemParametersInfo(uint uiAction, uint uiParam, char[] pvParam, uint fWinIni);

    public static string? GetDesktopWallpaperPath()
    {
        try
        {
            var buffer = new char[520];
            if (!SystemParametersInfo(SPI_GETDESKWALLPAPER, (uint)buffer.Length, buffer, 0)) return null;
            int nul = Array.IndexOf(buffer, '\0');
            string path = nul >= 0 ? new string(buffer, 0, nul) : new string(buffer);
            return File.Exists(path) ? path : null;
        }
        catch { return null; }
    }

    public static Task<string> ExtractFromWallpaperAsync(bool darkBackground)
        => Task.Run(() =>
        {
            string? path = GetDesktopWallpaperPath();
            if (path is null) return darkBackground ? DynamicColor.DefaultDarkAccent : DynamicColor.DefaultLightAccent;
            return ExtractFromFile(path, darkBackground);
        });

    public static string ExtractFromFile(string path, bool darkBackground)
    {
        try
        {
            if (!File.Exists(path)) return darkBackground ? DynamicColor.DefaultDarkAccent : DynamicColor.DefaultLightAccent;
            using var stream = File.OpenRead(path);
            return ExtractFromStream(stream, darkBackground);
        }
        catch { return darkBackground ? DynamicColor.DefaultDarkAccent : DynamicColor.DefaultLightAccent; }
    }

    public static string ExtractFromBytes(byte[]? bytes, bool darkBackground)
    {
        if (bytes is null || bytes.Length == 0) return darkBackground ? DynamicColor.DefaultDarkAccent : DynamicColor.DefaultLightAccent;
        try
        {
            using var stream = new MemoryStream(bytes, writable: false);
            return ExtractFromStream(stream, darkBackground);
        }
        catch { return darkBackground ? DynamicColor.DefaultDarkAccent : DynamicColor.DefaultLightAccent; }
    }

    private static string ExtractFromStream(Stream stream, bool darkBackground)
    {
        var decoder = BitmapDecoder.Create(stream, BitmapCreateOptions.IgnoreColorProfile, BitmapCacheOption.OnLoad);
        if (decoder.Frames.Count == 0) return darkBackground ? DynamicColor.DefaultDarkAccent : DynamicColor.DefaultLightAccent;
        BitmapSource frame = decoder.Frames[0];
        double scale = Math.Min(1.0, 64.0 / Math.Max(1, Math.Max(frame.PixelWidth, frame.PixelHeight)));
        if (scale < 1.0)
        {
            frame = new TransformedBitmap(frame, new ScaleTransform(scale, scale));
        }
        if (frame.Format != PixelFormats.Bgra32)
        {
            frame = new FormatConvertedBitmap(frame, PixelFormats.Bgra32, null, 0);
        }
        int width = frame.PixelWidth;
        int height = frame.PixelHeight;
        int stride = width * 4;
        var pixels = new byte[stride * height];
        frame.CopyPixels(pixels, stride, 0);
        return DynamicColor.ExtractAccent(pixels, width, height, darkBackground);
    }
}
