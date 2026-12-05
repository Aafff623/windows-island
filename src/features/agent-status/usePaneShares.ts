import { useCallback, useEffect, useRef, useState } from "react";
import { addPaneShare, getPaneShares, removePaneShare } from "./api";
import type { PaneSharedSource } from "./paneQuotaApi";

export function usePaneShares() {
  const [sources, setSources] = useState<PaneSharedSource[]>([]);
  const [error, setError] = useState("");
  const revision = useRef(0);
  const reload = useCallback(async () => {
    const ticket = ++revision.current;
    try {
      const next = await getPaneShares();
      if (!Array.isArray(next)) throw new Error("Pane share bridge returned an invalid payload");
      if (ticket === revision.current) {
        setSources(next);
        setError("");
      }
    } catch (error) {
      if (ticket === revision.current) {
        setSources([]);
        setError(typeof error === "string" ? error : "cache_error");
      }
    }
  }, []);
  useEffect(() => {
    void reload();
    const timer = window.setInterval(() => void reload(), 5_000);
    return () => {
      revision.current += 1;
      window.clearInterval(timer);
    };
  }, [reload]);
  return {
    sources, error,
    add: async (label: string, invitation: string, fingerprint: string) => {
      await addPaneShare(label, invitation, fingerprint);
      await reload();
    },
    remove: async (id: string) => {
      await removePaneShare(id);
      await reload();
    },
  };
}

export type PaneSharesController = ReturnType<typeof usePaneShares>;
