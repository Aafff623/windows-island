using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Effects;
using BrimDeck.Core;

namespace BrimDeck;

// Multi-step onboarding dialog modeled after CC Switch's FirstRunNoticeDialog.tsx (MIT License)
// and v4.0.60 screenshot #1: sparkles orange badge, title, step counter, Skip button, body,
// recessed note box, pill progress dots (active elongated orange), and orange Next/Done button.
public sealed partial class SettingsWindow
{
    private sealed record OnboardingStep(string Title, string Body, string Note);

    private OnboardingStep[] BuildOnboardingSteps() =>
    [
        new(
            Loc.T("欢迎使用 Windows Island", "Welcome to Windows Island"),
            Loc.T(
                "Windows Island 是 Windows 顶部悬浮面板，将 AI 用量额度、音乐控制与歌词、系统监控、常用语与文件中转、设备电量和日程提醒整合在一个不打扰工作流的轻巧界面中。",
                "Windows Island is a floating top-screen panel for Windows that brings AI usage quotas, music controls and lyrics, system monitoring, phrases and file transfer, device batteries, and planner reminders into one unobtrusive bar."),
            Loc.T(
                "你的所有配置、密钥和历史记录均保存在本地。随时可以从「关于 Windows Island」页的「查看新手引导」重新打开本引导。",
                "All settings, keys, and history stay local on this PC. You can reopen this guide anytime from About Windows Island → View onboarding.")),
        new(
            Loc.T("AI 用量与额度监控", "AI quotas and usage"),
            Loc.T(
                "支持跟踪多个 AI 工具与 API 供应商的配额进度条、Token 消耗与估算费用。点击「配额与统计」可调整数据源、预警阈值和外观配色；在「模型价格」页可搜索和自定义单价。",
                "Track quota bars, token consumption, and estimated costs across multiple AI tools and API providers. Configure sources, alert thresholds, and colors in Quotas and usage, or customize unit prices in Model prices."),
            Loc.T(
                "默认关闭 WSL 会话读取以避免唤醒未运行的子系统；如有需要，可在「配额与统计」中手动开启。",
                "Reading WSL sessions is off by default so stopped distributions are not woken up. Enable it anytime under Quotas and usage.")),
        new(
            Loc.T("音乐、监控与设备电量", "Music, monitor and batteries"),
            Loc.T(
                "收起栏可显示正在播放的歌词与频谱律动、CPU/内存/网络实时读数以及无线耳机和键鼠电量。展开面板即可查看完整控制与历史趋势图。",
                "The collapsed bar can show live lyrics and equalizer bars, CPU/memory/network readings, and wireless peripheral battery levels. Expand the panel for full controls and history charts."),
            Loc.T(
                "如需温度、功耗等进阶硬件读数，可前往「系统监控 → 增强传感器」按需启用，并可随时卸载。",
                "For temperatures and power sensors, visit System monitor → Enhanced sensors to enable them on demand (removable anytime).")),
        new(
            Loc.T("常用语、通知与 Agent 提醒", "Phrases, notices and Agents"),
            Loc.T(
                "把常用文本和临时文件放进「常用语」与「文件中转」，支持多端剪贴板同步。同时集中接收应用通知、邮件以及编程 Agent 的审批与完成提醒。",
                "Keep snippets and drop files in Phrases and File transfer, with optional clipboard sync. Receive app notifications, new mail, and coding-agent approval alerts in one place."),
            Loc.T(
                "通知默认按需开启，只有你选中的应用和来源才会在顶部面板上提示，不会干扰全屏游戏或演示。",
                "Notices are opt-in and respect full-screen rules so they stay out of your way during games or presentations.")),
        new(
            Loc.T("外观缩放与全局快捷键", "Appearance, zoom and shortcuts"),
            Loc.T(
                "可以在「常规」页切换跟随系统 / 月之亮面 / 月之暗面、紧凑 / 舒适密度与 90%–125% 界面缩放；也可以随时使用 Ctrl + 滚轮快速缩放设置窗口。在「快捷键」页自定义展开、穿透与切页热键。",
                "Switch System / Light / Dark, Compact / Comfortable density, and 90%–125% zoom under General — or press Ctrl + scroll wheel anytime. Customize expand, pass-through, and page-switch hotkeys under Shortcuts."),
            Loc.T(
                "设置变更会自动保存并在左侧栏与页头提供即时反馈。需要重置单页时，点击页头的「恢复默认」即可。",
                "Changes save automatically with immediate feedback. Use Restore defaults at the top of any supported page to reset just that page.")),
    ];

    internal void ShowOnboarding()
    {
        if (!IsVisible && _modalOverlayHost is null) return;
        var steps = BuildOnboardingSteps();
        int stepIndex = 0;

        var titleText = TextLine("", UiPrefs.DialogTitleSize, TextPrimary, FontWeights.SemiBold);
        var counterText = TextLine("", UiPrefs.CaptionSize, TextTertiary);
        counterText.Margin = new Thickness(12, 2, 0, 0);
        counterText.VerticalAlignment = VerticalAlignment.Center;

        var bodyText = TextLine("", 14.5, TextPrimary);
        bodyText.TextWrapping = TextWrapping.Wrap;
        bodyText.LineHeight = 24;

        var noteText = TextLine("", 13, TextSecondary);
        noteText.TextWrapping = TextWrapping.Wrap;
        noteText.LineHeight = 21;

        var dotsPanel = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };

