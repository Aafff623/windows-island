namespace BrimDeck.Core.Plugins;

// M8a + H16: Declarative Plugin Host P1 manifest, capability registry, permission tiers,
// install-disabled-by-default lifecycle, update permission diff check, and revocation list.
public enum PluginRuntime
{
    Assets,
    Declarative,
    ExternalJs,
}

public enum PermissionTier
{
    Standard,
    Network,
    Sensitive,
    System,
}

public sealed record PluginCapabilityDef(string Id, string Owner, PermissionTier Tier, string Description);

public static class PluginCapabilities
{
    public static readonly IReadOnlyDictionary<string, PluginCapabilityDef> All =
        new Dictionary<string, PluginCapabilityDef>(StringComparer.Ordinal)
        {
            ["status.page"] = new("status.page", "status", PermissionTier.Standard, "Render a declarative status page"),
            ["status.canvas"] = new("status.canvas", "status", PermissionTier.Standard, "Render bounded declarative canvas nodes"),
            ["island.pinned"] = new("island.pinned", "status", PermissionTier.Standard, "Show a compact pinned readout on the island"),
            ["quota.source"] = new("quota.source", "quota", PermissionTier.Network, "Supply read-only AI quota metrics"),
            ["quota.read"] = new("quota.read", "quota", PermissionTier.Sensitive, "Read host quota summaries"),
            ["calendar.marker"] = new("calendar.marker", "calendar", PermissionTier.Standard, "Annotate calendar day cells"),
            ["mail.view"] = new("mail.view", "mail", PermissionTier.Standard, "Customize mail multi-account view aliases/filters"),
            ["music.bar"] = new("music.bar", "music", PermissionTier.Standard, "Customize music bar presentation"),
            ["appearance.skin"] = new("appearance.skin", "appearance", PermissionTier.Standard, "Override palette tokens"),
            ["appearance.icon"] = new("appearance.icon", "appearance", PermissionTier.Standard, "Provide custom module icons"),
            ["settings"] = new("settings", "settings", PermissionTier.Standard, "Declare user-editable settings"),
            ["storage"] = new("storage", "storage", PermissionTier.Standard, "Persist scoped key-value state"),
            ["timer"] = new("timer", "timer", PermissionTier.Standard, "Schedule bounded refresh callbacks"),
            ["action"] = new("action", "action", PermissionTier.Standard, "Respond to user-clicked actions"),
            ["event"] = new("event", "event", PermissionTier.Standard, "Subscribe to host events (e.g. focus.finished)"),
            ["notice"] = new("notice", "notice", PermissionTier.Sensitive, "Emit user-visible notices"),
            ["input.state"] = new("input.state", "system", PermissionTier.Sensitive, "Read IME and lock-key indicators"),
            ["selection.read"] = new("selection.read", "system", PermissionTier.Sensitive, "Read selected text on user command"),
            ["apps.launch"] = new("apps.launch", "system", PermissionTier.System, "Launch user-approved apps"),
            ["browser.open"] = new("browser.open", "system", PermissionTier.Standard, "Open HTTPS links in default browser"),
            ["source.file"] = new("source.file", "source", PermissionTier.Sensitive, "Read a single user-chosen local UTF-8 file (≤128KiB)"),
            ["source.loopback"] = new("source.loopback", "source", PermissionTier.Network, "Read loopback HTTP endpoint (≤128KiB, 2s)"),
            ["source.https"] = new("source.https", "source", PermissionTier.Network, "Read allowlisted HTTPS hosts (≤256KiB, 10s)"),
        };
}

public sealed record PluginManifest(
    string Id,
    string Name,
    string Author,
    string Version,
    int ApiVersion,
    PluginRuntime Runtime,
    string Owner,
    IReadOnlyList<string> Capabilities,
    IReadOnlyList<string> Permissions,
    IReadOnlyList<string> AllowedHosts,
    int RefreshSeconds = 60,
    string? Entry = null);

