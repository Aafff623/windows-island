using System.IO;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Shapes;
using System.Windows.Threading;
using BrimDeck.Core;
using BrimDeck.Core.Plugins;

namespace BrimDeck;

// Unified interactive WPF workbench for Daozai-inspired B1-B3 modules:
// Tabs are built lazily on first selection; 1s ticks refresh only the active tab;
// 2048 keyboard shortcuts are scoped to the Widgets tab outside text/slider inputs.
internal sealed class IslandHubWindow : Window
{
    private const int TabHealth = 0, TabNotes = 1, TabTime = 2, TabFinance = 3, TabHot = 4, TabWidgets = 5, TabPlugins = 6;

    private readonly App _app;
    private readonly DaozaiServices _svc;
    private readonly TabControl _tabs;
    private readonly DispatcherTimer _tickTimer = new() { Interval = TimeSpan.FromSeconds(1) };
    private readonly Func<UIElement>[] _builders;
    private readonly bool[] _built;

    private TextBlock? _pomoClock, _pomoState, _waterText, _sedentaryText;
    private Rectangle? _waterBar;
    private TextBlock? _payAmountText, _payCountdownText;
    private TextBlock? _inputLampText;
    private TextBlock? _fishText;
    private int _shibaTick;
    private TextBlock? _shibaGlyph;
    private Border[,]? _boardCells;
    private TextBlock[,]? _boardTexts;
    private TextBlock? _score2048;
    private DispatcherTimer? _noteSearchTimer;

    public IslandHubWindow(App app, DaozaiServices svc)
    {
        _app = app;
        _svc = svc;
        _svc.EnsureLoaded();

        Title = Loc.T("Windows Island · 扩展工作台", "Windows Island · Extensions Hub");
        Width = 860;
        Height = 620;
        MinWidth = 720;
        MinHeight = 520;
        WindowStartupLocation = WindowStartupLocation.CenterScreen;
        Background = UI.Brush("#11151D");
        Foreground = UI.Brush("#F1F5F9");

        _builders =
        [
            BuildHealthTab,
            BuildNotesTab,
            BuildTimeIslandTab,
            BuildFinanceTab,
            BuildHotAndMagpieTab,
            BuildWidgetsTab,
            BuildPluginsTab,
        ];
        _built = new bool[_builders.Length];

        _tabs = new TabControl
        {
            Margin = new Thickness(12),
            Background = UI.Brush("#161B24"),
            BorderBrush = UI.Brush("#273042"),
        };

        _tabs.Items.Add(LazyTab(Loc.T("健康与番茄", "Health & Focus")));
        _tabs.Items.Add(LazyTab(Loc.T("便签与日子", "Notes & Days")));
        _tabs.Items.Add(LazyTab(Loc.T("时光岛", "Time Island")));
        _tabs.Items.Add(LazyTab(Loc.T("工资与记账", "Pay & Ledger")));
        _tabs.Items.Add(LazyTab(Loc.T("热点与额度", "Hot & Magpie")));
        _tabs.Items.Add(LazyTab(Loc.T("趣味组件", "Widgets")));
        _tabs.Items.Add(LazyTab(Loc.T("插件与服务", "Plugins & Bus")));

        _tabs.SelectionChanged += (_, e) =>
        {
            if (!ReferenceEquals(e.Source, _tabs)) return;
            EnsureTabBuilt(_tabs.SelectedIndex);
            RefreshActiveTab();
        };

        EnsureTabBuilt(TabHealth);
        Content = _tabs;

        PreviewKeyDown += OnGameKeyDown;
        _svc.PomodoroChanged += OnPomodoroChanged;
        _tickTimer.Tick += (_, _) => OnTick();
        _tickTimer.Start();
        Closed += (_, _) =>
        {
            _tickTimer.Stop();
            _noteSearchTimer?.Stop();
            _svc.PomodoroChanged -= OnPomodoroChanged;
            _svc.QueueSave();
        };
    }

    private static TabItem LazyTab(string title) => new()
    {
        Header = title,
        Content = new ScrollViewer { Padding = new Thickness(16), VerticalScrollBarVisibility = ScrollBarVisibility.Auto },
    };

    private void EnsureTabBuilt(int index)
    {
        if (index < 0 || index >= _builders.Length || _built[index]) return;
        _built[index] = true;
        if (_tabs.Items[index] is TabItem item && item.Content is ScrollViewer scroller)
            scroller.Content = _builders[index]();
    }

    private void OnPomodoroChanged()
    {
        if (!Dispatcher.CheckAccess()) { Dispatcher.BeginInvoke(OnPomodoroChanged); return; }
        if (_tabs.SelectedIndex == TabHealth) RefreshHealth();
    }

    private static Border Card(UIElement child) => new()
    {
        Background = UI.Brush("#1C2330"),
        BorderBrush = UI.Brush("#2D3748"),
        BorderThickness = new Thickness(1),
        CornerRadius = new CornerRadius(10),
        Padding = new Thickness(14),
        Margin = new Thickness(0, 0, 0, 12),
        Child = child,
    };

