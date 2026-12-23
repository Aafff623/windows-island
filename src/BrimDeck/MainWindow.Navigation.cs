using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using BrimDeck.Core;

namespace BrimDeck;

public partial class MainWindow
{
    private DeckPage _page;
    private int _pageTransitionGen;
    private bool _deferColdPageBuild, _usageDeferredDuringTransition, _inSelectPageShow;
    private FrameworkElement? _leavingPage;
    private readonly Dictionary<FrameworkElement, TranslateTransform> _pageShifts = [];
    private Button[]? _pageButtons;
    private (Button Button, DeckPage Page)[]? _pageButtonPairs;
    private FrameworkElement[]? _tooltipControls;
    private static readonly double PageSlideTravel = 14;
    private const int PageLeaveMs = 110, PageEnterDelayMs = 55, PageEnterMs = 220;

    // The page on screen: the chosen one while it is shown, otherwise the one DeckPages falls back to.
    internal DeckPage CurrentPage => DeckPages.Resolve(Settings, _page);
    internal bool IsMusicPage => CurrentPage == DeckPage.Music;
    internal bool IsMonitorPage => CurrentPage == DeckPage.Monitor;
    internal bool IsUsagePage => CurrentPage == DeckPage.Usage;
    internal bool IsShelfPage => CurrentPage == DeckPage.Clipboard;
    internal bool IsWeatherPage => CurrentPage == DeckPage.Weather;

    private void ApplyDefaultMusicPage()
    {
        // Opening on the part under the pointer (DefaultDeckPage.Hover), the part taken by OpenAtPointer chose the page; that
        // choice is spent here. A page hotkey still wins; the clock, a page the settings leave out and an opening without the
        // pointer (a hotkey) keep the last page. The file transfer's count opens its page with the file transfer in front.
        var part = _hoverPart; _hoverPart = null;
        // Opened by files dragged in, the panel stays on the clipboard page it was turned to (ShelfDragEnter, OpenForDrag).
        if (_dropping) return;
        // Opened for a page of its own (the recent notices from a notice), the panel keeps that page.
        if (_keepPageOnOpen) return;
        DeckPage? hover = part is { Page: { } chosen } && DeckPages.Shown(Settings, chosen) ? chosen : null;
        if (hover is not null && part!.Files && _hotkeyPage is null) _shelfFront = ShelfSide.Files;
        // A page hotkey opens on its page and remembers it, as choosing it on the page switch does (MainWindow.Hotkeys.cs).
        // Opened from the file transfer's count on the island, the panel opens on the clipboard and file transfer page; from the
        // unread notices' count, on the notices page; from the planner's part, on the planner page, on today and switched to the
        // kind under the pointer (event, to-dos or note).
        var agendaView = _hotkeyPage is null && DeckPages.Shown(Settings, DeckPage.Agenda) ? PointerAgendaView() : null;
        var wanted = _hotkeyPage ?? hover ?? (DeckPages.Shown(Settings, DeckPage.Clipboard) && OpensOnTransfer() ? DeckPage.Clipboard : (DeckPage?)null)
            ?? (DeckPages.Shown(Settings, DeckPage.Notices) && (PointerOnNotices() || PointerOnAgents()) ? DeckPage.Notices : (DeckPage?)null)
            ?? (agendaView is not null ? DeckPage.Agenda : (DeckPage?)null) ?? DeckPages.Opening(Settings.DefaultPage) ?? _page;
        if (wanted == DeckPage.Agenda && agendaView is { } view) OpenAgendaFromStrip(view);
        if (wanted != _page && DeckPages.Shown(Settings, wanted)) SelectPage(wanted, remember: _hotkeyPage is not null);
        // The clipboard page builds nothing while the panel is closed (RenderShelf), the page switch just above included: it is
        // built now, as the panel opens on it.
        // A file changed while it was closed builds it again too (ShelfRowsCurrent).
        if (IsShelfPage && (_shelfStale || ShelfContent.Children.Count > 0 && _shelfDetail is null && !ShelfRowsCurrent(files: true))) RenderShelf();
    }
    // The page switch moves as one: the page left behind leaves as a picture toward the side it is left for, while the next
    // page is built at once and comes in from the other side and the panel takes its size (PageHandover).
    internal void SelectPage(DeckPage page, bool remember = true)
    {
        if (!DeckPages.Shown(Settings, page)) return;
        var before = CurrentPage;
        bool changed = before != page;
        if (changed) { CloseSourceMenu(); if (before == DeckPage.Music) ReleaseVolume(); PageToolTips.CloseWithin(PageContent(before)); if (before == DeckPage.Agenda) LeaveAgenda(); if (before == DeckPage.Notices) { CloseNoticeForm(); ResetNoticeSearch(); } }
        if (changed && _expanded && !_preview)
        {
            // Start before resizing: the shrinking surface can immediately fire MouseLeave.
            _hover.Stop(); _leave.Stop(); _pageSwitchHold.Stop(); _pageSwitchHold.Start();
        }
        if (remember) { Settings.LastPage = page; _app.PanelSettingsEdited(this); _app.PageChosen(this, page); }
        bool animate = changed && _expanded && !_preview && Animates;
        var from = PageContent(before);
        // The notice the page puts in front counts as read before the page is built (ShowPage builds it): marked after, the new
        // fresh set and the viewed marks changed what the page shows, and the whole page was built a second time at background
        // priority in the middle of the switch, which stalled it. Marked now, the change arrives while another page still shows.
        if (page == DeckPage.Notices && changed && _expanded) NoticesPageShown();
        if (animate)
        {
            bool back = Settings.PageOrder.IndexOf(page) < Settings.PageOrder.IndexOf(before);
            PrepareLivePageTransition(from, PageContent(page), back);
        }
        else if (changed)
        {
            CancelLivePageTransition();
        }
        bool prevDefer = _deferColdPageBuild, prevInSelect = _inSelectPageShow;
        _deferColdPageBuild = animate && (page is DeckPage.Usage or DeckPage.Monitor);
        _inSelectPageShow = true;
        try { ShowPage(page, animatePage: changed && _expanded && !_preview); }
        finally { _deferColdPageBuild = prevDefer; _inSelectPageShow = prevInSelect; }
        if (changed) _app.PresentMusicPage(this, MusicPageShown);
        if (animate)
        {
            bool back = Settings.PageOrder.IndexOf(page) < Settings.PageOrder.IndexOf(before);
            StartLivePageTransition(from, PageContent(page), back);
        }
        // Chosen again while it shows (the notices hotkey on an open panel): the page starts again from what is unread now.
        if (page == DeckPage.Notices && !changed && _expanded) NoticesPageShown();
    }

