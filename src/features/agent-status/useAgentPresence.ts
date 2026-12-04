import { useEffect, useState } from "react";
import { runningAgentProviders, type AgentProvider } from "./api";

export function useAgentPresence(enabled: boolean) {
  const [running, setRunning] = useState<AgentProvider[] | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let disposed = false;
    let timer: number;
    const refresh = async () => {
      const next = await runningAgentProviders().catch(() => null);
      if (disposed) return;
      setRunning((current) => current && next && current.length === next.length
        && current.every((provider, index) => provider === next[index]) ? current : next);
      timer = window.setTimeout(refresh, 2500);
    };
    void refresh();
    return () => {
      disposed = true;
      window.clearTimeout(timer);
    };
  }, [enabled]);

  return enabled ? running : null;
}
