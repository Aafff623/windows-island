using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Shapes;

namespace BrimDeck;

public enum MascotExpression
{
    Idle,
    Happy,
    Focused,
    Music,
    Sleepy,
    Alert,
    Done,
    Coffee,
}

// Original procedural vector mascot ("Islandy") for Windows Island: a rounded-square sprite with a dark visor,
// orange antenna dot, and 2x2 chest badge. Supports 8 expressions with zero bitmap asset bloat.
public static class MascotRenderer
{
    public static FrameworkElement Build(MascotExpression expression, double size = 48)
    {
        double w = expression == MascotExpression.Coffee ? size * 1.45 : size;
        var canvas = new Canvas { Width = w, Height = size, SnapsToDevicePixels = false };
        double s = size / 64.0;

        // Shadow
        var shadow = new Ellipse
        {
            Width = 36 * s,
            Height = 6 * s,
            Fill = new SolidColorBrush(Color.FromArgb(40, 30, 41, 59)),
        };
        Canvas.SetLeft(shadow, 14 * s);
        Canvas.SetTop(shadow, 56 * s);
        canvas.Children.Add(shadow);

        // Antenna
        canvas.Children.Add(new Line
        {
            X1 = 32 * s, Y1 = 7 * s, X2 = 32 * s, Y2 = 15 * s,
            Stroke = UI.Brush("#60A5FA"), StrokeThickness = Math.Max(1.2, 2.4 * s),
            StrokeStartLineCap = PenLineCap.Round, StrokeEndLineCap = PenLineCap.Round,
        });
        var dot = new Ellipse
        {
            Width = 6 * s, Height = 6 * s,
            Fill = expression == MascotExpression.Alert ? UI.Brush("#EF4444") : UI.Brush("#F97316"),
        };
        Canvas.SetLeft(dot, 29 * s);
        Canvas.SetTop(dot, 3 * s);
        canvas.Children.Add(dot);

        // Body
        var bodyBrush = new LinearGradientBrush(
            Color.FromRgb(0x3B, 0x82, 0xF6),
            Color.FromRgb(0x1E, 0x3A, 0x5F),
            new Point(0, 0), new Point(1, 1));
        var body = new Rectangle
        {
            Width = 48 * s, Height = 40 * s, RadiusX = 14 * s, RadiusY = 14 * s,
            Fill = bodyBrush,
        };
        Canvas.SetLeft(body, 8 * s);
        Canvas.SetTop(body, 14 * s);
        canvas.Children.Add(body);

        // Visor
        var visor = new Rectangle
        {
            Width = 36 * s, Height = 20 * s, RadiusX = 8 * s, RadiusY = 8 * s,
            Fill = UI.Brush("#141821"),
        };
        Canvas.SetLeft(visor, 14 * s);
        Canvas.SetTop(visor, 21 * s);
        canvas.Children.Add(visor);

        // Eyes by expression
        var white = UI.Brush("#F8FAFC");
        switch (expression)
        {
            case MascotExpression.Happy or MascotExpression.Coffee or MascotExpression.Done:
                canvas.Children.Add(Arc(20 * s, 32 * s, 28 * s, 32 * s, 24 * s, 26 * s, white, 2.2 * s));
                canvas.Children.Add(Arc(36 * s, 32 * s, 44 * s, 32 * s, 40 * s, 26 * s, white, 2.2 * s));
                AddBlush(canvas, s);
                break;
            case MascotExpression.Sleepy:
                canvas.Children.Add(new Line { X1 = 20 * s, Y1 = 31 * s, X2 = 28 * s, Y2 = 31 * s, Stroke = white, StrokeThickness = Math.Max(1.2, 2 * s), StrokeStartLineCap = PenLineCap.Round, StrokeEndLineCap = PenLineCap.Round });
                canvas.Children.Add(new Line { X1 = 36 * s, Y1 = 31 * s, X2 = 44 * s, Y2 = 31 * s, Stroke = white, StrokeThickness = Math.Max(1.2, 2 * s), StrokeStartLineCap = PenLineCap.Round, StrokeEndLineCap = PenLineCap.Round });
                break;
            case MascotExpression.Focused:
                AddPillEye(canvas, 21 * s, 28 * s, 7 * s, 6 * s, white);
                AddPillEye(canvas, 36 * s, 28 * s, 7 * s, 6 * s, white);
                break;
            case MascotExpression.Alert:
                AddPillEye(canvas, 21 * s, 24.5 * s, 7 * s, 13 * s, UI.Brush("#FDE68A"));
                AddPillEye(canvas, 36 * s, 24.5 * s, 7 * s, 13 * s, UI.Brush("#FDE68A"));
                break;
            case MascotExpression.Music:
                AddPillEye(canvas, 21 * s, 26 * s, 6.5 * s, 10 * s, UI.Brush("#93C5FD"));
                AddPillEye(canvas, 36 * s, 26 * s, 6.5 * s, 10 * s, UI.Brush("#93C5FD"));
                var note = new TextBlock { Text = "♪", FontSize = 11 * s, FontWeight = FontWeights.Bold, Foreground = UI.Brush("#F97316") };
                Canvas.SetLeft(note, 52 * s); Canvas.SetTop(note, 6 * s);
                canvas.Children.Add(note);
                break;
            default: // Idle
                AddPillEye(canvas, 21 * s, 25.5 * s, 6.5 * s, 11 * s, white);
                AddPillEye(canvas, 36.5 * s, 25.5 * s, 6.5 * s, 11 * s, white);
                break;
        }

        // 2x2 chest badge
        for (int r = 0; r < 2; r++)
        for (int c = 0; c < 2; c++)
        {
            var pane = new Rectangle
            {
                Width = 3.8 * s, Height = 3.8 * s, RadiusX = 0.8 * s, RadiusY = 0.8 * s,
                Fill = new SolidColorBrush(Color.FromArgb((byte)(r == c ? 220 : 165), 248, 250, 252)),
            };
            Canvas.SetLeft(pane, (27.5 + c * 5.2) * s);
            Canvas.SetTop(pane, (44.2 + r * 5.2) * s);
            canvas.Children.Add(pane);
        }

        // Coffee mug accessory
        if (expression == MascotExpression.Coffee)
        {
            var mug = new Rectangle
            {
                Width = 17 * s, Height = 17 * s, RadiusX = 3.5 * s, RadiusY = 3.5 * s,
                Fill = UI.Brush("#F8FAFC"), Stroke = UI.Brush("#CBD5E1"), StrokeThickness = Math.Max(1, 1.5 * s),
            };
            Canvas.SetLeft(mug, 60 * s); Canvas.SetTop(mug, 34 * s);
            canvas.Children.Add(mug);
            var band = new Rectangle { Width = 10 * s, Height = 3.5 * s, RadiusX = 1.5 * s, RadiusY = 1.5 * s, Fill = UI.Brush("#F97316") };
            Canvas.SetLeft(band, 63.5 * s); Canvas.SetTop(band, 40 * s);
            canvas.Children.Add(band);
            var handle = new Path
            {
                Data = Geometry.Parse($"M {77 * s:F1} {38 * s:F1} C {83 * s:F1} {38 * s:F1} {83 * s:F1} {47 * s:F1} {77 * s:F1} {47 * s:F1}"),
                Stroke = UI.Brush("#CBD5E1"), StrokeThickness = Math.Max(1, 1.8 * s),
            };
            canvas.Children.Add(handle);
        }

        return canvas;
    }

