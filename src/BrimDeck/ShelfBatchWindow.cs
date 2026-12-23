using System.IO;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using BrimDeck.Core;
using Microsoft.Win32;

namespace BrimDeck;

// H8 + H11: Interactive shelf reorder + batch export (ZIP / compress / half-scale / vertical stitch)
// and local OCR / PDF key-point extraction + explicit confirmation OpenAI-compatible client.
internal sealed class ShelfBatchWindow : Window
{
    private readonly DaozaiServices _svc;
    private readonly List<string> _files = [];
    private readonly ListBox _list = new() { Height = 150, Background = UI.Brush("#0F172A"), Foreground = UI.Brush("#F8FAFC"), BorderBrush = UI.Brush("#334155") };
    private readonly TextBlock _status = new() { Foreground = UI.Brush("#93C5FD"), TextWrapping = TextWrapping.Wrap, Margin = new Thickness(0, 8, 0, 0) };
    private readonly TextBox _output = new() { Height = 120, IsReadOnly = true, TextWrapping = TextWrapping.Wrap, VerticalScrollBarVisibility = ScrollBarVisibility.Auto, Background = UI.Brush("#0F172A"), Foreground = UI.Brush("#E2E8F0"), BorderBrush = UI.Brush("#334155"), Margin = new Thickness(0, 8, 0, 0) };
    private bool _busy;

