using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;

namespace BrimDeck;

// M8a P2 (D6): Out-of-process JS plugin host supervisor with Win32 Job Object limits
// (KILL_ON_JOB_CLOSE + 64MB process memory cap), timeout kill, and automatic restart.
public sealed class PluginHostSupervisor : IDisposable
{
    private const uint JobObjectExtendedLimitInformation = 9;
    private const uint JOB_OBJECT_LIMIT_PROCESS_MEMORY = 0x00000100;
    private const uint JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE = 0x00002000;
    private const long ProcessMemoryLimitBytes = 64L * 1024 * 1024;

    private readonly SemaphoreSlim _gate = new(1, 1);
    private Process? _process;
    private IntPtr _jobHandle;
    private bool _disposed;

    public bool IsRunning => _process is { HasExited: false };
    public int RestartCount { get; private set; }
    public string? LastError { get; private set; }

    public async Task<(bool Ok, string? ResultJson, string? Error)> InvokeAsync(
        string script,
        string inputJson = "{}",
        int timeoutMs = 250,
        CancellationToken cancellationToken = default)
    {
        if (_disposed) return (false, null, "Supervisor disposed.");
        timeoutMs = Math.Clamp(timeoutMs, 10, 2000);
        await _gate.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            if (!EnsureStarted())
                return (false, null, LastError ?? "Failed to start PluginHost.");

            var id = Guid.NewGuid().ToString("N")[..8];
            var req = JsonSerializer.Serialize(new
            {
                id,
                script,
                input = string.IsNullOrWhiteSpace(inputJson) ? JsonDocument.Parse("{}").RootElement : JsonDocument.Parse(inputJson).RootElement,
                timeoutMs,
            });

            await _process!.StandardInput.WriteLineAsync(req.AsMemory(), cancellationToken).ConfigureAwait(false);
            await _process.StandardInput.FlushAsync(cancellationToken).ConfigureAwait(false);

            using var readCts = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
            readCts.CancelAfter(timeoutMs + 500);
            string? line;
            try
            {
                line = await _process.StandardOutput.ReadLineAsync(readCts.Token).ConfigureAwait(false);
            }
            catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested)
            {
                KillProcess();
                RestartCount++;
                LastError = $"PluginHost timed out after {timeoutMs + 500}ms and was killed for isolation.";
                return (false, null, LastError);
            }

            if (line is null)
            {
                KillProcess();
                RestartCount++;
                LastError = "PluginHost exited unexpectedly.";
                return (false, null, LastError);
            }

