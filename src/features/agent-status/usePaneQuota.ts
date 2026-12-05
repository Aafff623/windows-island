import { useCallback, useEffect, useRef, useState } from "react";
import { getPaneQuota, type PaneQuotaState } from "./paneQuotaApi";

const LIVE_REFRESH_MS = 30_000;
const OFFLINE_REFRESH_MS = 60_000;
const EMPTY: PaneQuotaState = { sourceStatus: "unavailable", sourceDetail: null, lastSuccessfulSync: null, snapshot: null };

export function usePaneQuota(enabled: boolean) {
  const [state, setState] = useState<PaneQuotaState>(EMPTY);
  const [loading, setLoading] = useState(enabled);
  const revision = useRef(0);

  const refresh = useCallback(async () => {
    const owner = ++revision.current;
    setLoading(true);
    try {
      const next = await getPaneQuota();
      if (owner === revision.current) setState(next);
    } catch {
      if (owner === revision.current) setState((current) => ({ ...current, sourceStatus: "unavailable" }));
    } finally {
      if (owner === revision.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let timer: number | undefined;
    const tick = async () => {
      await refresh();
      if (!cancelled) timer = window.setTimeout(tick, state.sourceStatus === "live" ? LIVE_REFRESH_MS : OFFLINE_REFRESH_MS);
    };
    void tick();
    return () => {
      cancelled = true;
      revision.current += 1;
      window.clearTimeout(timer);
    };
  }, [enabled, refresh, state.sourceStatus]);

  return { ...state, loading, refresh };
}