        var nextButton = ActionButton("", () => { }, primary: true);
        nextButton.Padding = new Thickness(18, 8, 18, 8);
        nextButton.FontSize = 14;
        nextButton.MinWidth = 88;

        void RenderStep()
        {
            var step = steps[stepIndex];
            titleText.Text = step.Title;
            counterText.Text = $"{stepIndex + 1} / {steps.Length}";
            bodyText.Text = step.Body;
            noteText.Text = step.Note;
            nextButton.Content = stepIndex == steps.Length - 1
                ? Loc.T("开始使用", "Get started")
                : Loc.T("下一步", "Next");
            AutomationProperties.SetName(nextButton, nextButton.Content.ToString());

            dotsPanel.Children.Clear();
            for (int i = 0; i < steps.Length; i++)
            {
                int target = i;
                bool active = i == stepIndex;
                var dot = new Border
                {
                    Width = active ? 22 : 6,
                    Height = 6,
                    CornerRadius = new CornerRadius(3),
                    Margin = new Thickness(0, 0, 7, 0),
                    Background = UI.Brush(active ? _palette.AccentFill : (_palette.Dark ? "#52525B" : "#CFCFD6")),
                    Cursor = Cursors.Hand,
                    VerticalAlignment = VerticalAlignment.Center,
                };
                dot.MouseLeftButtonDown += (_, e) => { stepIndex = target; RenderStep(); e.Handled = true; };
                dotsPanel.Children.Add(dot);
            }
        }

        nextButton.Click += (_, _) =>
        {
            if (stepIndex < steps.Length - 1)
            {
                stepIndex++;
                RenderStep();
            }
            else
            {
                CloseModalOverlay();
            }
        };

        var skip = new Button
        {
            Content = Loc.T("跳过", "Skip"),
            Style = (Style)FindResource("SettingsButton"),
            Foreground = UI.Brush(TextSecondary),
            Padding = new Thickness(8, 4, 8, 4),
            FontSize = 13,
            VerticalAlignment = VerticalAlignment.Center,
        };
        AutomationProperties.SetName(skip, Loc.T("跳过引导", "Skip onboarding"));
        skip.Click += (_, _) => CloseModalOverlay();

        // Header: rounded orange-tinted sparkles square + title + 1/N + Skip
        var header = new Grid { Margin = new Thickness(0, 0, 0, 18) };
        header.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        header.ColumnDefinitions.Add(new ColumnDefinition());
        header.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

        var iconBox = new Border
        {
            Width = 36,
            Height = 36,
            CornerRadius = new CornerRadius(9),
            Background = UI.Brush(_palette.AccentSoft),
            BorderBrush = UI.Brush(_palette.Dark ? "#3CF97316" : "#40F97316"),
            BorderThickness = new Thickness(1),
            Margin = new Thickness(0, 0, 12, 0),
            Child = LucideIcons.Draw("sparkles", 18, _palette.Accent, 1.9),
        };
        header.Children.Add(iconBox);

        var titleGroup = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
        titleGroup.Children.Add(titleText);
        titleGroup.Children.Add(counterText);
        Grid.SetColumn(titleGroup, 1);
        header.Children.Add(titleGroup);

        Grid.SetColumn(skip, 2);
        header.Children.Add(skip);

        // Recessed note box (matching CC Switch screenshot #1)
        var noteBox = new Border
        {
            CornerRadius = new CornerRadius(10),
            Background = UI.Brush(_palette.NoteSurface),
            BorderBrush = UI.Brush(_palette.Border),
            BorderThickness = new Thickness(1),
            Padding = new Thickness(16, 13, 16, 13),
            Margin = new Thickness(0, 16, 0, 22),
            Child = noteText,
        };

        // Footer: pill progress dots + orange Next button
        var footer = new Grid();
        footer.ColumnDefinitions.Add(new ColumnDefinition());
        footer.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        footer.Children.Add(dotsPanel);
        Grid.SetColumn(nextButton, 1);
        footer.Children.Add(nextButton);

        var content = new StackPanel();
        content.Children.Add(header);
        content.Children.Add(bodyText);
        content.Children.Add(noteBox);
        content.Children.Add(footer);

        var card = new Border
        {
            Width = 490,
            MaxWidth = 520,
            CornerRadius = new CornerRadius(14),
            Background = UI.Brush(_palette.Card),
            BorderBrush = UI.Brush(_palette.CardBorder),
            BorderThickness = new Thickness(1),
            Padding = new Thickness(26, 22, 26, 22),
            Child = content,
            Effect = new DropShadowEffect
            {
                Color = Colors.Black,
                BlurRadius = 36,
                ShadowDepth = 10,
                Opacity = _palette.Dark ? 0.55 : 0.18,
            },
        };
        card.MouseLeftButtonDown += (_, e) => e.Handled = true;
        AutomationProperties.SetName(card, Loc.T("Windows Island 新手引导", "Windows Island onboarding"));

        RenderStep();
        ShowModalOverlay(card);
    }
}
