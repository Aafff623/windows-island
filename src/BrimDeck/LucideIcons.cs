using System.Globalization;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Data;
using System.Windows.Media;
using System.Windows.Shapes;

namespace BrimDeck;

// Exact 24x24 Lucide icon geometry (lucide-react v1.23.0, ISC License), matching the icons used by
// CC Switch (MIT License) across its shell, settings, onboarding and release-notes views.
internal static class LucideIcons
{
    private readonly record struct IconNode(string Kind, string Data, double X = 0, double Y = 0, double W = 0, double H = 0, double R = 0, bool Filled = false);

    private static IconNode P(string d) => new("path", d);
    private static IconNode Rect(double x, double y, double w, double h, double rx = 0) => new("rect", "", x, y, w, h, rx);
    private static IconNode Circle(double cx, double cy, double r, bool filled = false) => new("circle", "", cx, cy, 0, 0, r, filled);
    private static IconNode Ellipse(double cx, double cy, double rx, double ry) => new("ellipse", "", cx, cy, rx, ry);
    private static IconNode Line(double x1, double y1, double x2, double y2) => new("line", "", x1, y1, x2, y2);
    private static IconNode Polyline(string points) => new("polyline", points);

    private static readonly Dictionary<string, IconNode[]> Catalog = new(StringComparer.Ordinal)
    {
        ["sliders-horizontal"] = [P("M10 5H3"), P("M12 19H3"), P("M14 3v4"), P("M16 17v4"), P("M21 12h-9"), P("M21 19h-5"), P("M21 5h-7"), P("M8 10v4"), P("M8 12H3")],
        ["panel-top"] = [Rect(3, 3, 18, 18, 2), P("M3 9h18")],
        ["maximize"] = [P("M8 3H5a2 2 0 0 0-2 2v3"), P("M21 8V5a2 2 0 0 0-2-2h-3"), P("M3 16v3a2 2 0 0 0 2 2h3"), P("M16 21h3a2 2 0 0 0 2-2v-3")],
        ["layout-grid"] = [Rect(3, 3, 7, 7, 1), Rect(14, 3, 7, 7, 1), Rect(14, 14, 7, 7, 1), Rect(3, 14, 7, 7, 1)],
        ["table-2"] = [P("M9 3H5a2 2 0 0 0-2 2v4m6-6h10a2 2 0 0 1 2 2v4M9 3v18m0 0h10a2 2 0 0 0 2-2V9M9 21H5a2 2 0 0 1-2-2V9m0 0h18")],
        ["music"] = [P("M9 18V5l12-2v13"), Circle(6, 18, 3), Circle(18, 16, 3)],
        ["square-play"] = [Rect(3, 3, 18, 18, 2), P("M9 9.003a1 1 0 0 1 1.517-.859l4.997 2.997a1 1 0 0 1 0 1.718l-4.997 2.997A1 1 0 0 1 9 14.996z")],
        ["info"] = [Circle(12, 12, 10), P("M12 16v-4"), P("M12 8h.01")],
        ["palette"] = [P("M12 22a1 1 0 0 1 0-20 10 9 0 0 1 10 9 5 5 0 0 1-5 5h-2.25a1.75 1.75 0 0 0-1.4 2.8l.3.4a1.75 1.75 0 0 1-1.4 2.8z"), Circle(13.5, 6.5, 0.5, true), Circle(17.5, 10.5, 0.5, true), Circle(6.5, 12.5, 0.5, true), Circle(8.5, 7.5, 0.5, true)],
        ["activity"] = [P("M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2")],
        ["cpu"] = [P("M12 20v2"), P("M12 2v2"), P("M17 20v2"), P("M17 2v2"), P("M2 12h2"), P("M2 17h2"), P("M2 7h2"), P("M20 12h2"), P("M20 17h2"), P("M20 7h2"), P("M7 20v2"), P("M7 2v2"), Rect(4, 4, 16, 16, 2), Rect(8, 8, 8, 8, 1)],
        ["keyboard"] = [P("M10 8h.01"), P("M12 12h.01"), P("M14 8h.01"), P("M16 12h.01"), P("M18 8h.01"), P("M6 8h.01"), P("M7 16h10"), P("M8 12h.01"), Rect(2, 4, 20, 16, 2)],
        ["battery-medium"] = [P("M10 14v-4"), P("M22 14v-4"), P("M6 14v-4"), Rect(2, 6, 16, 12, 2)],
        ["clipboard-list"] = [Rect(8, 2, 8, 4, 1), P("M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"), P("M12 11h4"), P("M12 16h4"), P("M8 11h.01"), P("M8 16h.01")],
        ["inbox"] = [Polyline("22 12 16 12 14 15 10 15 8 12 2 12"), P("M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z")],
        ["move-horizontal"] = [P("m18 8 4 4-4 4"), P("M2 12h20"), P("m6 8-4 4 4 4")],
        ["layers"] = [P("M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z"), P("M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12"), P("M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17")],
        ["columns-2"] = [Rect(3, 3, 18, 18, 2), P("M12 3v18")],
        ["arrow-left-right"] = [P("M8 3 4 7l4 4"), P("M4 7h16"), P("m16 21 4-4-4-4"), P("M20 17H4")],
        ["bell"] = [P("M10.268 21a2 2 0 0 0 3.464 0"), P("M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326")],
        ["app-window"] = [Rect(2, 4, 20, 16, 2), P("M10 4v4"), P("M2 8h20"), P("M6 4v4")],
        ["bot"] = [P("M12 8V4H8"), Rect(4, 8, 16, 12, 2), P("M2 14h2"), P("M20 14h2"), P("M15 13v2"), P("M9 13v2")],
        ["mail"] = [P("m22 7-8.991 5.727a2 2 0 0 1-2.009 0L2 7"), Rect(2, 4, 20, 16, 2)],
        ["calendar-check"] = [P("M8 2v4"), P("M16 2v4"), Rect(3, 4, 18, 18, 2), P("M3 10h18"), P("m9 16 2 2 4-4")],
        ["cloud"] = [P("M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z")],
        ["chevrons-right"] = [P("m6 17 5-5-5-5"), P("m13 17 5-5-5-5")],
        ["chevrons-left"] = [P("m11 17-5-5 5-5"), P("m18 17-5-5 5-5")],
        ["arrow-left"] = [P("m12 19-7-7 7-7"), P("M19 12H5")],
        ["chevron-right"] = [P("m9 18 6-6-6-6")],
        ["chevron-down"] = [P("m6 9 6 6 6-6")],
        ["search"] = [P("m21 21-4.34-4.34"), Circle(11, 11, 8)],
        ["minus"] = [P("M5 12h14")],
        ["maximize-2"] = [P("M15 3h6v6"), P("m21 3-7 7"), P("m3 21 7-7"), P("M9 21H3v-6")],
        ["minimize-2"] = [P("m14 10 7-7"), P("M20 10h-6V4"), P("m3 21 7-7"), P("M4 14h6v6")],
        ["x"] = [P("M18 6 6 18"), P("m6 6 12 12")],
        ["sparkles"] = [P("M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z"), P("M20 2v4"), P("M22 4h-4"), Circle(4, 20, 2)],
        ["external-link"] = [P("M15 3h6v6"), P("M10 14 21 3"), P("M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6")],
        ["circle-help"] = [Circle(12, 12, 10), P("M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"), P("M12 17h.01")],
        ["monitor"] = [Rect(2, 3, 20, 14, 2), Line(8, 21, 16, 21), Line(12, 17, 12, 21)],
        ["sun"] = [Circle(12, 12, 4), P("M12 2v2"), P("M12 20v2"), P("m4.93 4.93 1.41 1.41"), P("m17.66 17.66 1.41 1.41"), P("M2 12h2"), P("M20 12h2"), P("m6.34 17.66-1.41 1.41"), P("m19.07 4.93-1.41 1.41")],
        ["moon"] = [P("M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401")],
        ["refresh-cw"] = [P("M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"), P("M21 3v5h-5"), P("M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"), P("M8 16H3v5")],
        ["download"] = [P("M12 15V3"), P("M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"), P("m7 10 5 5 5-5")],
        ["circle-check"] = [Circle(12, 12, 10), P("m9 12 2 2 4-4")],
        ["plus"] = [P("M5 12h14"), P("M12 5v14")],
        ["folder"] = [P("M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z")],
        ["route"] = [Circle(6, 19, 3), P("M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15"), Circle(18, 5, 3)],
        ["globe"] = [Circle(12, 12, 10), P("M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"), P("M2 12h20")],
        ["database"] = [Ellipse(12, 5, 9, 3), P("M3 5V19A9 3 0 0 0 21 19V5"), P("M3 12A9 3 0 0 0 21 12")],
        ["book-open"] = [P("M12 7v14"), P("M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z")],
        ["rotate-ccw"] = [P("M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"), P("M3 3v5h5")],
        ["check"] = [P("M20 6 9 17l-5-5")],
        ["arrow-up-right"] = [P("M7 7h10v10"), P("M7 17 17 7")],
        ["volume-2"] = [P("M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z"), P("M16 9a5 5 0 0 1 0 6"), P("M19.364 18.364a9 9 0 0 0 0-12.728")],
    };

