using System.IO;
using System.IO.Compression;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using BrimDeck.Core;
using Windows.Data.Pdf;
using Windows.Graphics.Imaging;
using Windows.Media.Ocr;
using Windows.Storage;
using Windows.Storage.Streams;

namespace BrimDeck;

// H8 + H11: Real shelf batch export (ZIP / JPEG compress / half-scale / vertical stitch)
// and local OCR / PDF text extraction + explicit-confirmation OpenAI-compatible client.
internal static class ShelfRuntimeTools
{
    public static string ExportDirectory
    {
        get
        {
            var downloads = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Downloads");
            var dir = Path.Combine(Directory.Exists(downloads) ? downloads : Path.GetTempPath(), ShelfReorder.ExportFolderName);
            Directory.CreateDirectory(dir);
            return dir;
        }
    }

    public static (bool Ok, string? OutputPath, string? Error) CreateZip(IReadOnlyList<string> files, string baseName = "shelf-export")
    {
        var valid = files.Where(File.Exists).ToList();
        if (valid.Count == 0) return (false, null, "No valid files selected.");

        long total = 0;
        foreach (var f in valid)
        {
            long len = new FileInfo(f).Length;
            if (len > ShelfReorder.MaxBatchSingleFileBytes)
                return (false, null, $"File exceeds 64MB limit: {Path.GetFileName(f)}");
            total += len;
            if (total > ShelfReorder.MaxBatchTotalBytes)
                return (false, null, "Total batch exceeds 128MB limit.");
        }

        string outPath = ShelfReorder.NextUniquePath(ExportDirectory, baseName, ".zip");
        string tempPath = outPath + ".tmp";
        try
        {
            using (var zip = ZipFile.Open(tempPath, ZipArchiveMode.Create))
            {
                var usedNames = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                foreach (var f in valid)
                {
                    var name = Path.GetFileName(f);
                    string entryName = name;
                    int idx = 2;
                    while (!usedNames.Add(entryName))
                        entryName = $"{Path.GetFileNameWithoutExtension(name)} ({idx++}){Path.GetExtension(name)}";
                    // Large files stored without heavy compression for speed/memory safety
                    var level = new FileInfo(f).Length > 16L * 1024 * 1024 ? CompressionLevel.NoCompression : CompressionLevel.Optimal;
                    zip.CreateEntryFromFile(f, entryName, level);
                }
            }
            File.Move(tempPath, outPath, overwrite: true);
            return (true, outPath, null);
        }
        catch (Exception ex)
        {
            try { if (File.Exists(tempPath)) File.Delete(tempPath); } catch { }
            return (false, null, ex.Message);
        }
    }

    public static (bool Ok, string? OutputPath, string? Error) TransformImage(string sourcePath, bool halfScale, int jpegQuality = 78)
    {
        if (!File.Exists(sourcePath)) return (false, null, "Image file not found.");
        try
        {
            var bmp = new BitmapImage();
            bmp.BeginInit();
            bmp.CacheOption = BitmapCacheOption.OnLoad;
            bmp.UriSource = new Uri(sourcePath, UriKind.Absolute);
            bmp.EndInit();
            bmp.Freeze();

            long pixels = (long)bmp.PixelWidth * bmp.PixelHeight;
            if (pixels > ShelfReorder.MaxBatchImagePixels)
                return (false, null, $"Image exceeds 24MP limit ({bmp.PixelWidth}×{bmp.PixelHeight}).");

            BitmapSource output = bmp;
            if (halfScale)
            {
                var scaled = new TransformedBitmap(bmp, new ScaleTransform(0.5, 0.5));
                scaled.Freeze();
                output = scaled;
            }

            string suffix = halfScale ? "-half" : "-compressed";
            string outPath = ShelfReorder.NextUniquePath(ExportDirectory, Path.GetFileNameWithoutExtension(sourcePath) + suffix, ".jpg");
            var encoder = new JpegBitmapEncoder { QualityLevel = Math.Clamp(jpegQuality, 40, 95) };
            encoder.Frames.Add(System.Windows.Media.Imaging.BitmapFrame.Create(output));
            using var fs = File.Create(outPath);
            encoder.Save(fs);
            return (true, outPath, null);
        }
        catch (Exception ex) { return (false, null, ex.Message); }
    }

