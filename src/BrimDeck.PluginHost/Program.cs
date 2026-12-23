using System.Text.Json;
using Jint;

// M8a P2 (D6): Out-of-process JS plugin host running Jint over line-delimited stdio JSON-RPC.
// Keeps untrusted scripts completely isolated from the WPF UI process (crash + memory + timeout isolation).
// Credentials and network requests stay in the parent host process; scripts only receive structured input.
const long MaxMemoryBytes = 4 * 1024 * 1024;
const int MaxStatements = 50_000;
const int MaxRecursionDepth = 64;
var DefaultTimeout = TimeSpan.FromMilliseconds(200);

string? line;
while ((line = await Console.In.ReadLineAsync()) is not null)
{
    line = line.TrimStart('\uFEFF');
    if (string.IsNullOrWhiteSpace(line)) continue;
    string id = "";
    try
    {
        using var doc = JsonDocument.Parse(line);
        var root = doc.RootElement;
        id = root.TryGetProperty("id", out var idEl) ? idEl.ToString() : "";
        string script = root.TryGetProperty("script", out var sEl) ? sEl.GetString() ?? "" : "";
        string inputJson = root.TryGetProperty("input", out var iEl) ? iEl.GetRawText() : "{}";
        int timeoutMs = root.TryGetProperty("timeoutMs", out var tEl) && tEl.TryGetInt32(out int t)
            ? Math.Clamp(t, 10, 2000)
            : (int)DefaultTimeout.TotalMilliseconds;

        var engine = new Engine(opts =>
        {
            opts.LimitMemory(MaxMemoryBytes);
            opts.MaxStatements(MaxStatements);
            opts.LimitRecursion(MaxRecursionDepth);
            opts.TimeoutInterval(TimeSpan.FromMilliseconds(timeoutMs));
            opts.Strict();
        });

        engine.SetValue("__input", inputJson);
        engine.Execute("var input = JSON.parse(__input);");
        var result = engine.Evaluate(script);
        string outputJson = result.IsUndefined() || result.IsNull()
            ? "null"
            : JsonSerializer.Serialize(result.ToObject());

        await WriteResponse(new { id, ok = true, resultJson = outputJson });
    }
    catch (Exception ex)
    {
        await WriteResponse(new { id, ok = false, error = ex.Message });
    }
}

static async Task WriteResponse(object payload)
{
    await Console.Out.WriteLineAsync(JsonSerializer.Serialize(payload));
    await Console.Out.FlushAsync();
}
