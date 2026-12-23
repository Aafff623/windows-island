using System.Runtime.InteropServices;
using BrimDeck.Core;

namespace BrimDeck;

// M8c: Real Win32 lock-key snapshot reader for the optional collapsed input status lamp.
internal static class InputStatusReader
{
    private const int VK_CAPITAL = 0x14;
    private const int VK_NUMLOCK = 0x90;
    private const int VK_SCROLL = 0x91;

    [DllImport("user32.dll")]
    private static extern short GetKeyState(int nVirtKey);

    public static InputStatusSnapshot Read()
    {
        try
        {
            bool caps = (GetKeyState(VK_CAPITAL) & 1) != 0;
            bool num = (GetKeyState(VK_NUMLOCK) & 1) != 0;
            bool scr = (GetKeyState(VK_SCROLL) & 1) != 0;
            bool? zh = null;
            try
            {
                var lang = System.Windows.Input.InputLanguageManager.Current.CurrentInputLanguage;
                if (lang is not null) zh = lang.Name.StartsWith("zh", StringComparison.OrdinalIgnoreCase);
            }
            catch { }
            return new InputStatusSnapshot(zh, caps, num, scr);
        }
        catch
        {
            return new InputStatusSnapshot(null, null, null, null);
        }
    }
}
