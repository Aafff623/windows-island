import { useEffect, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import type { MessageSource } from "./messagePreview";
import { getMessageSourceStatus } from "./api";

const POLL_MS = 5_000;

async function readStatus(): Promise<Partial<Record<MessageSource, boolean>>> {
  if (!isTauri()) return {};
  const rows = await getMessageSourceStatus();
  return Object.fromEntries(rows.map((row) => [row.source, row.running]));
}

/**
 * Which desktop clients are running. The first read is immediate; after that it polls only
 * while the document is visible. A failed read keeps the previous answer instead of
 * flickering every source to offline.
 */
export function useMessageSourceStatus(): Partial<Record<MessageSource, boolean>> {
  const [running, setRunning] = useState<Partial<Record<MessageSource, boolean>>>({});

  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    let polling = false;
    let timer: number | undefined;
    const refresh = () => {
      if (polling || document.visibilityState !== "visible") return;
      polling = true;
      void readStatus()
        .then((next) => { if (!disposed) setRunning(next); })
        .catch(() => undefined)
        .finally(() => {
          polling = false;
          if (!disposed && document.visibilityState === "visible") {
            timer = window.setTimeout(refresh, POLL_MS);
          }
        });
    };
    const onVisibility = () => {
      window.clearTimeout(timer);
      refresh();
    };
    refresh();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      disposed = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  return running;
}
