import { useCallback, useEffect, useRef, useState } from "react";
import { getPaneQuota } from "./api";
import type { PaneQuotaState } from "./paneQuotaApi";

const LIVE_REFRESH_MS = 30_000;
const OFFLINE_REFRESH_MS = 60_000;
const EMPTY: PaneQuotaState = { sourceStatus: "unavailable", sourceDetail: null, lastSuccessfulSync: null, snapshot: null };
const ENABLED_KEY = "island-pane-quota-enabled";

export function usePaneQuota(agentEnabled: boolean) {
  const [enabled, setEnabled] = useState(() => {
    try { return localStorage.getItem(ENABLED_KEY) === "true"; } catch { return false; }
  });
  const [state, setState] = useState<PaneQuotaState>(EMPTY);
  const [loading, setLoading] = useState(false);
  const revision = useRef(0);
  const inflight = useRef<Promise<PaneQuotaState["sourceStatus"]> | null>(null);
  const setIntegrationEnabled = (next: boolean) => {
    setEnabled(next);
    try { localStorage.setItem(ENABLED_KEY, String(next)); } catch { /* current session still applies */ }
  };

  const refresh = useCallback(() => {
    if (inflight.current) return inflight.current;
    const owner = ++revision.current;
    setLoading(true);
    const request = (async () => {
      try {
        const next = await getPaneQuota();
        if (!next || typeof next !== "object" || typeof next.sourceStatus !== "string" || !("snapshot" in next)) {
          throw new Error("Pane quota bridge returned an invalid payload");
        }
        if (owner === revision.current) {
          setState((current) => next.snapshot === null && current.snapshot !== null
            ? { ...current, sourceStatus: "cached", sourceDetail: next.sourceDetail }
            : next);
        }
        return next.sourceStatus;
      } catch {
        if (owner === revision.current) setState((current) => ({
          ...current, sourceStatus: current.snapshot ? "cached" : "unavailable", sourceDetail: "unavailable",
        }));
        return "unavailable" as const;
      } finally {
        if (owner === revision.current) {
          inflight.current = null;
          setLoading(false);
        }
      }
    })();
    inflight.current = request;
    return request;
  }, []);

  useEffect(() => {
    if (!enabled || !agentEnabled) return;
    let cancelled = false;
    let timer: number | undefined;
    const tick = async () => {
      const status = await refresh();
      if (!cancelled) timer = window.setTimeout(tick, status === "live" ? LIVE_REFRESH_MS : OFFLINE_REFRESH_MS);
    };
    void tick();
    return () => {
      cancelled = true;
      revision.current += 1;
      inflight.current = null;
      window.clearTimeout(timer);
    };
  }, [agentEnabled, enabled, refresh]);

  return { ...(enabled ? state : EMPTY), enabled, setEnabled: setIntegrationEnabled, loading: enabled && loading, refresh };
}

export type PaneQuotaController = ReturnType<typeof usePaneQuota>;
