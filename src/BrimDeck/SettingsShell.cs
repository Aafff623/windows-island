using BrimDeck.Core;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Shell;
using System.Windows.Threading;

namespace BrimDeck;

// Settings shell modeled after CC Switch v7 (MIT License, src/components/shell/Sidebar.tsx, AppPageHeader.tsx, WindowControls.tsx).
// Retains BrimDeck's 9-group / 25-page registry, cross-page search, header update pill and restore-defaults button,
// plus an in-window modal overlay host for Onboarding and What's New dialogs.
public sealed partial class SettingsWindow
{
    private ColumnDefinition? _navColumn;
    private ScrollViewer? _navScroll;
    private Button? _railToggle;
    private FrameworkElement? _brandFull, _brandSmall;
    private StackPanel? _pageHead;
    private TextBlock? _pageTitleText;
    private FrameworkElement? _headerIconHost;
    private TextBlock? _headerTitleText;
    private FrameworkElement? _pageWordmark;
    private Button? _resetButton;
    private WrapPanel? _sectionNav;
    private WrapPanel? _groupTabBar;
    private Button? _updatePill;
    private Grid? _searchWrap;
    private TextBox? _searchBox;
    private TextBlock? _searchPlaceholder;
    private Popup? _searchPopup;
    private Border? _searchSurface;
    private StackPanel? _searchList;
    private Grid? _shellScaleRoot;
    private Grid? _modalOverlayHost;
    private Action? _dismissModalOverlay;
    private readonly List<Button> _searchButtons = [];
    private int _searchSelected;

    // Remember the last visited sub-tab per group during this run; sidebar collapsed state persists in SettingsUiPrefs.
    private static bool _compactPreferred => SettingsUiPrefs.Current.SidebarCollapsed;
    private static readonly Dictionary<string, int> LastGroupPage = [];

    private const double NavWidth = 236, NavCompactWidth = 72;

    private static SettingsUiPrefs UiPrefs => SettingsUiPrefs.Current;

    private void ResetShellReferences()
    {
        _navColumn = null; _navScroll = null; _railToggle = null; _brandFull = null; _brandSmall = null;
        _pageHead = null; _pageTitleText = null; _headerIconHost = null; _headerTitleText = null;
        _pageWordmark = null; _resetButton = null; _updatePill = null; _sectionNav = null;
        _groupTabBar = null;
        _searchWrap = null; _searchBox = null; _searchPlaceholder = null; _searchPopup = null; _searchSurface = null; _searchList = null;
        _shellScaleRoot = null; _modalOverlayHost = null; _dismissModalOverlay = null;
        _searchButtons.Clear();
    }

    private void ApplyShellZoom()
    {
        if (_shellScaleRoot is null) return;
        var zoom = UiPrefs.Zoom;
        _shellScaleRoot.LayoutTransform = Math.Abs(zoom - 1.0) < 0.001 ? Transform.Identity : new ScaleTransform(zoom, zoom);
    }