    private TranslateTransform EnsurePageShift(FrameworkElement page)
    {
        if (!_pageShifts.TryGetValue(page, out var shift))
        {
            if (page.RenderTransform is TranslateTransform existing && !existing.IsFrozen) shift = existing;
            else { shift = new TranslateTransform(); page.RenderTransform = shift; }
            _pageShifts[page] = shift;
        }
        return shift;
    }

    private void CancelLivePageTransition()
    {
        _pageTransitionGen++;
        if (_leavingPage is { } leaving)
        {
            _leavingPage = null;
            leaving.BeginAnimation(OpacityProperty, null);
            leaving.Opacity = 1;
            leaving.IsHitTestVisible = true;
            leaving.Visibility = Visibility.Collapsed;
            var shift = EnsurePageShift(leaving);
            shift.BeginAnimation(TranslateTransform.XProperty, null);
            shift.X = 0;
        }
        var current = PageContent(CurrentPage);
        current.BeginAnimation(OpacityProperty, null);
        current.Opacity = 1;
        current.IsHitTestVisible = true;
        var curShift = EnsurePageShift(current);
        curShift.BeginAnimation(TranslateTransform.XProperty, null);
        curShift.X = 0;
        FlushDeferredUsageAfterTransition();
    }

    private void FlushDeferredUsageAfterTransition()
    {
        if (!_usageDeferredDuringTransition) return;
        _usageDeferredDuringTransition = false;
        if (_app.Exiting || !_expanded) return;
        Dispatcher.BeginInvoke(System.Windows.Threading.DispatcherPriority.Background, () =>
        {
            if (!_app.Exiting && _expanded && IsUsagePage && _leavingPage is null)
                RenderUsage();
        });
    }

    private void PrepareLivePageTransition(FrameworkElement from, FrameworkElement to, bool back)
    {
        // Settle any previous leaving page immediately so rapid A->B->C switches never pile up overlapping ghosts.
        if (_leavingPage is { } prev && !ReferenceEquals(prev, from) && !ReferenceEquals(prev, to))
        {
            prev.BeginAnimation(OpacityProperty, null);
            prev.Opacity = 1;
            prev.IsHitTestVisible = true;
            prev.Visibility = Visibility.Collapsed;
            var ps = EnsurePageShift(prev);
            ps.BeginAnimation(TranslateTransform.XProperty, null);
            ps.X = 0;
        }
        _leavingPage = from;
        Panel.SetZIndex(from, 0);
        Panel.SetZIndex(to, 1);
        from.IsHitTestVisible = false;
        to.IsHitTestVisible = true;
    }

