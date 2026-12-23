using System.Diagnostics;
using BrimDeck.Core;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Threading;

namespace BrimDeck;

// Cross-page settings search. Every row built through the shared primitives registers itself with a stable anchor; the index
// is collected once per language by building each page off-screen in the real page area and then restoring the shown page.
public sealed partial class SettingsWindow
{
    internal sealed record SettingsSearchEntry(int Page, string PageTitle, string Section, string Title, string Details, string Anchor);

    private static readonly List<SettingsSearchEntry> SearchIndex = [];
    private static string SearchIndexLanguage = "";
    // Diagnostics: how many body rows (beyond page-title fallbacks) each page contributed, and how many indexed rows were not
    // found in the rendered page on the last non-index build.
    internal static int SearchIndexPages, SearchIndexBodyRows, SearchIndexFallbacks, SearchCoverageMissing;

    private bool _buildingIndex;
    private readonly List<SettingsSearchEntry> _collectedIndex = [];
    private readonly List<(string Anchor, string Title, string Details, string Section)> _pageBuildEntries = [];
    private readonly Dictionary<string, FrameworkElement> _rowAnchors = [];
    private readonly List<(string Title, FrameworkElement Element)> _pageSections = [];
    private string _buildPageId = "";
    private string _currentSection = "";
    private int _buildOrdinal;
    private DispatcherTimer? _rowHighlightTimer;

    private void BeginPageBuild(int page)
    {
        _buildPageId = SettingsRegistry.Page(page).Id;
        _currentSection = "";
        _buildOrdinal = 0;
        _pageBuildEntries.Clear();
        _pageSections.Clear();
        if (!_buildingIndex) _rowAnchors.Clear();
    }

    private void EndPageBuild(int page)
    {
        if (_buildingIndex)
        {
            string pageTitle = SettingsRegistry.Title(page);
            foreach (var (anchor, title, details, section) in _pageBuildEntries)
                _collectedIndex.Add(new SettingsSearchEntry(page, pageTitle, section, title, details, anchor));
            return;
        }
        if (SearchIndex.Count == 0 || SearchIndexLanguage != Loc.Language) return;
        int missing = 0;
        foreach (var entry in SearchIndex)
            if (entry.Page == page && !_rowAnchors.ContainsKey(entry.Anchor)) missing++;
        SearchCoverageMissing = missing;
        if (missing > 0) Debug.WriteLine($"[SettingsSearch] coverage: {missing} indexed rows not rendered on page {_buildPageId}");
        LogSearchDiag($"page {_buildPageId}: rows={_rowAnchors.Count} missing={missing}");
    }

    // Debug-build diagnostics for the search index coverage check (written beside the other per-feature diagnostic logs).
    [Conditional("DEBUG")]
    private static void LogSearchDiag(string text)
    {
        try { System.IO.File.AppendAllText(System.IO.Path.Combine(DataHome.Root, "settings-search.log"), text + Environment.NewLine); }
        catch { }
    }

    // Called by the shared row primitives. The ordinal keeps the anchor deterministic across the index pass and later builds.
    private void RegisterSettingRow(string? title, string? details, FrameworkElement row)
    {
        if (string.IsNullOrWhiteSpace(title)) return;
        string cleanTitle = title.Trim();
        string cleanDetails = (details ?? "").Replace("\r", " ").Replace("\n", " ").Trim();
        string anchor = _buildPageId + "#" + _buildOrdinal++;
        AutomationProperties.SetAutomationId(row, anchor);
        _rowAnchors[anchor] = row;
        _pageBuildEntries.Add((anchor, cleanTitle, cleanDetails, _currentSection));
    }

    private void SetSearchSection(string title) => _currentSection = title;

    private void RegisterPageSection(string title, FrameworkElement block)
    {
        if (string.IsNullOrWhiteSpace(title)) return;
        if (_pageSections.Any(section => section.Title == title)) return;
        _pageSections.Add((title, block));
    }

