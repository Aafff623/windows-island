using BrimDeck.Core.Agents;

namespace BrimDeck.Core;

// The per-page "restore defaults" specification. Kept with the settings model so the same rules can be unit-tested:
// each case lists exactly the fields a page owns; user data (categories, phrases, history, devices order, events) is kept.
public static class SettingsReset
{
    // Pages whose defaults can be restored (same set the old settings window whitelisted).
    public static readonly int[] Resettable = [0, 1, 2, 3, 5, 6, 8, 9, 11, 12, 13, 15, 17, 19, 20, 21, 23];

    public static bool CanReset(int page) => Array.IndexOf(Resettable, page) >= 0;

    // paletteOf maps a panel theme id to its palette (the settings window passes its live-theme resolver; tests use the built-in one).
    public static void Apply(DeckSettings s, int page, Func<string, PanelPalette>? paletteOf = null)
    {
        var defaults = new DeckSettings();
            switch(page)
            {
                case 0:s.LaunchAtStartup=false;s.ShowTrayIcon=defaults.ShowTrayIcon;s.BackgroundWindows=defaults.BackgroundWindows;s.MemoryMode=defaults.MemoryMode;s.Theme=defaults.Theme;s.Language=Loc.SystemLanguage();s.OpenDelay=defaults.OpenDelay;s.ClickToExpand=defaults.ClickToExpand;s.CloseDelay=defaults.CloseDelay;s.Animations=defaults.Animations;s.AnimationDuration=defaults.AnimationDuration;s.OpeningAnimation=defaults.OpeningAnimation;s.OpeningStyle=defaults.OpeningStyle;s.OpeningDurationMs=defaults.OpeningDurationMs;s.AlwaysOnTop=defaults.AlwaysOnTop;s.ForceTopmost=defaults.ForceTopmost;s.Maximized=defaults.Maximized;s.Borderless=defaults.Borderless;s.Exclusive=defaults.Exclusive;s.Occupied=defaults.Occupied;s.FullscreenRules=[];s.PanelScale=defaults.PanelScale;s.CompactSurfaceTransparency=defaults.CompactSurfaceTransparency;s.ExpandedSurfaceTransparency=defaults.ExpandedSurfaceTransparency;s.CompactRimTransparency=defaults.CompactRimTransparency;s.ExpandedRimTransparency=defaults.ExpandedRimTransparency;s.CompactContentTransparency=defaults.CompactContentTransparency;s.ExpandedContentTransparency=defaults.ExpandedContentTransparency;s.UiFont=defaults.UiFont;s.SettingsFollowsFont=defaults.SettingsFollowsFont;
                    s.ClickThrough=defaults.ClickThrough;s.ClickThroughPanel=defaults.ClickThroughPanel;s.ClickThroughKeyboard=defaults.ClickThroughKeyboard;s.WindowCapture=defaults.WindowCapture;break;
                case /*HotkeysPage*/11:foreach(var kind in Enum.GetValues<HotkeyKind>())s.SetHotkey(kind,defaults.Hotkey(kind));break;
                case 1:{var palette=PaletteOf(s.PanelTheme,paletteOf);s.Style=defaults.Style;s.LineOpens=defaults.LineOpens;s.NotchSummary=defaults.NotchSummary;s.NotchMusic=defaults.NotchMusic;s.CapsuleSummary=defaults.CapsuleSummary;s.CapsuleMusic=defaults.CapsuleMusic;s.MusicIndicatorProgress=defaults.MusicIndicatorProgress;
                    s.QuotaRingNames=defaults.QuotaRingNames;s.QuotaRingLabels=defaults.QuotaRingLabels;s.QuotaRingFigures=defaults.QuotaRingFigures;s.QuotaRingResets=defaults.QuotaRingResets;
                    s.NotchEqualizer=defaults.NotchEqualizer;s.CapsuleEqualizer=defaults.CapsuleEqualizer;s.NotchClock=defaults.NotchClock;s.CapsuleClock=defaults.CapsuleClock;s.ClockStyle=defaults.ClockStyle;s.ClockColor=defaults.ClockColor;s.ClockCustomColor=defaults.ClockCustomColor;s.ClockGradient=[.. palette.ClockGradients[0].Stops];s.Clock24Hour=defaults.Clock24Hour;s.ClockSeconds=defaults.ClockSeconds;s.ClockDate=defaults.ClockDate;s.ClockDatePosition=defaults.ClockDatePosition;s.ClockDateFormat=defaults.ClockDateFormat;s.ClockWeekday=defaults.ClockWeekday;CopyCollapsedSize(s,defaults);s.GripDoubleClick=defaults.GripDoubleClick;
                    s.NotchMonitor=defaults.NotchMonitor;s.CapsuleMonitor=defaults.CapsuleMonitor;s.NotchWeather=defaults.NotchWeather;s.CapsuleWeather=defaults.CapsuleWeather;s.NotchDevices=defaults.NotchDevices;s.CapsuleDevices=defaults.CapsuleDevices;s.NotchOrder=defaults.NotchOrder;s.CapsuleOrder=defaults.CapsuleOrder;s.NotchTransfer=defaults.NotchTransfer;s.CapsuleTransfer=defaults.CapsuleTransfer;s.NotchNotices=defaults.NotchNotices;s.CapsuleNotices=defaults.CapsuleNotices;s.NotchAgenda=defaults.NotchAgenda;s.CapsuleAgenda=defaults.CapsuleAgenda;
                    // The clock goes back to the one the panel theme suggests, as choosing the theme gives.
                    PanelThemes.ApplyClock(palette,s);break;}
                case 2:s.WeatherPage=defaults.WeatherPage;s.WeatherWidth=defaults.WeatherWidth;s.WeatherHeight=defaults.WeatherHeight;s.WeatherDotWidth=defaults.WeatherDotWidth;s.WeatherDotHeight=defaults.WeatherDotHeight;s.UsagePage=true;s.MusicPage=defaults.MusicPage;s.DefaultPage=defaults.DefaultPage;s.RightClickSettings=defaults.RightClickSettings;s.PanelHandles=defaults.PanelHandles;s.Width=defaults.Width;s.Height=defaults.Height;s.QuickSize=null;s.MusicWidth=defaults.MusicWidth;s.MusicHeight=defaults.MusicHeight;s.MouseWheel=defaults.MouseWheel;s.ExpandAtPointer=defaults.ExpandAtPointer;
                    s.MonitorPage=defaults.MonitorPage;s.MonitorWidth=defaults.MonitorWidth;s.MonitorHeight=defaults.MonitorHeight;s.PageOrder=defaults.PageOrder;
                    s.ClipboardPage=defaults.ClipboardPage;s.ClipboardWidth=defaults.ClipboardWidth;s.ClipboardHeight=defaults.ClipboardHeight;
                    s.DevicesPage=defaults.DevicesPage;s.DevicesWidth=defaults.DevicesWidth;s.DevicesHeight=defaults.DevicesHeight;
                    s.AgendaPage=defaults.AgendaPage;s.AgendaWidth=defaults.AgendaWidth;s.AgendaHeight=defaults.AgendaHeight;
                    s.NoticesPage=defaults.NoticesPage;s.NoticesWidth=defaults.NoticesWidth;s.NoticesHeight=defaults.NoticesHeight;s.NoticeListShare=defaults.NoticeListShare;break;
                case /*MonitorSettingsPage*/9:s.MonitorPalette=defaults.MonitorPalette;s.MonitorCustomColors=defaults.MonitorCustomColors;s.CompactWarningColor=null;s.CompactCriticalColor=null;s.CoreDisplay=defaults.CoreDisplay;s.CoreMatrixColumns=defaults.CoreMatrixColumns;s.ExpandedCustomCards=defaults.ExpandedCustomCards;s.ExpandedCardOrder=[];s.MonitorProcesses=defaults.MonitorProcesses;s.MonitorSort=defaults.MonitorSort;s.MonitorMain=defaults.MonitorMain;
                    s.ExpandedGridTiles=null;
                    s.CompactMonitor=defaults.CompactMonitor;s.CompactMonitorItems=defaults.CompactMonitorItems;s.CompactReadings=defaults.CompactReadings;s.NotchAutoWidth=defaults.NotchAutoWidth;s.CapsuleAutoWidth=defaults.CapsuleAutoWidth;s.MonitorTemperatures=defaults.MonitorTemperatures;s.MonitorStorage=defaults.MonitorStorage;s.MonitorPower=defaults.MonitorPower;s.MonitorFrames=defaults.MonitorFrames;s.ExpandedTable=null;s.MonitorGpuUsage=defaults.MonitorGpuUsage;s.MonitorTrafficPeriod=defaults.MonitorTrafficPeriod;s.MonitorShowFree=defaults.MonitorShowFree;break;
                // The devices' order, names and switches stay; the page and its size are Expanded view's (case 2).
                case /*DevicesSettingsPage*/12:s.DeviceLowPercent=defaults.DeviceLowPercent;s.DeviceWarningPercent=defaults.DeviceWarningPercent;s.DeviceFigures=defaults.DeviceFigures;s.DeviceBatteryEstimates=defaults.DeviceBatteryEstimates;s.DeviceConnectNotice=defaults.DeviceConnectNotice;s.DeviceBatteryNotice=defaults.DeviceBatteryNotice;break;
                case /*ShelfLayoutSettingsPage*/17:s.ShelfShown=defaults.ShelfShown;s.ShelfArrangement=defaults.ShelfArrangement;s.ShelfSameSideStack=defaults.ShelfSameSideStack;s.ShelfFileShare=defaults.ShelfFileShare;s.ShelfStripWheelSwitch=defaults.ShelfStripWheelSwitch;s.ShelfMiddleSwitch=defaults.ShelfMiddleSwitch;s.ShelfSwipeSwitch=defaults.ShelfSwipeSwitch;break;
                // The categories and phrases are the user's own data, not settings; the other page has nothing to restore.
                case /*ClipboardSettingsPage*/13:s.ClipboardRecord=defaults.ClipboardRecord;s.ClipboardCopyNotice=defaults.ClipboardCopyNotice;s.ClipboardClickCopyOnly=defaults.ClipboardClickCopyOnly;s.ClipboardExcluded=[];s.ClipboardKeepHistory=defaults.ClipboardKeepHistory;s.ClipboardKeepFor=defaults.ClipboardKeepFor;break;
                // The current theme's application colors go back to its own; the other themes keep what was saved for them.
                case 3:{var previous=s.Apps;s.QuotaAlerts=defaults.QuotaAlerts;s.IncludeWsl=defaults.IncludeWsl;s.QuotaRingStyle=defaults.QuotaRingStyle;s.QuotaRingRemaining=defaults.QuotaRingRemaining;s.QuotaRingLetters=defaults.QuotaRingLetters;s.Apps=defaults.Apps;PanelThemes.CarryAppChoices(s,previous);break;}
                case 5:s.EqualizerAlways=defaults.EqualizerAlways;s.EqualizerBars=defaults.EqualizerBars;s.EqualizerMode=defaults.EqualizerMode;s.EqualizerColor=defaults.EqualizerColor;s.EqualizerCustomColor=defaults.EqualizerCustomColor;
                    s.MusicText=defaults.MusicText;s.MusicEqualizerBars=defaults.MusicEqualizerBars;s.MusicTrackNotice=defaults.MusicTrackNotice;s.MusicTrackNoticeInPart=defaults.MusicTrackNoticeInPart;s.MusicPausedHide=defaults.MusicPausedHide;s.MusicInstrumentalTitle=defaults.MusicInstrumentalTitle;s.MusicLyricAutoWidth=defaults.MusicLyricAutoWidth;s.MusicTitleAutoWidth=defaults.MusicTitleAutoWidth;s.MusicCompactCover=defaults.MusicCompactCover;s.MusicPageCover=defaults.MusicPageCover;s.LyricsEnabled=defaults.LyricsEnabled;s.MusicSimulatedKaraoke=defaults.MusicSimulatedKaraoke;s.MusicLyricsLayout=defaults.MusicLyricsLayout;s.MusicLyricsAlign=defaults.MusicLyricsAlign;
                    s.MusicLyricColor=defaults.MusicLyricColor;s.MusicLyricCustomColor=defaults.MusicLyricCustomColor;break;
                case /*MusicGesturesPage*/15:s.MusicDragLeft=defaults.MusicDragLeft;s.MusicDragRight=defaults.MusicDragRight;s.MusicDragUp=defaults.MusicDragUp;s.MusicDragDown=defaults.MusicDragDown;
                    s.MusicSwipeLeft=defaults.MusicSwipeLeft;s.MusicSwipeRight=defaults.MusicSwipeRight;break;
                case 6:s.NeteaseAutoFullControl=defaults.NeteaseAutoFullControl;s.CloudyFullControl=defaults.CloudyFullControl;s.AppleMusicFullControl=defaults.AppleMusicFullControl;break;
                // The default theme, with its own colors and suggested clock, the clock reset as the collapsed page resets it; the
                // other themes keep what was saved for them.
                case /*ThemePage*/8:{var current=PaletteOf(s.PanelTheme,paletteOf);var palette=PaletteOf(defaults.PanelTheme,paletteOf);PanelThemes.SwitchTheme(s,s.PanelTheme,current,defaults.PanelTheme,palette);
                    s.ClockStyle=defaults.ClockStyle;s.ClockColor=defaults.ClockColor;s.ClockCustomColor=defaults.ClockCustomColor;s.ClockGradient=[.. palette.ClockGradients[0].Stops];
                    PanelThemes.ApplyMatching(palette,s);break;}
                // The two switches (collapsed and expanded view) and the applications (the other page) stay as they are.
                case /*NoticesSettingsPage*/19:s.NoticeStyles=new();s.NoticeStaySeconds=defaults.NoticeStaySeconds;s.NoticeSoundsEnabled=defaults.NoticeSoundsEnabled;s.NoticeSoundVolume=defaults.NoticeSoundVolume;s.NoticeStripIcons=defaults.NoticeStripIcons;s.NoticeStripSummary=defaults.NoticeStripSummary;s.NoticeLineDot=defaults.NoticeLineDot;s.NoticeStripAgents=defaults.NoticeStripAgents;s.NoticeAgentsMerged=defaults.NoticeAgentsMerged;s.NoticeHoverStays=defaults.NoticeHoverStays;
                    s.NoticeRespectFocus=defaults.NoticeRespectFocus;s.NoticesPausedUntil=null;s.NoticeHistory=defaults.NoticeHistory;s.NoticeHistoryHours=defaults.NoticeHistoryHours;break;
                // The list goes back to the applications a new user has; the WSL distributions stay, as they are set up in them.
                case /*NoticeAppsSettingsPage*/20:s.NoticeApps=[.. DeckSettings.DefaultNoticeApps()];s.NoticeAppsListed=true;break;
                // The styles and where approvals and questions are answered; the tools stay on or off as they are, as turning one
                // changes the tool's own settings file, and the tools found and seen are what BrimDeck learned, not settings.
                case /*AgentsSettingsPage*/21:s.AgentStyles=defaults.AgentStyles;s.AgentStyleOf=defaults.AgentStyleOf;s.AgentApprovalsHeld=defaults.AgentApprovalsHeld;s.AgentQuestionsHeld=defaults.AgentQuestionsHeld;
                    break;
                // The planner's habits and what its collapsed part shows; the notch's and capsule's switches for the part are Collapsed
                // view's (case 1), the page and its size Expanded view's (case 2). The events, to-dos and notes are data, not settings.
                case /*AgendaSettingsPage*/23:s.AgendaStripMode=defaults.AgendaStripMode;s.AgendaStripEvents=defaults.AgendaStripEvents;s.AgendaStripTodos=defaults.AgendaStripTodos;s.AgendaStripNote=defaults.AgendaStripNote;s.AgendaAddAtTop=defaults.AgendaAddAtTop;
                    s.AgendaStripEventForm=defaults.AgendaStripEventForm;s.AgendaStripTodoForm=defaults.AgendaStripTodoForm;s.AgendaWeekStart=defaults.AgendaWeekStart;s.AgendaEventMinutes=defaults.AgendaEventMinutes;
                    s.AgendaRemindTimed=defaults.AgendaRemindTimed;s.AgendaRemindAllDay=defaults.AgendaRemindAllDay;s.AgendaSnoozeMinutes=defaults.AgendaSnoozeMinutes;s.AgendaLeftTodos=defaults.AgendaLeftTodos;
                    s.AgendaDoneTodos=defaults.AgendaDoneTodos;s.AgendaFromNotices=defaults.AgendaFromNotices;s.AgendaRemindOthers=defaults.AgendaRemindOthers;break;
            }
    }

    private static PanelPalette PaletteOf(string id, Func<string, PanelPalette>? paletteOf)
        => paletteOf is not null ? paletteOf(id) : PanelThemes.Resolve(PanelThemes.Find(id, false, Array.Empty<PanelThemeInfo>()));

    private static void CopyCollapsedSize(DeckSettings target, DeckSettings source)
    {
        target.NotchWidth = source.NotchWidth; target.NotchHeight = source.NotchHeight; target.NotchOffsetX = source.NotchOffsetX; target.NotchAutoWidth = source.NotchAutoWidth;
        target.CapsuleWidth = source.CapsuleWidth; target.CapsuleHeight = source.CapsuleHeight; target.CapsuleOffsetX = source.CapsuleOffsetX; target.CapsuleTop = source.CapsuleTop; target.CapsuleAutoWidth = source.CapsuleAutoWidth;
        target.LineLength = source.LineLength; target.LineThickness = source.LineThickness; target.LineTop = source.LineTop; target.LineOffsetX = source.LineOffsetX;
    }
}
