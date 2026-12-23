using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using BrimDeck.Core;

namespace BrimDeck;

// M5 (D1): Right-side settings detail header card with 36px colored module badge, title/description,
// green "已开启" / grey "已关闭" status pill, Open/Enable action button, and orange disabled hint.
internal static class SettingsModuleHeader
{
    public static FrameworkElement? Build(
        int pageIndex,
        string title,
        bool isEnabled,
        SettingsPalette palette,
        Action onToggleEnable,
        Action? onOpenPanel)
    {
        var spec = SettingsModuleIcons.ForPage(pageIndex);
        if (spec is null) return null;

        var outer = new StackPanel { Margin = new Thickness(0, 0, 0, 12) };

        var card = new Border
        {
            Background = UI.Brush(palette.Surface),
            BorderBrush = UI.Brush(palette.CardBorder),
            BorderThickness = new Thickness(1),
            CornerRadius = new CornerRadius(12),
            Padding = new Thickness(14, 12, 14, 12),
        };
        var grid = new Grid();
        grid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        grid.ColumnDefinitions.Add(new ColumnDefinition());
        grid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

        var badge = SettingsModuleIcons.CreateBadge(spec, 36);
        badge.VerticalAlignment = VerticalAlignment.Center;
        grid.Children.Add(badge);

        var text = new StackPanel { VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(12, 0, 12, 0) };
        text.Children.Add(new TextBlock
        {
            Text = title,
            FontSize = 15,
            FontWeight = FontWeights.SemiBold,
            Foreground = UI.Brush(palette.Primary),
        });
        text.Children.Add(new TextBlock
        {
            Text = Loc.T(spec.DescZh, spec.DescEn),
            FontSize = 11.5,
            Foreground = UI.Brush(palette.Secondary),
            Margin = new Thickness(0, 2, 0, 0),
        });
        Grid.SetColumn(text, 1);
        grid.Children.Add(text);

        var actions = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
        var chip = new Border
        {
            CornerRadius = new CornerRadius(10),
            Padding = new Thickness(8, 2, 8, 2),
            Height = 20,
            VerticalAlignment = VerticalAlignment.Center,
            Background = new SolidColorBrush(isEnabled
                ? Color.FromArgb(36, 16, 185, 129)
                : Color.FromArgb(36, 148, 163, 184)),
            Child = new TextBlock
            {
                Text = isEnabled ? Loc.T("已开启", "Enabled") : Loc.T("已关闭", "Disabled"),
                FontSize = 11,
                FontWeight = FontWeights.SemiBold,
                Foreground = UI.Brush(isEnabled ? "#10B981" : palette.Secondary),
                VerticalAlignment = VerticalAlignment.Center,
            },
        };
        actions.Children.Add(chip);

        var btn = new Button
        {
            Content = isEnabled ? Loc.T("打开", "Open") : Loc.T("开启", "Enable"),
            Margin = new Thickness(8, 0, 0, 0),
            Padding = new Thickness(12, 4, 12, 4),
            VerticalAlignment = VerticalAlignment.Center,
            Background = UI.Brush(isEnabled ? palette.Inset : "#3B82F6"),
            Foreground = UI.Brush(isEnabled ? palette.Primary : "#FFFFFF"),
            BorderBrush = UI.Brush(palette.CardBorder),
            BorderThickness = new Thickness(isEnabled ? 1 : 0),
            Cursor = System.Windows.Input.Cursors.Hand,
        };
        btn.Click += (_, _) =>
        {
            if (isEnabled && onOpenPanel is not null) onOpenPanel();
            else onToggleEnable();
        };
        actions.Children.Add(btn);
        Grid.SetColumn(actions, 2);
        grid.Children.Add(actions);

        card.Child = grid;
        outer.Children.Add(card);

        if (!isEnabled)
        {
            outer.Children.Add(new TextBlock
            {
                Text = Loc.T(
                    $"「{title}」已关闭，不会在展开页签中显示或后台同步。",
                    $"\"{title}\" is turned off and will not appear in expanded tabs or sync in the background."),
                FontSize = 11,
                Foreground = UI.Brush("#F97316"),
                Margin = new Thickness(6, 5, 0, 0),
            });
        }
        return outer;
    }
}