    public ShelfBatchWindow(DaozaiServices svc)
    {
        _svc = svc;
        Title = Loc.T("Windows Island · 置物架批处理与智能", "Windows Island · Shelf Batch & Smart");
        Width = 680;
        Height = 560;
        WindowStartupLocation = WindowStartupLocation.CenterScreen;
        Background = UI.Brush("#11151D");
        Foreground = UI.Brush("#F1F5F9");

        var root = new StackPanel { Margin = new Thickness(16) };
        root.Children.Add(new TextBlock { Text = Loc.T($"导出目录：{ShelfRuntimeTools.ExportDirectory}", $"Export folder: {ShelfRuntimeTools.ExportDirectory}"), Foreground = UI.Brush("#94A3B8"), Margin = new Thickness(0, 0, 0, 8) });

        var fileBar = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0, 0, 0, 8) };
        fileBar.Children.Add(Btn("添加文件…", AddFiles));
        fileBar.Children.Add(Btn("上移", () => MoveSelected(-1), "#475569"));
        fileBar.Children.Add(Btn("下移", () => MoveSelected(1), "#475569"));
        fileBar.Children.Add(Btn("清空", () => { _files.Clear(); SyncList(); }, "#334155"));
        root.Children.Add(fileBar);
        root.Children.Add(_list);

        var batchBar = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0, 10, 0, 0) };
        batchBar.Children.Add(Btn("打包 ZIP", () => { var snap = _files.ToList(); _ = RunBatchAsync("正在打包 ZIP…", () => ShelfRuntimeTools.CreateZip(snap)); }, "#0284C7"));
        batchBar.Children.Add(Btn("压缩图片", () => RunImage(false), "#0D9488"));
        batchBar.Children.Add(Btn("缩小一半", () => RunImage(true), "#059669"));
        batchBar.Children.Add(Btn("拼长图", () => { var snap = _files.ToList(); _ = RunBatchAsync("正在拼接长图…", () => ShelfRuntimeTools.StitchVertical(snap)); }, "#7C3AED"));
        root.Children.Add(batchBar);

        var smartBar = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0, 8, 0, 0) };
        smartBar.Children.Add(Btn("本机 OCR 提待办", async () => await RunOcrAsync(), "#D97706"));
        smartBar.Children.Add(Btn("PDF 抽首页重点", async () => await RunPdfAsync(), "#B45309"));
        smartBar.Children.Add(Btn("外发翻译/润色 (确认)", async () => await RunTranslateAsync(), "#DC2626"));
        root.Children.Add(smartBar);

        var epRow = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0, 10, 0, 0) };
        var epBox = new TextBox { Text = _svc.SmartApiEndpoint, Width = 340, Padding = new Thickness(4), Background = UI.Brush("#0F172A"), Foreground = UI.Brush("#F8FAFC"), ToolTip = "HTTPS or loopback OpenAI-compatible URL", Margin = new Thickness(0, 0, 6, 0) };
        var keyBox = new PasswordBox { Password = _svc.SmartApiKey, Width = 180, Padding = new Thickness(4), Background = UI.Brush("#0F172A"), Foreground = UI.Brush("#F8FAFC"), ToolTip = "API Key (DPAPI)" };
        epBox.LostFocus += (_, _) => { _svc.SmartApiEndpoint = epBox.Text.Trim(); _svc.Save(); };
        keyBox.LostFocus += (_, _) => { _svc.SmartApiKey = keyBox.Password; _svc.Save(); };
        epRow.Children.Add(epBox);
        epRow.Children.Add(keyBox);
        root.Children.Add(epRow);

        root.Children.Add(_status);
        root.Children.Add(_output);
        Content = root;
    }

    private static Button Btn(string text, Action onClick, string bg = "#3B82F6")
    {
        var b = new Button { Content = text, Padding = new Thickness(10, 5, 10, 5), Margin = new Thickness(0, 0, 6, 0), Background = UI.Brush(bg), Foreground = UI.Brush("#FFFFFF"), BorderThickness = new Thickness(0), Cursor = Cursors.Hand };
        b.Click += (_, _) => onClick();
        return b;
    }

    private void AddFiles()
    {
        var dlg = new OpenFileDialog { Multiselect = true };
        if (dlg.ShowDialog() != true) return;
        _files.AddRange(dlg.FileNames);
        SyncList();
    }

    private void MoveSelected(int delta)
    {
        int i = _list.SelectedIndex;
        if (i < 0) return;
        int next = Math.Clamp(i + delta, 0, _files.Count - 1);
        if (next == i) return;
        var reordered = ShelfReorder.MoveItem(_files, i, next);
        _files.Clear(); _files.AddRange(reordered);
        SyncList();
        _list.SelectedIndex = next;
    }

    private void SyncList()
    {
        _list.Items.Clear();
        foreach (var f in _files) _list.Items.Add(Path.GetFileName(f) + "  —  " + f);
    }

    private void RunImage(bool half)
    {
        if (_files.Count == 0) { _status.Text = "请先添加图片文件。"; return; }
        string path = _files[0];
        _ = RunBatchAsync(half ? "正在缩小图片…" : "正在压缩图片…", () => ShelfRuntimeTools.TransformImage(path, half));
    }

    private async Task RunBatchAsync(string workingText, Func<(bool Ok, string? OutputPath, string? Error)> work)
    {
        if (_busy) return;
        _busy = true;
        _status.Text = workingText;
        try
        {
            var res = await Task.Run(work);
            ShowResult(res);
        }
        finally { _busy = false; }
    }

    private void ShowResult((bool Ok, string? OutputPath, string? Error) res) =>
        _status.Text = res.Ok ? $"已输出：{res.OutputPath}" : $"失败：{res.Error}";

    private async Task RunOcrAsync()
    {
        if (_files.Count == 0) { _status.Text = "请先添加截图文件。"; return; }
        var (ok, text, err) = await ShelfRuntimeTools.RunLocalOcrAsync(_files[0]);
        if (!ok) { _status.Text = $"OCR 失败：{err}"; return; }
        var todos = ShelfSmart.ExtractTodosFromOcr(text);
        _status.Text = $"OCR 提取到 {todos.Count} 条待办（可一键加入便签）";
        _output.Text = string.Join("\n", todos);
        foreach (var t in todos) _svc.Notes.Add(t, NoteSourceKind.Pasted);
        _svc.Save();
    }

    private async Task RunPdfAsync()
    {
        if (_files.Count == 0) { _status.Text = "请先添加 PDF 文件。"; return; }
        var (ok, summary, err) = await ShelfRuntimeTools.InspectPdfAsync(_files[0]);
        _status.Text = ok ? "PDF 首页提取完成" : $"PDF 失败：{err}";
        if (ok) _output.Text = summary ?? "";
    }

    private async Task RunTranslateAsync()
    {
        var text = _output.Text.Trim();
        if (text.Length == 0) { _status.Text = "请先通过 OCR 或 PDF 提取文本后再发送。"; return; }
        var (valid, err) = ShelfSmart.ValidateRemoteEndpoint(_svc.SmartApiEndpoint);
        if (!valid) { _status.Text = err ?? "端点无效"; return; }

        var preview = ShelfSmart.BuildConfirmationPreview(_svc.SmartApiEndpoint, "译成中文", text);
        var confirm = MessageBox.Show(
            $"即将把以下 {preview.CharCount} 个字符发送到：\n{preview.Endpoint}\n\n{preview.TextToSend[..Math.Min(240, preview.TextToSend.Length)]}",
            "确认外发请求", MessageBoxButton.OKCancel, MessageBoxImage.Question);
        if (confirm != MessageBoxResult.OK) return;

        var (ok, res, sendErr) = await ShelfRuntimeTools.SendOpenAiCompatibleAsync(_svc.SmartApiEndpoint, _svc.SmartApiKey, _svc.SmartApiModel, "Translate concisely into Simplified Chinese.", text);
        _status.Text = ok ? "翻译完成" : $"请求失败：{sendErr}";
        if (ok) _output.Text = res ?? "";
    }
}