    private void BuildSettingsShell()
    {
        var outer = new Grid { Background = UI.Brush(Surface) };
        _navColumn = new ColumnDefinition { Width = new GridLength(_compactPreferred ? NavCompactWidth : NavWidth) };
        outer.ColumnDefinitions.Add(_navColumn);
        outer.ColumnDefinitions.Add(new ColumnDefinition());

        // --- Sidebar / Icon rail (CC Switch Sidebar.tsx) -----------------------------------------------------------
        var sidebar = new Grid { Background = UI.Brush(_palette.Sidebar) };
        sidebar.RowDefinitions.Add(new RowDefinition { Height = new GridLength(56) });
        sidebar.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) });
        sidebar.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });

        var topBar = new Grid { Margin = new Thickness(12, 0, 10, 0) };
        topBar.ColumnDefinitions.Add(new ColumnDefinition());
        topBar.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        var brandHost = new Grid { VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(4, 0, 0, 0) };
        _brandFull = Brand(18, new Thickness(0));
        _brandSmall = new Grid { Visibility = Visibility.Collapsed };
        brandHost.Children.Add(_brandFull);
        brandHost.Children.Add(_brandSmall);
        topBar.Children.Add(brandHost);

        _railToggle = new Button
        {
            Style = (Style)FindResource("SettingsButton"),
            Width = 32,
            Height = 32,
            Padding = new Thickness(0),
            HorizontalAlignment = HorizontalAlignment.Right,
            HorizontalContentAlignment = HorizontalAlignment.Center,
            VerticalAlignment = VerticalAlignment.Center,
            Background = Brushes.Transparent,
        };
        WindowChrome.SetIsHitTestVisibleInChrome(_railToggle, true);
        _railToggle.Click += (_, _) =>
        {
            UiPrefs.SetSidebarCollapsed(!_compactPreferred);
            if (_navColumn is not null) _navColumn.Width = new GridLength(_compactPreferred ? NavCompactWidth : NavWidth);
            _navigation.Margin = new Thickness(_compactPreferred ? 0 : 10, 4, _compactPreferred ? 0 : 10, 12);
            if (_navScroll is not null) _navScroll.VerticalScrollBarVisibility = _compactPreferred ? ScrollBarVisibility.Hidden : ScrollBarVisibility.Auto;
            UpdateRailTopBar(topBar);
            RenderNavigation();
        };
        Grid.SetColumn(_railToggle, 1);
        topBar.Children.Add(_railToggle);
        sidebar.Children.Add(topBar);
        UpdateRailTopBar(topBar);

        _navigation.Margin = new Thickness(_compactPreferred ? 0 : 10, 4, _compactPreferred ? 0 : 10, 12);
        _navigation.PreviewKeyDown -= NavKeyDown;
        _navigation.PreviewKeyDown += NavKeyDown;
        _navScroll = new ScrollViewer
        {
            Style = (Style)FindResource("SettingsScrollViewer"),
            Content = _navigation,
            Focusable = false,
            VerticalScrollBarVisibility = _compactPreferred ? ScrollBarVisibility.Hidden : ScrollBarVisibility.Auto,
            HorizontalScrollBarVisibility = ScrollBarVisibility.Disabled,
        };
        Grid.SetRow(_navScroll, 1);
        sidebar.Children.Add(_navScroll);

        var versionFooter = TextLine($"Windows Island v{_app.Updates.CurrentVersion}", 12, TextTertiary);
        versionFooter.Margin = new Thickness(18, 0, 12, 16);
        versionFooter.Visibility = _compactPreferred ? Visibility.Collapsed : Visibility.Visible;
        versionFooter.Tag = "VersionFooter";
        Grid.SetRow(versionFooter, 2);
        sidebar.Children.Add(versionFooter);

        sidebar.Children.Add(new Border { Width = 1, Background = UI.Brush(_palette.Border), HorizontalAlignment = HorizontalAlignment.Right });
        outer.Children.Add(sidebar);

        // --- Main area: header, status, section nav, scrollable reading column ------------------------------------
        var main = new Grid { Background = UI.Brush(Surface) };
        main.RowDefinitions.Add(new RowDefinition { Height = new GridLength(56) });
        main.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
        main.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
        main.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) });
        Grid.SetColumn(main, 1);
        outer.Children.Add(main);

        // Top header (CC Switch AppPageHeader.tsx)
        var headerBorder = new Border { BorderBrush = UI.Brush(_palette.Border), BorderThickness = new Thickness(0, 0, 0, 1), Background = UI.Brush(Surface) };
        var header = new Grid { Margin = new Thickness(24, 0, 10, 0) };
        header.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        header.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        header.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

        var headerTitle = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
        _headerIconHost = new Border { Width = 22, Height = 22, Margin = new Thickness(0, 0, 10, 0), VerticalAlignment = VerticalAlignment.Center, Child = LucideIcons.Draw(SettingsRegistry.Icon(_page), 20, TextPrimary, 1.65) };
        headerTitle.Children.Add(_headerIconHost);
        _headerTitleText = TextLine(SettingsRegistry.Title(_page), UiPrefs.PageTitleSize, TextPrimary, FontWeights.SemiBold);
        _headerTitleText.VerticalAlignment = VerticalAlignment.Center;
        headerTitle.Children.Add(_headerTitleText);
        header.Children.Add(headerTitle);

        // Compact search box
        _searchWrap = new Grid { Width = 260, HorizontalAlignment = HorizontalAlignment.Right, VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(12, 0, 10, 0) };
        var searchFrame = new Border { CornerRadius = new CornerRadius(8), Background = UI.Brush(_palette.Inset), BorderBrush = UI.Brush(_palette.Border), BorderThickness = new Thickness(1), Height = 34 };
        var searchInner = new Grid();
        searchInner.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        searchInner.ColumnDefinitions.Add(new ColumnDefinition());
        var glass = LucideIcons.Draw("search", 15, TextTertiary, 1.8);
        glass.Margin = new Thickness(10, 0, 8, 0);
        glass.VerticalAlignment = VerticalAlignment.Center;
        searchInner.Children.Add(glass);
        var searchHost = new Grid();
        Grid.SetColumn(searchHost, 1);
        searchInner.Children.Add(searchHost);
        _searchPlaceholder = TextLine(Loc.T("搜索设置…", "Search settings…"), 13, TextTertiary);
        _searchPlaceholder.VerticalAlignment = VerticalAlignment.Center;
        _searchPlaceholder.Margin = new Thickness(0, 0, 8, 0);
        _searchPlaceholder.IsHitTestVisible = false;
        _searchBox = new TextBox
        {
            Background = Brushes.Transparent, BorderThickness = new Thickness(0),
            Foreground = UI.Brush(TextPrimary), CaretBrush = UI.Brush(_palette.Accent),
            FontSize = 13, VerticalContentAlignment = VerticalAlignment.Center,
            Padding = new Thickness(0), Margin = new Thickness(0, 0, 8, 0), IsUndoEnabled = false,
        };
        AutomationProperties.SetName(_searchBox, Loc.T("搜索设置", "Search settings"));
        searchHost.Children.Add(_searchPlaceholder);
        searchHost.Children.Add(_searchBox);
        searchFrame.Child = searchInner;
        _searchWrap.Children.Add(searchFrame);
        FieldFocus(searchFrame, _searchBox, () => UI.Brush(_palette.Border));
        WindowChrome.SetIsHitTestVisibleInChrome(_searchWrap, true);
        Grid.SetColumn(_searchWrap, 1);
        header.Children.Add(_searchWrap);

        var headerRight = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
        _updatePill = ActionButton("", () => ShowReleaseNotes());
        _updatePill.Padding = new Thickness(10, 5, 10, 5);
        _updatePill.Margin = new Thickness(0, 0, 8, 0);
        _updatePill.FontSize = 12.5;
        _updatePill.Background = UI.Brush(_palette.AccentSoft);
        _updatePill.BorderBrush = UI.Brush(_palette.AccentFill);
        _updatePill.BorderThickness = new Thickness(1);
        WindowChrome.SetIsHitTestVisibleInChrome(_updatePill, true);
        headerRight.Children.Add(_updatePill);

        // Minimal CC Switch window controls (WindowControls.tsx)
        var buttons = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
        buttons.Children.Add(WindowButton("minimize", Loc.T("最小化", "Minimize"), () => SystemCommands.MinimizeWindow(this)));
        _maximize = WindowButton("maximize", Loc.T("最大化", "Maximize"), () => { if (WindowState == WindowState.Maximized) SystemCommands.RestoreWindow(this); else SystemCommands.MaximizeWindow(this); });
        buttons.Children.Add(_maximize);
        buttons.Children.Add(WindowButton("close", Loc.T("关闭设置", "Close settings"), Close, true));
        headerRight.Children.Add(buttons);
        Grid.SetColumn(headerRight, 2);
        header.Children.Add(headerRight);
        headerBorder.Child = header;
        Grid.SetRow(headerBorder, 0);
        main.Children.Add(headerBorder);

        main.SizeChanged += (_, e) =>
        {
            if (e.NewSize.Width <= 0) return;
            if (_searchWrap is not null) _searchWrap.Width = Math.Clamp(e.NewSize.Width - 390, 130, 260);
        };

        _status.Margin = new Thickness(24, 6, 24, 0);
        _status.FontSize = 12.5;
        _status.HorizontalAlignment = HorizontalAlignment.Left;
        Grid.SetRow(_status, 1);
        main.Children.Add(_status);

        // Sub-header: CC Switch capsule sub-tab bar (for multi-page groups) + section jump chips on left, restore defaults on right.
        _pageHead = new StackPanel { HorizontalAlignment = HorizontalAlignment.Stretch };
        var headHost = new Grid { MaxWidth = ReadingWidth, HorizontalAlignment = HorizontalAlignment.Stretch, Margin = new Thickness(24, 14, 24, 4) };
        headHost.Children.Add(_pageHead);
        _pageTitleText = TextLine(SettingsRegistry.Title(_page), UiPrefs.PageTitleSize, TextPrimary, FontWeights.SemiBold);
        _pageTitleText.Visibility = Visibility.Collapsed;
        _pageWordmark = Wordmark(26);
        _pageWordmark.HorizontalAlignment = HorizontalAlignment.Left;
        _pageWordmark.Margin = new Thickness(0, 0, 0, 8);
        _pageWordmark.Visibility = Visibility.Collapsed;
        _pageHead.Children.Add(_pageWordmark);

        var headRow = new Grid();
        headRow.ColumnDefinitions.Add(new ColumnDefinition());
        headRow.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

        var tabsAndSections = new StackPanel();
        _groupTabBar = new WrapPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center, Visibility = Visibility.Collapsed, Margin = new Thickness(0, 0, 0, 2) };
        tabsAndSections.Children.Add(_groupTabBar);
        _sectionNav = new WrapPanel { VerticalAlignment = VerticalAlignment.Center, Visibility = Visibility.Collapsed, Margin = new Thickness(0, 4, 0, 0) };
        tabsAndSections.Children.Add(_sectionNav);
        headRow.Children.Add(tabsAndSections);
        var resetContent = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
        resetContent.Children.Add(LucideIcons.Draw("rotate-ccw", 13.5, TextSecondary, 1.75));
        var resetText = TextLine(Loc.T("恢复默认", "Restore defaults"), 12.5, TextSecondary);
        resetText.Margin = new Thickness(6, 0, 0, 0);
        resetContent.Children.Add(resetText);
        _resetButton = ActionButton("", () => { if (Confirm(Loc.T("恢复默认", "Restore defaults"), ResetConfirmText(_page), Loc.T("恢复默认", "Restore defaults"))) ResetPage(); });
        _resetButton.Content = resetContent;
        _resetButton.Style = (Style)FindResource("SettingsOutlineButton");
        _resetButton.Padding = new Thickness(11, 5, 11, 5);
        _resetButton.VerticalAlignment = VerticalAlignment.Top;
        _resetButton.Margin = new Thickness(12, 0, 0, 0);
        Grid.SetColumn(_resetButton, 1);
        headRow.Children.Add(_resetButton);
        _pageHead.Children.Add(headRow);
        Grid.SetRow(headHost, 2);
        main.Children.Add(headHost);

        _content.Margin = new Thickness(0);
        var reading = new Grid { MaxWidth = ReadingWidth, HorizontalAlignment = HorizontalAlignment.Stretch, Margin = new Thickness(24, 6, 24, 40) };
        reading.Children.Add(_content);
        _scroll = new ScrollViewer
        {
            Style = (Style)FindResource("SettingsPageScrollViewer"),
            Content = reading,
            VerticalScrollBarVisibility = ScrollBarVisibility.Auto,
            HorizontalScrollBarVisibility = ScrollBarVisibility.Disabled,
            Focusable = false,
        };
        Grid.SetRow(_scroll, 3);
        main.Children.Add(_scroll);

        _shellScaleRoot = new Grid();
        _shellScaleRoot.Children.Add(outer);
        _modalOverlayHost = new Grid { Visibility = Visibility.Collapsed };
        _shellScaleRoot.Children.Add(_modalOverlayHost);
        ApplyShellZoom();

        var frame = new Border { Child = _shellScaleRoot, BorderBrush = UI.Brush(_palette.Border), BorderThickness = new Thickness(1), Focusable = true, FocusVisualStyle = null };
        KeyboardNavigation.SetIsTabStop(frame, false);
        RadioGroups.Use();
        RadioGroups.SetEnabled(frame, true);
        Content = frame;
        RootVisual = frame;
        UpdateCaption();
        WireSearch();
        RefreshUpdatePill();
    }

    private void UpdateRailTopBar(Grid topBar)
    {
        if (_railToggle is null) return;
        if (_compactPreferred)
        {
            topBar.Margin = new Thickness(0);
            Grid.SetColumn(_railToggle, 0);
            Grid.SetColumnSpan(_railToggle, 2);
            _railToggle.HorizontalAlignment = HorizontalAlignment.Center;
            _railToggle.Content = LucideIcons.Draw("chevrons-right", 17, TextSecondary, 1.75);
            _railToggle.ToolTip = Loc.T("展开侧栏", "Expand sidebar");
            AutomationProperties.SetName(_railToggle, Loc.T("展开侧栏", "Expand sidebar"));
        }
        else
        {
            topBar.Margin = new Thickness(14, 0, 10, 0);
            Grid.SetColumn(_railToggle, 1);
            Grid.SetColumnSpan(_railToggle, 1);
            _railToggle.HorizontalAlignment = HorizontalAlignment.Right;
            _railToggle.Content = LucideIcons.Draw("chevrons-left", 17, TextSecondary, 1.75);
            _railToggle.ToolTip = Loc.T("收起侧栏", "Collapse sidebar");
            AutomationProperties.SetName(_railToggle, Loc.T("收起侧栏", "Collapse sidebar"));
        }
    }

    private void NavKeyDown(object sender, KeyEventArgs e)
    {
        if (e.Key is not (Key.Up or Key.Down or Key.Home or Key.End)) return;
        var buttons = _navigation.Children.OfType<Button>().Where(button => button.IsVisible && button.IsEnabled).ToList();
        if (buttons.Count == 0) return;
        var focused = Keyboard.FocusedElement as DependencyObject;
        int index = buttons.FindIndex(button => button == focused || button.IsKeyboardFocusWithin);
        int next = e.Key == Key.Home ? 0 : e.Key == Key.End ? buttons.Count - 1
            : index < 0 ? (e.Key == Key.Down ? 0 : buttons.Count - 1)
            : e.Key == Key.Down ? (index + 1) % buttons.Count : (index - 1 + buttons.Count) % buttons.Count;
        buttons[next].Focus();
        e.Handled = true;
    }

    private void RefreshUpdatePill()
    {
        if (_updatePill is null) return;
        var updates = _app.Updates;
        _updatePill.Visibility = updates.HasUpdate ? Visibility.Visible : Visibility.Collapsed;
        var version = updates.Release?.Version ?? updates.NoticeVersion ?? "";
        var content = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
        content.Children.Add(LucideIcons.Draw("sparkles", 13.5, _palette.Accent, 1.8));
        var text = TextLine(version.Length > 0 ? Loc.T($"新版本 {version}", $"Version {version}") : Loc.T("有新版本", "Update available"), 12.5, _palette.Accent, FontWeights.Medium);
        text.Margin = new Thickness(5, 0, 0, 0);
        content.Children.Add(text);
        _updatePill.Content = content;
        AutomationProperties.SetName(_updatePill, Loc.T("有新版本可用，查看更新内容", "A new version is available; open release notes"));
    }

    private void RenderNavigation()
    {
        if (_navigation is null) return;
        _navigation.Children.Clear();
        var active = SettingsRegistry.Page(_page);
        LastGroupPage[active.Group] = _page;
        if (_brandFull is not null) _brandFull.Visibility = _compactPreferred ? Visibility.Collapsed : Visibility.Visible;
        if (_brandSmall is not null) _brandSmall.Visibility = _compactPreferred ? Visibility.Visible : Visibility.Collapsed;

        // Toggle version footer visibility when collapsing/expanding
        if (_navScroll?.Parent is Grid sidebar)
        {
            foreach (var child in sidebar.Children.OfType<FrameworkElement>())
            {
                if (Equals(child.Tag, "VersionFooter"))
                    child.Visibility = _compactPreferred ? Visibility.Collapsed : Visibility.Visible;
            }
        }

        Button? selectedButton = null;
        if (_compactPreferred)
        {
            // CC Switch icon rail: 10 clean centered group pills with crisp 20px outline icons
            foreach (var group in SettingsRegistry.Groups)
            {
                var members = SettingsRegistry.PagesInGroup(group.Id);
                if (members.Length == 0) continue;
                int target = LastGroupPage.TryGetValue(group.Id, out var saved) && members.Contains(saved) ? saved : members[0];
                bool selected = active.Group == group.Id;
                var button = new Button
                {
                    Style = (Style)FindResource("SettingsNav"),
                    Height = 40,
                    Width = 48,
                    Margin = new Thickness(0, 3, 0, 3),
                    Padding = new Thickness(0),
                    HorizontalAlignment = HorizontalAlignment.Center,
                    HorizontalContentAlignment = HorizontalAlignment.Center,
                    Content = LucideIcons.Draw(group.Icon, 20, selected ? TextPrimary : TextSecondary, 1.65),
                    Tag = selected ? "Selected" : null,
                    ToolTip = SettingsRegistry.GroupTitle(group.Id),
                };
                AutomationProperties.SetName(button, SettingsRegistry.GroupTitle(group.Id));
                button.Click += (_, _) => ShowPage(target);
                _navigation.Children.Add(button);
                if (selected) selectedButton = button;
            }
        }
        else
        {
            // DotIsle-inspired compact top-level sidebar (10 clean items, no flattened 25-row list; thin scrollbar appears only when window is short).
            foreach (var group in SettingsRegistry.Groups)
            {
                var members = SettingsRegistry.PagesInGroup(group.Id);
                if (members.Length == 0) continue;
                int target = LastGroupPage.TryGetValue(group.Id, out var saved) && members.Contains(saved) ? saved : members[0];
                bool selected = active.Group == group.Id;
                var row = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
                var label = TextLine(SettingsRegistry.GroupTitle(group.Id), UiPrefs.BodySize, selected ? TextPrimary : TextSecondary, selected ? FontWeights.Medium : FontWeights.Normal);
                label.TextTrimming = TextTrimming.CharacterEllipsis;
                row.Children.Add(new MarkedLine(LucideIcons.Draw(group.Icon, 18, selected ? TextPrimary : TextSecondary, 1.65), label, 12));
                if (group.Id == "about") { _updateBadge = UpdateBadge(); row.Children.Add(_updateBadge); }
                var button = new Button
                {
                    Style = (Style)FindResource("SettingsNav"),
                    Content = row,
                    Height = Math.Max(UiPrefs.NavRowHeight, 40),
                    Padding = new Thickness(12, 0, 12, 0),
                    Margin = new Thickness(0, 2, 0, 3),
                    Tag = selected ? "Selected" : null,
                };
                AutomationProperties.SetName(button, SettingsRegistry.GroupTitle(group.Id));
                button.Click += (_, _) => ShowPage(target);
                _navigation.Children.Add(button);
                if (selected) selectedButton = button;
            }
        }
        if (selectedButton is not null)
            Dispatcher.BeginInvoke(DispatcherPriority.Loaded, () => { if (selectedButton.IsLoaded) selectedButton.BringIntoView(); });
    }

    private void RenderGroupTabs(int page)
    {
        if (_groupTabBar is null) return;
        _groupTabBar.Children.Clear();
        var group = SettingsRegistry.GroupOf(page);
        var members = SettingsRegistry.PagesInGroup(group.Id);
        bool showTabs = members.Length >= 2;
        _groupTabBar.Visibility = showTabs ? Visibility.Visible : Visibility.Collapsed;
        if (!showTabs) return;

        foreach (int index in members)
        {
            int target = index;
            bool selected = target == page;
            var tabContent = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
            tabContent.Children.Add(LucideIcons.Draw(SettingsRegistry.Icon(target), 14, selected ? _palette.Accent : TextSecondary, 1.75));
            var tabLabel = TextLine(SettingsRegistry.Title(target), UiPrefs.CaptionSize, selected ? _palette.Accent : TextSecondary, selected ? FontWeights.SemiBold : FontWeights.Normal);
            tabLabel.Margin = new Thickness(6, 0, 0, 0);
            tabLabel.VerticalAlignment = VerticalAlignment.Center;
            tabContent.Children.Add(tabLabel);

            var pill = new Button
            {
                Content = tabContent,
                Style = (Style)FindResource("SettingsButton"),
                Height = 32,
                Padding = new Thickness(12, 0, 12, 0),
                Margin = new Thickness(0, 0, 6, 4),
                Background = UI.Brush(selected ? _palette.AccentSoft : "Transparent"),
                BorderBrush = UI.Brush(selected ? _palette.AccentFill : _palette.Border),
                BorderThickness = new Thickness(1),
                FocusVisualStyle = (Style)FindResource("SettingsFocus"),
                Cursor = Cursors.Hand,
                Tag = selected ? "Selected" : null,
            };
            var chromeTemplate = new ControlTemplate(typeof(Button));
            var bd = new FrameworkElementFactory(typeof(Border));
            bd.SetValue(Border.CornerRadiusProperty, new CornerRadius(16));
            bd.SetValue(Border.BackgroundProperty, new TemplateBindingExtension(BackgroundProperty));
            bd.SetValue(Border.BorderBrushProperty, new TemplateBindingExtension(BorderBrushProperty));
            bd.SetValue(Border.BorderThicknessProperty, new TemplateBindingExtension(BorderThicknessProperty));
            bd.SetValue(Border.PaddingProperty, new TemplateBindingExtension(PaddingProperty));
            var cp = new FrameworkElementFactory(typeof(ContentPresenter));
            cp.SetValue(HorizontalAlignmentProperty, HorizontalAlignment.Center);
            cp.SetValue(VerticalAlignmentProperty, VerticalAlignment.Center);
            bd.AppendChild(cp);
            chromeTemplate.VisualTree = bd;
            pill.Template = chromeTemplate;
            if (!selected)
            {
                pill.Background = UI.Brush(_palette.Inset);
                pill.MouseEnter += (_, _) => pill.Background = UI.Brush(_palette.Selected);
                pill.MouseLeave += (_, _) => pill.Background = UI.Brush(_palette.Inset);
            }
            AutomationProperties.SetName(pill, SettingsRegistry.Title(target));
            AutomationProperties.SetAutomationId(pill, "subtab-" + SettingsRegistry.Page(target).Id);
            pill.Click += (_, _) => ShowPage(target);
            _groupTabBar.Children.Add(pill);
            if (selected)
                Dispatcher.BeginInvoke(DispatcherPriority.Loaded, () => { if (pill.IsLoaded) pill.BringIntoView(); });
        }
    }

    private void UpdatePageHead(int page)
    {
        bool about = page == 7;
        var group = SettingsRegistry.GroupOf(page);
        var members = SettingsRegistry.PagesInGroup(group.Id);
        if (_headerIconHost is Border iconBorder) iconBorder.Child = LucideIcons.Draw(SettingsRegistry.Icon(page), 20, TextPrimary, 1.65);
        if (_headerTitleText is not null)
            _headerTitleText.Text = members.Length >= 2
                ? $"{SettingsRegistry.GroupTitle(group.Id)}  ·  {SettingsRegistry.Title(page)}"
                : SettingsRegistry.Title(page);
        // About renders its bespoke calligraphy Hero card inside the page body; keep the plain header wordmark hidden.
        if (_pageWordmark is not null) _pageWordmark.Visibility = Visibility.Collapsed;
        RenderGroupTabs(page);
        if (_resetButton is not null) _resetButton.Visibility = SettingsRegistry.Page(page).CanReset ? Visibility.Visible : Visibility.Collapsed;
        if (_pageHead?.Parent is FrameworkElement headHost)
            headHost.Visibility = !about && (members.Length >= 2 || SettingsRegistry.Page(page).CanReset || _pageSections.Count >= 3) ? Visibility.Visible : Visibility.Collapsed;
    }

    // --- In-window modal overlay helper (CC Switch DialogOverlay + DialogContent) ----------------------------------
    private void ShowModalOverlay(FrameworkElement dialogCard, Action? onDismiss = null)
    {
        if (_modalOverlayHost is null) return;
        CloseModalOverlay();
        var backdrop = new Border { Background = UI.Brush(_palette.Overlay) };
        backdrop.MouseLeftButtonDown += (_, _) => { CloseModalOverlay(); };
        var host = new Grid();
        host.Children.Add(backdrop);
        dialogCard.HorizontalAlignment = HorizontalAlignment.Center;
        dialogCard.VerticalAlignment = VerticalAlignment.Center;
        dialogCard.Margin = new Thickness(24);
        host.Children.Add(dialogCard);
        _modalOverlayHost.Children.Clear();
        _modalOverlayHost.Children.Add(host);
        _modalOverlayHost.Visibility = Visibility.Visible;
        _dismissModalOverlay = onDismiss;
    }

    private void CloseModalOverlay()
    {
        if (_modalOverlayHost is null) return;
        _modalOverlayHost.Children.Clear();
        _modalOverlayHost.Visibility = Visibility.Collapsed;
        var dismiss = _dismissModalOverlay;
        _dismissModalOverlay = null;
        dismiss?.Invoke();
    }

    // --- Page builders adapter -------------------------------------------------------------------------------------
    private void BuildPage(int page)
    {
        switch (page)
        {
            case 0: General(); break;
            case 1: Compact(); break;
            case 2: Expanded(); break;
            case 3: Pages(); break;
            case 4: ModelPrices(); break;
            case 5: MusicStyle(); break;
            case 6: Players(); break;
            case 7: About(); break;
            case ThemePage: ThemesPage(); break;
            case MonitorSettingsPage: MonitorSettings(); break;
            case SensorsPage: SensorsSettings(); break;
            case HotkeysPage: HotkeysSettings(); break;
            case DevicesSettingsPage: DevicesSettings(); break;
            case ClipboardSettingsPage: ClipboardSettings(); break;
            case TransferSettingsPage: TransferSettings(); break;
            case ClipboardSyncSettingsPage: ClipboardSyncSettings(); break;
            case ShelfLayoutSettingsPage: ShelfLayoutSettings(); break;
            case MusicGesturesPage: MusicGesturesSettings(); break;
            case ProfilesPage: ProfilesSettings(); break;
            case NoticesSettingsPage: NoticesPage(); break;
            case NoticeAppsSettingsPage: NoticeAppsPage(); break;
            case AgentsSettingsPage: AgentsSettings(); break;
            case MailSettingsPage: MailSettings(); break;
            case AgendaSettingsPage: AgendaSettings(); break;
            case WeatherSettingsPage: WeatherSettings(); break;
        }
    }
}