    private static Button ActionBtn(string label, Action onClick, string bg = "#3B82F6")
    {
        var b = new Button
        {
            Content = label,
            Padding = new Thickness(12, 6, 12, 6),
            Margin = new Thickness(0, 0, 8, 0),
            Background = UI.Brush(bg),
            Foreground = UI.Brush("#FFFFFF"),
            BorderThickness = new Thickness(0),
            Cursor = Cursors.Hand,
        };
        b.Click += (_, _) => onClick();
        return b;
    }

    private static TextBlock Heading(string text) => new()
    {
        Text = text,
        FontSize = 15,
        FontWeight = FontWeights.SemiBold,
        Foreground = UI.Brush("#F8FAFC"),
        Margin = new Thickness(0, 0, 0, 8),
    };

    // ---------------- H1 + H2: Health & Pomodoro ----------------
    private UIElement BuildHealthTab()
    {
        var root = new StackPanel();

        var waterStack = new StackPanel();
        waterStack.Children.Add(Heading(Loc.T("喝水追踪 (H1)", "Water Intake (H1)")));
        _waterText = new TextBlock { FontSize = 13, Foreground = UI.Brush("#93C5FD"), Margin = new Thickness(0, 0, 0, 8) };
        waterStack.Children.Add(_waterText);

        var track = new Border { Height = 12, CornerRadius = new CornerRadius(6), Background = UI.Brush("#0F172A"), Margin = new Thickness(0, 0, 0, 10) };
        _waterBar = new Rectangle { Height = 12, RadiusX = 6, RadiusY = 6, Fill = UI.Brush("#38BDF8"), HorizontalAlignment = HorizontalAlignment.Left, Width = 0 };
        track.Child = _waterBar;
        waterStack.Children.Add(track);

        var wBtns = new StackPanel { Orientation = Orientation.Horizontal };
        wBtns.Children.Add(ActionBtn(Loc.T($"+1 杯 ({_svc.Water.CupSizeMl} ml)", $"+1 Cup ({_svc.Water.CupSizeMl} ml)"), () => { _svc.Water.Drink(DateTimeOffset.Now); RefreshHealth(); }, "#0284C7"));
        wBtns.Children.Add(ActionBtn(Loc.T("撤销上次", "Undo"), () => { _svc.Water.UndoLast(); RefreshHealth(); }, "#475569"));
        waterStack.Children.Add(wBtns);
        root.Children.Add(Card(waterStack));

        var sedStack = new StackPanel();
        sedStack.Children.Add(Heading(Loc.T("久坐提醒 (专注期间自动暂停)", "Sedentary Reminder (Paused during focus)")));
        _sedentaryText = new TextBlock { FontSize = 12.5, Foreground = UI.Brush("#CBD5E1"), Margin = new Thickness(0, 0, 0, 8) };
        sedStack.Children.Add(_sedentaryText);
        sedStack.Children.Add(ActionBtn(Loc.T("我已起身活动", "Reset Timer"), () => { _svc.Sedentary.Acknowledge(); RefreshHealth(); }, "#10B981"));
        root.Children.Add(Card(sedStack));

        var pomoStack = new StackPanel();
        pomoStack.Children.Add(Heading(Loc.T("番茄专注 (H2 · 结束自动生成红色便签)", "Pomodoro Focus (H2)")));
        _pomoClock = new TextBlock { FontSize = 36, FontWeight = FontWeights.Bold, Foreground = UI.Brush("#F97316") };
        _pomoState = new TextBlock { FontSize = 12.5, Foreground = UI.Brush("#94A3B8"), Margin = new Thickness(0, 2, 0, 10) };
        pomoStack.Children.Add(_pomoClock);
        pomoStack.Children.Add(_pomoState);
        var pBtns = new StackPanel { Orientation = Orientation.Horizontal };
        pBtns.Children.Add(ActionBtn(Loc.T("开始专注", "Start Focus"), () => { _svc.StartPomodoroFocus(); RefreshHealth(); }, "#F97316"));
        pBtns.Children.Add(ActionBtn(Loc.T("开始休息", "Start Break"), () => { _svc.StartPomodoroBreak(); RefreshHealth(); }, "#14B8A6"));
        pBtns.Children.Add(ActionBtn(Loc.T("暂停/继续", "Pause/Resume"), () => { _svc.TogglePomodoroPause(); RefreshHealth(); }, "#64748B"));
        pBtns.Children.Add(ActionBtn(Loc.T("重置", "Reset"), () => { _svc.ResetPomodoro(); RefreshHealth(); }, "#334155"));
        pomoStack.Children.Add(pBtns);
        root.Children.Add(Card(pomoStack));

        RefreshHealth();
        return root;
    }

