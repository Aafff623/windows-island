using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Shapes;
using System.Windows.Threading;
using BrimDeck.Core;
using BrimDeck.Native;

namespace BrimDeck;

// MainWindow runtime seam for M2 (hover pre-swell / 3-tier speed / leave grace / drag kick),
// M3 (lightweight island skins + RowFrames-paced StarRain using TranslateTransform),
// M7 (MonitorDraw stacked label sync), H2 (event-driven collapsed Pomodoro badge),
// H3/H4 (resident lunar date & display timezone), H6 (single-brush MessageLight overlay),
// H7 (active-only OLED pixel shift), and M8b (PaneModule access).
// All transforms & overlays live inside HoverZone/IslandContent — never on the full-monitor Stage.
public partial class MainWindow
{
    private DampedSpring _swellX = new(1f, IslandMotionSpec.SwellStiffness, IslandMotionSpec.SwellZeta);
    private DampedSpring _swellY = new(1f, IslandMotionSpec.SwellStiffness, IslandMotionSpec.SwellZeta);
    private bool _swellRunning;
    private ScaleTransform? _swellTransform;
    private TranslateTransform? _oledTransform;
    private DispatcherTimer? _oledTimer;
    private DateTimeOffset _oledStart = DateTimeOffset.UtcNow;
    private Border? _messageLightBorder;
    private SolidColorBrush? _messageLightBrush;
    private bool _messageLightRunning;
    private TimeSpan _lastMotionRenderTime;
    private long _lastMotionTimestamp;
    private bool _daozaiHooksInstalled;

    // M3: StarRain particle layer inside IslandContent, driven by RowFrames + TranslateTransform (zero Arrange pass).
    private Canvas? _starRainCanvas;
    private readonly List<(TranslateTransform Shift, Ellipse Dot, double XFrac, double Phase, double Speed)> _starParticles = [];
    private double _starTime;
    private double _starLastNow;
    private bool _starRainRunning;

    // H2: Collapsed Pomodoro tomato water-level / break teacup indicator (event-driven; zero idle timer).
    private Border? _focusBadge;
    private Rectangle? _focusWaterFill;
    private TextBlock? _focusBadgeLabel;
    private TextBlock? _focusBadgeIcon;
    private SolidColorBrush? _focusWaterBrush;
    private bool _focusLastBreak;
    private int _focusLastTotalSeconds = -1;

    private readonly object _starFrameOwner = new();
    private readonly object _messageLightFrameOwner = new();

    internal BrimDeck.Core.Plugins.PanePluginModule? PaneModule => _app.Daozai?.PaneModule;

    internal void InitDaozaiRuntimeHooks()
    {
        if (_daozaiHooksInstalled) return;
        _daozaiHooksInstalled = true;

        // Attach swell scale and OLED translate to HoverZone (island bounds), never full-monitor Stage.
        var existing = HoverZone.RenderTransform;
        var group = existing as TransformGroup ?? new TransformGroup();
        if (existing is not TransformGroup && existing is not null && existing != Transform.Identity)
            group.Children.Add(existing);

        _swellTransform = new ScaleTransform(1.0, 1.0);
        _oledTransform = new TranslateTransform(0, 0);
        group.Children.Add(_swellTransform);
        group.Children.Add(_oledTransform);
        HoverZone.RenderTransformOrigin = new Point(0.5, 0.0);
        HoverZone.RenderTransform = group;

        // M3: StarRain particle canvas clipped inside IslandContent underneath content controls.
        _starRainCanvas = new Canvas
        {
            IsHitTestVisible = false,
            ClipToBounds = true,
            Visibility = Visibility.Collapsed,
        };
        Panel.SetZIndex(_starRainCanvas, -1);
        IslandContent.Children.Insert(0, _starRainCanvas);

        // H6: Message light glow overlay clipped to the island outline with one reusable brush.
        _messageLightBrush = new SolidColorBrush(Color.FromArgb(0, 59, 130, 246));
        _messageLightBorder = new Border
        {
            IsHitTestVisible = false,
            Visibility = Visibility.Collapsed,
            CornerRadius = new CornerRadius(14),
            BorderThickness = new Thickness(2),
            BorderBrush = _messageLightBrush,
            Opacity = 0,
        };
        Panel.SetZIndex(_messageLightBorder, 999);
        IslandContent.Children.Add(_messageLightBorder);

        // H2: Collapsed Pomodoro badge driven solely by DaozaiServices.PomodoroChanged (no permanent 1s timer).
        _focusBadge = BuildFocusBadge();
        Panel.SetZIndex(_focusBadge, 998);
        IslandContent.Children.Add(_focusBadge);

        IsVisibleChanged += OnDaozaiVisibilityChanged;
        DisplayPower.Changed += OnDaozaiDisplayPowerChanged;
        if (_app.Daozai is { } daozai)
        {
            daozai.PomodoroChanged += OnDaozaiPomodoroChanged;
            daozai.MessageLightTriggered += TriggerMessageLight;
        }

        UpdateCollapsedFocusBadge();
        ApplyIslandSkinOverlay();
    }