public sealed record PluginInstallState(
    PluginManifest Manifest,
    bool Enabled,
    IReadOnlySet<string> ConfirmedPermissions,
    bool Revoked,
    string? LastError,
    DateTimeOffset InstalledAt);

public static class PluginCanvasLimits
{
    public const int MaxNodes = 1500;
    public const int MaxDepth = 8;
    public const int MaxPathCommands = 4000;
    public const int MaxTextLength = 2000;
    public const int MaxOutputBytes = 64 * 1024;
    public const int MaxFileSourceBytes = 128 * 1024;
    public const int MaxHttpsSourceBytes = 256 * 1024;
    public const int MaxHosts = 4;
}

public sealed class PluginRegistry
{
    private readonly Dictionary<string, PluginInstallState> _installed = new(StringComparer.OrdinalIgnoreCase);
    private readonly HashSet<string> _revokedIds = new(StringComparer.OrdinalIgnoreCase);

    public IReadOnlyCollection<PluginInstallState> Installed => _installed.Values;

    public (bool Ok, string? Error) Install(PluginManifest manifest)
    {
        if (string.IsNullOrWhiteSpace(manifest.Id) || !manifest.Id.Contains('.'))
            return (false, "Plugin id must follow 'author.name' format.");
        if (_revokedIds.Contains(manifest.Id))
            return (false, $"Plugin '{manifest.Id}' is on the revocation list.");
        if (manifest.ApiVersion < 1)
            return (false, "Unsupported api version.");
        if (manifest.AllowedHosts.Count > PluginCanvasLimits.MaxHosts)
            return (false, $"At most {PluginCanvasLimits.MaxHosts} allowed HTTPS hosts.");
        foreach (var cap in manifest.Capabilities)
        {
            if (!PluginCapabilities.All.ContainsKey(cap))
                return (false, $"Unknown capability '{cap}'.");
        }

        // Security rule: newly installed plugins ALWAYS start disabled until user confirms permissions.
        var state = new PluginInstallState(
            manifest,
            Enabled: false,
            ConfirmedPermissions: new HashSet<string>(StringComparer.OrdinalIgnoreCase),
            Revoked: false,
            LastError: null,
            InstalledAt: DateTimeOffset.UtcNow);
        _installed[manifest.Id] = state;
        return (true, null);
    }

    public IReadOnlyList<string> DiffNewPermissions(string pluginId, PluginManifest updated)
    {
        if (!_installed.TryGetValue(pluginId, out var existing)) return updated.Permissions;
        return updated.Permissions.Where(p => !existing.ConfirmedPermissions.Contains(p)).Distinct(StringComparer.OrdinalIgnoreCase).ToList();
    }

    public (bool Ok, string? Error) Enable(string pluginId, IEnumerable<string> confirmedPermissions)
    {
        if (!_installed.TryGetValue(pluginId, out var state)) return (false, "Plugin not found.");
        if (state.Revoked || _revokedIds.Contains(pluginId)) return (false, "Plugin is revoked.");

        var confirmed = new HashSet<string>(confirmedPermissions, StringComparer.OrdinalIgnoreCase);
        var missing = state.Manifest.Permissions.Where(p => !confirmed.Contains(p)).ToList();
        if (missing.Count > 0) return (false, "Unconfirmed permissions: " + string.Join(", ", missing));

        _installed[pluginId] = state with { Enabled = true, ConfirmedPermissions = confirmed };
        return (true, null);
    }

    public void Disable(string pluginId)
    {
        if (_installed.TryGetValue(pluginId, out var state))
            _installed[pluginId] = state with { Enabled = false };
    }

    public void Revoke(string pluginId)
    {
        _revokedIds.Add(pluginId);
        if (_installed.TryGetValue(pluginId, out var state))
            _installed[pluginId] = state with { Enabled = false, Revoked = true, LastError = "Revoked" };
    }

    public bool Uninstall(string pluginId, bool deleteData, Action<string>? onDeleteData = null)
    {
        if (!_installed.Remove(pluginId)) return false;
        if (deleteData) onDeleteData?.Invoke(pluginId);
        return true;
    }
}
