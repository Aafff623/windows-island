namespace BrimDeck;

internal static class Program
{
    [STAThread]
    public static void Main(string[] args)
    {
        // The uninstaller gives back the Windows banners BrimDeck turned off (NoticeBanners) and exits: no window, no instance.
        // The installer passes its data folder, so an isolated test install never touches the real ledger.
        if (Array.IndexOf(args, "--restore-banners") is var restore && restore >= 0)
        {
            var data = restore + 1 < args.Length && System.IO.Path.IsPathFullyQualified(args[restore + 1]) ? args[restore + 1]
                : Core.DataHome.Default;
            Environment.ExitCode = Native.NoticeBannerRegistry.RestoreAll(data) ? 0 : 1;
            return;
        }
        // The uninstaller, deleting user data, removes the data moved out of the default folder (DataStartup) before that folder.
        if (args is [DataStartup.DeleteSwitch, var home] && System.IO.Path.IsPathFullyQualified(home)) { Environment.ExitCode = Core.DataRemoval.DeleteMoved(home) ? 0 : 1; return; }
        // A data move started from About › 数据存储 runs while BrimDeck is closed and opens it again when done (DataMover).
        if (args is [DataMover.Switch]) { Environment.ExitCode = DataMover.Run(); return; }
        // A newer portable version started to replace this folder's files; it does that and exits without opening the app.
        if (Core.PortableUpdate.TryRun(args, out var exitCode)) { Environment.ExitCode = exitCode; return; }
        // The elevated instance a player's install starts writes its libcef.dll and exits without opening the app.
        if (args is [Native.KugouInstall.ElevatedSwitch, var mode, var library]) { Environment.ExitCode = Native.KugouInstall.RunElevated(mode, library); return; }
        if (args is [Native.NeteaseInstall.ElevatedSwitch, var neteaseMode, var neteaseLibrary]) { Environment.ExitCode = Native.NeteaseInstall.RunElevated(neteaseMode, neteaseLibrary); return; }
        // The elevated instance FramePermission starts adds the user to Performance Log Users and exits.
        if (args is [Native.FramePermission.ElevatedSwitch, var user]) { Environment.ExitCode = Native.FramePermission.RunElevated(user); return; }
        // The elevated instance the enhanced sensors page starts sets up or removes the sensor service and exits.
        if (args is [Native.SensorSetup.ElevatedSwitch, .. var sensors]) { Environment.ExitCode = Native.SensorSetup.RunElevated(sensors); return; }
        // The helper started as administrator to paste into windows run as administrator (PasteHelper), and the helper started with
        // the shell's rights to take files dragged in while BrimDeck runs as administrator (DropHelper); each runs until BrimDeck ends.
        if (args is [Native.PasteHelper.Switch, var pastePipe, var pasteParent]) { Environment.ExitCode = Native.PasteHelper.Run(pastePipe, pasteParent); return; }
        if (args is [Native.DropHelper.Switch, var dropPipe, var dropParent]) { Environment.ExitCode = Native.DropHelper.Run(dropPipe, dropParent); return; }
        // The child App starts to find out which GPU will draw and whether it shares memory with the processor (RenderAdapterProbe).
        if (args is [Native.RenderAdapterProbe.Switch]) { Environment.ExitCode = Native.RenderAdapterProbe.Run(); return; }
        // H12: Local MCP stdio bridge forwarding JSON lines to the running Windows Island loopback endpoint.
        if (args is ["--mcp"])
        {
            Environment.ExitCode = RunMcpBridge();
            return;
        }
        var app = new App();
        app.InitializeComponent();
        app.Run();
    }

    private static int RunMcpBridge()
    {
        var epPath = System.IO.Path.Combine(Core.DataHome.Default, "mcp-endpoint.json");
        if (!System.IO.File.Exists(epPath)) { Console.Error.WriteLine("mcp-endpoint.json not found. Start Windows Island first."); return 1; }
        using var doc = System.Text.Json.JsonDocument.Parse(System.IO.File.ReadAllText(epPath));
        string url = doc.RootElement.GetProperty("url").GetString() ?? "";
        string token = doc.RootElement.GetProperty("token").GetString() ?? "";
        using var http = new System.Net.Http.HttpClient { Timeout = TimeSpan.FromSeconds(10) };
        http.DefaultRequestHeaders.Add("X-BrimDeck-Token", token);
        string? line;
        while ((line = Console.ReadLine()) is not null)
        {
            if (string.IsNullOrWhiteSpace(line)) continue;
            try
            {
                using var resp = http.PostAsync(url, new System.Net.Http.StringContent(line, System.Text.Encoding.UTF8, "application/json")).GetAwaiter().GetResult();
                Console.WriteLine(resp.Content.ReadAsStringAsync().GetAwaiter().GetResult());
                Console.Out.Flush();
            }
            catch (Exception ex)
            {
                Console.WriteLine(System.Text.Json.JsonSerializer.Serialize(new { ok = false, error = ex.Message }));
                Console.Out.Flush();
            }
        }
        return 0;
    }
}