    private void OnDaozaiVisibilityChanged(object sender, DependencyPropertyChangedEventArgs e)
    {
        SyncStarRainState();
        SyncOledTimerState();
        if (!IsVisible) StopMessageLight();
    }

    private void OnDaozaiDisplayPowerChanged()
    {
        SyncStarRainState();
        SyncOledTimerState();
        if (DisplayPower.Unseen) StopMessageLight();
    }

    private void OnDaozaiPomodoroChanged()
    {
        if (!Dispatcher.CheckAccess()) { Dispatcher.BeginInvoke(UpdateCollapsedFocusBadge); return; }
        UpdateCollapsedFocusBadge();
    }

    private Border BuildFocusBadge()
    {
        _focusBadgeIcon = new TextBlock
        {
            Text = "🍅",
            FontSize = 10,
            VerticalAlignment = VerticalAlignment.Center,
            Margin = new Thickness(0, 0, 3, 0),
        };
        _focusWaterBrush = new SolidColorBrush((Color)ColorConverter.ConvertFromString("#EF4444"));
        _focusWaterFill = new Rectangle
        {
            Width = 14,
            Height = 0,
            RadiusX = 2,
            RadiusY = 2,
            Fill = _focusWaterBrush,
            VerticalAlignment = VerticalAlignment.Bottom,
        };
        var tank = new Border
        {
            Width = 14,
            Height = 14,
            CornerRadius = new CornerRadius(3),
            BorderBrush = new SolidColorBrush(Color.FromArgb(140, 255, 255, 255)),
            BorderThickness = new Thickness(1),
            Background = new SolidColorBrush(Color.FromArgb(60, 15, 23, 42)),
            ClipToBounds = true,
            VerticalAlignment = VerticalAlignment.Center,
            Margin = new Thickness(0, 0, 4, 0),
            Child = _focusWaterFill,
        };
        _focusBadgeLabel = new TextBlock
        {
            Text = "25:00",
            FontSize = 10,
            FontWeight = FontWeights.SemiBold,
            Foreground = UI.Brush("#F8FAFC"),
            VerticalAlignment = VerticalAlignment.Center,
        };
        var row = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
        row.Children.Add(_focusBadgeIcon);
        row.Children.Add(tank);
        row.Children.Add(_focusBadgeLabel);
        return new Border
        {
            IsHitTestVisible = false,
            Visibility = Visibility.Collapsed,
            HorizontalAlignment = HorizontalAlignment.Right,
            VerticalAlignment = VerticalAlignment.Center,
            Margin = new Thickness(0, 0, 8, 0),
            Padding = new Thickness(5, 2, 5, 2),
            CornerRadius = new CornerRadius(8),
            Background = new SolidColorBrush(Color.FromArgb(185, 17, 24, 39)),
            Child = row,
        };
    }