    public static (bool Ok, string? OutputPath, string? Error) StitchVertical(IReadOnlyList<string> imagePaths)
    {
        var valid = imagePaths.Where(File.Exists).ToList();
        if (valid.Count < 2) return (false, null, "Select at least 2 images to stitch.");

        var loaded = new List<BitmapSource>();
        int maxW = 0, totalH = 0;
        try
        {
            foreach (var p in valid)
            {
                var bmp = new BitmapImage();
                bmp.BeginInit();
                bmp.CacheOption = BitmapCacheOption.OnLoad;
                bmp.UriSource = new Uri(p, UriKind.Absolute);
                bmp.EndInit();
                bmp.Freeze();
                loaded.Add(bmp);
                maxW = Math.Max(maxW, bmp.PixelWidth);
                totalH += bmp.PixelHeight;
                if ((long)maxW * totalH > ShelfReorder.MaxBatchImagePixels)
                    return (false, null, "Stitched image exceeds 24MP limit.");
            }

            var dv = new DrawingVisual();
            using (var dc = dv.RenderOpen())
            {
                double y = 0;
                foreach (var img in loaded)
                {
                    dc.DrawImage(img, new System.Windows.Rect((maxW - img.PixelWidth) / 2.0, y, img.PixelWidth, img.PixelHeight));
                    y += img.PixelHeight;
                }
            }
            var rtb = new RenderTargetBitmap(maxW, totalH, 96, 96, PixelFormats.Pbgra32);
            rtb.Render(dv);
            string outPath = ShelfReorder.NextUniquePath(ExportDirectory, "stitched-long", ".png");
            var enc = new PngBitmapEncoder();
            enc.Frames.Add(System.Windows.Media.Imaging.BitmapFrame.Create(rtb));
            using var fs = File.Create(outPath);
            enc.Save(fs);
            return (true, outPath, null);
        }
        catch (Exception ex) { return (false, null, ex.Message); }
    }

    public static async Task<(bool Ok, string? Text, string? Error)> RunLocalOcrAsync(string imagePath)
    {
        if (!File.Exists(imagePath)) return (false, null, "Image file not found.");
        try
        {
            var engine = OcrEngine.TryCreateFromUserProfileLanguages();
            if (engine is null)
                return (false, null, "Windows OCR language pack is not available.");

            var file = await StorageFile.GetFileFromPathAsync(Path.GetFullPath(imagePath));
            using IRandomAccessStream stream = await file.OpenAsync(FileAccessMode.Read);
            var decoder = await Windows.Graphics.Imaging.BitmapDecoder.CreateAsync(stream);
            using var bitmap = await decoder.GetSoftwareBitmapAsync();
            var result = await engine.RecognizeAsync(bitmap);
            return (true, result.Text ?? "", null);
        }
        catch (Exception ex) { return (false, null, ex.Message); }
    }

    public static async Task<(bool Ok, string? Summary, string? Error)> InspectPdfAsync(string pdfPath)
    {
        if (!File.Exists(pdfPath)) return (false, null, "PDF file not found.");
        try
        {
            var file = await StorageFile.GetFileFromPathAsync(Path.GetFullPath(pdfPath));
            var doc = await PdfDocument.LoadFromFileAsync(file);
            if (doc.PageCount == 0) return (true, "Empty PDF (0 pages).", null);

            // Render first page to memory stream and run local OCR as a lightweight key-point extractor
            var engine = OcrEngine.TryCreateFromUserProfileLanguages();
            if (engine is null) return (true, $"PDF loaded: {doc.PageCount} page(s). Install a Windows OCR language pack for text extraction.", null);

            using var page = doc.GetPage(0);
            using var mem = new InMemoryRandomAccessStream();
            await page.RenderToStreamAsync(mem);
            mem.Seek(0);
            var decoder = await Windows.Graphics.Imaging.BitmapDecoder.CreateAsync(mem);
            using var bitmap = await decoder.GetSoftwareBitmapAsync();
            var ocr = await engine.RecognizeAsync(bitmap);
            var preview = (ocr.Text ?? "").Trim();
            if (preview.Length > 1200) preview = preview[..1200] + "…";
            return (true, $"PDF 共 {doc.PageCount} 页（首页提取）：\n{preview}", null);
        }
        catch (Exception ex) { return (false, null, ex.Message); }
    }

    public static async Task<(bool Ok, string? ResultText, string? Error)> SendOpenAiCompatibleAsync(
        string endpointUrl,
        string apiKey,
        string model,
        string systemPrompt,
        string userText,
        CancellationToken token = default)
    {
        var (valid, err) = ShelfSmart.ValidateRemoteEndpoint(endpointUrl);
        if (!valid) return (false, null, err);

        try
        {
            using var client = new HttpClient { Timeout = TimeSpan.FromSeconds(25) };
            if (!string.IsNullOrWhiteSpace(apiKey))
                client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", apiKey.Trim());

            var payload = JsonSerializer.Serialize(new
            {
                model = string.IsNullOrWhiteSpace(model) ? "gpt-4o-mini" : model.Trim(),
                messages = new[]
                {
                    new { role = "system", content = systemPrompt },
                    new { role = "user", content = userText },
                },
            });
            using var resp = await client.PostAsync(endpointUrl.Trim(), new StringContent(payload, Encoding.UTF8, "application/json"), token).ConfigureAwait(false);
            var body = await resp.Content.ReadAsStringAsync(token).ConfigureAwait(false);
            if (!resp.IsSuccessStatusCode) return (false, null, $"HTTP {(int)resp.StatusCode}: {body[..Math.Min(200, body.Length)]}");

            using var doc = JsonDocument.Parse(body);
            var content = doc.RootElement.GetProperty("choices")[0].GetProperty("message").GetProperty("content").GetString();
            return (true, content, null);
        }
        catch (Exception ex) { return (false, null, ex.Message); }
    }
}