    // Sticky in-page anchors under the page title for pages with three or more sections (long pages such as General, About,
    // Notices, Hotkeys and Agent); a chip scrolls its section to the top of the reading column.
    private void RenderSectionNav()
    {
        if (_sectionNav is null) return;
        _sectionNav.Children.Clear();
        bool show = _pageSections.Count >= 3;
        _sectionNav.Visibility = show ? Visibility.Visible : Visibility.Collapsed;
        if (!show) return;
        foreach (var (title, element) in _pageSections)
        {
            var chip = new Button { Content = title, Style = (Style)FindResource("SettingsButton"), FontSize = 11.5, Padding = new Thickness(9, 3, 9, 3), Margin = new Thickness(0, 0, 6, 4), Background = Brushes.Transparent, Foreground = UI.Brush(TextSecondary) };
            AutomationProperties.SetName(chip, Loc.T("跳到", "Jump to") + " " + title);
            chip.Click += (_, _) => element.BringIntoView(new Rect(0, -8, 1, 1));
            _sectionNav.Children.Add(chip);
        }
    }

    private void EnsureSearchIndexBuilt()
    {
        if (SearchIndex.Count > 0 && SearchIndexLanguage == Loc.Language) return;
        if (_buildingIndex) return;
        int savedPage = _page;
        BuildSettingsSearchIndex();
        ShowPageCore(savedPage);
    }

    private void BuildSettingsSearchIndex()
    {
        if (SearchIndex.Count > 0 && SearchIndexLanguage == Loc.Language) return;
        _buildingIndex = true;
        _collectedIndex.Clear();
        try
        {
            foreach (var page in SettingsRegistry.Pages) ShowPageCore(page.Index);
        }
        finally
        {
            _buildingIndex = false;
        }
        SearchIndex.Clear();
        SearchIndex.AddRange(_collectedIndex);
        _collectedIndex.Clear();
        _rowAnchors.Clear();
        int fallbacks = 0; var fallbackIds = new List<string>();
        foreach (var page in SettingsRegistry.Pages)
        {
            if (!SearchIndex.Any(entry => entry.Page == page.Index))
            {
                SearchIndex.Add(new SettingsSearchEntry(page.Index, SettingsRegistry.Title(page.Index), "", SettingsRegistry.Title(page.Index), "", page.Id + "#page"));
                fallbacks++; fallbackIds.Add(page.Id);
            }
        }
        SearchIndexLanguage = Loc.Language;
        SearchIndexPages = SettingsRegistry.Pages.Length;
        SearchIndexBodyRows = SearchIndex.Count - fallbacks;
        SearchIndexFallbacks = fallbacks;
        SearchCoverageMissing = 0;
        Debug.WriteLine($"[SettingsSearch] indexed {SearchIndexBodyRows} rows on {SearchIndexPages} pages ({fallbacks} page-title fallbacks)");
        LogSearchDiag($"index: pages={SearchIndexPages} rows={SearchIndexBodyRows} fallbacks={SearchIndexFallbacks} [{string.Join(",", fallbackIds)}] missing={SearchCoverageMissing}");
    }

    // --- Search box and result popup -----------------------------------------------------------------------------------
    private void WireSearch()
    {
        if (_searchBox is null) return;
        _searchList = new StackPanel();
        var scroll = new ScrollViewer { Content = _searchList, MaxHeight = 340, VerticalScrollBarVisibility = ScrollBarVisibility.Auto, HorizontalScrollBarVisibility = ScrollBarVisibility.Disabled, Style = (Style)FindResource("SettingsScrollViewer") };
        _searchSurface = new Border { Child = scroll, Background = UI.Brush(_palette.Popup), BorderBrush = UI.Brush(_palette.Border), BorderThickness = new Thickness(1), CornerRadius = new CornerRadius(10), Padding = new Thickness(5), Width = 340 };
        _searchPopup = new Popup { PlacementTarget = _searchBox, Placement = PlacementMode.Bottom, StaysOpen = false, AllowsTransparency = true, VerticalOffset = 6, Child = _searchSurface, Focusable = false };
        _searchBox.GotKeyboardFocus += (_, _) => Dispatcher.BeginInvoke(DispatcherPriority.Background, EnsureSearchIndexBuilt);
        _searchBox.TextChanged += (_, _) => { UpdateSearchPlaceholder(); if (_searchBox.Text.Length > 0) EnsureSearchIndexBuilt(); UpdateSearchResults(_searchBox.Text); };
        _searchBox.PreviewKeyDown += SearchKeyDown;
        _searchBox.LostKeyboardFocus += (_, _) => Dispatcher.BeginInvoke(DispatcherPriority.Input, () => { if (_searchBox is not null && !_searchBox.IsKeyboardFocusWithin) CloseSearchPopup(); });
        UpdateSearchPlaceholder();
    }