            using var doc = JsonDocument.Parse(line);
            var root = doc.RootElement;
            bool ok = root.TryGetProperty("ok", out var okEl) && okEl.GetBoolean();
            string? res = root.TryGetProperty("resultJson", out var rEl) ? rEl.GetString() : null;
            string? err = root.TryGetProperty("error", out var eEl) ? eEl.GetString() : null;
            LastError = ok ? null : err;
            return (ok, res, err);
        }
        catch (Exception ex)
        {
            LastError = ex.Message;
            return (false, null, ex.Message);
        }
        finally
        {
            _gate.Release();
        }
    }

    private bool EnsureStarted()
    {
        if (_process is { HasExited: false }) return true;
        KillProcess();

        var hostPath = LocateHostBinary();
        if (hostPath is null)
        {
            LastError = "BrimDeck.PluginHost binary not found beside app or build output.";
            return false;
        }

        try
        {
            var psi = hostPath.EndsWith(".dll", StringComparison.OrdinalIgnoreCase)
                ? new ProcessStartInfo("dotnet", $"\"{hostPath}\"")
                : new ProcessStartInfo(hostPath);
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            psi.RedirectStandardInput = true;
            psi.RedirectStandardOutput = true;
            psi.RedirectStandardError = true;
            psi.StandardInputEncoding = new UTF8Encoding(false);
            psi.StandardOutputEncoding = Encoding.UTF8;

            _process = Process.Start(psi);
            if (_process is null) { LastError = "Process.Start returned null."; return false; }

            AssignJobObject(_process);
            return true;
        }
        catch (Exception ex)
        {
            LastError = ex.Message;
            return false;
        }
    }

    private static string? LocateHostBinary()
    {
        var baseDir = AppContext.BaseDirectory;
        string[] candidates =
        [
            Path.Combine(baseDir, "BrimDeck.PluginHost.exe"),
            Path.Combine(baseDir, "BrimDeck.PluginHost.dll"),
            Path.GetFullPath(Path.Combine(baseDir, "..", "..", "..", "..", "BrimDeck.PluginHost", "bin", "Debug", "net10.0", "BrimDeck.PluginHost.dll")),
            Path.GetFullPath(Path.Combine(baseDir, "..", "..", "..", "..", "BrimDeck.PluginHost", "bin", "Release", "net10.0", "BrimDeck.PluginHost.dll")),
        ];
        return candidates.FirstOrDefault(File.Exists);
    }

    private void AssignJobObject(Process proc)
    {
        try
        {
            if (_jobHandle == IntPtr.Zero)
                _jobHandle = CreateJobObject(IntPtr.Zero, null);
            if (_jobHandle == IntPtr.Zero) return;

            var info = new JOBOBJECT_EXTENDED_LIMIT_INFORMATION();
            info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_PROCESS_MEMORY;
            info.ProcessMemoryLimit = new UIntPtr((ulong)ProcessMemoryLimitBytes);

            int size = Marshal.SizeOf<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>();
            IntPtr ptr = Marshal.AllocHGlobal(size);
            try
            {
                Marshal.StructureToPtr(info, ptr, false);
                SetInformationJobObject(_jobHandle, JobObjectExtendedLimitInformation, ptr, (uint)size);
            }
            finally { Marshal.FreeHGlobal(ptr); }
            AssignProcessToJobObject(_jobHandle, proc.Handle);
        }
        catch { /* Best-effort OS sandbox attachment */ }
    }

    private void KillProcess()
    {
        if (_process is null) return;
        try { if (!_process.HasExited) _process.Kill(entireProcessTree: true); } catch { }
        try { _process.Dispose(); } catch { }
        _process = null;
    }

    public void Dispose()
    {
        if (_disposed) return;
        _disposed = true;
        KillProcess();
        if (_jobHandle != IntPtr.Zero) { CloseHandle(_jobHandle); _jobHandle = IntPtr.Zero; }
        _gate.Dispose();
    }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr CreateJobObject(IntPtr lpJobAttributes, string? lpName);

    [DllImport("kernel32.dll")]
    private static extern bool SetInformationJobObject(IntPtr hJob, uint infoType, IntPtr lpJobObjectInfo, uint cbJobObjectInfoLength);

    [DllImport("kernel32.dll")]
    private static extern bool AssignProcessToJobObject(IntPtr hJob, IntPtr hProcess);

    [DllImport("kernel32.dll")]
    private static extern bool CloseHandle(IntPtr hObject);

    [StructLayout(LayoutKind.Sequential)]
    private struct JOBOBJECT_BASIC_LIMIT_INFORMATION
    {
        public long PerProcessUserTimeLimit;
        public long PerJobUserTimeLimit;
        public uint LimitFlags;
        public UIntPtr MinimumWorkingSetSize;
        public UIntPtr MaximumWorkingSetSize;
        public uint ActiveProcessLimit;
        public UIntPtr Affinity;
        public uint PriorityClass;
        public uint SchedulingClass;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct IO_COUNTERS
    {
        public ulong ReadOperationCount, WriteOperationCount, OtherOperationCount;
        public ulong ReadTransferCount, WriteTransferCount, OtherTransferCount;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct JOBOBJECT_EXTENDED_LIMIT_INFORMATION
    {
        public JOBOBJECT_BASIC_LIMIT_INFORMATION BasicLimitInformation;
        public IO_COUNTERS IoInfo;
        public UIntPtr ProcessMemoryLimit;
        public UIntPtr JobMemoryLimit;
        public UIntPtr PeakProcessMemoryUsed;
        public UIntPtr PeakJobMemoryUsed;
    }
}
