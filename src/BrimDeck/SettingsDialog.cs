using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Threading;
using BrimDeck.Core;

namespace BrimDeck;

// One dialog shell for every settings popup: same resources, palette, chrome, owner and fonts; Esc closes, Tab stays inside.
public sealed partial class SettingsWindow
{
    private Window NewSettingsDialog(string title, double width, bool resizable = false)
    {
        var dialog = new Window
        {
            Title = title, Owner = this, Width = width, SizeToContent = SizeToContent.Height,
            WindowStartupLocation = WindowStartupLocation.CenterOwner, ShowInTaskbar = false, FontFamily = SettingsFont(UiFontRole.Panel),
            Background = UI.Brush(Surface), Foreground = UI.Brush(TextPrimary), ResizeMode = resizable ? ResizeMode.CanResize : ResizeMode.NoResize
        };
        dialog.Resources.MergedDictionaries.Add(new ResourceDictionary { Source = new Uri("/BrimDeck;component/SettingsResources.xaml", UriKind.Relative) });
        _palette.Apply(dialog.Resources); Native.SettingsChrome.Apply(dialog);
        dialog.SourceInitialized += (_, _) => Native.SettingsChrome.SetTheme(dialog, _palette.Dark);
        TextOptions.SetTextFormattingMode(dialog, TextFormattingMode.Display);
        var returnFocus = Keyboard.FocusedElement;
        dialog.Closed += (_, _) =>
        {
            if (!IsVisible || _app.Exiting) return;
            Activate();
            if (returnFocus is not null) Dispatcher.BeginInvoke(DispatcherPriority.Input, () => { if (!IsKeyboardFocusWithin) returnFocus.Focus(); });
        };
        dialog.PreviewKeyDown += (_, e) =>
        {
            if (e.Key == Key.Escape) { e.Handled = true; dialog.Close(); return; }
            if (e.Key != Key.Tab) return;
            var items = Descendants(dialog).OfType<Control>().Where(control => control.Focusable && control.IsVisible && control.IsEnabled && control.IsTabStop).Cast<FrameworkElement>().ToList();
            if (items.Count == 0) return;
            bool shift = (Keyboard.Modifiers & ModifierKeys.Shift) != 0;
            var focused = Keyboard.FocusedElement as FrameworkElement;
            int index = focused is null ? -1 : items.IndexOf(focused);
            int next = index < 0 ? (shift ? items.Count - 1 : 0) : (index + (shift ? -1 : 1) + items.Count) % items.Count;
            items[next].Focus(); e.Handled = true;
        };
        return dialog;
    }
}