    private void UpdateSearchPlaceholder()
    {
        if (_searchPlaceholder is null || _searchBox is null) return;
        _searchPlaceholder.Visibility = _searchBox.Text.Length == 0 ? Visibility.Visible : Visibility.Collapsed;
    }

    private void CloseSearchPopup()
    {
        if (_searchPopup is not null) _searchPopup.IsOpen = false;
    }

    private void UpdateSearchResults(string? query)
    {
        if (_searchList is null || _searchPopup is null) return;
        string q = (query ?? "").Trim().ToLowerInvariant();
        _searchList.Children.Clear(); _searchButtons.Clear(); _searchSelected = 0;
        if (q.Length == 0) { CloseSearchPopup(); return; }
        var terms = q.Split(' ', StringSplitOptions.RemoveEmptyEntries);
        var ranked = new List<(SettingsSearchEntry Entry, int Score)>();
        foreach (var entry in SearchIndex)
        {
            int score = 0; bool all = true;
            foreach (var term in terms)
            {
                int part = 0;
                if (entry.Title.Contains(term, StringComparison.OrdinalIgnoreCase)) part = entry.Title.StartsWith(term, StringComparison.OrdinalIgnoreCase) ? 100 : 70;
                else if (entry.Section.Contains(term, StringComparison.OrdinalIgnoreCase)) part = 35;
                else if (entry.PageTitle.Contains(term, StringComparison.OrdinalIgnoreCase)) part = 30;
                else if (entry.Details.Contains(term, StringComparison.OrdinalIgnoreCase)) part = 18;
                if (part == 0) { all = false; break; }
                score += part;
            }
            if (all) ranked.Add((entry, score));
        }
        var matches = ranked.OrderByDescending(pair => pair.Score).ThenBy(pair => pair.Entry.Page).ThenBy(pair => pair.Entry.Anchor).Take(12).Select(pair => pair.Entry).ToList();
        if (matches.Count == 0)
        {
            var empty = TextLine(Loc.T("没有找到相关设置", "No matching settings"), 12, TextTertiary); empty.Margin = new Thickness(10, 8, 10, 8);
            _searchList.Children.Add(empty);
            _searchSurface!.Width = Math.Max(300, _searchBox?.ActualWidth ?? 300);
            _searchPopup.IsOpen = true;
            return;
        }
        for (int i = 0; i < matches.Count; i++)
        {
            var entry = matches[i];
            var content = new Grid();
            content.ColumnDefinitions.Add(new ColumnDefinition());
            content.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            var text = new StackPanel();
            text.Children.Add(TextLine(entry.Title, 13, TextPrimary, FontWeights.Medium));
            string sub = entry.Section.Length > 0 ? entry.PageTitle + " · " + entry.Section : entry.PageTitle;
            var subLine = TextLine(sub, 11, TextTertiary); subLine.Margin = new Thickness(0, 2, 0, 0); text.Children.Add(subLine);
            content.Children.Add(text);
            var pageTag = TextLine(entry.PageTitle, 10.5, TextTertiary); pageTag.VerticalAlignment = VerticalAlignment.Center; pageTag.Margin = new Thickness(12, 0, 2, 0); Grid.SetColumn(pageTag, 1); content.Children.Add(pageTag);
            var button = new Button { Style = (Style)FindResource("SettingsButton"), Content = content, HorizontalContentAlignment = HorizontalAlignment.Stretch, Padding = new Thickness(10, 7, 10, 7), Margin = new Thickness(0, 1, 0, 1), Background = Brushes.Transparent, Tag = entry };
            int index = i;
            button.Click += (_, _) => ChooseSearchResult(entry);
            button.MouseEnter += (_, _) => { _searchSelected = index; HighlightSearchSelection(); };
            AutomationProperties.SetName(button, entry.Title + " · " + entry.PageTitle);
            _searchButtons.Add(button); _searchList.Children.Add(button);
        }
        _searchSurface!.Width = Math.Max(300, _searchBox?.ActualWidth ?? 300);
        _searchPopup.IsOpen = true;
        HighlightSearchSelection();
    }