    public static FrameworkElement Draw(string name, double size, string color, double strokeWidth = 1.75) =>
        Draw(name, size, UI.Brush(color), strokeWidth);

    public static FrameworkElement Draw(string name, double size, Brush stroke, double strokeWidth = 1.75) =>
        Build(name, size, stroke, null, strokeWidth);

    public static FrameworkElement DrawBound(string name, double size, DependencyObject ancestorType, Type type, double strokeWidth = 1.75)
    {
        _ = ancestorType;
        var binding = new Binding("Foreground")
        {
            RelativeSource = new RelativeSource(RelativeSourceMode.FindAncestor, type, 1),
        };
        return Build(name, size, null, binding, strokeWidth);
    }

    public static FrameworkElement DrawBoundToButton(string name, double size, double strokeWidth = 1.75)
    {
        var binding = new Binding("Foreground")
        {
            RelativeSource = new RelativeSource(RelativeSourceMode.FindAncestor, typeof(System.Windows.Controls.Primitives.ButtonBase), 1),
        };
        return Build(name, size, null, binding, strokeWidth);
    }

    private static FrameworkElement Build(string name, double size, Brush? stroke, Binding? strokeBinding, double strokeWidth)
    {
        var canvas = new Canvas { Width = 24, Height = 24, Background = Brushes.Transparent };
        if (Catalog.TryGetValue(name, out var nodes))
        {
            foreach (var node in nodes)
            {
                Shape? shape = node.Kind switch
                {
                    "path" => new System.Windows.Shapes.Path { Data = Geometry.Parse(node.Data) },
                    "rect" => CreateRect(node),
                    "circle" => CreateCircle(node),
                    "ellipse" => CreateEllipse(node),
                    "line" => new System.Windows.Shapes.Line { X1 = node.X, Y1 = node.Y, X2 = node.W, Y2 = node.H },
                    "polyline" => CreatePolyline(node.Data),
                    _ => null,
                };
                if (shape is null) continue;
                shape.StrokeThickness = strokeWidth;
                shape.StrokeStartLineCap = PenLineCap.Round;
                shape.StrokeEndLineCap = PenLineCap.Round;
                shape.StrokeLineJoin = PenLineJoin.Round;
                if (strokeBinding is not null)
                {
                    shape.SetBinding(Shape.StrokeProperty, strokeBinding);
                    if (node.Filled) shape.SetBinding(Shape.FillProperty, strokeBinding);
                }
                else if (stroke is not null)
                {
                    shape.Stroke = stroke;
                    if (node.Filled) shape.Fill = stroke;
                }
                canvas.Children.Add(shape);
            }
        }
        return new Viewbox
        {
            Width = size,
            Height = size,
            Stretch = Stretch.Uniform,
            Child = canvas,
            VerticalAlignment = VerticalAlignment.Center,
            HorizontalAlignment = HorizontalAlignment.Center,
            IsHitTestVisible = false,
            SnapsToDevicePixels = false,
        };
    }

