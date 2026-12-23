using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace BrimDeck.Core;

// H12: Local loopback MCP server contract & request dispatcher.
// Random port on 127.0.0.1 + 32-byte random token; per-tool permission flags; idempotent add_todo; strict length/time checks.
public sealed record McpPermissions(bool AllowAddTodo = false, bool AllowListCalendar = true, bool AllowFocusTimer = false);

public sealed record McpRequest(string Tool, JsonElement Arguments, string Token, string? RequestId = null);
public sealed record McpResponse(bool Ok, string? Error, object? Data = null);

public sealed class LocalMcpDispatcher
{
    public const int MaxTodoLength = 300;
    public const int MaxCalendarItems = 100;

    private readonly byte[] _tokenBytes;
    private readonly Dictionary<string, object> _idempotencyCache = new(StringComparer.Ordinal);
    private readonly Func<string, DateTimeOffset?, object> _addTodo;
    private readonly Func<DateOnly, int, IReadOnlyList<object>> _listCalendar;
    private readonly Func<string, object> _focusTimer;

    public string TokenHex { get; }
    public McpPermissions Permissions { get; set; }

    public LocalMcpDispatcher(
        McpPermissions permissions,
        Func<string, DateTimeOffset?, object> addTodo,
        Func<DateOnly, int, IReadOnlyList<object>> listCalendar,
        Func<string, object> focusTimer,
        string? tokenHexOverride = null)
    {
        Permissions = permissions;
        _addTodo = addTodo;
        _listCalendar = listCalendar;
        _focusTimer = focusTimer;
        TokenHex = string.IsNullOrWhiteSpace(tokenHexOverride)
            ? Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(32))
            : tokenHexOverride.Trim().ToLowerInvariant();
        _tokenBytes = Encoding.UTF8.GetBytes(TokenHex);
    }

    public bool ValidateToken(string? provided)
    {
        if (string.IsNullOrWhiteSpace(provided)) return false;
        var bytes = Encoding.UTF8.GetBytes(provided.Trim().ToLowerInvariant());
        return CryptographicOperations.FixedTimeEquals(_tokenBytes, bytes);
    }

    public McpResponse Dispatch(McpRequest request, DateTimeOffset now)
    {
        if (!ValidateToken(request.Token))
            return new(false, "Unauthorized: invalid token.");

        if (!string.IsNullOrWhiteSpace(request.RequestId) && _idempotencyCache.TryGetValue(request.RequestId, out var cached))
            return new(true, null, cached);

        McpResponse result = request.Tool switch
        {
            "add_todo" => HandleAddTodo(request.Arguments, now),
            "list_calendar" => HandleListCalendar(request.Arguments, now),
            "focus_timer" => HandleFocusTimer(request.Arguments),
            _ => new(false, $"Unknown tool '{request.Tool}'."),
        };

        if (result.Ok && !string.IsNullOrWhiteSpace(request.RequestId) && result.Data is not null)
            _idempotencyCache[request.RequestId] = result.Data;
        return result;
    }

    private McpResponse HandleAddTodo(JsonElement args, DateTimeOffset now)
    {
        if (!Permissions.AllowAddTodo) return new(false, "Permission denied: add_todo is disabled.");
        string title = args.TryGetProperty("title", out var t) ? (t.GetString() ?? "").Trim() : "";
        if (title.Length is < 1 or > MaxTodoLength)
            return new(false, $"Todo title must be 1-{MaxTodoLength} characters.");

        DateTimeOffset? due = null;
        if (args.TryGetProperty("due", out var d) && d.ValueKind == JsonValueKind.String &&
            DateTimeOffset.TryParse(d.GetString(), out var parsedDue))
        {
            if (parsedDue <= now) return new(false, "Due time must be in the future.");
            due = parsedDue;
        }
        return new(true, null, _addTodo(title, due));
    }

    private McpResponse HandleListCalendar(JsonElement args, DateTimeOffset now)
    {
        if (!Permissions.AllowListCalendar) return new(false, "Permission denied: list_calendar is disabled.");
        var day = DateOnly.FromDateTime(now.LocalDateTime);
        if (args.TryGetProperty("date", out var d) && d.ValueKind == JsonValueKind.String && DateOnly.TryParse(d.GetString(), out var parsed))
            day = parsed;
        int limit = MaxCalendarItems;
        if (args.TryGetProperty("limit", out var l) && l.TryGetInt32(out int req))
            limit = Math.Clamp(req, 1, MaxCalendarItems);
        return new(true, null, _listCalendar(day, limit));
    }

    private McpResponse HandleFocusTimer(JsonElement args)
    {
        if (!Permissions.AllowFocusTimer) return new(false, "Permission denied: focus_timer is disabled.");
        string action = args.TryGetProperty("action", out var a) ? (a.GetString() ?? "status").Trim().ToLowerInvariant() : "status";
        if (action is not ("status" or "start" or "pause" or "reset"))
            return new(false, "focus_timer action must be status, start, pause, or reset.");
        return new(true, null, _focusTimer(action));
    }
}