    // Live GPU-composited crossfade+slide between persistent page Grids (zero RenderTargetBitmap, zero VisualBrush rasterization).
    private void StartLivePageTransition(FrameworkElement from, FrameworkElement to, bool back)
    {
        int gen = ++_pageTransitionGen;
        double dir = back ? -1 : 1;

        var fromShift = EnsurePageShift(from);
        double fromOp = from.Opacity;
        double fromX = fromShift.X;
        from.Visibility = Visibility.Visible;
        from.IsHitTestVisible = false;
        Panel.SetZIndex(from, 0);
        var fadeOut = Soft.Fade(fromOp, 0, PageLeaveMs, Soft.Follow);
        fadeOut.Completed += (_, _) =>
        {
            if (gen != _pageTransitionGen) return;
            _leavingPage = null;
            from.BeginAnimation(OpacityProperty, null);
            from.Opacity = 1;
            from.IsHitTestVisible = true;
            if (!ReferenceEquals(from, PageContent(CurrentPage))) from.Visibility = Visibility.Collapsed;
            fromShift.BeginAnimation(TranslateTransform.XProperty, null);
            fromShift.X = 0;
        };
        from.BeginAnimation(OpacityProperty, fadeOut, System.Windows.Media.Animation.HandoffBehavior.SnapshotAndReplace);
        fromShift.BeginAnimation(TranslateTransform.XProperty, Soft.Fade(fromX, fromX - dir * PageSlideTravel, PageLeaveMs, Soft.Follow), System.Windows.Media.Animation.HandoffBehavior.SnapshotAndReplace);

        var toShift = EnsurePageShift(to);
        double startOp = to.Visibility == Visibility.Visible && to.Opacity < 0.99 && to.Opacity > 0.05 ? to.Opacity : 0;
        var enterDelay = startOp > 0 ? TimeSpan.Zero : TimeSpan.FromMilliseconds(PageEnterDelayMs);
        to.Visibility = Visibility.Visible;
        to.IsHitTestVisible = true;
        Panel.SetZIndex(to, 1);
        var fadeIn = Soft.Fade(startOp, 1, PageEnterMs, Soft.Out);
        fadeIn.BeginTime = enterDelay;
        fadeIn.Completed += (_, _) =>
        {
            if (gen != _pageTransitionGen) return;
            to.BeginAnimation(OpacityProperty, null);
            to.Opacity = 1;
            BrowserLabel.RefreshAfterFade(to);
            FlushDeferredUsageAfterTransition();
        };
        to.BeginAnimation(OpacityProperty, null);
        to.Opacity = startOp;
        to.BeginAnimation(OpacityProperty, fadeIn, System.Windows.Media.Animation.HandoffBehavior.SnapshotAndReplace);
        var slideIn = Soft.Fade(dir * PageSlideTravel, 0, PageEnterMs, Soft.Out);
        slideIn.BeginTime = enterDelay;
        slideIn.Completed += (_, _) =>
        {
            if (gen != _pageTransitionGen) return;
            toShift.BeginAnimation(TranslateTransform.XProperty, null);
            toShift.X = 0;
        };
        toShift.BeginAnimation(TranslateTransform.XProperty, null);
        toShift.X = dir * PageSlideTravel;
        toShift.BeginAnimation(TranslateTransform.XProperty, slideIn, System.Windows.Media.Animation.HandoffBehavior.SnapshotAndReplace);
    }

    // The page chosen on another display's panel (App.PageChosen).
    internal void FollowPage(DeckPage page) { if (CurrentPage != page) SelectPage(page, remember: false); }
    private void ShowPageContent(DeckPage selected)
    {
        var next = PageContent(selected);
        if (next.Visibility == Visibility.Visible && ReferenceEquals(next, PageContent(CurrentPage)))
        {
            foreach (var page in DeckPages.Order)
            {
                var p = PageContent(page);
                if (ReferenceEquals(p, next) || ReferenceEquals(p, _leavingPage) || p.Visibility != Visibility.Visible) continue;
                p.Visibility = Visibility.Collapsed;
            }
            return;
        }
        foreach (var page in DeckPages.Order)
        {
            var previous = PageContent(page);
            if (ReferenceEquals(previous, next) || ReferenceEquals(previous, _leavingPage)) continue;
            if (previous.Visibility != Visibility.Visible) continue;
            previous.Visibility = Visibility.Collapsed;
        }
        next.Visibility = Visibility.Visible;
    }

