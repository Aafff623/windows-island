import { useEffect, useState } from "react";
import { IslandHoverCard } from "../../components/IslandHoverCard";
import { useTranslation } from "../../i18n";
import { runningAgentProviders, type AgentProvider } from "./api";
import { AgentProviderIcon } from "./AgentProviderIcon";
import { AGENT_PROVIDER_LABELS } from "./status";
import "./AgentPresence.css";

export function AgentPresence({ providers }: { providers: readonly AgentProvider[] }) {
  const t = useTranslation();
  const [running, setRunning] = useState<AgentProvider[] | null>(null);

  useEffect(() => {
    let disposed = false;
    let timer: number;
    const refresh = async () => {
      const next = await runningAgentProviders().catch(() => null);
      if (disposed) return;
      setRunning(next);
      timer = window.setTimeout(refresh, 2500);
    };
    void refresh();
    return () => {
      disposed = true;
      window.clearTimeout(timer);
    };
  }, []);

  return (
    <div className="agent-presence" role="group" aria-label={t.agent.monitoredApps}>
      {providers.map((provider) => {
        const name = AGENT_PROVIDER_LABELS[provider];
        const active = running?.includes(provider) ?? false;
        const label = active ? t.agent.running(name) : running ? t.agent.appClosed(name) : name;
        return (
          <IslandHoverCard key={provider} lines={[{ text: label }]} placement="right" compact alignTo=":scope">
            <span className="agent-presence__app" data-provider={provider} data-running={active}
              role="img" aria-label={label} tabIndex={0}>
              <AgentProviderIcon provider={provider} size={17} />
            </span>
          </IslandHoverCard>
        );
      })}
    </div>
  );
}
