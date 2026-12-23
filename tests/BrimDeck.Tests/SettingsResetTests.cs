using BrimDeck.Core;

public static class SettingsResetTests
{
    public static void Run(Action<string, bool> check)
    {
        var d = new DeckSettings();
        check("Reset: resettable pages match the settings whitelist",
            SettingsReset.CanReset(0) && SettingsReset.CanReset(1) && SettingsReset.CanReset(8) && SettingsReset.CanReset(11) && SettingsReset.CanReset(21)
            && !SettingsReset.CanReset(4) && !SettingsReset.CanReset(7) && !SettingsReset.CanReset(10) && !SettingsReset.CanReset(14)
            && !SettingsReset.CanReset(16) && !SettingsReset.CanReset(18) && !SettingsReset.CanReset(22) && !SettingsReset.CanReset(24));

        // General (0): BackgroundWindows and the other page-owned fields go back to defaults.
        var g = new DeckSettings { BackgroundWindows = false, ShowTrayIcon = false, Theme = SettingsTheme.Light, AlwaysOnTop = false, ForceTopmost = false,
            ClickThrough = true, ClickThroughPanel = false, WindowCapture = true, MemoryMode = MemoryMode.Saver, LaunchAtStartup = true };
        SettingsReset.Apply(g, 0);
        check("Reset general: BackgroundWindows restored", g.BackgroundWindows == d.BackgroundWindows && g.BackgroundWindows);
        check("Reset general: launch/tray/theme/topmost/capture restored",
            !g.LaunchAtStartup && g.ShowTrayIcon == d.ShowTrayIcon && g.Theme == d.Theme && g.AlwaysOnTop == d.AlwaysOnTop
            && g.ForceTopmost == d.ForceTopmost && !g.ClickThrough && g.ClickThroughPanel == d.ClickThroughPanel && g.WindowCapture == d.WindowCapture);
        check("Reset general: memory mode restored", g.MemoryMode == d.MemoryMode);

        // Collapsed view (1): collapsed sizes and clock style.
        var c = new DeckSettings { NotchWidth = 1, CapsuleWidth = 1, LineLength = 1, ClockStyle = ClockStyle.Digits };
        SettingsReset.Apply(c, 1);
        check("Reset collapsed: sizes and clock restored", c.NotchWidth == d.NotchWidth && c.CapsuleWidth == d.CapsuleWidth && c.LineLength == d.LineLength && c.ClockStyle == d.ClockStyle);

        // Expanded view (2): mouse wheel (off by default) and sizes.
        var e = new DeckSettings { MouseWheel = MouseWheelAction.Volume, WeatherWidth = 1 };
        SettingsReset.Apply(e, 2);
        check("Reset expanded: wheel and sizes restored", e.MouseWheel == MouseWheelAction.None && e.WeatherWidth == d.WeatherWidth);

        // Hotkeys (11).
        var h = new DeckSettings(); h.SetHotkey(HotkeyKind.Hide, "Ctrl+Alt+H");
        SettingsReset.Apply(h, 11);
        check("Reset hotkeys: shortcuts restored", h.Hotkey(HotkeyKind.Hide) == d.Hotkey(HotkeyKind.Hide));

        // Theme (8).
        var t = new DeckSettings { PanelTheme = "light", ClockStyle = ClockStyle.Digits };
        SettingsReset.Apply(t, 8);
        check("Reset theme: panel theme and clock restored", t.PanelTheme == d.PanelTheme && t.ClockStyle == d.ClockStyle);

        // Monitor (9), devices (12), phrases (13), shelf layout (17), music style (5), players (6), quota (3).
        var mon = new DeckSettings { MonitorShowFree = !d.MonitorShowFree }; SettingsReset.Apply(mon, 9);
        check("Reset monitor: custom cards and switches restored", mon.ExpandedCardOrder.Count == 0 && mon.MonitorShowFree == d.MonitorShowFree);
        var dev = new DeckSettings { DeviceLowPercent = 1, DeviceFigures = !d.DeviceFigures }; SettingsReset.Apply(dev, 12);
        check("Reset devices: thresholds restored", dev.DeviceLowPercent == d.DeviceLowPercent && dev.DeviceFigures == d.DeviceFigures);
        var ph = new DeckSettings(); ph.ClipboardExcluded = ["x"]; SettingsReset.Apply(ph, 13);
        check("Reset phrases: excluded apps restored", ph.ClipboardExcluded.Count == 0);
        var sh = new DeckSettings { ShelfMiddleSwitch = !d.ShelfMiddleSwitch }; SettingsReset.Apply(sh, 17);
        check("Reset shelf layout: switches restored", sh.ShelfMiddleSwitch == d.ShelfMiddleSwitch);
        var mu = new DeckSettings { EqualizerAlways = !d.EqualizerAlways }; SettingsReset.Apply(mu, 5);
        check("Reset music style: equalizer restored", mu.EqualizerAlways == d.EqualizerAlways);
        var pl = new DeckSettings { NeteaseAutoFullControl = !d.NeteaseAutoFullControl }; SettingsReset.Apply(pl, 6);
        check("Reset players: full control restored", pl.NeteaseAutoFullControl == d.NeteaseAutoFullControl);
        var q = new DeckSettings { QuotaAlerts = !d.QuotaAlerts }; SettingsReset.Apply(q, 3);
        check("Reset quota: alerts restored", q.QuotaAlerts == d.QuotaAlerts);

        // Notices (19), applications (20), agents (21), agenda (23).
        var n = new DeckSettings { NoticeHoverStays = !d.NoticeHoverStays, NoticeStaySeconds = 99 }; SettingsReset.Apply(n, 19);
        check("Reset notices: hover and stay restored", n.NoticeHoverStays == d.NoticeHoverStays && n.NoticeStaySeconds == d.NoticeStaySeconds);
        var apps = new DeckSettings(); apps.NoticeApps = []; SettingsReset.Apply(apps, 20);
        check("Reset notice apps: default list restored", apps.NoticeApps.Count == DeckSettings.DefaultNoticeApps().Count);
        var ag = new DeckSettings(); ag.AgentApprovalsHeld.Add("x"); ag.AgentStyleOf["x"] = "y"; SettingsReset.Apply(ag, 21);
        check("Reset agents: held approvals and style map restored", ag.AgentApprovalsHeld.Count == 0 && ag.AgentStyleOf.Count == 0);
        var cal = new DeckSettings { AgendaAddAtTop = !d.AgendaAddAtTop }; SettingsReset.Apply(cal, 23);
        check("Reset agenda: habits restored", cal.AgendaAddAtTop == d.AgendaAddAtTop);

        // Non-resettable pages leave settings untouched.
        var keep = new DeckSettings { BackgroundWindows = false, ShowTrayIcon = false };
        SettingsReset.Apply(keep, 16); SettingsReset.Apply(keep, 24); SettingsReset.Apply(keep, 7);
        check("Reset non-resettable page: nothing changes", !keep.BackgroundWindows && !keep.ShowTrayIcon);
    }
}
