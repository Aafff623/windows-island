using System.Globalization;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Documents;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Shapes;
using BrimDeck.Core;

namespace BrimDeck;

// The Pane page inside the usage page: Pane's provider cards (quotas, pace, stale/error states), the Total Spend / Token statistics
// views built from Pane's local spend ledger, and Pane's sources and doctor checks. Everything shown comes from Pane's loopback API
// or Pane's own spend_history.json; the interactions mirror Pane's cards, period/metric/grouping tabs and stats heatmap.
public partial class MainWindow
{
    private enum PaneTab { Quotas, Tokens, Diagnostics }
    private enum PaneFilter { All, Ok, Error, Stale, NoCredentials }
    private enum PaneSpendRange { Today, Yesterday, D7, D30, All }
    private enum PaneMetric { Cost, Tokens }
    private enum PaneGrouping { Tool, Model }
    private enum PaneStatsRange { D7, D30 }
    private enum PaneHeatMode { Daily, Weekly, Cumulative }

    private bool _paneOpen;
    private PaneTab _paneTab = PaneTab.Quotas;
    private PaneFilter _paneFilter = PaneFilter.All;
    private string _paneProvider = "";
    private PaneSpendRange _paneSpendRange = PaneSpendRange.Today;
    private PaneMetric _paneMetric = PaneMetric.Cost;
    private PaneGrouping _paneGrouping = PaneGrouping.Tool;
    private PaneStatsRange _paneStatsRange = PaneStatsRange.D7;
    private PaneHeatMode _paneHeatMode = PaneHeatMode.Daily;
    private DateOnly _paneSelectedDay = DateOnly.FromDateTime(DateTime.Now);
    private double _paneScrollOffset;

    private sealed record PaneBuild(object Snapshots, PaneTab Tab, PaneFilter Filter, string Provider, PaneSpendRange SpendRange, PaneMetric Metric,
        PaneGrouping Grouping, PaneStatsRange StatsRange, PaneHeatMode Heat, DateOnly Day, int Theme, string Language, bool Refreshing, long Minute) : UsageBuild;

    internal PaneData? PaneInfo => Snapshots.FirstOrDefault(snapshot => snapshot.Id == ProviderId.Pane)?.Pane;
    private bool UsageSubpage => _details || _paneOpen;
    private static readonly string[] PanePalette = ["#4F95FF", "#98DBB0", "#E5A385", "#9CB9FF", "#7A60E3", "#27BD51", "#FFB020", "#68CDEB", "#FF6900", "#B18CFF"];

    private void OpenPaneView(PaneTab tab = PaneTab.Quotas, int? days = null)
    {
        if (!IsUsagePage && Settings.UsagePage) SelectPage(DeckPage.Usage, remember: false);
        if (!Settings.UsagePage) return;
        _usageHandover = UsageSubpage ? Handover.Dissolve : Handover.Forward;
        _details = false;
        _paneOpen = true;
        _paneTab = tab;
        if (days == 1) { _paneSpendRange = PaneSpendRange.Today; _paneSelectedDay = DateOnly.FromDateTime(DateTime.Now); }
        else if (days is 7 or 30)
        {
            _paneSpendRange = days == 7 ? PaneSpendRange.D7 : PaneSpendRange.D30;
            _paneStatsRange = days == 7 ? PaneStatsRange.D7 : PaneStatsRange.D30;
        }
        _paneScrollOffset = 0;
        RenderUsage();
    }

    private void PaneSelectTab(PaneTab tab) { _paneTab = tab; _usageHandover = Handover.Dissolve; _paneScrollOffset = 0; RenderUsage(); }