    private static void AddPillEye(Canvas canvas, double x, double y, double w, double h, Brush brush)
    {
        var eye = new Rectangle { Width = w, Height = h, RadiusX = w / 2, RadiusY = w / 2, Fill = brush };
        Canvas.SetLeft(eye, x); Canvas.SetTop(eye, y);
        canvas.Children.Add(eye);
    }

    private static void AddBlush(Canvas canvas, double s)
    {
        var brush = new SolidColorBrush(Color.FromArgb(180, 251, 146, 60));
        var l = new Ellipse { Width = 4.2 * s, Height = 4.2 * s, Fill = brush };
        var r = new Ellipse { Width = 4.2 * s, Height = 4.2 * s, Fill = brush };
        Canvas.SetLeft(l, 17 * s); Canvas.SetTop(l, 33.5 * s);
        Canvas.SetLeft(r, 42.8 * s); Canvas.SetTop(r, 33.5 * s);
        canvas.Children.Add(l); canvas.Children.Add(r);
    }

    private static Path Arc(double x1, double y1, double x2, double y2, double cx, double cy, Brush brush, double stroke) =>
        new()
        {
            Data = Geometry.Parse($"M {x1:F1},{y1:F1} Q {cx:F1},{cy:F1} {x2:F1},{y2:F1}"),
            Stroke = brush, StrokeThickness = Math.Max(1.2, stroke),
            StrokeStartLineCap = PenLineCap.Round, StrokeEndLineCap = PenLineCap.Round,
        };
}
