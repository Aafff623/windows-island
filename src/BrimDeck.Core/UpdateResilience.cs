using System.Security.Cryptography;

namespace BrimDeck.Core;

// H10: Update resilience — backup with SHA-256 verification, post-replace check,
// transient lock retry (24 × 250ms), 2s startup-crash rollback, mirror-keeps-hash rule.
// Auto-install is NOT turned on by default (respects X4).
public static class UpdateResilience
{
    public const int MaxReplaceRetries = 24;
    public static readonly TimeSpan RetryDelay = TimeSpan.FromMilliseconds(250);
    public static readonly TimeSpan StartupHealthWindow = TimeSpan.FromSeconds(2);

    private static readonly HashSet<int> TransientWin32Errors = [5, 32, 33, 1175, 1224];

    public static bool IsTransientFileLock(int win32ErrorCode) => TransientWin32Errors.Contains(win32ErrorCode);

    public static string ComputeSha256Hex(string filePath)
    {
        using var fs = File.OpenRead(filePath);
        return Convert.ToHexStringLower(SHA256.HashData(fs));
    }

    public static bool VerifySha256(string filePath, string expectedHex)
    {
        if (string.IsNullOrWhiteSpace(expectedHex) || !File.Exists(filePath)) return false;
        string actual = ComputeSha256Hex(filePath);
        return CryptographicOperations.FixedTimeEquals(
            System.Text.Encoding.ASCII.GetBytes(actual),
            System.Text.Encoding.ASCII.GetBytes(expectedHex.Trim().ToLowerInvariant()));
    }

    public static (bool Ok, string? BackupPath, string? Error) BackupAndVerify(string targetPath, string backupPath)
    {
        if (!File.Exists(targetPath)) return (false, null, "Target executable not found.");
        string origHash = ComputeSha256Hex(targetPath);
        Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(backupPath))!);
        File.Copy(targetPath, backupPath, overwrite: true);
        if (!VerifySha256(backupPath, origHash))
            return (false, backupPath, "Backup SHA-256 verification failed.");
        return (true, backupPath, null);
    }

    public static (bool Ok, string? Error) ReplaceWithRetry(string stagedPath, string targetPath, string expectedSha256)
    {
        if (!VerifySha256(stagedPath, expectedSha256))
            return (false, "Staged file SHA-256 mismatch.");

        Exception? lastEx = null;
        for (int attempt = 0; attempt < MaxReplaceRetries; attempt++)
        {
            try
            {
                File.Copy(stagedPath, targetPath, overwrite: true);
                if (!VerifySha256(targetPath, expectedSha256))
                    return (false, "Post-replace SHA-256 mismatch.");
                return (true, null);
            }
            catch (IOException ex) when (attempt + 1 < MaxReplaceRetries)
            {
                lastEx = ex;
                Thread.Sleep(RetryDelay);
            }
            catch (UnauthorizedAccessException ex) when (attempt + 1 < MaxReplaceRetries)
            {
                lastEx = ex;
                Thread.Sleep(RetryDelay);
            }
        }
        return (false, $"Replace failed after {MaxReplaceRetries} retries: {lastEx?.Message}");
    }

    public static bool ShouldRollback(TimeSpan uptime, int exitCode) =>
        exitCode != 0 && uptime < StartupHealthWindow;

    public static bool RestoreBackup(string backupPath, string targetPath)
    {
        if (!File.Exists(backupPath)) return false;
        string hash = ComputeSha256Hex(backupPath);
        File.Copy(backupPath, targetPath, overwrite: true);
        return VerifySha256(targetPath, hash);
    }
}
