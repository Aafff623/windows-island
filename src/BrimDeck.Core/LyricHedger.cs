namespace BrimDeck.Core;

// G10: Bounded hedged-tier lyric lookup scheduler (40ms hedge delay, max 4 in flight, strict tier priority
// cancellation) and atomic active-track cache writer preventing stale slow responses from overwriting a newer track.
// Clean-room C# implementation inspired by DotIsle's online_lyrics_hedger.h (MIT License, Copyright (c) 2026 Heiamer).
public static class LyricHedger
{
    public const int DefaultMaxInFlight = 4;
    public static readonly TimeSpan DefaultHedgeDelay = TimeSpan.FromMilliseconds(40);

    // Runs ordered priority tiers with bounded hedged concurrency:
    // - Tier 0 starts immediately; subsequent tiers start after hedgeDelay (or right away on a miss) while active <= maxInFlight (capped at 4).
    // - Once tier k returns a non-null result, all lower tiers j > k are canceled immediately.
    // - Returns tier k's result as soon as all higher tiers 0..k-1 have completed without a hit.
    public static async Task<T?> RunHedgedTiersAsync<T>(
        IReadOnlyList<Func<CancellationToken, Task<T?>>> tiers,
        CancellationToken parentToken,
        int maxInFlight = DefaultMaxInFlight,
        TimeSpan? hedgeDelay = null) where T : class
    {
        int count = tiers.Count;
        if (count == 0 || parentToken.IsCancellationRequested) return null;
        int limit = Math.Clamp(maxInFlight, 1, DefaultMaxInFlight);
        TimeSpan delay = hedgeDelay ?? DefaultHedgeDelay;

        var ctsList = new CancellationTokenSource[count];
        for (int i = 0; i < count; i++) ctsList[i] = CancellationTokenSource.CreateLinkedTokenSource(parentToken);

        var tasks = new Task<T?>[count];
        var launched = new bool[count];
        var finished = new bool[count];
        var results = new T?[count];
        int nextToLaunch = 0;
        int inFlight = 0;
        int bestWinner = count;

        var gate = new object();
        var signal = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);

        void Pulse()
        {
            var prev = Interlocked.Exchange(ref signal, new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously));
            prev.TrySetResult(true);
        }

        void Launch(int idx)
        {
            launched[idx] = true;
            inFlight++;
            var token = ctsList[idx].Token;
            tasks[idx] = Task.Run(async () =>
            {
                T? res = null;
                try
                {
                    if (!token.IsCancellationRequested)
                        res = await tiers[idx](token).ConfigureAwait(false);
                }
                catch (Exception) { res = null; }

                lock (gate)
                {
                    finished[idx] = true;
                    inFlight--;
                    if (res is not null && !token.IsCancellationRequested)
                    {
                        results[idx] = res;
                        if (idx < bestWinner)
                        {
                            bestWinner = idx;
                            for (int j = idx + 1; j < count; j++)
                            {
                                try { ctsList[j].Cancel(); } catch { }
                            }
                        }
                    }
                }
                Pulse();
                return res;
            }, CancellationToken.None);
        }

        bool WinnerFinalized()
        {
            if (bestWinner >= count) return false;
            for (int i = 0; i < bestWinner; i++)
                if (!finished[i]) return false;
            return true;
        }

        bool AllDone()
        {
            for (int i = 0; i < count; i++)
                if (!finished[i]) return false;
            return true;
        }

        T? winner = null;
        try
        {
            var nextLaunchAt = DateTime.UtcNow;
            while (true)
            {
                if (parentToken.IsCancellationRequested)
                {
                    for (int i = 0; i < count; i++) try { ctsList[i].Cancel(); } catch { }
                    break;
                }

                Task waitSignal;
                int prevInFlight;
                bool canLaunchMore;
                lock (gate)
                {
                    if (WinnerFinalized())
                    {
                        winner = results[bestWinner];
                        for (int i = 0; i < count; i++) try { ctsList[i].Cancel(); } catch { }
                        break;
                    }
                    if (AllDone()) break;

                    var now = DateTime.UtcNow;
                    canLaunchMore = nextToLaunch < bestWinner && inFlight < limit;
                    if (canLaunchMore && (inFlight == 0 || now >= nextLaunchAt))
                    {
                        Launch(nextToLaunch++);
                        nextLaunchAt = now + delay;
                        continue;
                    }
                    prevInFlight = inFlight;
                    waitSignal = signal.Task;
                }

                if (canLaunchMore)
                {
                    var remaining = nextLaunchAt - DateTime.UtcNow;
                    if (remaining > TimeSpan.Zero)
                        await Task.WhenAny(waitSignal, Task.Delay(remaining, parentToken)).ConfigureAwait(false);
                    lock (gate)
                    {
                        if (inFlight < prevInFlight)
                            nextLaunchAt = DateTime.UtcNow;
                    }
                }
                else
                {
                    using var reg = parentToken.Register(() => Pulse());
                    await waitSignal.ConfigureAwait(false);
                }
            }
        }
        catch (OperationCanceledException) when (parentToken.IsCancellationRequested) { }
        finally
        {
            for (int i = 0; i < count; i++)
                try { ctsList[i].Cancel(); } catch { }
            for (int i = 0; i < count; i++)
                ctsList[i].Dispose();
        }

        return parentToken.IsCancellationRequested ? null : winner;
    }

    // Atomically writes cache content to cacheFile only if isStillActive() stays true immediately before replace.
    public static bool WriteCacheAtomicallyIfActive(
        string cacheFile,
        string content,
        long generation,
        long revision,
        Func<bool> isStillActive)
    {
        if (string.IsNullOrWhiteSpace(cacheFile) || string.IsNullOrEmpty(content) || !isStillActive())
            return false;

        string tmpPath = $"{cacheFile}.tmp.{generation}.{revision}";
        try
        {
            string? dir = Path.GetDirectoryName(cacheFile);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
            File.WriteAllText(tmpPath, content, new System.Text.UTF8Encoding(false));
            if (!isStillActive())
            {
                try { File.Delete(tmpPath); } catch { }
                return false;
            }
            File.Move(tmpPath, cacheFile, overwrite: true);
            return true;
        }
        catch
        {
            try { if (File.Exists(tmpPath)) File.Delete(tmpPath); } catch { }
            return false;
        }
    }
}