    private FrameworkElement PageContent(DeckPage page) => page switch { DeckPage.Music => MusicContent, DeckPage.Monitor => MonitorContent, DeckPage.Clipboard => ShelfContent, DeckPage.Weather => WeatherContent, DeckPage.Devices => DevicesContent, DeckPage.Notices => NoticesContent, DeckPage.Agenda => AgendaContent, _ => UsageContent };
    private void ShowPage(DeckPage page, bool animatePage)
    {
        // The music page keeps what it built while another page shows (RenderMusic's key), so switching back does not build it again.
        _detailPopup?.Close(); _details = false; _paneOpen = false; _page = page; _handover.Drop();
        if (page != DeckPage.Music) SyncMusicWash();
        ApplySettings(animatePage, pageOnly: true);
    }
    // The wheel walks the shown pages (down moves along the switch, up moves back) or steps the system volume. A wheel that
    // a scrolling part of a page uses (the lyrics, the model details) never arrives, as those mark it handled on the way up;
    // an open menu or the detail popup keeps the wheel to itself as well. PagesInSensorArea turns pages only over the page
    // switch strip at the top of the panel (the sensor area); elsewhere on the panel the wheel is left to the page.
    private void PanelWheel(object sender, MouseWheelEventArgs e)
    {
        if (Settings.MouseWheel == MouseWheelAction.None || !_expanded || _preview || _detailPopup is not null || ToolbarMenuOpen) return;
        if (Settings.MouseWheel == MouseWheelAction.Volume) { WheelVolume(e.Delta); e.Handled = true; return; }
        if (Settings.MouseWheel == MouseWheelAction.PagesInSensorArea && !WheelOverPageSwitch(e)) return;
        var shown = DeckPages.Visible(Settings);
        if (shown.Count < 2) return;
        int at = shown.ToList().IndexOf(CurrentPage);
        if (at < 0) return;
        int next = e.Delta > 0 ? at - 1 : at + 1;
        if (next < 0 || next >= shown.Count) return;
        SelectPage(shown[next]);
        e.Handled = true;
    }
    // The sensor area is the page switch strip at the top of the panel: the wheel came from it when the pointer is over it or
    // the event started on one of its parts (a lens of TaskbarMirror raises the wheel on the part hit, where IsMouseOver of a
    // covered panel cannot be told).
    private bool WheelOverPageSwitch(MouseWheelEventArgs e) =>
        PageSwitch.IsMouseOver || e.OriginalSource is DependencyObject source && PageSwitch.IsAncestorOf(source);
    // A precision touchpad sends parts of a notch; they add up until a whole notch (120) presses the volume key once.
    private int _wheelVolumeRest;
    private void WheelVolume(int delta)
    {
        if (Math.Sign(delta) != Math.Sign(_wheelVolumeRest)) _wheelVolumeRest = 0;
        _wheelVolumeRest += delta;
        int notches = _wheelVolumeRest / Mouse.MouseWheelDeltaForOneLine;
        if (notches == 0) return;
        _wheelVolumeRest -= notches * Mouse.MouseWheelDeltaForOneLine;
        Native.VolumeKeys.Press(notches > 0, Math.Abs(notches));
    }

    private void MusicPage_Click(object sender, RoutedEventArgs e) => SelectPage(DeckPage.Music);
    private void MonitorPage_Click(object sender, RoutedEventArgs e) => SelectPage(DeckPage.Monitor);
    private void ShelfPage_Click(object sender, RoutedEventArgs e)
    {
        if (IsShelfPage && Settings.ShelfStacked() && _shelfDetail is null && _shelfEdit is null && !_dropping)
        {
            BringForward(ShelfFront == ShelfSide.Clipboard ? ShelfSide.Files : ShelfSide.Clipboard);
            return;
        }
        SelectPage(DeckPage.Clipboard);
    }
    private void DevicesPage_Click(object sender, RoutedEventArgs e) => SelectPage(DeckPage.Devices);
    private void AgendaPage_Click(object sender, RoutedEventArgs e) => SelectPage(DeckPage.Agenda);
    private PanelHeader _header = PanelHeader.For(36, 20);
    // The toolbar every page shares: sized from the first visible tab, even on a shorter or taller page.
    private PanelHeader SharedHeader()
    {
        var settings = Settings;
        double wanted = DeckPages.Size(settings, DeckPages.FirstVisible(settings)).Height;
        return PanelHeader.ForPanel(PageHeight(wanted, PanelFor(wanted)));
    }

