namespace BrimDeck.Core.Plugins;

// M8b: Common plugin module contract for modularizing built-in features (starting with Pane).
public sealed record PluginStatusSnapshot(
    string State,
    string Label,
    string Summary,
    double? ProgressPct,
    DateTimeOffset ObservedAt,
    DateTimeOffset? ExpiresAt,
    IReadOnlyList<(string Key, string Value)> Metrics);

public interface IPluginModule
{
    PluginManifest Manifest { get; }
    Task<PluginStatusSnapshot> RefreshAsync(CancellationToken cancellationToken);
}

// Pane registered as a built-in quota.source + status.page module (read-only loopback 127.0.0.1:6736).
// Keeps existing PanePanel UI interaction intact as regression baseline.
public sealed class PanePluginModule : IPluginModule
{
    public const string ModuleId = "brimdeck.pane";
    public const string DefaultEndpoint = "http://127.0.0.1:6736";

    private readonly Func<CancellationToken, Task<PluginStatusSnapshot>> _refresh;

    public PanePluginModule(Func<CancellationToken, Task<PluginStatusSnapshot>>? refresh = null)
    {
        _refresh = refresh ?? (ct => Task.FromResult(new PluginStatusSnapshot(
            State: "ready",
            Label: "Pane",
            Summary: "Local read-only API (127.0.0.1:6736)",
            ProgressPct: null,
            ObservedAt: DateTimeOffset.UtcNow,
            ExpiresAt: DateTimeOffset.UtcNow.AddMinutes(2),
            Metrics: [("Endpoint", DefaultEndpoint)])));
    }

    public PluginManifest Manifest { get; } = new(
        Id: ModuleId,
        Name: "Pane Monitor",
        Author: "Windows Island",
        Version: "1.0.0",
        ApiVersion: 1,
        Runtime: PluginRuntime.Declarative,
        Owner: "quota",
        Capabilities: ["quota.source", "status.page"],
        Permissions: ["source.loopback"],
        AllowedHosts: [],
        RefreshSeconds: 60);

    public Task<PluginStatusSnapshot> RefreshAsync(CancellationToken cancellationToken) =>
        _refresh(cancellationToken);
}