    private void RefreshHealth()
    {
        if (!_built[TabHealth]) return;
        var today = DateOnly.FromDateTime(DateTime.Now);
        int ml = _svc.Water.TotalMlForDay(today);
        double pct = _svc.Water.ProgressForDay(today);
        if (_waterText is not null) _waterText.Text = $"{ml} / {_svc.Water.DailyGoalMl} ml ({pct * 100:0}%)";
        if (_waterBar is not null) _waterBar.Width = Math.Max(0, 480 * pct);
        if (_sedentaryText is not null)
        {
            _sedentaryText.Text = _svc.Sedentary.PendingAfterFocus
                ? Loc.T("已到久坐时长，等待当前专注结束后提醒。", "Threshold reached; deferred until focus ends.")
                : Loc.T($"已连续 {_svc.Sedentary.Accumulated.TotalMinutes:0} / {_svc.Sedentary.ThresholdMinutes} 分钟", $"{_svc.Sedentary.Accumulated.TotalMinutes:0} / {_svc.Sedentary.ThresholdMinutes} min");
        }
        if (_pomoClock is not null) _pomoClock.Text = _svc.Pomodoro.Phase == FocusPhase.Idle ? $"{_svc.Pomodoro.FocusMinutes:00}:00" : $"{(int)_svc.Pomodoro.Remaining.TotalMinutes:00}:{_svc.Pomodoro.Remaining.Seconds:00}";
        if (_pomoState is not null)
        {
            string icon = _svc.Pomodoro.Phase == FocusPhase.Break ? "☕" : "🍅";
            _pomoState.Text = $"{icon} {_svc.Pomodoro.Phase} · 水位 {_svc.Pomodoro.WaterLevel * 100:0}% · 已完成 {_svc.Pomodoro.CompletedSessions} 轮";
        }
    }