    private void ApplyPageHeader(PanelHeader page)
    {
        var header = page.WithControlsOf(SharedHeader());
        bool gripBoundaryChanged = _header.Height != header.Height;
        _header = header;
        ToolbarRow.Height = new GridLength(header.Row);
        Toolbar.Height = header.Height;
        PageSwitch.Margin = new Thickness(header.Side, 0, 0, 0);
        FitPageButtons(header);
        _pageButtons ??= [AIUsageButton, MonitorPageButton, MusicPageButton, ShelfPageButton, WeatherPageButton, DevicesPageButton, NoticesPageButton, AgendaPageButton];
        foreach (var button in _pageButtons)
        {
            // A local corner for these two buttons only; PanelIconButton keeps its 5 DIP corner elsewhere.
            if (button.Template is null) button.ApplyTemplate();
            if (button.Template?.FindName("Chrome", button) is Border chrome) chrome.CornerRadius = new CornerRadius(Look.Corner(PanelHeader.ButtonRadius));
        }
        PageCapsule.CornerRadius = new CornerRadius(Look.Corner(PanelHeader.ButtonRadius));
        SettingsButton.Height = header.SettingsHeight;
        ToolbarActions.Margin = new Thickness(0, 0, header.RightMargin, 0);
        PlaceClock();
        // Refresh the grip boundary when the shared toolbar changes without resizing the island.
        if (gripBoundaryChanged) UpdateGrips();
    }
    private void RenderPageSwitch()
    {
        if ((bool)GetValue(SuppressToolTipsProperty) != IsMusicPage)
        {
            SetValue(SuppressToolTipsProperty, IsMusicPage);
            _tooltipControls ??= [AIUsageButton, MonitorPageButton, MusicPageButton, ShelfPageButton, WeatherPageButton, DevicesPageButton, NoticesPageButton, AgendaPageButton, MediaSourceButton, ClockLabel];
            foreach (var control in _tooltipControls)
                ToolTipService.SetIsEnabled(control, !IsMusicPage);
        }
        PageSwitch.Visibility = UsageSubpage && IsUsagePage || IsShelfPage && ShelfHidesSwitch ? Visibility.Collapsed : Visibility.Visible;
        OrderPageButtons();
        if (!IsShelfPage) { ShelfToolbar.Visibility = Visibility.Collapsed; ShelfSearchButton.Visibility = Visibility.Collapsed; }
        if (CurrentPage != DeckPage.Notices) { NoticeToolbar.Visibility = Visibility.Collapsed; NoticeSearchButton.Visibility = Visibility.Collapsed; }
        _pageButtonPairs ??= [(AIUsageButton, DeckPage.Usage), (MusicPageButton, DeckPage.Music), (MonitorPageButton, DeckPage.Monitor), (ShelfPageButton, DeckPage.Clipboard), (WeatherPageButton, DeckPage.Weather), (DevicesPageButton, DeckPage.Devices), (NoticesPageButton, DeckPage.Notices), (AgendaPageButton, DeckPage.Agenda)];
        foreach (var (button, page) in _pageButtonPairs)
            button.Foreground = UI.Brush(CurrentPage == page ? Look.Primary : Look.Secondary);
        UpdateShelfPageButton();
        UpdateNoticeBadge();
        // Which pages stand in the switch follows the room left of the clock (FitPageSwitch); the capsule goes under the chosen one.
        PlaceClock();
        PlacePageCapsule();
        // The source button follows the playing source; with nothing playing there is nothing to switch.
        MediaSourceButton.Visibility = IsMusicPage && _mediaTrack is not null ? Visibility.Visible : Visibility.Collapsed;
        AutomationProperties.SetName(MediaSourceButton, Loc.T("切换播放来源", "Switch playback source"));
        MediaSourceLabel.Text = _mediaTrack is { } playing ? Loc.Label(playing.Source) : "";
        MediaSourcePin.Visibility = _pinnedMedia is not null && _pinnedMedia == _mediaTrack?.Id ? Visibility.Visible : Visibility.Collapsed;
        MediaSourceChevron.Visibility = _mediaTrack is not null && _mediaTracks.Count > 1 ? Visibility.Visible : Visibility.Collapsed;
    }
}