    internal void UpdateCollapsedFocusBadge()
    {
        if (_focusBadge is null || _focusWaterFill is null || _focusBadgeLabel is null || _focusBadgeIcon is null || _focusWaterBrush is null) return;
        var pomo = _app.Daozai?.Pomodoro;
        if (pomo is null || pomo.Phase == FocusPhase.Idle || _expanded)
        {
            _focusBadge.Visibility = Visibility.Collapsed;
            return;
        }
        bool isBreak = pomo.Phase == FocusPhase.Break;
        if (isBreak != _focusLastBreak)
        {
            _focusLastBreak = isBreak;
            _focusBadgeIcon.Text = isBreak ? "☕" : "🍅";
            _focusWaterBrush.Color = (Color)ColorConverter.ConvertFromString(isBreak ? "#14B8A6" : "#EF4444");
        }
        _focusWaterFill.Height = Math.Clamp(12.0 * pomo.WaterLevel, 0, 12.0);
        int totalSec = (int)pomo.Remaining.TotalSeconds;
        if (totalSec != _focusLastTotalSeconds)
        {
            _focusLastTotalSeconds = totalSec;
            _focusBadgeLabel.Text = $"{pomo.Remaining.Minutes + (int)pomo.Remaining.TotalHours * 60:00}:{pomo.Remaining.Seconds:00}";
        }
        _focusBadge.Visibility = Visibility.Visible;
    }

    internal void ApplyIslandSkinOverlay()
    {
        var skin = IslandSkins.Resolve(Settings.IslandSkin);
        if (_messageLightBrush is not null && skin.Id == IslandSkins.CreamId)
            _messageLightBrush.Color = (Color)ColorConverter.ConvertFromString(skin.AccentHex);

        SyncStarRainState();
        SyncOledTimerState();
    }

    internal void RefreshCompactMonitorStyle()
    {
        if (!_expanded && IsVisible) RenderCompact();
    }

    internal void SyncOledTimerState()
    {
        bool shouldRun = Settings.OledPixelShift && IsVisible && !DisplayPower.Unseen;
        if (!shouldRun)
        {
            _oledTimer?.Stop();
            if (_oledTransform is not null) { _oledTransform.X = 0; _oledTransform.Y = 0; }
            return;
        }
        if (_oledTimer is null)
        {
            _oledTimer = new DispatcherTimer(DispatcherPriority.Background, Dispatcher) { Interval = TimeSpan.FromSeconds(45) };
            _oledTimer.Tick += (_, _) => UpdateOledPixelShift();
        }
        if (!_oledTimer.IsEnabled)
        {
            _oledStart = DateTimeOffset.UtcNow;
            _oledTimer.Start();
        }
    }

    private void SyncStarRainState()
    {
        if (_starRainCanvas is null) return;
        var skin = IslandSkins.Resolve(Settings.IslandSkin);
        bool shouldRun = skin.Id == IslandSkins.StarRainId && IsVisible && !DisplayPower.Unseen && !_expanded && Animates
            && IslandSkins.ShouldAnimate(skin, IsVisible, idle: false);
        if (!shouldRun)
        {
            if (_starRainRunning) { _starRainRunning = false; RowFrames.Stop(_starFrameOwner); }
            _starRainCanvas.Visibility = Visibility.Collapsed;
            return;
        }

        if (_starParticles.Count == 0)
        {
            double width = Math.Max(180, Island.ActualWidth > 0 ? Island.ActualWidth : 300);
            int count = IslandSkins.StarRainParticleCount(width);
            var rng = new Random(20261223);
            for (int i = 0; i < count; i++)
            {
                var shift = new TranslateTransform();
                var fill = new SolidColorBrush(Color.FromArgb((byte)(100 + rng.Next(120)), 147, 197, 253));
                fill.Freeze();
                var dot = new Ellipse
                {
                    Width = 2.0 + (i % 2),
                    Height = 2.0 + (i % 2),
                    Fill = fill,
                    RenderTransform = shift,
                };
                _starRainCanvas.Children.Add(dot);
                _starParticles.Add((shift, dot, rng.NextDouble(), rng.NextDouble(), 0.22 + rng.NextDouble() * 0.28));
            }
        }

        _starRainCanvas.Visibility = Visibility.Visible;
        if (!_starRainRunning)
        {
            _starRainRunning = true;
            _starLastNow = Eased.Now;
            RowFrames.Start(_starFrameOwner, StepStarRain, static p => p.AgentFrames);
        }
    }

