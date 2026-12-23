using System.Windows;
using System.Windows.Controls;
using BrimDeck.Core;
using BrimDeck.Native;

namespace BrimDeck;

// Compact settings section exposing B1/B2/B3 Daozai-inspired preferences without cluttering existing pages.
public sealed partial class SettingsWindow
{
    private void AddDaozaiOptionsSection()
    {
        SectionTitle(Loc.T("扩展偏好与护眼", "Extras & ergonomics"));

        // M2: 3-tier expand speed
        ExpandSpeedPreset[] speeds = [ExpandSpeedPreset.Fast, ExpandSpeedPreset.Standard, ExpandSpeedPreset.Gentle];
        var speedBox = new ComboBox
        {
            Width = 156,
            Style = (Style)FindResource("SettingsCombo"),
            ItemsSource = new[] { Loc.T("快速 (0ms)", "Fast (0ms)"), Loc.T("标准 (默认)", "Standard (default)"), Loc.T("舒缓 (≥1.8s)", "Gentle (≥1.8s)") },
            SelectedIndex = Math.Max(0, Array.IndexOf(speeds, S.ExpandSpeed)),
        };
        speedBox.SelectionChanged += (_, _) =>
        {
            if (speedBox.SelectedIndex < 0) return;
            Change(s => s.ExpandSpeed = speeds[speedBox.SelectedIndex]);
        };

        // H3: Resident date mode
        ResidentDateMode[] dateModes = [ResidentDateMode.Solar, ResidentDateMode.Lunar, ResidentDateMode.Both];
        var dateBox = new ComboBox
        {
            Width = 156,
            Style = (Style)FindResource("SettingsCombo"),
            ItemsSource = new[] { Loc.T("仅公历", "Solar only"), Loc.T("仅农历", "Lunar only"), Loc.T("公历 + 农历", "Solar + Lunar") },
            SelectedIndex = Math.Max(0, Array.IndexOf(dateModes, S.ResidentDate)),
        };
        dateBox.SelectionChanged += (_, _) =>
        {
            if (dateBox.SelectedIndex < 0) return;
            Change(s => s.ResidentDate = dateModes[dateBox.SelectedIndex]);
        };

        // H9: Screenshot/recording exclusion
        var captureStatus = Note("");
        var captureSwitch = SwitchRow(
            Loc.T("截图与录屏隐藏", "Hide from capture"),
            captureStatus,
            S.ExcludeFromCapture,
            value =>
            {
                bool applied = true;
                string? err = null;
                foreach (var deck in _app.Decks)
                {
                    var (ok, reason) = CaptureExclude.Apply(deck, value);
                    if (!ok) { applied = false; err = reason; }
                }
                if (value && !applied)
                {
                    captureStatus.Text = Loc.T($"当前系统或窗口不支持，已自动回退关闭（{err}）", $"Not supported here; reverted to off ({err})");
                    Change(s => s.ExcludeFromCapture = false);
                    return;
                }
                captureStatus.Text = value ? Loc.T("桌面可见，支持的截图/录屏工具会自动略过。", "Visible on desktop; excluded from supported capture tools.") : "";
                Change(s => s.ExcludeFromCapture = value);
            });

        // H5: Lyric offset stepper
        var offsetText = TextLine($"{S.MusicLyricOffsetSeconds:+0.00;-0.00;0.00} s", UiPrefs.CaptionSize, TextPrimary);
        offsetText.VerticalAlignment = VerticalAlignment.Center;
        offsetText.Margin = new Thickness(8, 0, 8, 0);
        void StepOffset(double delta)
        {
            double next = Math.Clamp(Math.Round((S.MusicLyricOffsetSeconds + delta) * 10) / 10.0, -5.0, 5.0);
            Change(s => s.MusicLyricOffsetSeconds = next);
            offsetText.Text = $"{next:+0.00;-0.00;0.00} s";
        }
        var offsetMinus = ActionButton("−", () => StepOffset(-0.1));
        var offsetPlus = ActionButton("+", () => StepOffset(+0.1));
        offsetMinus.Style = offsetPlus.Style = (Style)FindResource("SettingsOutlineButton");
        offsetMinus.Padding = offsetPlus.Padding = new Thickness(9, 2, 9, 2);
        var offsetRow = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
        offsetRow.Children.Add(offsetMinus);
        offsetRow.Children.Add(offsetText);
        offsetRow.Children.Add(offsetPlus);

        // M3: Island skin selector (Glass lens explicitly excluded)
        string[] skinIds = ["default", "cream", "floating-cloud", "star-rain"];
        var skinBox = new ComboBox
        {
            Width = 156,
            Style = (Style)FindResource("SettingsCombo"),
            ItemsSource = new[] { Loc.T("默认深色", "Default dark"), Loc.T("奶油暖白", "Cream"), Loc.T("悬浮云", "Floating cloud"), Loc.T("星雨", "Star rain") },
            SelectedIndex = Math.Max(0, Array.IndexOf(skinIds, S.IslandSkin)),
        };
        skinBox.SelectionChanged += (_, _) =>
        {
            if (skinBox.SelectedIndex < 0) return;
            Change(s => s.IslandSkin = skinIds[skinBox.SelectedIndex]);
            foreach (var deck in _app.Decks) deck.ApplyIslandSkinOverlay();
        };

        // H4: Display-only timezone input
        var tzBox = new TextBox
        {
            Text = S.ClockTimeZoneId,
            Width = 172,
            Padding = new Thickness(6, 3, 6, 3),
            ToolTip = Loc.T("留空表示本机时区；例如 China Standard Time / Tokyo Standard Time / UTC", "Empty for local time; e.g. UTC or Tokyo Standard Time"),
        };
        tzBox.LostFocus += (_, _) => Change(s => s.ClockTimeZoneId = tzBox.Text.Trim());

        var launchBar = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
        var hubBtn = ActionButton(Loc.T("打开扩展工作台", "Open Extensions Hub"), () => _app.OpenIslandHub());
        var shelfBtn = ActionButton(Loc.T("置物架智能与批处理", "Shelf Batch & Smart"), () => _app.OpenShelfBatchTools());
        hubBtn.Style = shelfBtn.Style = (Style)FindResource("SettingsOutlineButton");
        hubBtn.Margin = new Thickness(0, 0, 8, 0);
        launchBar.Children.Add(hubBtn);
        launchBar.Children.Add(shelfBtn);

        Group(
            Row(Loc.T("工作台与工具", "Hub & tools"), launchBar),
            Row(Loc.T("展开速度", "Expand speed"), speedBox),
            SwitchRow(Loc.T("收起态显示性能读数", "Show readings when collapsed"), Note(""), S.ShowCollapsedMonitorReadings, v => Change(s => s.ShowCollapsedMonitorReadings = v)),
            SwitchRow(Loc.T("性能两行标签样式（默认）", "Two-line explicit label style (default)"), Note(Loc.T("默认显示 CPU / GPU / RAM / ↓ / ↑ 明确标签与数值；关闭后切换为经典表盘。", "Shows explicit CPU / GPU / RAM / ↓ / ↑ labels; off uses classic dials.")), S.UseStackedMonitorLabels, v =>
            {
                Change(s => s.UseStackedMonitorLabels = v);
                foreach (var deck in _app.Decks) deck.RefreshCompactMonitorStyle();
            }),
            Row(Loc.T("常驻日期显示", "Resident date"), dateBox),
            Row(Loc.T("显示时区 (仅显示层)", "Display timezone (display only)"), tzBox),
            Row(Loc.T("歌词时间偏移（正数提前）", "Lyric offset (positive advances)"), offsetRow),
            SwitchRow(Loc.T("消息亮光", "Message arrival light"), Note(""), S.MessageLight, v => Change(s => s.MessageLight = v)),
            SwitchRow(Loc.T("OLED 像素偏移", "OLED pixel shift"), Note(Loc.T("收起静止每 45 秒轻微位移，任务栏停靠不生效（减轻而非阻止烧屏）。", "Shifts gently every 45s when idle; disabled while taskbar-docked.")), S.OledPixelShift, v =>
            {
                Change(s => s.OledPixelShift = v);
                foreach (var deck in _app.Decks) deck.SyncOledTimerState();
            }),
            captureSwitch,
            Row(Loc.T("岛体皮肤", "Island skin"), skinBox),
            SwitchRow(Loc.T("仅提醒验证码邮件", "Notify verification codes only"), Note(""), S.MailCodeOnlyNotifications, v => Change(s => s.MailCodeOnlyNotifications = v)),
            SwitchRow(Loc.T("自动避让时弹出验证码横幅", "Popup code banner when avoided"), Note(""), S.MailCodePopupBanner, v => Change(s => s.MailCodePopupBanner = v)),
            SwitchRow(Loc.T("邮件整理同步到服务器", "Sync mail actions to server"), Note(Loc.T("默认仅本机整理，不改动邮箱服务器。", "Local-only by default; leaves mail server untouched.")), S.MailSyncOperations, v => Change(s => s.MailSyncOperations = v)),
            SwitchRow(Loc.T("自动安装更新（默认关）", "Auto-install updates (default off)"), Note(Loc.T("关闭时保留备份/校验/回滚能力，由你手动触发安装。", "Backup, hash check, and rollback remain active.")), S.UpdateAutoInstall, v => Change(s => s.UpdateAutoInstall = v)));
    }
}
