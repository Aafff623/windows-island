using System.IO;
using System.IO.Compression;
using System.Text;
using System.Text.Json;
using BrimDeck.Core;

namespace BrimDeck;

// G15: Local-only, secret-redacted diagnostics ZIP bundle exporter.
// Never bundles secrets, cookies, mailbox credentials, OTP codes, or notification bodies.
internal static class DiagnosticsExporter
{
    private const int MaxLogBytes = 1024 * 1024;
    private static readonly object ErrorLock = new();
    private static readonly List<(DateTimeOffset At, string Source, MappedUserError Error)> RecentErrors = [];

    public static void RecordError(string source, Exception ex)
    {
        var mapped = ErrorMessageMapper.Map(source, ex.Message);
        lock (ErrorLock)
        {
            RecentErrors.Add((DateTimeOffset.Now, source, mapped));
            while (RecentErrors.Count > 30) RecentErrors.RemoveAt(0);
        }
    }

    public static string ExportZip(App app)
    {
        var now = DateTimeOffset.Now;
        string root = DataHome.Root;
        string outDir = Path.Combine(root, "diagnostics");
        Directory.CreateDirectory(outDir);
        string zipPath = Path.Combine(outDir, $"windows-island-diagnostics-{now:yyyyMMdd-HHmmss}.zip");
        string tmpPath = zipPath + ".tmp";

        try
        {
            using (var fs = new FileStream(tmpPath, FileMode.Create, FileAccess.Write, FileShare.None))
            using (var zip = new ZipArchive(fs, ZipArchiveMode.Create, leaveOpen: false))
            {
                // 1. diagnostics.json (metadata + render breaker + sanitized settings summary)
                string sanitizedSettings = "{}";
                string settingsPath = Path.Combine(root, "settings.json");
                if (File.Exists(settingsPath))
                {
                    sanitizedSettings = DiagnosticsSanitizer.SanitizeJson(File.ReadAllText(settingsPath));
                }

                var snapshot = new
                {
                    product = "Windows Island",
                    version = app.Updates.CurrentVersion,
                    exportedAt = now.ToString("O"),
                    os = Environment.OSVersion.ToString(),
                    dotnet = Environment.Version.ToString(),
                    renderBreaker = new
                    {
                        tripped = app.RenderBreaker.IsTripped,
                        failures = app.RenderBreaker.Failures,
                        lastError = DiagnosticsSanitizer.SanitizeText(app.RenderBreaker.LastError),
                    },
                    settingsSummary = JsonDocument.Parse(sanitizedSettings).RootElement,
                };
                WriteEntry(zip, "diagnostics.json",
                    JsonSerializer.Serialize(snapshot, new JsonSerializerOptions { WriteIndented = true }));

                // 2. Sanitized recent errors
                List<object> errorList;
                lock (ErrorLock)
                {
                    errorList = RecentErrors.Select(e => (object)new
                    {
                        at = e.At.ToString("O"),
                        source = e.Source,
                        summary = e.Error.Summary,
                        raw = DiagnosticsSanitizer.SanitizeText(e.Error.Raw),
                    }).ToList();
                }
                WriteEntry(zip, "logs/recent-errors.json",
                    JsonSerializer.Serialize(errorList, new JsonSerializerOptions { WriteIndented = true }));

                // 3. Sanitized settings-search.log (if present)
                string searchLog = Path.Combine(root, "settings-search.log");
                if (File.Exists(searchLog))
                {
                    string content = ReadTail(searchLog, MaxLogBytes);
                    WriteEntry(zip, "logs/settings-search.log", DiagnosticsSanitizer.SanitizeText(content));
                }
            }

            File.Move(tmpPath, zipPath, overwrite: true);
            return zipPath;
        }
        catch
        {
            try { if (File.Exists(tmpPath)) File.Delete(tmpPath); } catch { }
            throw;
        }
    }

    private static void WriteEntry(ZipArchive zip, string name, string text)
    {
        var entry = zip.CreateEntry(name, CompressionLevel.Optimal);
        using var stream = entry.Open();
        using var writer = new StreamWriter(stream, new UTF8Encoding(false));
        writer.Write(text);
    }

    private static string ReadTail(string path, int maxBytes)
    {
        using var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite);
        if (fs.Length > maxBytes) fs.Seek(-maxBytes, SeekOrigin.End);
        using var reader = new StreamReader(fs, Encoding.UTF8, detectEncodingFromByteOrderMarks: true);
        return reader.ReadToEnd();
    }
}
