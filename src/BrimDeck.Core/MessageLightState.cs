namespace BrimDeck.Core;

// H6: Message arrival light state — source-colored edge glow, 0.45x follow-up inside 6s, fades out on expand.
public sealed class MessageLightState
{
    public const double DurationSeconds = 1.55;
    public const double FollowUpWindowSeconds = 6.0;
    public const float FollowUpStrength = 0.45f;

    private string? _lastEventKey;
    private DateTimeOffset? _lastPlayAt;
    private DateTimeOffset? _playStartAt;
    private (byte R, byte G, byte B) _color = (190, 208, 255);
    private float _strength = 1.0f;

    public bool IsActive(DateTimeOffset now) =>
        _playStartAt is { } start && (now - start).TotalSeconds is >= 0 and < DurationSeconds;

    public (byte R, byte G, byte B) Color => _color;

    public float CurrentOpacity(DateTimeOffset now, bool expanded)
    {
        if (expanded || _playStartAt is not { } start) return 0f;
        double t = (now - start).TotalSeconds;
        if (t < 0 || t >= DurationSeconds) return 0f;
        double norm = t / DurationSeconds;
        // Quick attack, smooth tail decay
        double envelope = norm < 0.12 ? norm / 0.12 : Math.Pow(1.0 - (norm - 0.12) / 0.88, 1.8);
        return (float)Math.Clamp(envelope * _strength, 0, 1);
    }

    public bool Observe(string eventKey, string? sourceHint, DateTimeOffset now, bool allowed = true)
    {
        if (string.IsNullOrEmpty(eventKey) || _lastEventKey == eventKey) return false;
        _lastEventKey = eventKey;
        if (!allowed) return false;

        bool isFollowUp = _lastPlayAt is { } prev && (now - prev).TotalSeconds < FollowUpWindowSeconds;
        _lastPlayAt = now;
        _playStartAt = now;
        _strength = isFollowUp ? FollowUpStrength : 1.0f;
        _color = AccentForSource(sourceHint);
        return true;
    }

    public void Stop() => _playStartAt = null;

    public static (byte R, byte G, byte B) AccentForSource(string? source)
    {
        var s = (source ?? "").ToLowerInvariant();
        if (s.Contains("wechat") || s.Contains("weixin") || s.Contains("微信")) return (70, 203, 123);
        if (s.Contains("qq")) return (62, 172, 248);
        if (s.Contains("wecom") || s.Contains("wxwork") || s.Contains("企业微信")) return (54, 140, 246);
        if (s.Contains("feishu") || s.Contains("lark") || s.Contains("飞书")) return (64, 128, 255);
        if (s.Contains("dingtalk") || s.Contains("钉钉")) return (40, 158, 255);
        return (190, 208, 255);
    }
}