    private bool StepStarRain(double now)
    {
        if (_starRainCanvas is not { } canvas || !IsVisible || DisplayPower.Unseen || _expanded || !Animates || Settings.IslandSkin != IslandSkins.StarRainId)
        {
            _starRainRunning = false;
            if (_starRainCanvas is not null) _starRainCanvas.Visibility = Visibility.Collapsed;
            return false;
        }
        double dt = Math.Clamp((now - _starLastNow) / 1000.0, 0.001, 0.1);
        _starLastNow = now;
        _starTime += dt;

        double w = Math.Max(120, canvas.ActualWidth > 0 ? canvas.ActualWidth : Island.ActualWidth);
        double h = Math.Max(24, canvas.ActualHeight > 0 ? canvas.ActualHeight : Island.ActualHeight);
        foreach (var (shift, dot, xFrac, phase, speed) in _starParticles)
        {
            double yFrac = (phase + _starTime * speed) % 1.0;
            shift.X = xFrac * w;
            shift.Y = yFrac * h;
            dot.Opacity = 0.25 + 0.65 * Math.Sin(yFrac * Math.PI);
        }
        return true;
    }

    internal int EffectiveOpenDelayMs() =>
        IslandMotionSpec.DelayMsFor(Settings.ExpandSpeed, Settings.OpenDelay);

    private void StartHoverPreSwell(bool active)
    {
        if (!Animates || Settings.AnimationDuration <= 0 || !IsVisible || _expanded)
        {
            ResetHoverPreSwell();
            return;
        }
        _swellX.Target = active ? IslandMotionSpec.SwellWidthFactor : 1f;
        _swellY.Target = active ? IslandMotionSpec.SwellHeightFactor : 1f;
        if (!_swellRunning)
        {
            _swellRunning = true;
            _lastMotionRenderTime = TimeSpan.Zero;
            _lastMotionTimestamp = System.Diagnostics.Stopwatch.GetTimestamp();
            CompositionTarget.Rendering += OnMotionFrame;
        }
    }

    internal void ResetHoverPreSwell()
    {
        if (_swellRunning) { _swellRunning = false; CompositionTarget.Rendering -= OnMotionFrame; }
        _lastMotionRenderTime = TimeSpan.Zero;
        _swellX.Snap(1f);
        _swellY.Snap(1f);
        if (_swellTransform is not null) { _swellTransform.ScaleX = 1.0; _swellTransform.ScaleY = 1.0; }
    }

    internal void TriggerDragInKick()
    {
        _hover.Stop();
        ResetHoverPreSwell();
        if (!_expanded) SetExpanded(true);
    }

    private void OnMotionFrame(object? sender, EventArgs e)
    {
        if (!IsVisible || _expanded || !Animates) { ResetHoverPreSwell(); return; }
        float dt;
        if (e is RenderingEventArgs args)
        {
            if (_lastMotionRenderTime != TimeSpan.Zero && args.RenderingTime == _lastMotionRenderTime) return;
            dt = _lastMotionRenderTime == TimeSpan.Zero
                ? 1f / 120f
                : (float)(args.RenderingTime - _lastMotionRenderTime).TotalSeconds;
            _lastMotionRenderTime = args.RenderingTime;
        }
        else
        {
            long now = System.Diagnostics.Stopwatch.GetTimestamp();
            dt = (float)System.Diagnostics.Stopwatch.GetElapsedTime(_lastMotionTimestamp, now).TotalSeconds;
            _lastMotionTimestamp = now;
        }
        dt = Math.Clamp(dt, 0.001f, 0.05f);

        _swellX.Step(dt);
        _swellY.Step(dt);
        if (_swellTransform is not null)
        {
            _swellTransform.ScaleX = _swellX.Position;
            _swellTransform.ScaleY = _swellY.Position;
        }

        if (_swellX.IsSettled() && _swellY.IsSettled())
        {
            _swellRunning = false;
            CompositionTarget.Rendering -= OnMotionFrame;
        }
    }

