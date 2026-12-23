using System.Security.Cryptography;

namespace BrimDeck.Core.Plugins;

// H17: Plugin market & author toolchain governance — size/SHA-256 verification, revocation list,
// preview/stable channels, package limits, and 160ms hot-reload debounce.
// Explicitly NO telemetry上报 without opt-in (avoids X1).
public enum MarketChannel { Stable, Preview }

public sealed record MarketEntry(
    string Id,
    string Version,
    MarketChannel Channel,
    long ZipSizeBytes,
    string Sha256Hex,
    bool Revoked = false,
    string? SignatureBase64 = null);

public static class PluginMarketGovernance
{
    public const int MaxCatalogBytes = 64 * 1024;
    public const int MaxManifestBytes = 32 * 1024;
    public const int MaxZipBytes = 832 * 1024;
    public const int MaxCoverBytes = 64 * 1024;
    public static readonly TimeSpan HotReloadDebounce = TimeSpan.FromMilliseconds(160);

    public static (bool Ok, string? Error) VerifyPackage(MarketEntry entry, ReadOnlySpan<byte> zipBytes)
    {
        if (entry.Revoked) return (false, $"Package '{entry.Id}@{entry.Version}' is revoked.");
        if (zipBytes.Length > MaxZipBytes) return (false, $"ZIP exceeds {MaxZipBytes} bytes.");
        if (zipBytes.Length != entry.ZipSizeBytes) return (false, $"ZIP size mismatch: expected {entry.ZipSizeBytes}, got {zipBytes.Length}.");

        string actual = Convert.ToHexStringLower(SHA256.HashData(zipBytes));
        bool match = CryptographicOperations.FixedTimeEquals(
            System.Text.Encoding.ASCII.GetBytes(actual),
            System.Text.Encoding.ASCII.GetBytes((entry.Sha256Hex ?? "").Trim().ToLowerInvariant()));
        return match ? (true, null) : (false, "ZIP SHA-256 checksum mismatch.");
    }
}
