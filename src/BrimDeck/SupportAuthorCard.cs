using System.Diagnostics;
using System.IO;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using BrimDeck.Core;

namespace BrimDeck;

// M9 (D9): Original "Support the Author" static card for the About page.
// Zero copied Daozai artwork/copy/QR codes/supporter counts/sponsor ads.
// Links and QR images are user/owner-configurable; never fabricates online supporter numbers.
internal static class SupportAuthorCard
{
    public static FrameworkElement Build(DeckSettings settings, SettingsPalette palette, Action<string> notify)
    {
        var card = new Border
        {
            Background = UI.Brush(palette.Surface),
            BorderBrush = UI.Brush(palette.CardBorder),
            BorderThickness = new Thickness(1),
            CornerRadius = new CornerRadius(14),
            Padding = new Thickness(16),
            Margin = new Thickness(0, 4, 0, 8),
        };

        var stack = new StackPanel();

        // Gradient banner with original copy and original mascot holding coffee
        var bannerBrush = new LinearGradientBrush(
            (Color)ColorConverter.ConvertFromString(palette.Dark ? "#1E293B" : "#EFF6FF"),
            (Color)ColorConverter.ConvertFromString(palette.Dark ? "#2B2118" : "#FFF7ED"),
            new Point(0, 0), new Point(1, 1));

        var banner = new Border
        {
            Background = bannerBrush,
            CornerRadius = new CornerRadius(10),
            Padding = new Thickness(16, 12, 12, 12),
        };
        var bannerGrid = new Grid();
        bannerGrid.ColumnDefinitions.Add(new ColumnDefinition());
        bannerGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

        var copy = new StackPanel { VerticalAlignment = VerticalAlignment.Center };
        copy.Children.Add(new TextBlock
        {
            Text = Loc.T("支持 Windows Island", "Support Windows Island"),
            FontSize = 17,
            FontWeight = FontWeights.SemiBold,
            Foreground = UI.Brush(palette.Primary),
        });
        copy.Children.Add(new TextBlock
        {
            Text = Loc.T(
                "Windows Island 会继续认真打磨；你的每一份鼓励都帮助它走得更远。",
                "Windows Island is crafted with care. Every bit of support keeps it moving forward."),
            FontSize = 12,
            Foreground = UI.Brush(palette.Secondary),
            TextWrapping = TextWrapping.Wrap,
            Margin = new Thickness(0, 4, 12, 0),
        });
        bannerGrid.Children.Add(copy);

        var mascot = MascotRenderer.Build(MascotExpression.Coffee, 58);
        mascot.VerticalAlignment = VerticalAlignment.Center;
        Grid.SetColumn(mascot, 1);
        bannerGrid.Children.Add(mascot);
        banner.Child = bannerGrid;
        stack.Children.Add(banner);

        // Expandable QR / link placeholder panel (hidden until button clicked)
        var qrPanel = new Border
        {
            Visibility = Visibility.Collapsed,
            Margin = new Thickness(0, 10, 0, 0),
            Padding = new Thickness(12),
            CornerRadius = new CornerRadius(8),
            Background = UI.Brush(palette.Inset),
            BorderBrush = UI.Brush(palette.Divider),
            BorderThickness = new Thickness(1),
        };
        bool hasQr = !string.IsNullOrWhiteSpace(settings.SupportAuthorQrPath) && File.Exists(settings.SupportAuthorQrPath);
        if (hasQr)
        {
            var img = new Image
            {
                Source = new BitmapImage(new Uri(settings.SupportAuthorQrPath, UriKind.Absolute)),
                Width = 148,
                Height = 148,
                HorizontalAlignment = HorizontalAlignment.Center,
            };
            qrPanel.Child = img;
        }
        else
        {
            qrPanel.Child = new TextBlock
            {
                Text = Loc.T(
                    "尚未配置赞助链接或收款码（可在配置项 SupportAuthorUrl / SupportAuthorQrPath 中设置）。",
                    "No sponsor link or QR code configured yet (set SupportAuthorUrl or SupportAuthorQrPath in settings)."),
                FontSize = 11.5,
                Foreground = UI.Brush(palette.Secondary),
                TextWrapping = TextWrapping.Wrap,
                HorizontalAlignment = HorizontalAlignment.Center,
            };
        }

        // Full-width primary button
        var btn = new Button
        {
            Content = Loc.T("支持作者 · 请喝杯咖啡", "Support the Author · Buy a Coffee"),
            Margin = new Thickness(0, 12, 0, 0),
            Padding = new Thickness(14, 8, 14, 8),
            HorizontalAlignment = HorizontalAlignment.Stretch,
            Background = UI.Brush("#F97316"),
            Foreground = UI.Brush("#FFFFFF"),
            BorderThickness = new Thickness(0),
            FontWeight = FontWeights.SemiBold,
            Cursor = System.Windows.Input.Cursors.Hand,
        };
        btn.Click += (_, _) =>
        {
            if (!string.IsNullOrWhiteSpace(settings.SupportAuthorUrl) &&
                Uri.TryCreate(settings.SupportAuthorUrl, UriKind.Absolute, out var uri) &&
                (uri.Scheme == Uri.UriSchemeHttps || uri.Scheme == Uri.UriSchemeHttp))
            {
                try { Process.Start(new ProcessStartInfo(uri.ToString()) { UseShellExecute = true }); }
                catch (Exception ex) { notify(ex.Message); }
            }
            else
            {
                qrPanel.Visibility = qrPanel.Visibility == Visibility.Visible ? Visibility.Collapsed : Visibility.Visible;
            }
        };
        stack.Children.Add(btn);
        stack.Children.Add(qrPanel);

        // Voluntary disclaimer (no fake supporter counts or sponsor cards)
        stack.Children.Add(new TextBlock
        {
            Text = Loc.T(
                "完全自愿 · 感谢每一份支持 · 不影响任何功能使用",
                "Completely voluntary · Thank you for every bit of support · Never affects features"),
            FontSize = 11,
            Foreground = UI.Brush(palette.Tertiary),
            HorizontalAlignment = HorizontalAlignment.Center,
            Margin = new Thickness(0, 8, 0, 0),
        });

        card.Child = stack;
        return card;
    }
}
