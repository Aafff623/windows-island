using System.IO;
using System.Text.Json;
using BrimDeck.Core;

namespace BrimDeck;

// H10: Startup health-window marker & rollback guard wired to Core.UpdateResilience.
// Auto-install remains disabled by default (respects X4).
internal static class UpdateResilienceRunner
{
    private const string MarkerFile = "update-health.json";

    public static void CheckStartupHealth(string dataFolder)
    {
        try
        {
            var path = Path.Combine(dataFolder, MarkerFile);
            if (!File.Exists(path)) return;
            var json = File.ReadAllText(path);
            using var doc = JsonDocument.Parse(json);
            var root = doc.RootElement;
            string? backup = root.TryGetProperty("backup", out var b) ? b.GetString() : null;
            string? target = root.TryGetProperty("target", out var t) ? t.GetString() : null;
            bool healthy = root.TryGetProperty("healthy", out var h) && h.GetBoolean();
            if (!healthy && !string.IsNullOrEmpty(backup) && !string.IsNullOrEmpty(target) && File.Exists(backup))
            {
                // Previous startup failed before clearing health marker — restore backup safely.
                UpdateResilience.RestoreBackup(backup, target);
            }
            File.Delete(path);
        }
        catch { /* Never block startup on marker inspection */ }
    }

    public static void MarkStartedPendingHealth(string dataFolder, string backupPath, string targetPath)
    {
        try
        {
            var path = Path.Combine(dataFolder, MarkerFile);
            File.WriteAllText(path, JsonSerializer.Serialize(new { backup = backupPath, target = targetPath, healthy = false, at = DateTimeOffset.UtcNow }));
        }
        catch { }
    }

    public static void MarkHealthy(string dataFolder)
    {
        try
        {
            var path = Path.Combine(dataFolder, MarkerFile);
            if (File.Exists(path)) File.Delete(path);
        }
        catch { }
    }
}