    // ---------------- M8c + H3 + H14: Notes, My Days, Input Lamp, CalDAV ----------------
    private UIElement BuildNotesTab()
    {
        var root = new StackPanel();

        var topInfo = new StackPanel();
        var nowUtc = DateTimeOffset.UtcNow;
        var tzDisplay = ClockTimeZone.FormatDisplay(nowUtc, _app.Settings.ClockTimeZoneId, true);
        var lunarText = LunarCalendar.FormatResident(DateOnly.FromDateTime(ClockTimeZone.NowIn(nowUtc, _app.Settings.ClockTimeZoneId).DateTime), ResidentDateMode.Both);
        topInfo.Children.Add(new TextBlock { Text = Loc.T($"当前显示时间：{tzDisplay.TimeText} · 农历/节气：{lunarText}", $"Clock: {tzDisplay.TimeText} · Lunar: {lunarText}"), FontSize = 13, Foreground = UI.Brush("#93C5FD") });
        _inputLampText = new TextBlock { FontSize = 12, Foreground = UI.Brush("#CBD5E1"), Margin = new Thickness(0, 4, 0, 0) };
        topInfo.Children.Add(_inputLampText);
        root.Children.Add(Card(topInfo));

        var noteStack = new StackPanel();
        noteStack.Children.Add(Heading(Loc.T("便签本 (纸堆 · 来源配色 · 3秒撤销)", "Sticky Notes")));
        var input = new TextBox { Width = 380, Margin = new Thickness(0, 0, 8, 0), Padding = new Thickness(6), Background = UI.Brush("#0F172A"), Foreground = UI.Brush("#F8FAFC"), BorderBrush = UI.Brush("#334155") };
        var search = new TextBox { Width = 180, Margin = new Thickness(0, 0, 8, 0), Padding = new Thickness(6), Background = UI.Brush("#0F172A"), Foreground = UI.Brush("#F8FAFC"), BorderBrush = UI.Brush("#334155"), ToolTip = "Search" };
        var listPanel = new StackPanel { Margin = new Thickness(0, 10, 0, 0) };
        void RenderNotes()
        {
            listPanel.Children.Clear();
            foreach (var n in _svc.Notes.Search(search.Text))
            {
                var row = new Border { Background = UI.Brush(n.ColorHex), CornerRadius = new CornerRadius(6), Padding = new Thickness(10, 6, 10, 6), Margin = new Thickness(0, 0, 0, 6) };
                var g = new Grid();
                g.ColumnDefinitions.Add(new ColumnDefinition());
                g.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
                g.Children.Add(new TextBlock { Text = (n.Pinned ? "📌 " : "") + n.Content, Foreground = UI.Brush("#1E293B"), FontWeight = FontWeights.Medium, VerticalAlignment = VerticalAlignment.Center, TextWrapping = TextWrapping.Wrap });
                var acts = new StackPanel { Orientation = Orientation.Horizontal };
                var pinBtn = ActionBtn(n.Pinned ? "取消置顶" : "置顶", () => { _svc.Notes.TogglePin(n.Id); _svc.QueueSave(); RenderNotes(); }, "#334155");
                var doneBtn = ActionBtn("完成", () => { _svc.Notes.Complete(n.Id, DateTimeOffset.Now); _svc.QueueSave(); RenderNotes(); }, "#0F766E");
                pinBtn.Padding = doneBtn.Padding = new Thickness(8, 3, 8, 3);
                acts.Children.Add(pinBtn); acts.Children.Add(doneBtn);
                Grid.SetColumn(acts, 1); g.Children.Add(acts);
                row.Child = g;
                listPanel.Children.Add(row);
            }
        }
        var addRow = new StackPanel { Orientation = Orientation.Horizontal };
        addRow.Children.Add(input);
        addRow.Children.Add(ActionBtn("添加", () => { if (!string.IsNullOrWhiteSpace(input.Text)) { _svc.Notes.Add(input.Text); input.Text = ""; _svc.QueueSave(); RenderNotes(); } }));
        addRow.Children.Add(ActionBtn("撤销完成 (3s)", () => { _svc.Notes.UndoComplete(DateTimeOffset.Now); RenderNotes(); }, "#64748B"));
        addRow.Children.Add(ActionBtn("清理>30天", () => { _svc.Notes.PurgeExpired(DateTimeOffset.Now); _svc.QueueSave(); RenderNotes(); }, "#475569"));
        noteStack.Children.Add(addRow);
        var searchRow = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0, 8, 0, 0) };
        searchRow.Children.Add(new TextBlock { Text = "搜索：", VerticalAlignment = VerticalAlignment.Center, Foreground = UI.Brush("#94A3B8") });
        searchRow.Children.Add(search);
        _noteSearchTimer = new DispatcherTimer(TimeSpan.FromMilliseconds(120), DispatcherPriority.Background, (_, _) =>
        {
            _noteSearchTimer?.Stop();
            RenderNotes();
        }, Dispatcher) { IsEnabled = false };
        search.TextChanged += (_, _) => { _noteSearchTimer.Stop(); _noteSearchTimer.Start(); };
        noteStack.Children.Add(searchRow);
        noteStack.Children.Add(listPanel);
        RenderNotes();
        root.Children.Add(Card(noteStack));

        var dayStack = new StackPanel();
        dayStack.Children.Add(Heading(Loc.T("我的日子 & 只读 CalDAV 待办 (H14)", "My Days & CalDAV VTODO")));
        var dayTitle = new TextBox { Width = 180, Margin = new Thickness(0, 0, 6, 0), Padding = new Thickness(4), Background = UI.Brush("#0F172A"), Foreground = UI.Brush("#F8FAFC") };
        var dayDate = new DatePicker { SelectedDate = DateTime.Today.AddDays(7), Margin = new Thickness(0, 0, 6, 0) };
        var daysList = new StackPanel { Margin = new Thickness(0, 8, 0, 0) };
        void RenderDays()
        {
            daysList.Children.Clear();
            var today = DateOnly.FromDateTime(DateTime.Today);
            foreach (var d in _svc.SpecialDays)
                daysList.Children.Add(new TextBlock { Text = $"• {d.Title} · {d.Date:yyyy-MM-dd} · {d.DaysFrom(today)} 天", Foreground = UI.Brush("#E2E8F0"), Margin = new Thickness(0, 2, 0, 2) });
        }
        var dRow = new StackPanel { Orientation = Orientation.Horizontal };
        dRow.Children.Add(dayTitle); dRow.Children.Add(dayDate);
        dRow.Children.Add(ActionBtn("添加纪念日", () =>
        {
            if (string.IsNullOrWhiteSpace(dayTitle.Text) || dayDate.SelectedDate is not { } dt) return;
            _svc.SpecialDays.Add(new SpecialDayItem(Guid.NewGuid().ToString("N")[..8], dayTitle.Text.Trim(), DateOnly.FromDateTime(dt), SpecialDayKind.Countdown, true));
            dayTitle.Text = ""; _svc.QueueSave(); RenderDays();
        }));
        dayStack.Children.Add(dRow);
        dayStack.Children.Add(daysList);
        RenderDays();

        var calUrl = new TextBox { Text = _svc.CalDavUrl, Width = 360, Margin = new Thickness(0, 10, 6, 0), Padding = new Thickness(4), Background = UI.Brush("#0F172A"), Foreground = UI.Brush("#F8FAFC"), ToolTip = "CalDAV VTODO .ics URL" };
        var calStatus = new TextBlock { FontSize = 11.5, Foreground = UI.Brush("#94A3B8"), Margin = new Thickness(0, 4, 0, 0) };
        var calBtn = ActionBtn("同步 CalDAV VTODO", async () =>
        {
            _svc.CalDavUrl = calUrl.Text.Trim(); _svc.QueueSave();
            var (ok, err) = await _svc.SyncCalDavTodosAsync();
            calStatus.Text = ok ? $"已同步 {_svc.CalDavTodos.Items.Count} 条" : $"同步失败（保留上次 {_svc.CalDavTodos.Items.Count} 条）：{err}";
        }, "#0F766E");
        calBtn.Margin = new Thickness(0, 10, 0, 0);
        var calRow = new StackPanel { Orientation = Orientation.Horizontal };
        calRow.Children.Add(calUrl); calRow.Children.Add(calBtn);
        dayStack.Children.Add(calRow);
        dayStack.Children.Add(calStatus);
        root.Children.Add(Card(dayStack));

        RefreshInputLamp();
        return root;
    }

    private void RefreshInputLamp()
    {
        if (!_built[TabNotes] || _inputLampText is null) return;
        var st = InputStatusReader.Read();
        string ime = st.ChineseIme is true ? "中" : st.ChineseIme is false ? "英" : "—";
        static string Flag(bool? v, string label) => v is true ? $"[{label}●]" : v is false ? $"[{label}○]" : $"[{label}—]";
        _inputLampText.Text = $"输入状态灯：[{ime}] {Flag(st.CapsLock, "CAPS")} {Flag(st.NumLock, "NUM")} {Flag(st.ScrollLock, "SCR")}";
    }

    // ---------------- H15: Time Island ----------------
    private UIElement BuildTimeIslandTab()
    {
        var stack = new StackPanel();
        stack.Children.Add(Heading(Loc.T("时光岛 (H15 · 13 组漫游场景与实况分离)", "Time Island (H15)")));
        var demoToggle = new CheckBox { Content = Loc.T("漫游演示模式（不影响实况数据）", "Demo Roam Mode (isolated from live data)"), Foreground = UI.Brush("#E2E8F0"), Margin = new Thickness(0, 0, 0, 10) };
        var slider = new Slider { Minimum = 0, Maximum = 12, TickFrequency = 1, IsSnapToTickEnabled = true, Margin = new Thickness(0, 0, 0, 12) };
        var readout = new TextBlock { FontSize = 14, Foreground = UI.Brush("#F8FAFC"), TextWrapping = TextWrapping.Wrap };
        void Update()
        {
            int idx = (int)slider.Value;
            if (demoToggle.IsChecked == true)
            {
                var sc = TimeIsland.DemoScenes[idx];
                readout.Text = $"[漫游场景 #{sc.Index + 1}/13] {sc.Name} · {sc.WeatherLabel} {sc.TempC}\n" + string.Join("\n", sc.Highlights.Select(h => "  • " + h));
            }
            else
            {
                var target = DateTimeOffset.Now.AddHours(idx);
                var live = _svc.Notes.Search("").Select(n => new TimeIslandEntry(n.CreatedAt, "Note", n.Content, n.Source.ToString()));
                var merged = TimeIsland.MergeAtHour(target, live, TimeSpan.FromHours(12));
                readout.Text = $"[实况时间轴] {target:MM/dd HH:00} · 关联记录 {merged.Count} 条\n" +
                    (merged.Count == 0 ? "  （该时段暂无日程/便签）" : string.Join("\n", merged.Take(8).Select(m => $"  • [{m.Kind}] {m.Title}")));
            }
        }
        demoToggle.Checked += (_, _) => Update();
        demoToggle.Unchecked += (_, _) => Update();
        slider.ValueChanged += (_, _) => Update();
        stack.Children.Add(demoToggle);
        stack.Children.Add(slider);
        stack.Children.Add(Card(readout));
        Update();
        return stack;
    }

    // ---------------- M8d: Live Pay & Ledger ----------------
    private UIElement BuildFinanceTab()
    {
        var root = new StackPanel();

        var payStack = new StackPanel();
        payStack.Children.Add(Heading(Loc.T("实时工资 (M8d · DPAPI 本地加密)", "Live Pay (M8d · DPAPI)")));
        _payAmountText = new TextBlock { FontSize = 28, FontWeight = FontWeights.Bold, Foreground = UI.Brush("#34D399") };
        _payCountdownText = new TextBlock { FontSize = 12.5, Foreground = UI.Brush("#94A3B8"), Margin = new Thickness(0, 2, 0, 8) };
        var salaryBox = new TextBox { Text = _svc.PayConfig.MonthlySalary.ToString("0"), Width = 120, Padding = new Thickness(4), Background = UI.Brush("#0F172A"), Foreground = UI.Brush("#F8FAFC"), Margin = new Thickness(0, 0, 8, 0) };
        var pRow = new StackPanel { Orientation = Orientation.Horizontal };
        pRow.Children.Add(new TextBlock { Text = "月薪：", VerticalAlignment = VerticalAlignment.Center, Foreground = UI.Brush("#CBD5E1") });
        pRow.Children.Add(salaryBox);
        pRow.Children.Add(ActionBtn("保存", () => { if (decimal.TryParse(salaryBox.Text, out var val)) { _svc.PayConfig = _svc.PayConfig with { MonthlySalary = Math.Max(0, val) }; _svc.QueueSave(); RefreshPay(); } }));
        pRow.Children.Add(ActionBtn("打码/显示", () => { _svc.MaskLivePay = !_svc.MaskLivePay; _svc.QueueSave(); RefreshPay(); }, "#475569"));
        payStack.Children.Add(_payAmountText);
        payStack.Children.Add(_payCountdownText);
        payStack.Children.Add(pRow);
        root.Children.Add(Card(payStack));

        var ledStack = new StackPanel();
        ledStack.Children.Add(Heading(Loc.T("通用记账 (月度汇总 / 预算提醒 / CSV 导入导出)", "Personal Ledger")));
        var amtBox = new TextBox { Width = 90, Margin = new Thickness(0, 0, 6, 0), Padding = new Thickness(4), Background = UI.Brush("#0F172A"), Foreground = UI.Brush("#F8FAFC"), ToolTip = "Amount" };
        var catBox = new TextBox { Text = "餐饮", Width = 90, Margin = new Thickness(0, 0, 6, 0), Padding = new Thickness(4), Background = UI.Brush("#0F172A"), Foreground = UI.Brush("#F8FAFC") };
        var summaryText = new TextBlock { FontSize = 13, Foreground = UI.Brush("#E2E8F0"), Margin = new Thickness(0, 8, 0, 0) };
        void RefreshLedger()
        {
            var now = DateTime.Today;
            var (inc, exp, net, over) = _svc.Ledger.MonthlySummary(now.Year, now.Month);
            summaryText.Text = $"本月：收入 ¥{inc:0.00} · 支出 ¥{exp:0.00} · 结余 ¥{net:0.00}" + (over ? " ⚠ 已超预算" : "");
        }
        var lRow = new StackPanel { Orientation = Orientation.Horizontal };
        lRow.Children.Add(amtBox); lRow.Children.Add(catBox);
        lRow.Children.Add(ActionBtn("记支出", () => { if (decimal.TryParse(amtBox.Text, out var a)) { _svc.Ledger.Add(DateOnly.FromDateTime(DateTime.Today), LedgerKind.Expense, a, catBox.Text, "默认"); _svc.QueueSave(); RefreshLedger(); } }, "#E11D48"));
        lRow.Children.Add(ActionBtn("记收入", () => { if (decimal.TryParse(amtBox.Text, out var a)) { _svc.Ledger.Add(DateOnly.FromDateTime(DateTime.Today), LedgerKind.Income, a, catBox.Text, "默认"); _svc.QueueSave(); RefreshLedger(); } }, "#059669"));
        lRow.Children.Add(ActionBtn("导出 CSV", () =>
        {
            var path = ShelfReorder.NextUniquePath(ShelfRuntimeTools.ExportDirectory, "ledger", ".csv");
            File.WriteAllText(path, _svc.Ledger.ExportCsv());
            summaryText.Text += $"\n已导出：{path}";
        }, "#475569"));
        ledStack.Children.Add(lRow);
        ledStack.Children.Add(summaryText);
        RefreshLedger();
        RefreshPay();
        root.Children.Add(Card(ledStack));
        return root;
    }

    private void RefreshPay()
    {
        if (!_built[TabFinance]) return;
        var snap = LivePayCalculator.Compute(_svc.PayConfig, DateTimeOffset.Now, _svc.MaskLivePay);
        if (_payAmountText is not null) _payAmountText.Text = LivePayCalculator.FormatAmount(snap.EarnedToday, _svc.MaskLivePay);
        if (_payCountdownText is not null) _payCountdownText.Text = snap.IsWorkDay ? $"距下班 {snap.UntilOffWork:hh\\:mm\\:ss} · 进度 {snap.Progress * 100:0.0}%" : "今日休息";
    }

    // ---------------- M8e + M8g: Hot Topics & Magpie ----------------
    private UIElement BuildHotAndMagpieTab()
    {
        var root = new StackPanel();
        var hotText = new TextBlock
        {
            Text = _svc.HotTopics.Items.Count == 0
                ? Loc.T("热点缓存为空（由 AIGC MCP / Cron 定时写入，失败自动保留上次快照）。", "No hot topics cached yet (populated via AIGC MCP / Cron; stale snapshot retained on failure).")
                : string.Join("\n", _svc.HotTopics.Items.Select(i => $"• [{i.Source}] {i.Title}")),
            Foreground = UI.Brush("#CBD5E1"),
            TextWrapping = TextWrapping.Wrap,
        };
        root.Children.Add(Card(hotText));

        var mStack = new StackPanel();
        mStack.Children.Add(Heading(Loc.T("Magpie 额度 (M8g · 回环只读)", "Magpie Quota (M8g)")));
        var urlBox = new TextBox { Text = _svc.MagpieConfig.Endpoint, Width = 420, Padding = new Thickness(4), Background = UI.Brush("#0F172A"), Foreground = UI.Brush("#F8FAFC"), Margin = new Thickness(0, 0, 8, 0) };
        var magStatus = new TextBlock { FontSize = 12, Foreground = UI.Brush("#94A3B8"), Margin = new Thickness(0, 8, 0, 0), TextWrapping = TextWrapping.Wrap };
        var fetchRow = new StackPanel { Orientation = Orientation.Horizontal };
        fetchRow.Children.Add(urlBox);
        fetchRow.Children.Add(ActionBtn("读取额度", async () =>
        {
            _svc.MagpieConfig = _svc.MagpieConfig with { Endpoint = urlBox.Text.Trim() };
            var (ok, err) = await _svc.FetchMagpieQuotasAsync();
            magStatus.Text = ok ? (_svc.LastMagpieJson?[..Math.Min(500, _svc.LastMagpieJson.Length)] ?? "OK") : $"读取失败（未连接本机服务）：{err}";
        }));
        mStack.Children.Add(fetchRow);
        mStack.Children.Add(magStatus);
        root.Children.Add(Card(mStack));
        return root;
    }

    // ---------------- M8h: Mini Widgets ----------------
    private UIElement BuildWidgetsTab()
    {
        var root = new StackPanel();

        var shibaStack = new StackPanel { Orientation = Orientation.Horizontal };
        _shibaGlyph = new TextBlock { Text = "🐕", FontSize = 32, Margin = new Thickness(0, 0, 12, 0), VerticalAlignment = VerticalAlignment.Center };
        shibaStack.Children.Add(_shibaGlyph);
        shibaStack.Children.Add(ActionBtn("走动/静止", () => _svc.Shiba.SetWalking(!_svc.Shiba.IsWalking), "#D97706"));
        root.Children.Add(Card(shibaStack));

        var fishStack = new StackPanel { Orientation = Orientation.Horizontal };
        _fishText = new TextBlock { Text = $"功德 {_svc.MeritFish.Total}", FontSize = 18, FontWeight = FontWeights.Bold, Foreground = UI.Brush("#FDE68A"), VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(0, 0, 14, 0) };
        fishStack.Children.Add(_fishText);
        fishStack.Children.Add(ActionBtn("敲木鱼 +1", () =>
        {
            long total = _svc.MeritFish.Tap(DateTimeOffset.Now);
            _fishText.Text = $"功德 {total} · 连击 {_svc.MeritFish.Combo}";
            try { System.Media.SystemSounds.Asterisk.Play(); } catch { }
            _svc.QueueSave();
        }, "#B45309"));
        root.Children.Add(Card(fishStack));

        var gStack = new StackPanel();
        gStack.Children.Add(Heading("2048 (方向键或按钮操作)"));
        _score2048 = new TextBlock { Foreground = UI.Brush("#93C5FD"), Margin = new Thickness(0, 0, 0, 8) };
        gStack.Children.Add(_score2048);
        var grid = new Grid { Width = 220, Height = 220, HorizontalAlignment = HorizontalAlignment.Left };
        for (int i = 0; i < 4; i++) { grid.RowDefinitions.Add(new RowDefinition()); grid.ColumnDefinitions.Add(new ColumnDefinition()); }
        _boardCells = new Border[4, 4];
        _boardTexts = new TextBlock[4, 4];
        for (int r = 0; r < 4; r++)
        for (int c = 0; c < 4; c++)
        {
            var tb = new TextBlock { HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center, FontWeight = FontWeights.Bold, FontSize = 16, Foreground = UI.Brush("#F8FAFC") };
            var cell = new Border { Margin = new Thickness(2), CornerRadius = new CornerRadius(4), Background = UI.Brush("#0F172A"), Child = tb };
            Grid.SetRow(cell, r); Grid.SetColumn(cell, c);
            grid.Children.Add(cell);
            _boardCells[r, c] = cell; _boardTexts[r, c] = tb;
        }
        if (_svc.Game2048.Score == 0) _svc.Game2048.Reset();
        gStack.Children.Add(grid);
        var ctrl = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0, 8, 0, 0) };
        ctrl.Children.Add(ActionBtn("←", () => Move2048(MoveDir.Left), "#334155"));
        ctrl.Children.Add(ActionBtn("↑", () => Move2048(MoveDir.Up), "#334155"));
        ctrl.Children.Add(ActionBtn("↓", () => Move2048(MoveDir.Down), "#334155"));
        ctrl.Children.Add(ActionBtn("→", () => Move2048(MoveDir.Right), "#334155"));
        ctrl.Children.Add(ActionBtn("重开", () => { _svc.Game2048.Reset(); Render2048(); }, "#DC2626"));
        gStack.Children.Add(ctrl);
        Render2048();
        root.Children.Add(Card(gStack));
        return root;
    }

    private void OnGameKeyDown(object sender, KeyEventArgs e)
    {
        if (_tabs.SelectedIndex != TabWidgets) return;
        if (Keyboard.FocusedElement is TextBoxBase or PasswordBox or Slider or DatePicker) return;
        if (e.Key == Key.Left) { Move2048(MoveDir.Left); e.Handled = true; }
        else if (e.Key == Key.Right) { Move2048(MoveDir.Right); e.Handled = true; }
        else if (e.Key == Key.Up) { Move2048(MoveDir.Up); e.Handled = true; }
        else if (e.Key == Key.Down) { Move2048(MoveDir.Down); e.Handled = true; }
    }

    private void Move2048(MoveDir dir)
    {
        _svc.Game2048.Move(dir);
        if (_svc.Game2048.Score > _svc.Best2048Score) { _svc.Best2048Score = _svc.Game2048.Score; _svc.QueueSave(); }
        Render2048();
    }

    private void Render2048()
    {
        if (_boardCells is null || _boardTexts is null || _score2048 is null) return;
        _score2048.Text = $"分数 {_svc.Game2048.Score} · 最高 {_svc.Best2048Score}";
        for (int r = 0; r < 4; r++)
        for (int c = 0; c < 4; c++)
        {
            int v = _svc.Game2048.Board[r, c];
            _boardTexts[r, c].Text = v == 0 ? "" : v.ToString();
            _boardCells[r, c].Background = UI.Brush(v == 0 ? "#0F172A" : v <= 4 ? "#1E3A5F" : v <= 16 ? "#2563EB" : v <= 64 ? "#D97706" : "#DC2626");
        }
    }

    // ---------------- M8a P1-P3 + H12 + H13 + H16-H18 ----------------
    private UIElement BuildPluginsTab()
    {
        var root = new StackPanel();

        var srv = new StackPanel();
        srv.Children.Add(Heading(Loc.T("本机服务 (H12 MCP · H13 通知来源 · H18 事件总线)", "Local Loopback Services")));
        srv.Children.Add(new TextBlock { Text = $"MCP 监听端口：127.0.0.1:{_svc.McpPort}（--mcp stdio 桥可用）", Foreground = UI.Brush("#93C5FD") });
        srv.Children.Add(new TextBlock { Text = $"通知来源 v1 端口：127.0.0.1:{_svc.NoticePort}（4 条/秒 · 128KiB · 锁屏隐藏）", Foreground = UI.Brush("#93C5FD"), Margin = new Thickness(0, 2, 0, 6) });
        var srcList = new StackPanel();
        void RenderSources()
        {
            srcList.Children.Clear();
            foreach (var (id, tok) in _svc.RegisteredNoticeTokens.ToList())
            {
                var r = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0, 2, 0, 2) };
                r.Children.Add(new TextBlock { Text = $"{id} (token: {tok[..8]}…)", Foreground = UI.Brush("#CBD5E1"), VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(0, 0, 8, 0) });
                var rev = ActionBtn("撤销", () => { _svc.RevokeNoticeSource(id); RenderSources(); }, "#DC2626");
                rev.Padding = new Thickness(8, 2, 8, 2);
                r.Children.Add(rev);
                srcList.Children.Add(r);
            }
        }
        RenderSources();
        srv.Children.Add(srcList);
        root.Children.Add(Card(srv));

        var p2 = new StackPanel();
        p2.Children.Add(Heading(Loc.T("外置 JS 宿主实测 (M8a P2 · Job Object 隔离)", "External JS PluginHost (M8a P2)")));
        var jsResult = new TextBlock { Foreground = UI.Brush("#34D399"), Margin = new Thickness(0, 8, 0, 0), TextWrapping = TextWrapping.Wrap };
        p2.Children.Add(ActionBtn("在独立进程执行 JS 测试", async () =>
        {
            var (ok, res, err) = await _svc.JsHost.InvokeAsync("input.x * input.y", """{"x":6,"y":7}""");
            jsResult.Text = ok ? $"执行成功（独立进程返回）：{res}" : $"执行失败：{err}";
        }, "#7C3AED"));
        p2.Children.Add(jsResult);
        root.Children.Add(Card(p2));

        var pList = new StackPanel();
        pList.Children.Add(Heading(Loc.T("已注册插件 (M8a P1/P3 · H16/H17 · 零无开关统计)", "Installed Plugins & Market Channel")));
        foreach (var st in _svc.Plugins.Installed)
            pList.Children.Add(new TextBlock { Text = $"• {st.Manifest.Id} ({st.Manifest.Owner}) · Enabled={st.Enabled} · Caps=[{string.Join(", ", st.Manifest.Capabilities)}]", Foreground = UI.Brush("#E2E8F0"), Margin = new Thickness(0, 2, 0, 2) });
        pList.Children.Add(ActionBtn($"切换市场通道 (当前: {_svc.MarketChannel})", () =>
        {
            _svc.MarketChannel = _svc.MarketChannel == MarketChannel.Stable ? MarketChannel.Preview : MarketChannel.Stable;
        }, "#475569"));
        root.Children.Add(Card(pList));

        return root;
    }

    private void RefreshActiveTab()
    {
        switch (_tabs.SelectedIndex)
        {
            case TabHealth: RefreshHealth(); break;
            case TabNotes: RefreshInputLamp(); break;
            case TabFinance: RefreshPay(); break;
        }
    }

    private void OnTick()
    {
        switch (_tabs.SelectedIndex)
        {
            case TabNotes:
                RefreshInputLamp();
                break;
            case TabFinance:
                RefreshPay();
                break;
            case TabWidgets:
                if (_svc.Shiba.IsWalking && _shibaGlyph is not null)
                {
                    _svc.Shiba.Step();
                    _shibaTick = (_shibaTick + 1) % 2;
                    _shibaGlyph.Margin = new Thickness(_shibaTick * 10, 0, 12, 0);
                }
                break;
        }
    }
}
