using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Documents;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Effects;
using System.Windows.Threading;
using BrimDeck.Core;

namespace BrimDeck;

// Dual-pane What's New / Update dialog fusing Magpie's left-rail routing + right-pane grouped changelog
// with CC Switch's charcoal/warm-orange palette, Lucide icons, and Windows Island branding.
public sealed partial class SettingsWindow
{
    private const int ExpandedVersions = 6;

    internal async Task ShowReleaseNotesAsync()
    {
        const int aboutPage = 7;
        int generation = ++_updateOpenGeneration;
        ShowPage(aboutPage);
        await Dispatcher.InvokeAsync(() => { }, DispatcherPriority.Loaded);
        if (generation != _updateOpenGeneration || !IsLoaded || !IsVisible || _app.Exiting) return;
        ShowReleaseNotes();
    }

    internal void ShowReleaseNotes()
    {
        if (!IsVisible && _modalOverlayHost is null) return;
        var updates = _app.Updates;
        string? updatedFrom = updates.UpdatedFrom;
        bool hasPendingUpdate = updates.HasUpdate;
        string targetVersion = hasPendingUpdate && !string.IsNullOrWhiteSpace(updates.Release?.Version)
            ? updates.Release!.Version.TrimStart('v')
            : updates.CurrentVersion.TrimStart('v');

        var allEntries = ReleaseHistory.Shown(ReleaseHistory.Bundled, updates.CurrentVersion, updates.Beta);
        var entries = allEntries.Take(ExpandedVersions).ToList();
        var catalog = ReleaseNotesCatalog.Build(entries, Loc.Language);

        // Responsive card size for both normal (1120+ DIP) and narrow (840 DIP) windows.
        double hostW = ActualWidth > 200 ? ActualWidth : 1120;
        double hostH = ActualHeight > 200 ? ActualHeight : 760;
        bool narrow = hostW < 920;
        double cardW = Math.Clamp(hostW - (narrow ? 48 : 110), 560, 820);
        double cardH = Math.Clamp(hostH - (narrow ? 64 : 110), 440, 620);
        double railW = narrow ? 156 : 196;

        // --- Header bar -------------------------------------------------------------------------------------------
        var headerBar = new Border
        {
            BorderBrush = UI.Brush(_palette.Border),
            BorderThickness = new Thickness(0, 0, 0, 1),
            Padding = new Thickness(22, 16, 14, 16),
        };
        var headerGrid = new Grid();
        headerGrid.ColumnDefinitions.Add(new ColumnDefinition());
        headerGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

        var titleLine = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
        titleLine.Children.Add(LucideIcons.Draw("sparkles", 19, _palette.Accent, 1.8));
        string headingText = hasPendingUpdate
            ? Loc.T($"更新到 v{targetVersion}", $"Update to v{targetVersion}")
            : Loc.T($"已更新到 v{targetVersion}", $"Updated to v{targetVersion}");
        var titleText = TextLine(headingText, UiPrefs.DialogTitleSize, TextPrimary, FontWeights.SemiBold);
        titleText.Margin = new Thickness(8, 0, 0, 0);
        titleText.VerticalAlignment = VerticalAlignment.Center;
        titleLine.Children.Add(titleText);

        string subtitleText = !string.IsNullOrWhiteSpace(updatedFrom)
            ? Loc.T($"自 v{updatedFrom.TrimStart('v')} 以来的更新内容", $"Changes since v{updatedFrom.TrimStart('v')}")
            : entries.Count > 1
                ? Loc.T($"自 v{entries[^1].Version.TrimStart('v')} 以来的更新内容", $"Changes since v{entries[^1].Version.TrimStart('v')}")
                : Loc.T("Windows Island 版本更新说明", "Windows Island release notes");
        var subtitle = TextLine(subtitleText, 12.5, TextSecondary);
        subtitle.Margin = new Thickness(12, 1, 0, 0);
        subtitle.VerticalAlignment = VerticalAlignment.Center;
        subtitle.TextTrimming = TextTrimming.CharacterEllipsis;

        var titleMeta = new WrapPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
        titleMeta.Children.Add(titleLine);
        titleMeta.Children.Add(subtitle);
        headerGrid.Children.Add(titleMeta);

        var closeBtn = new Button
        {
            Style = (Style)FindResource("SettingsButton"),
            Width = 32,
            Height = 32,
            Padding = new Thickness(0),
            Content = LucideIcons.Draw("x", 16, TextSecondary, 1.8),
            VerticalAlignment = VerticalAlignment.Center,
            HorizontalAlignment = HorizontalAlignment.Right,
            ToolTip = Loc.T("关闭 (Esc)", "Close (Esc)"),
        };
        AutomationProperties.SetName(closeBtn, Loc.T("关闭更新说明", "Close release notes"));
        closeBtn.Click += (_, _) => CloseModalOverlay();
        Grid.SetColumn(closeBtn, 1);
        headerGrid.Children.Add(closeBtn);
        headerBar.Child = headerGrid;

        // --- Body: Dual-pane (left route rail + right scrollable changelog) --------------------------------------
        var bodyGrid = new Grid();
        bodyGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(railW) });
        bodyGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });

        var railPanel = new StackPanel { Margin = new Thickness(10, 12, 10, 12) };
        var rightContent = new StackPanel { Margin = new Thickness(24, 18, 22, 22) };

        var rightScroll = new ScrollViewer
        {
            Content = rightContent,
            VerticalScrollBarVisibility = ScrollBarVisibility.Auto,
            HorizontalScrollBarVisibility = ScrollBarVisibility.Disabled,
            Style = (Style)FindResource("SettingsScrollViewer"),
            Focusable = false,
        };
        AutomationProperties.SetName(rightScroll, Loc.T("更新详情", "Release details"));

        var leftScroll = new ScrollViewer
        {
            Content = railPanel,
            VerticalScrollBarVisibility = ScrollBarVisibility.Auto,
            HorizontalScrollBarVisibility = ScrollBarVisibility.Disabled,
            Style = (Style)FindResource("SettingsScrollViewer"),
            Focusable = false,
        };
        AutomationProperties.SetName(leftScroll, Loc.T("更新分类目录", "Release categories"));

        var railHost = new Border
        {
            Background = UI.Brush(_palette.Sidebar),
            BorderBrush = UI.Brush(_palette.Border),
            BorderThickness = new Thickness(0, 0, 1, 0),
            Child = leftScroll,
        };

        var anchors = new List<(string Key, FrameworkElement Target)>();
        var railButtons = new Dictionary<string, (Button Btn, Border Bar, TextBlock Label, bool IsCategory)>(StringComparer.Ordinal);
        string activeKey = "";
        bool suppressScrollSpy = false;
        DispatcherTimer? spyTimer = null;

        void SetActiveRoute(string key, bool scrollRail = false)
        {
            if (activeKey == key) return;
            activeKey = key;
            foreach (var (k, item) in railButtons)
            {
                bool active = k == key;
                item.Btn.Background = active ? UI.Brush(_palette.Selected) : Brushes.Transparent;
                item.Bar.Opacity = active ? 1.0 : 0.0;
                item.Label.Foreground = UI.Brush(active ? TextPrimary : item.IsCategory ? TextPrimary : TextSecondary);
                item.Label.FontWeight = active || item.IsCategory ? FontWeights.SemiBold : FontWeights.Normal;
                if (active && scrollRail && item.Btn.IsLoaded) item.Btn.BringIntoView();
            }
        }

        void ScrollToAnchor(string key)
        {
            var hit = anchors.FirstOrDefault(a => a.Key == key);
            if (hit.Target is null) return;
            SetActiveRoute(key);
            suppressScrollSpy = true;
            try
            {
                var pt = hit.Target.TransformToAncestor(rightContent).Transform(new Point(0, 0));
                rightScroll.ScrollToVerticalOffset(Math.Max(0, pt.Y - 10));
            }
            catch { hit.Target.BringIntoView(new Rect(0, -10, 1, 1)); }

            spyTimer ??= new DispatcherTimer(DispatcherPriority.Background, Dispatcher) { Interval = TimeSpan.FromMilliseconds(260) };
            spyTimer.Stop();
            spyTimer.Tick += (_, _) => { spyTimer.Stop(); suppressScrollSpy = false; };
            spyTimer.Start();
        }

        Button CreateRailButton(string key, string label, int? count, bool isCategory)
        {
            var bar = new Border
            {
                Width = 3,
                CornerRadius = new CornerRadius(1.5),
                Background = UI.Brush(_palette.AccentFill),
                Margin = new Thickness(0, 5, 8, 5),
                Opacity = 0,
            };
            var text = TextLine(label, isCategory ? 13 : 12.5, isCategory ? TextPrimary : TextSecondary, isCategory ? FontWeights.SemiBold : FontWeights.Normal);
            text.TextTrimming = TextTrimming.CharacterEllipsis;
            text.VerticalAlignment = VerticalAlignment.Center;

            var row = new Grid();
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            row.ColumnDefinitions.Add(new ColumnDefinition());
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            row.Children.Add(bar);
            Grid.SetColumn(text, 1);
            row.Children.Add(text);
            if (count is { } c)
            {
                var badge = TextLine(c.ToString(), 11.5, TextTertiary);
                badge.VerticalAlignment = VerticalAlignment.Center;
                badge.Margin = new Thickness(6, 0, 2, 0);
                Grid.SetColumn(badge, 2);
                row.Children.Add(badge);
            }

            var btn = new Button
            {
                Content = row,
                Height = isCategory ? 34 : 30,
                Padding = new Thickness(isCategory ? 8 : 20, 0, 8, 0),
                Margin = new Thickness(0, isCategory && railPanel.Children.Count > 0 ? 8 : 1, 0, 1),
                HorizontalContentAlignment = HorizontalAlignment.Stretch,
                Background = Brushes.Transparent,
                BorderThickness = new Thickness(0),
                FocusVisualStyle = (Style)FindResource("SettingsFocus"),
                Cursor = Cursors.Hand,
            };
            var tpl = new ControlTemplate(typeof(Button));
            var bd = new FrameworkElementFactory(typeof(Border));
            bd.SetValue(Border.CornerRadiusProperty, new CornerRadius(7));
            bd.SetValue(Border.BackgroundProperty, new TemplateBindingExtension(BackgroundProperty));
            bd.SetValue(Border.PaddingProperty, new TemplateBindingExtension(PaddingProperty));
            var cp = new FrameworkElementFactory(typeof(ContentPresenter));
            cp.SetValue(VerticalAlignmentProperty, VerticalAlignment.Center);
            bd.AppendChild(cp);
            tpl.VisualTree = bd;
            btn.Template = tpl;
            btn.MouseEnter += (_, _) => { if (activeKey != key) btn.Background = UI.Brush(_palette.Inset); };
            btn.MouseLeave += (_, _) => { if (activeKey != key) btn.Background = Brushes.Transparent; };
            btn.Click += (_, _) => ScrollToAnchor(key);
            AutomationProperties.SetName(btn, count is { } n ? $"{label} {n}" : label);
            AutomationProperties.SetAutomationId(btn, "release-route-" + key);
            railButtons[key] = (btn, bar, text, isCategory);
            return btn;
        }

        if (catalog.Count == 0)
        {
            var empty = new StackPanel
            {
                HorizontalAlignment = HorizontalAlignment.Center,
                VerticalAlignment = VerticalAlignment.Center,
                Margin = new Thickness(0, 80, 0, 0),
            };
            empty.Children.Add(LucideIcons.Draw("sparkles", 28, TextTertiary, 1.5));
            var emptyText = TextLine(Loc.T("这个版本没有附带更新说明。", "This version has no release notes."), 13.5, TextSecondary);
            emptyText.Margin = new Thickness(0, 10, 0, 0);
            emptyText.HorizontalAlignment = HorizontalAlignment.Center;
            empty.Children.Add(emptyText);
            rightContent.Children.Add(empty);
        }
        else
        {
            foreach (var cat in catalog)
            {
                string catKey = "cat:" + cat.Id;
                railPanel.Children.Add(CreateRailButton(catKey, cat.Label, cat.Count, isCategory: true));

                var catHeader = new StackPanel
                {
                    Margin = new Thickness(0, rightContent.Children.Count == 0 ? 0 : 22, 0, 10),
                };
                var catLine = new Grid();
                catLine.ColumnDefinitions.Add(new ColumnDefinition());
                catLine.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
                catLine.Children.Add(TextLine(cat.Label, 15.5, TextPrimary, FontWeights.SemiBold));
                var catCount = TextLine(cat.Count.ToString(), 12, TextTertiary);
                catCount.VerticalAlignment = VerticalAlignment.Center;
                Grid.SetColumn(catCount, 1);
                catLine.Children.Add(catCount);
                catHeader.Children.Add(catLine);
                catHeader.Children.Add(new Border { Height = 1, Background = UI.Brush(_palette.RowDivider), Margin = new Thickness(0, 6, 0, 0) });
                rightContent.Children.Add(catHeader);
                anchors.Add((catKey, catHeader));

                foreach (var mod in cat.Modules)
                {
                    string modKey = $"mod:{cat.Id}:{mod.Id}";
                    railPanel.Children.Add(CreateRailButton(modKey, mod.Label, null, isCategory: false));

                    var modHeading = TextLine(mod.Label, 13.5, TextPrimary, FontWeights.SemiBold);
                    modHeading.Margin = new Thickness(0, 10, 0, 4);
                    rightContent.Children.Add(modHeading);
                    anchors.Add((modKey, modHeading));

                    foreach (var item in mod.Items)
                    {
                        var itemRow = new Grid { Margin = new Thickness(2, 4, 0, 4) };
                        itemRow.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(14) });
                        itemRow.ColumnDefinitions.Add(new ColumnDefinition());
                        var dot = TextLine("•", 13, TextTertiary);
                        dot.VerticalAlignment = VerticalAlignment.Top;
                        itemRow.Children.Add(dot);

                        var words = InlineWithVersion(item.Text, item.Version);
                        Grid.SetColumn(words, 1);
                        itemRow.Children.Add(words);
                        rightContent.Children.Add(itemRow);
                    }
                }
            }

            // Initialize first category active
            SetActiveRoute("cat:" + catalog[0].Id);
        }

        // Scroll-spy keeps the left route rail highlighted in sync with the right changelog viewport.
        rightScroll.ScrollChanged += (_, _) =>
        {
            if (suppressScrollSpy || anchors.Count == 0) return;
            double viewTop = rightScroll.VerticalOffset + 24;
            string? best = anchors[0].Key;
            foreach (var (key, el) in anchors)
            {
                try
                {
                    double y = el.TransformToAncestor(rightContent).Transform(new Point(0, 0)).Y;
                    if (y <= viewTop) best = key;
                    else break;
                }
                catch { }
            }
            if (best is not null) SetActiveRoute(best, scrollRail: true);
        };

        bodyGrid.Children.Add(railHost);
        Grid.SetColumn(rightScroll, 1);
        bodyGrid.Children.Add(rightScroll);

        // --- Footer bar -------------------------------------------------------------------------------------------
        var footerBar = new Border
        {
            BorderBrush = UI.Brush(_palette.Border),
            BorderThickness = new Thickness(0, 1, 0, 0),
            Padding = new Thickness(20, 12, 20, 12),
        };
        var footerGrid = new Grid();
        footerGrid.ColumnDefinitions.Add(new ColumnDefinition());
        footerGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

        var viewFull = ActionButton(Loc.T("查看完整更新内容 ↗", "View full release notes ↗"), () =>
        {
            var url = entries.Count == 1
                ? BrimDeck.Updates.GitHubUpdates.RepositoryUrl + "/releases/tag/v" + entries[0].Version.TrimStart('v')
                : BrimDeck.Updates.GitHubUpdates.RepositoryUrl + "/releases";
            UI.OpenUrl(url);
            CloseModalOverlay();
        });
        viewFull.Style = (Style)FindResource("SettingsLink");
        viewFull.VerticalAlignment = VerticalAlignment.Center;
        viewFull.FontSize = 12.5;
        footerGrid.Children.Add(viewFull);

        var footerRight = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
        var later = ActionButton(Loc.T("稍后", "Later"), CloseModalOverlay);
        later.Style = (Style)FindResource("SettingsOutlineButton");
        later.Padding = new Thickness(16, 7, 16, 7);
        later.FontSize = 13;

        string primaryLabel = hasPendingUpdate ? Loc.T("前往更新", "Go to update") : Loc.T("知道了", "Got it");
        var primary = ActionButton(primaryLabel, () =>
        {
            CloseModalOverlay();
            if (hasPendingUpdate) ShowPage(7);
        }, primary: true);
        primary.Padding = new Thickness(18, 7, 18, 7);
        primary.FontSize = 13;
        primary.MinWidth = 82;
        primary.Margin = new Thickness(10, 0, 0, 0);

        footerRight.Children.Add(later);
        footerRight.Children.Add(primary);
        Grid.SetColumn(footerRight, 1);
        footerGrid.Children.Add(footerRight);
        footerBar.Child = footerGrid;

        var layout = new Grid();
        layout.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
        layout.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) });
        layout.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
        layout.Children.Add(headerBar);
        Grid.SetRow(bodyGrid, 1);
        layout.Children.Add(bodyGrid);
        Grid.SetRow(footerBar, 2);
        layout.Children.Add(footerBar);

        var card = new Border
        {
            Width = cardW,
            Height = cardH,
            CornerRadius = new CornerRadius(14),
            Background = UI.Brush(_palette.Card),
            BorderBrush = UI.Brush(_palette.CardBorder),
            BorderThickness = new Thickness(1),
            ClipToBounds = true,
            Child = layout,
            Effect = new DropShadowEffect
            {
                Color = Colors.Black,
                BlurRadius = 36,
                ShadowDepth = 10,
                Opacity = _palette.Dark ? 0.55 : 0.18,
            },
        };
        card.MouseLeftButtonDown += (_, e) => e.Handled = true;
        AutomationProperties.SetName(card, Loc.T("Windows Island 更新内容", "What's new in Windows Island"));

        updates.MarkNotesSeen();
        ShowModalOverlay(card);
    }

    private TextBlock InlineWithVersion(string text, string version)
    {
        var block = Inline(text, 13.5, TextPrimary);
        block.LineHeight = 21;
        block.Inlines.Add(new Run("  " + version)
        {
            FontSize = 11.5,
            Foreground = UI.Brush(TextTertiary),
        });
        return block;
    }

    private static (string Label, bool IsFix) ClassifyNoteItem(string heading, string text)
    {
        var cat = ReleaseNotesCatalog.ClassifyCategory(heading, text);
        return cat switch
        {
            ReleaseNotesCatalog.CatFix => (Loc.T("修复", "Fix"), true),
            ReleaseNotesCatalog.CatPerf or ReleaseNotesCatalog.CatImprove => (Loc.T("优化", "Polish"), false),
            _ => (Loc.T("新增", "New"), false),
        };
    }

    // Release notes renderer kept for inline update views (SettingsUpdates.cs).
    private void FillNotes(Panel target, string text, bool useBadges = false)
    {
        target.Children.Clear();
        string currentHeading = "";
        foreach (var raw in text.Replace("\r\n", "\n").Split('\n'))
        {
            var line = raw.TrimEnd();
            var content = line.TrimStart();
            if (content.Length == 0) continue;
            if (content.StartsWith("- ", StringComparison.Ordinal) || content.StartsWith("* ", StringComparison.Ordinal))
            {
                int level = (line.Length - content.Length) / 2;
                var textContent = content[2..].Trim();
                if (useBadges && level == 0)
                {
                    var (badgeLabel, _) = ClassifyNoteItem(currentHeading, textContent);
                    var row = new Grid { Margin = new Thickness(0, target.Children.Count == 0 ? 0 : 7, 0, 0) };
                    row.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
                    row.ColumnDefinitions.Add(new ColumnDefinition());
                    var badge = new Border
                    {
                        CornerRadius = new CornerRadius(5),
                        Background = UI.Brush(_palette.Inset),
                        BorderBrush = UI.Brush(_palette.Border),
                        BorderThickness = new Thickness(1),
                        Padding = new Thickness(6, 1, 6, 1),
                        Margin = new Thickness(0, 2, 9, 0),
                        VerticalAlignment = VerticalAlignment.Top,
                        Child = TextLine(badgeLabel, 11, TextSecondary, FontWeights.Medium),
                    };
                    row.Children.Add(badge);
                    var words = Inline(textContent, 13.5, TextPrimary);
                    words.LineHeight = 21;
                    Grid.SetColumn(words, 1);
                    row.Children.Add(words);
                    target.Children.Add(row);
                }
                else
                {
                    var item = new Grid { Margin = new Thickness(level * 14, 4, 0, 0) };
                    item.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(14) });
                    item.ColumnDefinitions.Add(new ColumnDefinition());
                    item.Children.Add(TextLine(level == 0 ? "•" : "◦", 12.5, TextSecondary));
                    var words = Inline(textContent, 12.5, TextSecondary);
                    words.LineHeight = 19;
                    Grid.SetColumn(words, 1);
                    item.Children.Add(words);
                    target.Children.Add(item);
                }
            }
            else
            {
                currentHeading = content.TrimStart('#').Trim();
                if (!useBadges)
                {
                    var heading = Inline(currentHeading, 13, TextPrimary, FontWeights.SemiBold);
                    heading.Margin = new Thickness(0, target.Children.Count == 0 ? 0 : 12, 0, 2);
                    target.Children.Add(heading);
                }
            }
        }
        if (target.Children.Count > 0)
            target.Children[0].SetValue(MarginProperty, ((FrameworkElement)target.Children[0]).Margin with { Top = 0 });
    }

    // Wrapped text whose **marked** parts are bold. An unpaired "**" stays as written.
    private TextBlock Inline(string text, double size, string color, FontWeight? weight = null)
    {
        var block = TextLine("", size, color, weight);
        block.TextWrapping = TextWrapping.Wrap;
        var parts = text.Split("**");
        for (int i = 0; i < parts.Length; i++)
        {
            bool bold = i % 2 == 1 && i < parts.Length - 1;
            string part = i % 2 == 1 && !bold ? "**" + parts[i] : parts[i];
            if (part.Length > 0)
                block.Inlines.Add(new Run(part) { FontWeight = bold ? FontWeights.SemiBold : block.FontWeight });
        }
        return block;
    }
}