    private static Rectangle CreateRect(IconNode node)
    {
        var rect = new Rectangle { Width = node.W, Height = node.H, RadiusX = node.R, RadiusY = node.R };
        Canvas.SetLeft(rect, node.X);
        Canvas.SetTop(rect, node.Y);
        return rect;
    }

    private static System.Windows.Shapes.Ellipse CreateCircle(IconNode node)
    {
        var ellipse = new System.Windows.Shapes.Ellipse { Width = node.R * 2, Height = node.R * 2 };
        Canvas.SetLeft(ellipse, node.X - node.R);
        Canvas.SetTop(ellipse, node.Y - node.R);
        return ellipse;
    }

    private static System.Windows.Shapes.Ellipse CreateEllipse(IconNode node)
    {
        var ellipse = new System.Windows.Shapes.Ellipse { Width = node.W * 2, Height = node.H * 2 };
        Canvas.SetLeft(ellipse, node.X - node.W);
        Canvas.SetTop(ellipse, node.Y - node.H);
        return ellipse;
    }

    private static Polyline CreatePolyline(string points)
    {
        var poly = new Polyline();
        var numbers = points.Split([' ', ','], StringSplitOptions.RemoveEmptyEntries);
        for (int i = 0; i + 1 < numbers.Length; i += 2)
        {
            if (double.TryParse(numbers[i], NumberStyles.Float, CultureInfo.InvariantCulture, out var x) &&
                double.TryParse(numbers[i + 1], NumberStyles.Float, CultureInfo.InvariantCulture, out var y))
                poly.Points.Add(new Point(x, y));
        }
        return poly;
    }
}
