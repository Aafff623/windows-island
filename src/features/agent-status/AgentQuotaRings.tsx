import type { ReactNode } from "react";
import { useTranslation } from "../../i18n";
import type { AgentProvider, AgentUsage } from "./api";
import { isStale, percentLeft, quotaRings, untilReset, windowLabel, windowSummary, type AgentUsages } from "./usage";
import { useAgentUsages } from "./useAgentUsages";
import { DshProblemNote, DshQuotaRing } from "./DshQuotaRing";
import { QuotaRings } from "./QuotaRings";
import { RelayQuotaRings } from "./RelayQuotaRing";
import { WorkbuddyQuotaRing } from "./WorkbuddyQuotaRing";
import { AGENT_PROVIDER_LABELS } from "./status";
import { useAgentPresence } from "./useAgentPresence";
import "./AgentQuotaRings.css";

export { QUOTA_COLORS } from "./quotaColors";

/**
 * The quota row: each app has a short-window arc above its logo and a weekly arc below.
 * Balances reuse the shape without inventing a percentage denominator.
 */
export function AgentQuotaRings({ usages: given, providers = [], showUsage = true }: {
  usages?: AgentUsages;
  providers?: readonly AgentProvider[];
  showUsage?: boolean;
}) {
  const t = useTranslation();
  const own = useAgentUsages(showUsage && given === undefined);
  const usages = showUsage ? given ?? own : null;
  const running = useAgentPresence(providers.length > 0);
  const quota = new Map<AgentProvider, ReactNode>();
  const agents: [AgentProvider, AgentUsage | null | undefined][] = [
    ["claudeCode", usages?.claude], ["codex", usages?.codex], ["kimiCode", usages?.kimi],
    ["zcode", usages?.zcode], ["antigravity", usages?.antigravity],
  ];
  const stateLabel = (provider: AgentProvider) => {
    if (!running || !providers.includes(provider)) return "";
    const name = AGENT_PROVIDER_LABELS[provider];
    return running.includes(provider) ? t.agent.running(name) : t.agent.appClosed(name);
  };
  if (usages) {
    for (const [provider, usage] of agents) {
      if (usage && quotaRings(usage)) quota.set(provider,
        <AgentQuota provider={provider} usage={usage} now={usages.readAt} state={stateLabel(provider)} />);
    }
    if (usages.dsh?.wallets.length) quota.set("dsh", <DshQuotaRing usage={usages.dsh} now={usages.readAt} state={stateLabel("dsh")} />);
    else if (usages.dshProblem) quota.set("dsh", <DshProblemNote problem={usages.dshProblem} state={stateLabel("dsh")} />);
    if (usages.workbuddy) quota.set("workbuddy", <WorkbuddyQuotaRing usage={usages.workbuddy} now={Math.max(usages.readAt, usages.workbuddy.updatedAt)} state={stateLabel("workbuddy")} />);
  }
  const sources = [...new Set([...providers, ...quota.keys()])];
  const relay = usages?.relay;
  if (!sources.length && !relay?.accounts.length) return null;
  return (
    <div className="agent-quota" role="group" aria-label={t.agent.monitoredApps}>
      {sources.map((provider) => {
        const status = stateLabel(provider);
        const label = status || AGENT_PROVIDER_LABELS[provider];
        return <div className="agent-quota__source" key={provider} data-provider={provider}
          data-running={status ? running?.includes(provider) : undefined}>
          {quota.get(provider) ?? <QuotaRingPair provider={provider} outer={null} inner={null}
            label={label} hints={[label]} />}
        </div>;
      })}
      {!!relay?.accounts.length && usages && <RelayQuotaRings usage={relay} now={usages.readAt} />}
    </div>
  );
}

function AgentQuota({ provider, usage, now, state }: { provider: AgentProvider; usage: AgentUsage; now: number; state: string }) {
  const text = useTranslation().agent.usage;
  const rings = quotaRings(usage);
  if (!rings) return null;
  const label = provider === "claudeCode" ? text.label : provider === "codex" ? text.codexLabel : AGENT_PROVIDER_LABELS[provider];
  const stale = isStale(usage, now);
  const ringWindows = [rings.outer, rings.inner].flatMap((window) => (window ? [windowSummary(windowLabel(usage, window, text), window, now, text)] : []));
  const hint = (window: typeof rings.outer, fallback: string) => {
    if (!window) return text.ringUnknown(fallback);
    const label = window === usage.sevenDay ? text.weekly : windowLabel(usage, window, text);
    const remaining = text.ringHint(label, percentLeft(window));
    const reset = untilReset(window.resetsAt, now);
    return reset ? `${remaining} · ${text.resetsIn(reset)}` : remaining;
  };
  return (
      <QuotaRingPair
        provider={provider}
        outer={rings.outer ? percentLeft(rings.outer) : null}
        inner={rings.inner ? percentLeft(rings.inner) : null}
        stale={stale}
        label={[state, text.rings(label, ringWindows)].filter(Boolean).join(" · ")}
        hints={[state, hint(rings.outer, text.fiveHour), hint(rings.inner, text.weekly)].filter(Boolean)}
      />
  );
}

/**
 * One agent's arcs and logo, with a single keyboard-accessible hover target.
 */
export function QuotaRingPair({
  provider,
  outer,
  inner,
  size = 24,
  stale = false,
  label,
  hints,
}: {
  provider: AgentProvider;
  /** Percent left of the upper and lower windows; null means unknown. */
  outer: number | null;
  inner: number | null;
  size?: number;
  stale?: boolean;
  label?: string;
  hints?: readonly string[];
}) {
  return (
    <span
      className={`agent-quota__agent agent-quota__agent--${provider}${stale ? " agent-quota__agent--stale" : ""}`}
      role={label ? "group" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <QuotaRings outer={outer} inner={inner} size={size} provider={provider} hints={hints} />
    </span>
  );
}

export { QuotaRings } from "./QuotaRings";