    private void RenderPaneToolbar()
    {
        ModelToolbar.ColumnDefinitions.Clear();
        ModelToolbar.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(28) });
        ModelToolbar.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(8) });
        ModelToolbar.ColumnDefinitions.Add(new ColumnDefinition());
        var back = ModelAction("\uE76B", Loc.T("返回用量", "Back to usage"), () => ShowModelDetails(false), icon: true);
        _backToolTip ??= UI.LeftwardToolTip(null!);
        _backToolTip.Content = back.ToolTip; back.ToolTip = _backToolTip;
        ModelToolbar.Children.Add(back);
        var host = new Grid();
        host.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        host.ColumnDefinitions.Add(new ColumnDefinition());
        host.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        var tabs = Segmented(
        [
            new(Loc.T("额度", "Quotas"), Loc.T("Pane 额度与来源状态", "Pane quotas and source status"), _paneTab == PaneTab.Quotas, () => PaneSelectTab(PaneTab.Quotas)),
            new(Loc.T("Token 统计", "Token stats"), Loc.T("Pane Token 与花费统计", "Pane token and spend statistics"), _paneTab == PaneTab.Tokens, () => PaneSelectTab(PaneTab.Tokens)),
            new(Loc.T("来源与诊断", "Sources & doctor"), Loc.T("Pane 本地来源与诊断", "Pane local sources and doctor checks"), _paneTab == PaneTab.Diagnostics, () => PaneSelectTab(PaneTab.Diagnostics)),
        ], 12, 22, 8, centerText: true, glide: "pane-tabs");
        host.Children.Add(tabs);
        var refresh = ModelAction(Refreshing ? Loc.T("刷新中…", "Refreshing…") : Loc.T("刷新", "Refresh"), Loc.T("重新读取 Pane 数据", "Read Pane data again"), () => { SyncNow(); RenderUsage(); });
        refresh.IsEnabled = !Refreshing;
        Grid.SetColumn(refresh, 2); host.Children.Add(refresh);
        Grid.SetColumn(host, 2); ModelToolbar.Children.Add(host);
    }

    private void RenderPane()
    {
        UsageContent.Margin = new Thickness(14, 0, 14, 8);
        var data = PaneInfo;
        var panel = new StackPanel();
        switch (_paneTab)
        {
            case PaneTab.Quotas: RenderPaneQuotas(panel, data); break;
            case PaneTab.Tokens: RenderPaneTokens(panel, data); break;
            default: RenderPaneDiagnostics(panel, data); break;
        }
        var scroll = new ScrollViewer { Content = panel, Style = (Style)FindResource("ModelScrollViewer"), Focusable = true, FocusVisualStyle = null };
        _modelScroll = scroll;
        double offset = _paneScrollOffset;
        scroll.ScrollChanged += (_, e) => { if (e.VerticalChange != 0) _paneScrollOffset = scroll.VerticalOffset; };
        scroll.Loaded += (_, _) => scroll.ScrollToVerticalOffset(offset);
        UsageContent.Children.Add(scroll);
    }

    // ── shared bits ────────────────────────────────────────────────────────────

    private string PaneColor => Look.DefaultAppColor(ProviderId.Pane);
    private string PaneDanger => Look.Hex("danger");
    private string PaneSuccess => Look.Hex("success");
    private string PaneCaution => Look.Hex("caution");

    private Border PaneChip(string text, string color, string? tip = null) => new()
    {
        Child = UI.Fixed(text, 10.5, 18, color, FontWeights.SemiBold), BorderBrush = UI.Brush(color), BorderThickness = new Thickness(1),
        CornerRadius = new CornerRadius(Look.Corner(4)), Padding = new Thickness(5, 0, 5, 0), Margin = new Thickness(6, 0, 0, 0),
        VerticalAlignment = VerticalAlignment.Center, ToolTip = tip
    };

    private Border PaneBanner(string text, string color) => new()
    {
        Child = UI.Text(text, 11.5, color), Background = UI.Brush(Look.Fill), BorderBrush = UI.Brush(color), BorderThickness = new Thickness(1),
        CornerRadius = new CornerRadius(Look.Corner(6)), Padding = new Thickness(8, 5, 8, 5), Margin = new Thickness(0, 0, 0, 6)
    };

    private Border PaneCard(UIElement child, Thickness? padding = null) => new()
    {
        Child = child, Background = UI.Brush(Look.Hex("fill")), CornerRadius = new CornerRadius(Look.Corner(8)),
        Padding = padding ?? new Thickness(10, 7, 10, 8), Margin = new Thickness(0, 0, 0, 6)
    };

    private Grid PaneBar(double fraction, string color, double height = 4)
    {
        fraction = Math.Clamp(fraction, 0, 1);
        var grid = new Grid { Height = height, Background = UI.Brush(Look.Hex("track")) };
        grid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(fraction, GridUnitType.Star) });
        grid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1 - fraction, GridUnitType.Star) });
        grid.Children.Add(new Border { Background = UI.Brush(color), CornerRadius = new CornerRadius(height / 2) });
        return grid;
    }

    private static string PaneDuration(TimeSpan span)
    {
        if (span <= TimeSpan.Zero) return Loc.T("已到时间", "due");
        if (span.TotalDays >= 1) return Loc.T($"{(int)span.TotalDays} 天 {span.Hours} 时后", $"in {(int)span.TotalDays}d {span.Hours}h");
        if (span.TotalHours >= 1) return Loc.T($"{span.Hours} 时 {span.Minutes} 分后", $"in {span.Hours}h {span.Minutes}m");
        return Loc.T($"{Math.Max(1, (int)Math.Ceiling(span.TotalMinutes))} 分后", $"in {Math.Max(1, (int)Math.Ceiling(span.TotalMinutes))}m");
    }

    private static string PaneAge(TimeSpan span)
    {
        if (span.TotalSeconds < 60) return Loc.T($"{(int)Math.Max(0, span.TotalSeconds)} 秒前", $"{(int)Math.Max(0, span.TotalSeconds)}s ago");
        if (span.TotalMinutes < 60) return Loc.T($"{(int)span.TotalMinutes} 分钟前", $"{(int)span.TotalMinutes}m ago");
        return Loc.T($"{(int)span.TotalHours} 小时前", $"{(int)span.TotalHours}h ago");
    }

    private static string PaneMoney(double value) => "$" + value.ToString("N2", CultureInfo.InvariantCulture);

    private static string PaneTokens(double value) => value <= 0 ? "0" : UI.Number((long)Math.Round(value));

    private string PaneProviderName(string id, PaneData? data)
    {
        string bare = id.Contains('@') ? id[..id.IndexOf('@')] : id;
        var providers = data?.Providers?.Providers ?? [];
        if (providers.FirstOrDefault(p => p.Id == id) is { DisplayName.Length: > 0 } exact) return exact.DisplayName;
        if (providers.FirstOrDefault(p => p.Id == bare) is { DisplayName.Length: > 0 } family) return family.DisplayName;
        return bare switch
        {
            "claude" => "Claude", "codex" => "Codex", "antigravity" => "Antigravity", "cursor" => "Cursor", "opencode" => "OpenCode",
            "moonshot" or "kimi" => "Kimi", "zcode" => "ZCode", "gemini" => "Gemini", "qwen" or "qwenwork" => "Qwen", "qoder" => "Qoder",
            "qodercn" => "Qoder CN", "trae" or "traecn" => "TRAE", "codebuddy" or "codebuddycn" => "CodeBuddy", "workbuddy" => "WorkBuddy",
            "copilot" => "Copilot", "grok" => "Grok", "devin" => "Devin", "minimax" or "mcode" => "MiniMax", "openrouter" => "OpenRouter",
            "deepseek" => "DeepSeek", "hermes" => "Hermes", "commandcode" => "Command Code", "aihubmix" => "AihubMix", _ => id
        };
    }

    private static string PaneStatusText(PaneProvider p) => p.Status switch
    {
        "ok" => p.Stale ? Loc.T("过期", "Stale") : Loc.T("正常", "OK"),
        "error" => Loc.T("错误", "Error"),
        "no_credentials" => Loc.T("未登录", "Not signed in"),
        "needs_setup" => Loc.T("需设置", "Needs setup"),
        _ => p.Status
    };

    private string PaneStatusColor(PaneProvider p) => p.Status switch
    {
        "ok" => p.Stale ? PaneCaution : PaneSuccess,
        "error" => PaneDanger,
        _ => Look.Secondary
    };

    private FrameworkElement PaneEmpty(string title, string detail, bool withRefresh = true)
    {
        var stack = new StackPanel { HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(0, 24, 0, 24) };
        var head = UI.Centered(title, 13, Look.Secondary, FontWeights.SemiBold); head.HorizontalAlignment = HorizontalAlignment.Center; stack.Children.Add(head);
        var body = UI.Text(detail, 11.5, Look.Tertiary); body.TextAlignment = TextAlignment.Center; body.MaxWidth = 460; body.Margin = new Thickness(0, 5, 0, 0); stack.Children.Add(body);
        if (withRefresh)
        {
            var refresh = ModelAction(Loc.T("刷新", "Refresh"), Loc.T("重新读取 Pane 数据", "Read Pane data again"), () => { SyncNow(); RenderUsage(); });
            refresh.HorizontalAlignment = HorizontalAlignment.Center; refresh.Margin = new Thickness(0, 10, 0, 0); stack.Children.Add(refresh);
        }
        return stack;
    }

    private FrameworkElement PaneRow(string label, string value, string? tip = null, string? valueColor = null)
    {
        var row = new Grid { Margin = new Thickness(0, 1.5, 0, 1.5) };
        row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(92) });
        row.ColumnDefinitions.Add(new ColumnDefinition());
        var left = UI.Line(label, 11, Look.Tertiary); left.VerticalAlignment = VerticalAlignment.Top; row.Children.Add(left);
        var right = UI.Text(value, 11.5, valueColor ?? Look.Secondary); Grid.SetColumn(right, 1); row.Children.Add(right);
        if (tip is not null) row.ToolTip = tip;
        return row;
    }

    // ── Quotas tab ─────────────────────────────────────────────────────────────

    private void RenderPaneQuotas(StackPanel panel, PaneData? data)
    {
        if (data is null)
        {
            panel.Children.Add(PaneEmpty(Loc.T("正在读取 Pane…", "Reading Pane…"), Loc.T("尚未取得 Pane 本地 API 的数据。", "No data from Pane's local API yet.")));
            return;
        }
        if (!data.Reachable)
        {
            panel.Children.Add(PaneBanner(data.Error.Length > 0 ? data.Error : Loc.T("未检测到 Pane 本地 API。请先启动 Pane。", "Pane's local API was not found. Start Pane first."), PaneDanger));
            if (!data.HasData)
            {
                panel.Children.Add(PaneEmpty(Loc.T("Pane 未运行", "Pane is not running"), Loc.T("启动 Pane 后点击刷新；Windows Island 只读取 Pane 的本地 API，不会写入 Pane 的任何数据。",
                    "Start Pane and refresh. Windows Island only reads Pane's local API and never writes Pane's data.")));
                return;
            }
            panel.Children.Add(UI.Text(Loc.T($"下面显示 {data.ReadAt?.LocalDateTime:HH:mm:ss} 读取的上次数据，可能已过时。", $"Showing the last data read at {data.ReadAt?.LocalDateTime:HH:mm:ss}; it may be out of date."), 11, Look.Tertiary));
        }
        var providers = data.Providers;
        var status = data.Status;
        var counts = providers?.Counts ?? status?.Counts;
        // Summary strip: version, connection, refresh cadence, counts.
        var head = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0, 0, 0, 6) };
        var icon = new Image { Source = ProviderBrandIcons.ForProvider(ProviderId.Pane), Width = 16, Height = 16, VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(0, 0, 6, 0) };
        RenderOptions.SetBitmapScalingMode(icon, BitmapScalingMode.HighQuality);
        head.Children.Add(icon);
        head.Children.Add(UI.Centered("Pane", 13, Look.Primary, FontWeights.SemiBold));
        string version = status?.Version ?? "";
        if (version.Length > 0) head.Children.Add(PaneChip("v" + version, Look.Secondary));
        head.Children.Add(PaneChip(data.Reachable ? Loc.T("已连接", "Connected") : Loc.T("未连接", "Not connected"), data.Reachable ? PaneSuccess : PaneDanger));
        if (status is not null)
        {
            string refresh = Loc.T($"每 {status.RefreshMinutes} 分钟刷新", $"Refreshes every {status.RefreshMinutes} min");
            if (status.AgeSecs is { } age) refresh += " · " + PaneAge(TimeSpan.FromSeconds(age));
            else if (status.LastRefreshAt is { } at) refresh += " · " + PaneAge(DateTimeOffset.Now - at);
            var info = UI.Centered(refresh, 11, Look.Tertiary); info.Margin = new Thickness(10, 0, 0, 0); head.Children.Add(info);
        }
        panel.Children.Add(head);
        if (counts is not null)
        {
            var chips = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0, 0, 0, 8) };
            void Count(string text, string color, string? tip = null) { var chip = PaneChip(text, color, tip); chip.Margin = new Thickness(0, 0, 6, 0); chips.Children.Add(chip); }
            Count(Loc.T($"可用 {counts.Ok}", $"{counts.Ok} OK"), PaneSuccess);
            if (counts.Error > 0) Count(Loc.T($"错误 {counts.Error}", $"{counts.Error} error"), PaneDanger);
            if (counts.Stale > 0) Count(Loc.T($"过期 {counts.Stale}", $"{counts.Stale} stale"), PaneCaution);
            if (counts.NoCredentials > 0) Count(Loc.T($"未登录 {counts.NoCredentials}", $"{counts.NoCredentials} not signed in"), Look.Secondary);
            if (counts.NeedsSetup > 0) Count(Loc.T($"需设置 {counts.NeedsSetup}", $"{counts.NeedsSetup} need setup"), Look.Secondary);
            if (counts.Disabled > 0) Count(Loc.T($"已停用 {counts.Disabled}", $"{counts.Disabled} disabled"), Look.Tertiary);
            if (counts.Removed > 0) Count(Loc.T($"已移除 {counts.Removed}", $"{counts.Removed} removed"), Look.Tertiary);
            panel.Children.Add(chips);
        }
        if (data.EndpointErrors.Count > 0)
        {
            var failed = string.Join(", ", data.EndpointErrors.Select(pair => $"/v1/{pair.Key}: {pair.Value}"));
            panel.Children.Add(PaneBanner(Loc.T("部分接口读取失败 — ", "Some endpoints failed — ") + failed, PaneCaution));
        }
        if (providers is null)
        {
            panel.Children.Add(PaneEmpty(Loc.T("来源列表不可用", "Provider list unavailable"), data.EndpointErrors.GetValueOrDefault("providers") ?? Loc.T("Pane 没有返回来源列表。", "Pane returned no provider list.")));
            return;
        }
        // Filter strip mirrors Pane's card list: every card, then the states worth acting on.
        var all = providers.Providers;
        int CountOf(Func<PaneProvider, bool> predicate) => all.Count(predicate);
        var filters = Segmented(
        [
            new(Loc.T($"全部 {all.Count}", $"All {all.Count}"), Loc.T("显示全部来源", "Show all sources"), _paneFilter == PaneFilter.All, () => { _paneFilter = PaneFilter.All; RenderUsage(); }),
            new(Loc.T($"正常 {CountOf(p => p.Status == "ok")}", $"OK {CountOf(p => p.Status == "ok")}"), Loc.T("仅正常来源", "Healthy sources only"), _paneFilter == PaneFilter.Ok, () => { _paneFilter = PaneFilter.Ok; RenderUsage(); }),
            new(Loc.T($"错误 {CountOf(p => p.Status == "error")}", $"Errors {CountOf(p => p.Status == "error")}"), Loc.T("仅错误来源", "Errored sources only"), _paneFilter == PaneFilter.Error, () => { _paneFilter = PaneFilter.Error; RenderUsage(); }),
            new(Loc.T($"过期 {CountOf(p => p.Stale)}", $"Stale {CountOf(p => p.Stale)}"), Loc.T("仅过期来源", "Stale sources only"), _paneFilter == PaneFilter.Stale, () => { _paneFilter = PaneFilter.Stale; RenderUsage(); }),
            new(Loc.T($"未登录 {CountOf(p => p.Status is "no_credentials" or "needs_setup")}", $"Not signed in {CountOf(p => p.Status is "no_credentials" or "needs_setup")}"), Loc.T("仅未登录或需设置来源", "Sources not signed in or needing setup"), _paneFilter == PaneFilter.NoCredentials, () => { _paneFilter = PaneFilter.NoCredentials; RenderUsage(); }),
        ], 11.5, 22, 7, centerText: true, glide: "pane-filter");
        var filterHost = new Border { Child = filters, HorizontalAlignment = HorizontalAlignment.Left, Margin = new Thickness(0, 0, 0, 8) };
        panel.Children.Add(filterHost);

        var shown = all.Where(_paneFilter switch
        {
            PaneFilter.Ok => p => p.Status == "ok",
            PaneFilter.Error => p => p.Status == "error",
            PaneFilter.Stale => p => p.Stale,
            PaneFilter.NoCredentials => p => p.Status is "no_credentials" or "needs_setup",
            _ => p => true
        }).ToList();
        if (shown.Count == 0)
        {
            panel.Children.Add(PaneEmpty(Loc.T("没有符合筛选的来源", "No sources match this filter"), Loc.T("切换上方的筛选查看其他来源。", "Choose another filter above to see other sources."), withRefresh: false));
            return;
        }
        // A provider picked in another tab or filtered away falls back to the first visible card.
        if (!shown.Any(p => p.Id == _paneProvider)) _paneProvider = shown[0].Id;
        foreach (var provider in shown) panel.Children.Add(PaneProviderCard(provider));
    }

    private FrameworkElement PaneProviderCard(PaneProvider p)
    {
        bool expanded = _paneProvider == p.Id;
        string color = PaneStatusColor(p);
        var stack = new StackPanel();
        var head = new Grid { Background = Brushes.Transparent, Cursor = Cursors.Hand };
        head.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        head.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        head.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        head.ColumnDefinitions.Add(new ColumnDefinition());
        head.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        var dot = new Ellipse { Width = 7, Height = 7, Fill = UI.Brush(color), VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(0, 0, 7, 0) };
        head.Children.Add(dot);
        string name = p.DisplayName.Trim().Length > 0 ? p.DisplayName.Trim() : p.Id;
        var title = UI.Centered(name, 12.5, Look.Primary, FontWeights.SemiBold); title.MaxWidth = 300; title.TextTrimming = TextTrimming.CharacterEllipsis;
        Grid.SetColumn(title, 1); head.Children.Add(title);
        string plan = UI.DisplayPlan(p.Plan);
        if (plan.Length > 0) { var planChip = PaneChip(plan, Look.Tertiary); Grid.SetColumn(planChip, 2); head.Children.Add(planChip); }
        var right = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
        if (p.CredentialSource.Length > 0)
        {
            var source = UI.Centered(p.CredentialSource, 10.5, Look.Tertiary); source.Margin = new Thickness(0, 0, 6, 0);
            source.ToolTip = Loc.T($"凭据：{p.CredentialState} · 来源 {p.CredentialSource}", $"Credential: {p.CredentialState} · source {p.CredentialSource}");
            right.Children.Add(source);
        }
        var statusChip = PaneChip(PaneStatusText(p), color, p.Error.Length > 0 ? p.Error : p.Warning.Length > 0 ? p.Warning : null);
        right.Children.Add(statusChip);
        var caret = UI.Centered(expanded ? "\uE70E" : "\uE70D", 10, Look.Tertiary, font: Fonts.IconMdl2); caret.Margin = new Thickness(8, 0, 0, 0);
        right.Children.Add(caret);
        Grid.SetColumn(right, 4); head.Children.Add(right);
        head.MouseLeftButtonUp += (_, e) => { e.Handled = true; _paneProvider = expanded ? "" : p.Id; RenderUsage(); };
        AutomationProperties.SetName(head, name + " · " + PaneStatusText(p));
        stack.Children.Add(head);

        // Lines: progress rows with bar, reset countdown and pace; text rows as label/value pairs. Always visible, as on Pane's cards.
        if (p.Status == "ok" && p.Lines.Count > 0)
        {
            var lines = new StackPanel { Margin = new Thickness(14, 5, 0, 0) };
            foreach (var line in p.Lines.Take(expanded ? 12 : 4)) lines.Children.Add(PaneLineRow(line));
            stack.Children.Add(lines);
        }
        else if (p.Status == "error" && p.Error.Length > 0)
        {
            var error = UI.Text(p.Error, 11.5, PaneDanger); error.Margin = new Thickness(14, 4, 0, 0); stack.Children.Add(error);
        }
        else if (p.Status is "no_credentials" or "needs_setup" && p.Error.Length > 0)
        {
            var note = UI.Text(p.Error, 11, Look.Tertiary); note.Margin = new Thickness(14, 4, 0, 0); stack.Children.Add(note);
        }
        if (p.Warning.Length > 0 && p.Status == "ok")
        {
            var warning = UI.Text(Loc.T("警告：", "Warning: ") + p.Warning, 11, PaneCaution); warning.Margin = new Thickness(14, 4, 0, 0); stack.Children.Add(warning);
        }
        if (expanded)
        {
            var details = new StackPanel { Margin = new Thickness(14, 7, 0, 0) };
            details.Children.Add(PaneRow(Loc.T("来源 ID", "Source id"), p.Id));
            details.Children.Add(PaneRow(Loc.T("状态", "Status"), $"{PaneStatusText(p)} · HTTP {p.StatusCode}"));
            if (p.FetchedAt is { } fetched) details.Children.Add(PaneRow(Loc.T("读取时间", "Fetched"), fetched.LocalDateTime.ToString("yyyy-MM-dd HH:mm:ss")));
            if (p.JustResetAt is { } reset && DateTimeOffset.Now - reset < TimeSpan.FromMinutes(10))
                details.Children.Add(PaneRow(Loc.T("刚刚重置", "Just reset"), reset.LocalDateTime.ToString("HH:mm:ss"), valueColor: PaneSuccess));
            if (p.Error.Length > 0) details.Children.Add(PaneRow(Loc.T("错误", "Error"), p.Error, valueColor: PaneDanger));
            if (p.Warning.Length > 0) details.Children.Add(PaneRow(Loc.T("警告", "Warning"), p.Warning, valueColor: PaneCaution));
            if (p.CredentialState.Length > 0 || p.CredentialSource.Length > 0)
                details.Children.Add(PaneRow(Loc.T("凭据", "Credential"), $"{p.CredentialState} · {p.CredentialSource}" + (p.CredentialEnvs.Count > 0 ? " · " + string.Join(", ", p.CredentialEnvs) : "")));
            if (p.InstallState.Length > 0)
                details.Children.Add(PaneRow(Loc.T("安装检测", "Install"), p.InstallState + (p.InstallEvidence.Count > 0 ? " · " + string.Join(" ; ", p.InstallEvidence) : "")));
            foreach (var line in p.Lines.Where(l => l.Type == "progress" && l.Pace is { Settled: true }))
                details.Children.Add(PaneRow(Loc.T($"{line.Label} 节奏", $"{line.Label} pace"), PanePaceText(line)));
            stack.Children.Add(details);
        }
        return PaneCard(stack);
    }

    private string PanePaceText(PaneLine line)
    {
        var pace = line.Pace!;
        string elapsed = pace.ElapsedPercent is { } e ? $"{e:0.#}%" : "—";
        string projected = pace.ProjectedUsed is { } p ? $"{p:0.#}%" : "—";
        string tempo = pace.Tempo switch { "slow_down" => Loc.T("放慢", "slow down"), "speed_up" => Loc.T("加快", "speed up"), "on_track" => Loc.T("正常", "on track"), _ => "" };
        string state = pace.State switch { "over" => Loc.T("将超额", "over"), "close" => Loc.T("接近上限", "close"), "spent" => Loc.T("已用尽", "spent"), "ahead" => Loc.T("充裕", "ahead"), _ => pace.State };
        return Loc.T($"{state} · 时间已过 {elapsed} · 预计用至 {projected}", $"{state} · {elapsed} elapsed · projected {projected}") + (tempo.Length > 0 ? " · " + tempo : "");
    }

    private FrameworkElement PaneLineRow(PaneLine line)
    {
        if (line.Type == "text")
        {
            var row = new Grid { Margin = new Thickness(0, 2, 0, 2) };
            row.ColumnDefinitions.Add(new ColumnDefinition());
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            var label = UI.Line(string.IsNullOrWhiteSpace(line.Label) ? Loc.T("数值", "Value") : line.Label, 11.5, Look.Secondary); row.Children.Add(label);
            var value = UI.Centered(line.Value, 11.5, Look.Primary, FontWeights.SemiBold); Grid.SetColumn(value, 1); row.Children.Add(value);
            if (line.Subtitle.Length > 0) row.ToolTip = line.Subtitle;
            if (line.Subtitle.Length == 0) return row;
            var stack = new StackPanel();
            stack.Children.Add(row);
            var sub = UI.Text(line.Subtitle, 10.5, Look.Tertiary); sub.Margin = new Thickness(0, 1, 0, 0); stack.Children.Add(sub);
            return stack;
        }
        double used = Math.Clamp(line.Used ?? 0, 0, 100);
        bool notStarted = line.Pace is { NotStarted: true } || (line.ResetsAt is null && line.PeriodDurationMs is { } period && period <= 6 * 3_600_000 && used <= 1);
        string resetText = notStarted ? Loc.T("未开始", "Not started")
            : line.ResetsAt is { } reset ? (reset <= DateTimeOffset.Now ? Loc.T("待重置", "Reset due") : PaneDuration(reset - DateTimeOffset.Now)) : "";
        string color = used >= 90 ? PaneDanger : used >= 75 ? PaneCaution : PaneColor;
        var block = new StackPanel { Margin = new Thickness(0, 2, 0, 4) };
        var top = new Grid();
        top.ColumnDefinitions.Add(new ColumnDefinition());
        top.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        var labelText = UI.Line(line.Label, 11.5, Look.Secondary); top.Children.Add(labelText);
        var figures = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
        string paceText = "";
        if (line.Pace is { Settled: true } pace)
        {
            if (pace.State == "over")
            {
                string when = pace.RunOutAt is { } runOut && runOut > DateTimeOffset.Now ? Loc.T($"{PaneDuration(runOut - DateTimeOffset.Now)}耗尽", $"runs out {PaneDuration(runOut - DateTimeOffset.Now)}") : Loc.T("已超额", "over");
                paceText = when;
            }
            else if (pace.State == "close") paceText = Loc.T($"重置时剩 {Math.Max(0, 100 - (pace.ProjectedUsed ?? used)):0}%", $"{Math.Max(0, 100 - (pace.ProjectedUsed ?? used)):0}% left at reset");
            else if (pace.State == "spent") paceText = Loc.T("已用尽", "Spent");
        }
        if (paceText.Length > 0)
        {
            var chip = UI.Centered(paceText, 10.5, line.Pace!.State == "over" || line.Pace.State == "spent" ? PaneDanger : PaneCaution, FontWeights.SemiBold);
            chip.Margin = new Thickness(0, 0, 7, 0); chip.ToolTip = PanePaceText(line); figures.Children.Add(chip);
        }
        if (resetText.Length > 0)
        {
            var resetLabel = UI.Centered(resetText, 10.5, Look.Tertiary); resetLabel.Margin = new Thickness(0, 0, 7, 0);
            if (line.ResetsAt is { } exact) resetLabel.ToolTip = exact.LocalDateTime.ToString("yyyy-MM-dd HH:mm:ss");
            figures.Children.Add(resetLabel);
        }
        var number = UI.Centered($"{used:0.#}%", 12, used >= 75 ? color : Look.Primary, FontWeights.SemiBold); figures.Children.Add(number);
        Grid.SetColumn(figures, 1); top.Children.Add(figures);
        block.Children.Add(top);
        var bar = PaneBar(used / 100, color); bar.Margin = new Thickness(0, 3, 0, 0); block.Children.Add(bar);
        return block;
    }

    // ── Token stats tab ────────────────────────────────────────────────────────

    private void RenderPaneTokens(StackPanel panel, PaneData? data)
    {
        var ledger = data?.Spend ?? PaneSpendLedger.Empty;
        if (data is not null && !data.Reachable)
            panel.Children.Add(PaneBanner(Loc.T("Pane 未连接，以下统计来自本地账本，可能不是最新。", "Pane is not connected; these figures come from the local ledger and may not be current."), PaneCaution));
        if (ledger.Error.Length > 0)
        {
            panel.Children.Add(PaneBanner(ledger.Error, PaneDanger));
            var path = UI.Text(Loc.T("账本路径：", "Ledger path: ") + ledger.Path, 10.5, Look.Tertiary); path.Margin = new Thickness(0, 0, 0, 8); panel.Children.Add(path);
            panel.Children.Add(PaneEmpty(Loc.T("暂无 Token 统计", "No token statistics"), Loc.T("Pane 的 HTTP API 没有花费接口，Windows Island 读取 Pane 自己维护的 spend_history.json；文件可读后这里会显示 Token、花费与热力图。",
                "Pane's HTTP API has no spend endpoint, so Windows Island reads Pane's own spend_history.json; token, cost and heatmap figures appear once that file is readable.")));
            return;
        }
        if (!ledger.Available)
        {
            panel.Children.Add(PaneEmpty(Loc.T("账本中暂无用量", "No usage in the ledger"), Loc.T("spend_history.json 可读，但还没有任何日期记录。运行一次 Pane 的扫描后再刷新。",
                "spend_history.json is readable but has no dated records yet. Run a Pane scan and refresh again.")));
            return;
        }
        var today = DateOnly.FromDateTime(DateTime.Now);
        RenderPaneSpendOverview(panel, ledger, today, data);
        RenderPaneStats(panel, ledger, today);
    }

    private void RenderPaneSpendOverview(StackPanel panel, PaneSpendLedger ledger, DateOnly today, PaneData? data)
    {
        (DateOnly From, DateOnly To) Range(PaneSpendRange range) => range switch
        {
            PaneSpendRange.Today => (today, today),
            PaneSpendRange.Yesterday => (today.AddDays(-1), today.AddDays(-1)),
            PaneSpendRange.D7 => (today.AddDays(-6), today),
            PaneSpendRange.D30 => (today.AddDays(-29), today),
            _ => (ledger.Days[0].Day, today)
        };
        var (from, to) = Range(_paneSpendRange);
        var totals = ledger.Totals(from, to);
        string totalText = _paneMetric == PaneMetric.Cost ? PaneMoney(totals.Cost) : PaneTokens(totals.Tokens);
        string subText = _paneMetric == PaneMetric.Cost ? Loc.T($"{PaneTokens(totals.Tokens)} Token", $"{PaneTokens(totals.Tokens)} tokens") : PaneMoney(totals.Cost);

        var card = new StackPanel();
        var titleRow = new Grid();
        titleRow.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        titleRow.ColumnDefinitions.Add(new ColumnDefinition());
        titleRow.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        var title = UI.Centered(Loc.T("花费总览", "Total spend"), 13, Look.Primary, FontWeights.SemiBold); titleRow.Children.Add(title);
        var period = Segmented(
        [
            new(Loc.T("今日", "Today"), Loc.T("今日", "Today"), _paneSpendRange == PaneSpendRange.Today, () => { _paneSpendRange = PaneSpendRange.Today; RenderUsage(); }),
            new(Loc.T("昨日", "Yesterday"), Loc.T("昨日", "Yesterday"), _paneSpendRange == PaneSpendRange.Yesterday, () => { _paneSpendRange = PaneSpendRange.Yesterday; RenderUsage(); }),
            new("7 天", "7 days", _paneSpendRange == PaneSpendRange.D7, () => { _paneSpendRange = PaneSpendRange.D7; RenderUsage(); }),
            new("30 天", "30 days", _paneSpendRange == PaneSpendRange.D30, () => { _paneSpendRange = PaneSpendRange.D30; RenderUsage(); }),
            new(Loc.T("全部", "All"), Loc.T("全部", "All"), _paneSpendRange == PaneSpendRange.All, () => { _paneSpendRange = PaneSpendRange.All; RenderUsage(); }),
        ], 11, 21, 7, centerText: true, glide: "pane-period");
        Grid.SetColumn(period, 1); period.HorizontalAlignment = HorizontalAlignment.Left; period.Margin = new Thickness(12, 0, 0, 0); titleRow.Children.Add(period);
        var toggles = new StackPanel { Orientation = Orientation.Horizontal };
        var metric = Segmented(
        [
            new(Loc.T("花费", "Cost"), Loc.T("按花费", "By cost"), _paneMetric == PaneMetric.Cost, () => { _paneMetric = PaneMetric.Cost; RenderUsage(); }),
            new("Token", Loc.T("按 Token", "By tokens"), _paneMetric == PaneMetric.Tokens, () => { _paneMetric = PaneMetric.Tokens; RenderUsage(); }),
        ], 11, 21, 7, centerText: true, glide: "pane-metric");
        toggles.Children.Add(metric);
        var grouping = Segmented(
        [
            new(Loc.T("按工具", "By tool"), Loc.T("按工具分组", "Group by tool"), _paneGrouping == PaneGrouping.Tool, () => { _paneGrouping = PaneGrouping.Tool; RenderUsage(); }),
            new(Loc.T("按模型", "By model"), Loc.T("按模型分组", "Group by model"), _paneGrouping == PaneGrouping.Model, () => { _paneGrouping = PaneGrouping.Model; RenderUsage(); }),
        ], 11, 21, 7, centerText: true, glide: "pane-group");
        grouping.Margin = new Thickness(8, 0, 0, 0); toggles.Children.Add(grouping);
        Grid.SetColumn(toggles, 2); titleRow.Children.Add(toggles);
        card.Children.Add(titleRow);

        var totalRow = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0, 6, 0, 6), VerticalAlignment = VerticalAlignment.Bottom };
        var big = UI.Centered(totalText, 22, Look.Primary, FontWeights.SemiBold); big.Margin = new Thickness(0, 0, 10, 0); totalRow.Children.Add(big);
        var sub = UI.Centered(subText, 11.5, Look.Tertiary); sub.VerticalAlignment = VerticalAlignment.Bottom; sub.Margin = new Thickness(0, 0, 0, 3); totalRow.Children.Add(sub);
        card.Children.Add(totalRow);

        var rows = new List<(string Name, double Cost, double Tokens, bool Estimated, string? Detail)>();
        if (_paneGrouping == PaneGrouping.Tool)
            foreach (var provider in ledger.Providers(from, to))
                rows.Add((PaneProviderName(provider.Id, data), provider.Cost, provider.Tokens, provider.EstimatedDays > 0, Loc.T($"{provider.ActiveDays} 天 · {provider.Models.Count} 个模型", $"{provider.ActiveDays} days · {provider.Models.Count} models")));
        else
            foreach (var model in ledger.Models(from, to))
                rows.Add((model.Model, model.Cost, model.Tokens, model.Estimated, null));
        double totalValue = _paneMetric == PaneMetric.Cost ? rows.Sum(r => r.Cost) : rows.Sum(r => r.Tokens);
        rows.Sort((a, b) => _paneMetric == PaneMetric.Cost ? b.Cost.CompareTo(a.Cost) : b.Tokens.CompareTo(a.Tokens));
        if (rows.Count == 0)
        {
            var empty = UI.Text(Loc.T("这个时段没有花费或 Token 记录。", "No spend or token records in this period."), 11.5, Look.Tertiary);
            empty.Margin = new Thickness(0, 2, 0, 4); card.Children.Add(empty);
        }
        for (int i = 0; i < rows.Count; i++)
        {
            var row = rows[i];
            string color = PanePalette[i % PanePalette.Length];
            double value = _paneMetric == PaneMetric.Cost ? row.Cost : row.Tokens;
            double share = totalValue > 0 ? value / totalValue : 0;
            var item = new StackPanel { Margin = new Thickness(0, 2.5, 0, 2.5) };
            var line = new Grid();
            line.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            line.ColumnDefinitions.Add(new ColumnDefinition());
            line.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            var dot = new Ellipse { Width = 7, Height = 7, Fill = UI.Brush(color), VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(0, 0, 6, 0) };
            line.Children.Add(dot);
            var label = UI.Line(row.Name, 11.5, Look.Primary); label.Margin = new Thickness(0, 0, 8, 0); Grid.SetColumn(label, 1); line.Children.Add(label);
            string figures = _paneMetric == PaneMetric.Cost ? $"{PaneMoney(row.Cost)} · {PaneTokens(row.Tokens)} Token" : $"{PaneTokens(row.Tokens)} Token · {PaneMoney(row.Cost)}";
            if (row.Estimated) figures = "≈ " + figures;
            var right = UI.Centered(figures, 11.5, Look.Secondary); Grid.SetColumn(right, 2); line.Children.Add(right);
            if (row.Detail is not null) line.ToolTip = row.Detail;
            item.Children.Add(line);
            var bar = PaneBar(share, color, 3); bar.Margin = new Thickness(13, 2, 0, 0); item.Children.Add(bar);
            card.Children.Add(item);
        }
        var foot = UI.Text(Loc.T("数据来自 Pane 本地账本 spend_history.json（只读），口径与 Pane 花费卡片一致：kimi/moonshot 合并、零用量单元丢弃。",
            "From Pane's local ledger spend_history.json (read-only), using the same rules as Pane's spend card: kimi/moonshot folded, zero cells dropped."), 10.5, Look.Tertiary);
        foot.Margin = new Thickness(0, 5, 0, 0); card.Children.Add(foot);
        panel.Children.Add(PaneCard(card));
    }

    private void RenderPaneStats(StackPanel panel, PaneSpendLedger ledger, DateOnly today)
    {
        var (current, longest, activeDays) = ledger.Streaks(today);
        var peak = ledger.Peak;
        double totalTokens = ledger.Days.Sum(d => d.Tokens), totalCost = ledger.Days.Sum(d => d.Cost);
        var stats = new StackPanel();
        var head = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0, 0, 0, 6) };
        var title = UI.Centered(Loc.T("Token 统计", "Token statistics"), 13, Look.Primary, FontWeights.SemiBold); title.Margin = new Thickness(0, 0, 10, 0); head.Children.Add(title);
        head.Children.Add(UI.Centered(Loc.T($"{PaneTokens(totalTokens)} Token · {PaneMoney(totalCost)} · 保留 {ledger.Days.Count} 天", $"{PaneTokens(totalTokens)} tokens · {PaneMoney(totalCost)} · {ledger.Days.Count} days retained"), 11, Look.Tertiary));
        stats.Children.Add(head);
        var kpis = new UniformGrid { Columns = 4, Margin = new Thickness(0, 0, 0, 8) };
        void Kpi(string label, string value, string? sub = null, string? tip = null)
        {
            var cell = new StackPanel { Margin = new Thickness(0, 0, 8, 0) };
            var caption = UI.Line(label, 10.5, Look.Tertiary); cell.Children.Add(caption);
            var figure = UI.Line(value, 16, Look.Primary, FontWeights.SemiBold); figure.Margin = new Thickness(0, 1, 0, 0); cell.Children.Add(figure);
            if (sub is not null) { var detail = UI.Line(sub, 10, Look.Tertiary); cell.Children.Add(detail); }
            if (tip is not null) cell.ToolTip = tip;
            kpis.Children.Add(cell);
        }
        Kpi(Loc.T("峰值日", "Peak day"), peak is null ? "—" : PaneTokens(peak.Tokens), peak?.Day.ToString("yyyy-MM-dd") ?? Loc.T("暂无数据", "No data"));
        Kpi(Loc.T("当前连续", "Current streak"), Loc.T($"{current} 天", current == 1 ? "1 day" : $"{current} days"), Loc.T($"活跃 {activeDays} 天", $"{activeDays} active days"));
        Kpi(Loc.T("最长连续", "Longest streak"), Loc.T($"{longest} 天", longest == 1 ? "1 day" : $"{longest} days"));
        Kpi(Loc.T("累计花费", "Total cost"), PaneMoney(totalCost), Loc.T("账本保留期", "Ledger retention"));
        stats.Children.Add(kpis);
        panel.Children.Add(PaneCard(stats));

        RenderPaneHeatmap(panel, ledger, today);
        RenderPaneTrend(panel, ledger, today);
        RenderPaneDayDetail(panel, ledger, today);
    }

    private void RenderPaneHeatmap(StackPanel panel, PaneSpendLedger ledger, DateOnly today)
    {
        var block = new StackPanel();
        var head = new Grid { Margin = new Thickness(0, 0, 0, 6) };
        head.ColumnDefinitions.Add(new ColumnDefinition());
        head.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        var titles = new StackPanel();
        titles.Children.Add(UI.Centered(Loc.T("用量热力图（近 52 周）", "Activity heatmap (52 weeks)"), 12, Look.Primary, FontWeights.SemiBold));
        var hint = UI.Line(Loc.T("点击格子查看当天各工具的明细；颜色深浅按 Token 分 4 档。", "Click a cell to see that day's tools; shade follows tokens in 4 levels."), 10.5, Look.Tertiary);
        titles.Children.Add(hint); head.Children.Add(titles);
        var modes = Segmented(
        [
            new(Loc.T("每日", "Daily"), Loc.T("按天着色", "Shade by day"), _paneHeatMode == PaneHeatMode.Daily, () => { _paneHeatMode = PaneHeatMode.Daily; RenderUsage(); }),
            new(Loc.T("每周", "Weekly"), Loc.T("按周合计", "Sum by week"), _paneHeatMode == PaneHeatMode.Weekly, () => { _paneHeatMode = PaneHeatMode.Weekly; RenderUsage(); }),
            new(Loc.T("累计", "Cumulative"), Loc.T("累计 Token", "Cumulative tokens"), _paneHeatMode == PaneHeatMode.Cumulative, () => { _paneHeatMode = PaneHeatMode.Cumulative; RenderUsage(); }),
        ], 11, 21, 7, centerText: true, glide: "pane-heat");
        Grid.SetColumn(modes, 1); head.Children.Add(modes);
        block.Children.Add(head);

        const int weeks = 52;
        int todayDow = (int)today.DayOfWeek; // Sunday = 0, as Pane's heatmap aligns columns to Sunday.
        var start = today.AddDays(-todayDow - (weeks - 1) * 7);
        double cell = Math.Clamp((ContentCanvas.Width - 40 - 6) / weeks - 2, 6, 14);
        var dayTotals = new Dictionary<DateOnly, (double Tokens, double Cost, int Tools)>(ledger.Days.Count);
        foreach (var day in ledger.Days)
            dayTotals[day.Day] = (day.Tokens, day.Cost, day.Providers.Count);
        double maxDaily = 1;
        foreach (var pair in dayTotals)
            if (pair.Key <= today && pair.Value.Tokens > maxDaily) maxDaily = pair.Value.Tokens;

        var cells = new PaneHeatmapCell[weeks * 7];
        if (_paneHeatMode == PaneHeatMode.Daily)
        {
            for (int w = 0; w < weeks; w++)
            {
                var first = start.AddDays(w * 7);
                for (int d = 0; d < 7; d++)
                {
                    var day = first.AddDays(d);
                    bool outside = day > today;
                    dayTotals.TryGetValue(day, out var total);
                    double value = total.Tokens;
                    int level = value <= 0 ? 0 : Math.Min(4, Math.Max(1, (int)Math.Ceiling(value / maxDaily * 4)));
                    cells[w * 7 + d] = new PaneHeatmapCell(day, level, outside, day == _paneSelectedDay, total.Tokens, total.Cost, total.Tools);
                }
            }
        }
        else
        {
            // Weekly and cumulative sums per column, mirroring Pane's statsHeatHtml.
            var weekTotals = new (double Tokens, double Cost)[weeks];
            double running = 0, runningCost = 0, maxWeek = 1;
            for (int w = 0; w < weeks; w++)
            {
                double tokens = 0, cost = 0;
                var first = start.AddDays(w * 7);
                for (int d = 0; d < 7; d++)
                {
                    var day = first.AddDays(d);
                    if (day <= today && dayTotals.TryGetValue(day, out var total)) { tokens += total.Tokens; cost += total.Cost; }
                }
                if (_paneHeatMode == PaneHeatMode.Weekly) weekTotals[w] = (tokens, cost);
                else { running += tokens; runningCost += cost; weekTotals[w] = (running, runningCost); }
                if (weekTotals[w].Tokens > maxWeek) maxWeek = weekTotals[w].Tokens;
            }
            for (int w = 0; w < weeks; w++)
            {
                var first = start.AddDays(w * 7);
                double value = weekTotals[w].Tokens;
                int level = value <= 0 ? 0 : Math.Min(4, Math.Max(1, (int)Math.Ceiling(value / maxWeek * 4)));
                int filled = value <= 0 ? 0 : Math.Min(7, Math.Max(1, (int)Math.Ceiling(value / maxWeek * 7)));
                var target = first.AddDays(6) > today ? today : first.AddDays(6);
                bool selected = _paneSelectedDay >= first && _paneSelectedDay <= first.AddDays(6);
                for (int d = 0; d < 7; d++)
                {
                    bool outside = first > today;
                    bool isFilled = d >= 7 - filled;
                    cells[w * 7 + d] = new PaneHeatmapCell(target, isFilled ? level : 0, outside, isFilled && selected, weekTotals[w].Tokens, weekTotals[w].Cost, 0);
                }
            }
        }
        var palette = new Brush[5];
        for (int level = 0; level <= 4; level++) palette[level] = UI.Brush(PaneHeatColor(level));
        var heatmap = new PaneHeatmapElement(cells, weeks, cell, palette, UI.Brush(Look.Fill), UI.Brush(Look.Primary), day =>
        {
            _paneSelectedDay = day;
            RenderUsage();
        });
        block.Children.Add(heatmap);
        var legend = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0, 5, 0, 0) };
        legend.Children.Add(UI.Centered(Loc.T("少", "Less"), 10, Look.Tertiary));
        for (int level = 0; level <= 4; level++)
            legend.Children.Add(new Border { Width = 9, Height = 9, Margin = new Thickness(4, 0, 0, 0), CornerRadius = new CornerRadius(2), Background = palette[level] });
        var more = UI.Centered(Loc.T("多", "More"), 10, Look.Tertiary); more.Margin = new Thickness(4, 0, 0, 0); legend.Children.Add(more);
        var hint2 = UI.Centered(Loc.T("色深按当前模式下的最大值归一化", "Shade normalised to the current mode's maximum"), 10, Look.Tertiary); hint2.Margin = new Thickness(12, 0, 0, 0); legend.Children.Add(hint2);
        block.Children.Add(legend);
        panel.Children.Add(PaneCard(block));
    }

    // WPF colours are #AARRGGBB, so the alpha byte leads: shade 1–3 fade the theme accent over the track.
    private string PaneHeatColor(int level)
    {
        string accent = Look.Accent.TrimStart('#');
        return level <= 0 ? Look.Track : level switch
        {
            1 => "#40" + accent,
            2 => "#73" + accent,
            3 => "#A6" + accent,
            _ => Look.Accent
        };
    }

    private readonly record struct PaneHeatmapCell(DateOnly Day, int Level, bool Outside, bool Selected, double Tokens, double Cost, int Tools);

    // Draws all 52x7 activity heatmap cells in a single visual with one shared hover tooltip, avoiding 364 Border elements and layout passes.
    private sealed class PaneHeatmapElement : FrameworkElement
    {
        private const double Gap = 2;
        private readonly PaneHeatmapCell[] _cells;
        private readonly int _weeks;
        private readonly double _cell, _pitch;
        private readonly Brush[] _palette;
        private readonly Brush _outsideBrush;
        private readonly Pen _selectedPen;
        private readonly Action<DateOnly> _onSelect;
        private readonly ToolTip _tip = new();
        private int _hoverIndex = -1;

        public PaneHeatmapElement(PaneHeatmapCell[] cells, int weeks, double cell, Brush[] palette, Brush outsideBrush, Brush selectedBrush, Action<DateOnly> onSelect)
        {
            _cells = cells;
            _weeks = weeks;
            _cell = cell;
            _pitch = cell + Gap;
            _palette = palette;
            _outsideBrush = outsideBrush;
            _selectedPen = new Pen(selectedBrush, 1);
            _selectedPen.Freeze();
            _onSelect = onSelect;
            HorizontalAlignment = HorizontalAlignment.Left;
            Width = weeks * _pitch;
            Height = 7 * _pitch;
            SnapsToDevicePixels = true;
            ToolTipService.SetInitialShowDelay(this, 200);
            AutomationProperties.SetName(this, Loc.T("用量热力图（近 52 周）", "Activity heatmap (52 weeks)"));
        }

        protected override void OnRender(DrawingContext dc)
        {
            dc.DrawRectangle(Brushes.Transparent, null, new Rect(0, 0, Width, Height));
            for (int w = 0; w < _weeks; w++)
            {
                double x = w * _pitch + 1;
                for (int d = 0; d < 7; d++)
                {
                    var cell = _cells[w * 7 + d];
                    double y = d * _pitch + 1;
                    var rect = new Rect(x, y, _cell, _cell);
                    if (cell.Outside)
                    {
                        dc.PushOpacity(0.35);
                        dc.DrawRoundedRectangle(_outsideBrush, null, rect, 2, 2);
                        dc.Pop();
                    }
                    else
                    {
                        var brush = _palette[Math.Clamp(cell.Level, 0, _palette.Length - 1)];
                        dc.DrawRoundedRectangle(brush, cell.Selected ? _selectedPen : null, rect, 2, 2);
                    }
                }
            }
        }

        private int HitIndex(Point pt)
        {
            int w = (int)Math.Floor(pt.X / _pitch);
            int d = (int)Math.Floor(pt.Y / _pitch);
            if (w < 0 || w >= _weeks || d < 0 || d >= 7) return -1;
            int idx = w * 7 + d;
            return _cells[idx].Outside ? -1 : idx;
        }

        protected override void OnMouseMove(MouseEventArgs e)
        {
            base.OnMouseMove(e);
            int idx = HitIndex(e.GetPosition(this));
            Cursor = idx >= 0 ? Cursors.Hand : Cursors.Arrow;
            if (idx == _hoverIndex) return;
            _hoverIndex = idx;
            if (idx < 0)
            {
                ToolTip = null;
                return;
            }
            var c = _cells[idx];
            _tip.Content = $"{c.Day:yyyy-MM-dd} · {PaneTokens(c.Tokens)} Token · {PaneMoney(c.Cost)}" + (c.Tools > 0 ? Loc.T($" · {c.Tools} 个工具", $" · {c.Tools} tools") : "");
            ToolTip = _tip;
        }

        protected override void OnMouseLeave(MouseEventArgs e)
        {
            base.OnMouseLeave(e);
            _hoverIndex = -1;
            ToolTip = null;
            Cursor = Cursors.Arrow;
        }

        protected override void OnMouseLeftButtonUp(MouseButtonEventArgs e)
        {
            base.OnMouseLeftButtonUp(e);
            int idx = HitIndex(e.GetPosition(this));
            if (idx < 0) return;
            e.Handled = true;
            _onSelect(_cells[idx].Day);
        }
    }

    private void RenderPaneTrend(StackPanel panel, PaneSpendLedger ledger, DateOnly today)
    {
        var block = new StackPanel();
        var head = new Grid { Margin = new Thickness(0, 0, 0, 6) };
        head.ColumnDefinitions.Add(new ColumnDefinition());
        head.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        var titles = new StackPanel();
        titles.Children.Add(UI.Centered(Loc.T("模型用量趋势", "Model usage trend"), 12, Look.Primary, FontWeights.SemiBold));
        titles.Children.Add(UI.Line(Loc.T("按天绘制各模型 Token，取区间内前 6 个模型。", "Daily tokens per model, top 6 models in the range."), 10.5, Look.Tertiary));
        head.Children.Add(titles);
        var range = Segmented(
        [
            new("7 天", "7 days", _paneStatsRange == PaneStatsRange.D7, () => { _paneStatsRange = PaneStatsRange.D7; RenderUsage(); }),
            new("30 天", "30 days", _paneStatsRange == PaneStatsRange.D30, () => { _paneStatsRange = PaneStatsRange.D30; RenderUsage(); }),
        ], 11, 21, 7, centerText: true, glide: "pane-stats-range");
        Grid.SetColumn(range, 1); head.Children.Add(range);
        block.Children.Add(head);
        int days = _paneStatsRange == PaneStatsRange.D7 ? 7 : 30;
        var from = today.AddDays(1 - days);
        var models = ledger.Models(from, today).OrderByDescending(m => m.Tokens).Take(6).ToList();
        if (models.Count == 0 || models.All(m => m.Tokens <= 0))
        {
            var none = UI.Text(Loc.T("所选时段没有模型 Token 记录。", "No model token records in this range."), 11.5, Look.Tertiary); none.Margin = new Thickness(0, 2, 0, 2); block.Children.Add(none);
            panel.Children.Add(PaneCard(block));
            return;
        }
        // Per-day, per-model tokens from the same ledger Pane's stats page uses.
        var dayModels = new Dictionary<DateOnly, Dictionary<string, double>>();
        for (var day = from; day <= today; day = day.AddDays(1))
        {
            var map = new Dictionary<string, double>(StringComparer.Ordinal);
            foreach (var model in ledger.DayModels(day)) map[model.Model] = model.Tokens;
            dayModels[day] = map;
        }
        double max = 1;
        for (var day = from; day <= today; day = day.AddDays(1))
            foreach (var model in models)
                if (dayModels[day].TryGetValue(model.Model, out var value)) max = Math.Max(max, value);
        const double height = 104, topPad = 6, bottomPad = 6;
        double width = Math.Max(240, ContentCanvas.Width - 64);
        var canvas = new Canvas { Height = height, Width = width, HorizontalAlignment = HorizontalAlignment.Left, ClipToBounds = true };
        // Two faint guide lines at 50% and 100% of the peak.
        for (int g = 1; g <= 2; g++)
        {
            double y = topPad + (height - topPad - bottomPad) * (1 - g / 2.0);
            canvas.Children.Add(new Line { X1 = 0, X2 = width, Y1 = y, Y2 = y, Stroke = UI.Brush(Look.Hairline), StrokeThickness = 1, StrokeDashArray = new DoubleCollection { 2, 3 } });
        }
        double step = days > 1 ? width / (days - 1) : 0;
        for (int m = 0; m < models.Count; m++)
        {
            string color = PanePalette[m % PanePalette.Length];
            var points = new PointCollection();
            for (int i = 0; i < days; i++)
            {
                var day = from.AddDays(i);
                double value = dayModels[day].GetValueOrDefault(models[m].Model);
                double x = days > 1 ? i * step : width / 2;
                double y = topPad + (height - topPad - bottomPad) * (1 - value / max);
                points.Add(new Point(x, y));
            }
            canvas.Children.Add(new Polyline { Points = points, Stroke = UI.Brush(color), StrokeThickness = 1.6, StrokeLineJoin = PenLineJoin.Round });
        }
        var peakLabel = UI.Centered(Loc.T($"峰值 {PaneTokens(max)}", $"Peak {PaneTokens(max)}"), 10, Look.Tertiary);
        canvas.Children.Add(peakLabel);
        block.Children.Add(canvas);
        var legend = new WrapPanel { Margin = new Thickness(0, 4, 0, 0) };
        for (int m = 0; m < models.Count; m++)
        {
            var entry = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0, 0, 12, 2) };
            entry.Children.Add(new Ellipse { Width = 7, Height = 7, Fill = UI.Brush(PanePalette[m % PanePalette.Length]), VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(0, 0, 5, 0) });
            entry.Children.Add(UI.Centered($"{models[m].Model} · {PaneTokens(models[m].Tokens)}", 10.5, Look.Secondary));
            legend.Children.Add(entry);
        }
        block.Children.Add(legend);
        panel.Children.Add(PaneCard(block));
    }

    private void RenderPaneDayDetail(StackPanel panel, PaneSpendLedger ledger, DateOnly today)
    {
        var day = ledger.Find(_paneSelectedDay) ?? ledger.Find(today) ?? ledger.Days[^1];
        var block = new StackPanel();
        var head = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0, 0, 0, 5) };
        head.Children.Add(UI.Centered(Loc.T("当日明细", "Day detail"), 12, Look.Primary, FontWeights.SemiBold));
        var summary = UI.Centered($"{day.Day:yyyy-MM-dd} · {PaneTokens(day.Tokens)} Token · {PaneMoney(day.Cost)} · " + Loc.T($"{day.Providers.Count} 个工具", $"{day.Providers.Count} tools"), 11, Look.Tertiary);
        summary.Margin = new Thickness(10, 0, 0, 0); head.Children.Add(summary);
        block.Children.Add(head);
        foreach (var provider in day.Providers)
        {
            var providerRow = new StackPanel { Margin = new Thickness(0, 3, 0, 3) };
            var top = new Grid();
            top.ColumnDefinitions.Add(new ColumnDefinition());
            top.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            top.Children.Add(UI.Centered(PaneProviderName(provider.Id, PaneInfo), 11.5, Look.Primary, FontWeights.SemiBold));
            var figures = UI.Centered($"{PaneTokens(provider.Tokens)} Token · {PaneMoney(provider.Cost)}", 11.5, Look.Secondary);
            Grid.SetColumn(figures, 1); top.Children.Add(figures);
            providerRow.Children.Add(top);
            foreach (var model in provider.Models.Take(8))
            {
                var row = new Grid { Margin = new Thickness(12, 1, 0, 1) };
                row.ColumnDefinitions.Add(new ColumnDefinition());
                row.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
                var label = UI.Line(model.Model, 11, Look.Secondary); row.Children.Add(label);
                string text = $"{PaneTokens(model.Tokens)} Token · {PaneMoney(model.Cost)}" + (model.Estimated ? Loc.T(" · 估算价", " · estimated") : "");
                var right = UI.Centered(text, 11, Look.Tertiary); Grid.SetColumn(right, 1); row.Children.Add(right);
                providerRow.Children.Add(row);
            }
            block.Children.Add(providerRow);
        }
        panel.Children.Add(PaneCard(block));
    }

    // ── Sources & doctor tab ───────────────────────────────────────────────────

    private void RenderPaneDiagnostics(StackPanel panel, PaneData? data)
    {
        if (data is null || !data.HasData)
        {
            panel.Children.Add(PaneEmpty(Loc.T("暂无诊断数据", "No diagnostics yet"), data?.Error is { Length: > 0 } error ? error
                : Loc.T("Pane 本地 API 未返回状态、诊断或来源信息。", "Pane's local API returned no status, doctor or source data.")));
            return;
        }
        if (!data.Reachable) panel.Children.Add(PaneBanner(Loc.T("Pane 未连接，以下为上次读取的诊断数据。", "Pane is not connected; this is the last diagnostics read."), PaneCaution));
        if (data.Status is { } status)
        {
            var block = new StackPanel();
            block.Children.Add(UI.Centered(Loc.T("运行状态", "Runtime"), 12, Look.Primary, FontWeights.SemiBold));
            var rows = new StackPanel { Margin = new Thickness(0, 4, 0, 0) };
            rows.Children.Add(PaneRow(Loc.T("应用 / 版本", "App / version"), $"{status.App} {status.Version}"));
            rows.Children.Add(PaneRow(Loc.T("本地 API", "Local API"), $"127.0.0.1:{status.Port} · " + (status.Bound ? Loc.T("已绑定", "bound") : Loc.T("未绑定", "not bound"))));
            rows.Children.Add(PaneRow(Loc.T("启动时间", "Started"), status.StartedAt is { } started ? started.LocalDateTime.ToString("yyyy-MM-dd HH:mm:ss") : "—"));
            rows.Children.Add(PaneRow(Loc.T("运行时长", "Uptime"), PaneUptime(TimeSpan.FromSeconds(status.UptimeSecs))));
            rows.Children.Add(PaneRow(Loc.T("刷新", "Refresh"), Loc.T($"每 {status.RefreshMinutes} 分钟", $"every {status.RefreshMinutes} min")
                + (status.LastRefreshAt is { } last ? " · " + Loc.T("上次 ", "last ") + last.LocalDateTime.ToString("HH:mm:ss") : "") + (status.AgeSecs is { } age ? " · " + PaneAge(TimeSpan.FromSeconds(age)) : "")));
            rows.Children.Add(PaneRow(Loc.T("代理", "Proxy"), (status.ProxyConfigured ? Loc.T("已配置", "configured") : Loc.T("未配置", "not configured")) + " · " + status.ProxySource));
            rows.Children.Add(PaneRow(Loc.T("开机自启", "Autostart"), status.Autostart switch { true => Loc.T("开启", "on"), false => Loc.T("关闭", "off"), _ => "—" }));
            block.Children.Add(rows);
            panel.Children.Add(PaneCard(block));
        }
        if (data.Doctor is { } doctor)
        {
            var block = new StackPanel();
            var head = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0, 0, 0, 5) };
            head.Children.Add(UI.Centered(Loc.T("诊断检查", "Doctor checks"), 12, Look.Primary, FontWeights.SemiBold));
            var chip = PaneChip(doctor.Healthy ? Loc.T("全部通过", "All healthy") : Loc.T($"{doctor.Failed} 项失败", $"{doctor.Failed} failed"), doctor.Healthy ? PaneSuccess : PaneDanger);
            head.Children.Add(chip);
            var note = UI.Centered(Loc.T("来自 /v1/doctor，失败项附带修复建议。", "From /v1/doctor; failures carry remediation."), 10.5, Look.Tertiary); note.Margin = new Thickness(10, 0, 0, 0); head.Children.Add(note);
            block.Children.Add(head);
            foreach (var check in doctor.Checks)
            {
                string color = check.Classification switch { "healthy" => PaneSuccess, "failed" => PaneDanger, "info" => Look.Secondary, _ => PaneCaution };
                var row = new StackPanel { Margin = new Thickness(0, 2.5, 0, 2.5) };
                var top = new Grid();
                top.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
                top.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
                top.ColumnDefinitions.Add(new ColumnDefinition());
                var dot = new Ellipse { Width = 6, Height = 6, Fill = UI.Brush(color), VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(0, 0, 6, 0) }; top.Children.Add(dot);
                var name = UI.Centered(check.Name, 11.5, Look.Primary, FontWeights.SemiBold); Grid.SetColumn(name, 1); name.Margin = new Thickness(0, 0, 8, 0); top.Children.Add(name);
                var detail = UI.Line(check.Detail, 11, Look.Secondary); Grid.SetColumn(detail, 2); detail.ToolTip = check.Detail; top.Children.Add(detail);
                row.Children.Add(top);
                if (check.Remediation.Length > 0 && check.Classification != "healthy")
                {
                    var fix = UI.Text(Loc.T("建议：", "Fix: ") + check.Remediation, 10.5, check.Classification == "failed" ? PaneCaution : Look.Tertiary);
                    fix.Margin = new Thickness(12, 1, 0, 0); row.Children.Add(fix);
                }
                block.Children.Add(row);
            }
            panel.Children.Add(PaneCard(block));
        }
        if (data.Sources is { } sources)
        {
            var block = new StackPanel();
            var head = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0, 0, 0, 5) };
            head.Children.Add(UI.Centered(Loc.T("本地花费来源", "Local spend sources"), 12, Look.Primary, FontWeights.SemiBold));
            head.Children.Add(PaneChip(Loc.T($"检测到 {sources.Detected} / {sources.Total}", $"{sources.Detected} / {sources.Total} detected"), sources.Detected > 0 ? PaneSuccess : PaneCaution));
            block.Children.Add(head);
            foreach (var source in sources.Sources.OrderByDescending(s => s.State == "detected").ThenBy(s => s.Tool, StringComparer.OrdinalIgnoreCase))
            {
                bool detected = source.State == "detected";
                string color = detected ? PaneSuccess : source.State is "empty" or "runtime" ? PaneCaution : Look.Tertiary;
                var row = new StackPanel { Margin = new Thickness(0, 2.5, 0, 2.5) };
                var top = new Grid();
                top.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
                top.ColumnDefinitions.Add(new ColumnDefinition());
                top.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
                var dot = new Ellipse { Width = 6, Height = 6, Fill = UI.Brush(color), VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(0, 0, 6, 0) }; top.Children.Add(dot);
                var name = UI.Line(source.Tool + (source.Form.Length > 0 ? " · " + source.Form : ""), 11.5, detected ? Look.Primary : Look.Secondary); Grid.SetColumn(name, 1); top.Children.Add(name);
                var state = UI.Centered(source.State, 10.5, color, FontWeights.SemiBold); Grid.SetColumn(state, 2); top.Children.Add(state);
                row.Children.Add(top);
                string detail = source.Id + (source.Root.Length > 0 ? " · " + source.Root : "") + (source.Feeds.Count > 0 ? " · → " + string.Join(", ", source.Feeds) : "");
                var detailText = UI.Line(detail, 10, Look.Tertiary); detailText.Margin = new Thickness(12, 0, 0, 0); detailText.ToolTip = detail; row.Children.Add(detailText);
                block.Children.Add(row);
            }
            panel.Children.Add(PaneCard(block));
        }
        if (data.Limits is { } limits && limits.Errors.Count > 0)
        {
            var block = new StackPanel();
            block.Children.Add(UI.Centered(Loc.T("限额接口错误（/v1/limits）", "Limits errors (/v1/limits)"), 12, Look.Primary, FontWeights.SemiBold));
            foreach (var error in limits.Errors)
            {
                var text = UI.Text($"{error.ProviderId} · {error.Code} · {error.Message}", 11, PaneDanger); text.Margin = new Thickness(0, 3, 0, 0); block.Children.Add(text);
            }
            panel.Children.Add(PaneCard(block));
        }
        var unimplemented = UI.Text(Loc.T("未实现：写入类操作（启停来源、登录、重新分组）、Pane 的 Magpie 路由面板、RTK 命令输出节省、ZCode 会话/工具调用指标与 Qoder 额度明细——Pane 的只读 HTTP API 不提供这些数据。",
            "Not implemented: write actions (enable/disable sources, sign-in, grouping), Pane's Magpie routing panel, RTK command-output savings, ZCode session/tool-call metrics and Qoder credit details; Pane's read-only HTTP API does not expose them."), 10.5, Look.Tertiary);
        unimplemented.Margin = new Thickness(2, 6, 2, 4); panel.Children.Add(unimplemented);
    }

    private static string PaneUptime(TimeSpan span)
    {
        if (span.TotalHours >= 1) return Loc.T($"{(int)span.TotalHours} 小时 {span.Minutes} 分", $"{(int)span.TotalHours}h {span.Minutes}m");
        if (span.TotalMinutes >= 1) return Loc.T($"{(int)span.TotalMinutes} 分 {span.Seconds} 秒", $"{(int)span.TotalMinutes}m {span.Seconds}s");
        return Loc.T($"{Math.Max(0, (int)span.TotalSeconds)} 秒", $"{Math.Max(0, (int)span.TotalSeconds)}s");
    }
}