    private void HighlightSearchSelection()
    {
        for (int i = 0; i < _searchButtons.Count; i++)
            _searchButtons[i].Background = i == _searchSelected ? UI.Brush(_palette.Inset) : Brushes.Transparent;
        if (_searchSelected >= 0 && _searchSelected < _searchButtons.Count)
        {
            var target = _searchButtons[_searchSelected];
            Dispatcher.BeginInvoke(DispatcherPriority.Input, () => target.BringIntoView());
        }
    }

    private void SearchKeyDown(object sender, KeyEventArgs e)
    {
        if (e.Key == Key.Escape) { if (_searchPopup?.IsOpen == true) CloseSearchPopup(); e.Handled = true; return; }
        if (_searchButtons.Count == 0) return;
        if (e.Key == Key.Down) { _searchSelected = (_searchSelected + 1) % _searchButtons.Count; HighlightSearchSelection(); e.Handled = true; }
        else if (e.Key == Key.Up) { _searchSelected = (_searchSelected - 1 + _searchButtons.Count) % _searchButtons.Count; HighlightSearchSelection(); e.Handled = true; }
        else if (e.Key == Key.Enter) { if (_searchSelected >= 0 && _searchSelected < _searchButtons.Count) { ChooseSearchResult((SettingsSearchEntry)_searchButtons[_searchSelected].Tag); e.Handled = true; } }
        else if (e.Key == Key.Tab) CloseSearchPopup();
    }

    private FrameworkElement? _highlightedRow;
    private Brush? _highlightedPrevious;

    private static void SetRowBackground(FrameworkElement row, Brush? brush)
    {
        if (row is Panel p) p.Background = brush;
        else if (row is Border b) b.Background = brush;
        else if (row is Control c) c.Background = brush;
    }

    private void RestoreRowHighlight()
    {
        if (_highlightedRow is not null) SetRowBackground(_highlightedRow, _highlightedPrevious);
        _highlightedRow = null; _highlightedPrevious = null;
    }

    private void ChooseSearchResult(SettingsSearchEntry entry)
    {
        CloseSearchPopup();
        if (_searchBox is not null) _searchBox.Text = "";
        ShowPage(entry.Page);
        Dispatcher.BeginInvoke(DispatcherPriority.ContextIdle, () => FocusSearchAnchor(entry));
    }

    private void FocusSearchAnchor(SettingsSearchEntry entry, int attempt = 0)
    {
        if (!_rowAnchors.TryGetValue(entry.Anchor, out var row) || row.ActualHeight <= 0)
        {
            if (attempt < 3) { Dispatcher.BeginInvoke(DispatcherPriority.ContextIdle, () => FocusSearchAnchor(entry, attempt + 1)); return; }
            _scroll?.ScrollToTop();
            return;
        }
        row.BringIntoView(new Rect(-8, -8, Math.Max(0, row.ActualWidth) + 16, Math.Max(0, row.ActualHeight) + 16));
        RestoreRowHighlight();
        var highlight = FindResource("SettingsAccentTint") as Brush ?? UI.Brush(_palette.Inset);
        _highlightedRow = row; _highlightedPrevious = row switch { Panel panel => panel.Background, Border border => border.Background, Control control => control.Background, _ => null };
        SetRowBackground(row, highlight);
        _rowHighlightTimer?.Stop();
        _rowHighlightTimer = new DispatcherTimer(TimeSpan.FromMilliseconds(2500), DispatcherPriority.Background, (_, _) =>
        {
            _rowHighlightTimer?.Stop();
            RestoreRowHighlight();
        }, Dispatcher);
        _rowHighlightTimer.Start();
    }
}
