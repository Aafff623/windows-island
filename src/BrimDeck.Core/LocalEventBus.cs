namespace BrimDeck.Core;

// H18: Unified local event bus unifying H12 MCP, H13 Notice Provider, Pane, AIGC MCP, and Cron adapters.
// All ingress stays loopback-authenticated with per-source tokens and click-to-execute semantics.
public sealed record LocalBusEvent(string SourceId, string Topic, string RequestId, DateTimeOffset At, string PayloadJson);

public interface ILocalBusAdapter
{
    string SourceId { get; }
    void OnEvent(LocalBusEvent evt);
}

public sealed class LocalEventBus
{
    private readonly Dictionary<string, List<ILocalBusAdapter>> _subscribers = new(StringComparer.OrdinalIgnoreCase);
    private readonly HashSet<string> _seenRequestIds = new(StringComparer.Ordinal);
    private readonly Queue<string> _seenOrder = new();
    private const int MaxSeen = 2048;

    public void Subscribe(string topic, ILocalBusAdapter adapter)
    {
        if (!_subscribers.TryGetValue(topic, out var list))
            _subscribers[topic] = list = [];
        if (!list.Contains(adapter)) list.Add(adapter);
    }

    public int Publish(LocalBusEvent evt)
    {
        if (!string.IsNullOrEmpty(evt.RequestId))
        {
            string key = $"{evt.SourceId}:{evt.RequestId}";
            if (!_seenRequestIds.Add(key)) return 0; // Idempotent drop
            _seenOrder.Enqueue(key);
            while (_seenOrder.Count > MaxSeen) _seenRequestIds.Remove(_seenOrder.Dequeue());
        }

        if (!_subscribers.TryGetValue(evt.Topic, out var list)) return 0;
        foreach (var sub in list.ToList()) sub.OnEvent(evt);
        return list.Count;
    }
}