    internal void TriggerMessageLight(string eventKey, string? sourceHint)
    {
        if (!Settings.MessageLight || _app.Daozai is null || !IsVisible || DisplayPower.Unseen) return;
        if (_messageLightBorder is null || _messageLightBrush is null) return;
        if (!_app.Daozai.MessageLight.Observe(eventKey, sourceHint, DateTimeOffset.Now, true)) return;
        var (r, g, b) = _app.Daozai.MessageLight.Color;
        _messageLightBrush.Color = Color.FromArgb(230, r, g, b);
        _messageLightBorder.Visibility = Visibility.Visible;
        if (!_messageLightRunning)
        {
            _messageLightRunning = true;
            RowFrames.Start(_messageLightFrameOwner, StepMessageLight, static p => p.GlideFrames);
        }
    }

    private void StopMessageLight()
    {
        if (_messageLightRunning) { _messageLightRunning = false; RowFrames.Stop(_messageLightFrameOwner); }
        if (_messageLightBorder is not null)
        {
            _messageLightBorder.Opacity = 0;
            _messageLightBorder.Visibility = Visibility.Collapsed;
        }
    }

    private bool StepMessageLight(double _)
    {
        if (_messageLightBorder is not { } border || _app.Daozai is null || !IsVisible || DisplayPower.Unseen)
        {
            StopMessageLight();
            return false;
        }
        float op = _app.Daozai.MessageLight.CurrentOpacity(DateTimeOffset.Now, _expanded);
        if (op <= 0.005f)
        {
            StopMessageLight();
            return false;
        }
        border.Opacity = op;
        return true;
    }

    private void UpdateOledPixelShift()
    {
        if (_oledTransform is null) return;
        var (edge, overTaskbar) = Settings.Dock(EffectiveStyle);
        bool sideDocked = edge is ScreenEdge.Left or ScreenEdge.Right;
        bool taskbarDocked = !overTaskbar && edge == ScreenEdge.Bottom;
        var (dx, dy) = OledPixelShift.Shift(
            Settings.OledPixelShift,
            sideDocked: sideDocked,
            taskbarDocked: taskbarDocked,
            expanded: _expanded,
            dragging: _dragging,
            editing: Resizing,
            elapsed: DateTimeOffset.UtcNow - _oledStart);
        _oledTransform.X = dx;
        _oledTransform.Y = dy;
    }

    internal string FormatResidentDateText(DateTimeOffset utcNow)
    {
        var shown = ClockTimeZone.NowIn(utcNow, Settings.ClockTimeZoneId);
        return LunarCalendar.FormatResident(DateOnly.FromDateTime(shown.DateTime), Settings.ResidentDate, Loc.IsEnglish);
    }

    internal string FormatDisplayClockText(DateTimeOffset utcNow, bool showSeconds = false) =>
        ClockTimeZone.FormatDisplay(utcNow, Settings.ClockTimeZoneId, showSeconds).TimeText;

    internal void DisposeDaozaiRuntimeHooks()
    {
        if (!_daozaiHooksInstalled) return;
        _daozaiHooksInstalled = false;
        ResetHoverPreSwell();
        StopMessageLight();
        if (_starRainRunning) { _starRainRunning = false; RowFrames.Stop(_starFrameOwner); }
        _oledTimer?.Stop();
        IsVisibleChanged -= OnDaozaiVisibilityChanged;
        DisplayPower.Changed -= OnDaozaiDisplayPowerChanged;
        if (_app.Daozai is { } daozai)
        {
            daozai.PomodoroChanged -= OnDaozaiPomodoroChanged;
            daozai.MessageLightTriggered -= TriggerMessageLight;
        }
    }
}
