using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Interop;

namespace BrimDeck.Native;

// H9: Screenshot/screen-recording exclusion via SetWindowDisplayAffinity(WDA_EXCLUDEFROMCAPTURE).
// Supported on Windows 10 2004 (build 19041) and later; reports explicit reason on failure so caller falls back cleanly.
internal static class CaptureExclude
{
    private const uint WDA_NONE = 0x00000000;
    private const uint WDA_EXCLUDEFROMCAPTURE = 0x00000011;

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool SetWindowDisplayAffinity(IntPtr hwnd, uint affinity);

    public static bool IsOsSupported =>
        OperatingSystem.IsWindowsVersionAtLeast(10, 0, 19041);

    public static (bool Ok, string? ErrorReason) Apply(Window window, bool exclude)
    {
        if (exclude && !IsOsSupported)
            return (false, "Requires Windows 10 2004 (19041) or later");

        var hwnd = new WindowInteropHelper(window).Handle;
        if (hwnd == IntPtr.Zero)
            return (false, "Window handle is not initialized yet");

        uint affinity = exclude ? WDA_EXCLUDEFROMCAPTURE : WDA_NONE;
        if (!SetWindowDisplayAffinity(hwnd, affinity))
        {
            int err = Marshal.GetLastWin32Error();
            return (false, $"SetWindowDisplayAffinity failed (Win32 error {err})");
        }
        return (true, null);
    }
}
