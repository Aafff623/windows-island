import { useMemo, useState } from "react";
import { ChevronDown, RefreshCw, WifiOff } from "lucide-react";
import { useTranslation } from "../../i18n";
import { AgentProviderIcon } from "./AgentProviderIcon";
import type { AgentProvider } from "./api";
import type { PaneQuotaProvider, PaneQuotaResource } from "./paneQuotaApi";
import type { PaneQuotaController } from "./usePaneQuota";
import type { PaneSharesController } from "./usePaneShares";
import { PaneShareSettings } from "./PaneShareSettings";
import { groupPaneQuota } from "./paneQuotaModel";
import "./PaneQuotaPanel.css";

const PRODUCT_ICONS: Record<string, AgentProvider> = {
  codex: "codex", claude: "claudeCode", kimi: "kimiCode", zcode: "zcode",
  antigravity: "antigravity", deepseek: "dsh", workbuddy: "workbuddy",
};

const selectedStorage = "island-pane-quota-account";

function selectedAccounts(): Record<string, string> {
  try {
    const value = JSON.parse(localStorage.getItem(selectedStorage) ?? "{}");
    return value && typeof value === "object" ? value : {};
  } catch { return {}; }
}

function dateTime(value: string | null | undefined) {
  const parsed = Date.parse(value ?? "");
  if (!Number.isFinite(parsed)) return "";
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(parsed);
}

function windowLabel(seconds: number | null | undefined) {
  if (!seconds || seconds <= 0) return "";
  if (seconds === 18_000) return "5h";
  if (seconds === 604_800) return "7d";
  if (seconds >= 28 * 86_400 && seconds <= 31 * 86_400) return "30d";
  return `${Math.round(seconds / 3600)}h`;
}

function amount(resource: PaneQuotaResource, remaining: boolean) {
  const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
  const value = remaining ? resource.remaining : resource.used;
  if (value == null) return null;
  if (resource.unit === "percent") return `${number.format(value)}%`;
  return `${number.format(value)} ${resource.unit.toUpperCase()}`;
}

function ResourceRow({ resource, provider }: { resource: PaneQuotaResource; provider: PaneQuotaProvider }) {
  const t = useTranslation().agent.paneQuota;
  const percent = resource.unlimited ? null : resource.unit === "percent" ? resource.used ?? null : resource.utilization == null ? null : resource.utilization * 100;
  const remaining = amount(resource, true);
  const used = amount(resource, false);
  const reset = dateTime(resource.resetsAt);
  const observed = dateTime(resource.observedAt ?? provider.observedAt);
  return (
    <li className="pane-quota__resource">
      <div className="pane-quota__resource-head">
        <strong>{resource.label}</strong>
        <span>{[windowLabel(resource.windowSeconds), resource.estimated ? t.estimated : ""].filter(Boolean).join(" · ")}</span>
      </div>
      {percent !== null && (
        <span className="pane-quota__track" aria-hidden="true">
          <span style={{ width: `${Math.max(0, Math.min(100, percent))}%` }} />
        </span>
      )}
      <div className="pane-quota__resource-meta">
        <span>{resource.unlimited ? t.sharing.unlimited : remaining ? t.remaining(remaining) : used ? t.used(used) : t.sharing.unknown}</span>
        <span>{[reset ? t.resetAt(reset) : "", observed ? t.observed(observed) : ""].filter(Boolean).join(" · ")}</span>
      </div>
    </li>
  );
}

function ProductGroup({ product, plan, providers, sourceId }: { product: string; plan: string | null; providers: PaneQuotaProvider[]; sourceId: string }) {
  const t = useTranslation().agent.paneQuota;
  const key = `${sourceId}\0${product}\0${plan ?? ""}`;
  const [selected, setSelected] = useState(() => selectedAccounts()[key] ?? providers[0]?.accountKey ?? "");
  const provider = providers.find((item) => item.accountKey === selected) ?? providers[0];
  const choose = (accountKey: string) => {
    setSelected(accountKey);
    try {
      const map = selectedAccounts();
      map[key] = accountKey;
      localStorage.setItem(selectedStorage, JSON.stringify(map));
    } catch { /* current selection still applies */ }
  };
  const icon = PRODUCT_ICONS[provider.providerFamily];
  const observed = dateTime(provider.observedAt);
  return (
    <section className="pane-quota__product">
      <header>
        <span className="pane-quota__product-icon">
          {icon ? <AgentProviderIcon provider={icon} size={18} /> : <ChevronDown size={16} aria-hidden="true" />}
        </span>
        <div>
          <strong>{product}</strong>
          <span>{plan ?? t.account}</span>
        </div>
        {providers.length > 1 && (
          <label className="pane-quota__accounts">
            <span className="sr-only">{t.account}</span>
            <select value={provider.accountKey} onChange={(event) => choose(event.target.value)}>
              {providers.map((account, index) => <option value={account.accountKey} key={account.accountKey}>{account.accountLabel || `${t.account} ${index + 1}`}</option>)}
            </select>
            <ChevronDown size={12} aria-hidden="true" />
          </label>
        )}
      </header>
      {(observed || provider.cacheState === "stale") && <p className="pane-quota__observed">{[provider.cacheState === "stale" ? t.cached : "", observed ? t.observed(observed) : ""].filter(Boolean).join(" · ")}</p>}
      {provider.resources.length
        ? <ul>{provider.resources.map((resource) => <ResourceRow key={resource.resourceId} resource={resource} provider={provider} />)}</ul>
        : <p className="pane-quota__empty">{t.noResources}</p>}
    </section>
  );
}

function sourcePreference() {
  try { return localStorage.getItem("island-pane-quota-source") ?? "all"; } catch { return "all"; }
}

export function PaneQuotaPanel({ quota, share }: { quota: PaneQuotaController; share: PaneSharesController }) {
  const t = useTranslation().agent.paneQuota;
  const { sourceStatus, sourceDetail, lastSuccessfulSync, snapshot, loading, refresh, enabled, setEnabled } = quota;
  const groups = useMemo(() => groupPaneQuota(snapshot?.providers ?? []), [snapshot]);
  const synced = lastSuccessfulSync ? dateTime(new Date(lastSuccessfulSync).toISOString()) : "";
  const stale = sourceStatus !== "live" && snapshot !== null;
  const [sourceFilter, setSourceFilter] = useState(sourcePreference);
  const selectedSource = ["all", "local", "shared"].includes(sourceFilter) || share.sources.some((source) => source.id === sourceFilter) ? sourceFilter : "all";
  const showLocal = selectedSource === "all" || selectedSource === "local";
  const shared = selectedSource === "local" ? [] : share.sources.filter((source) => selectedSource === "all" || selectedSource === "shared" || selectedSource === source.id);
  return (
    <section className="pane-quota" aria-label={t.title}>
      <header className="pane-quota__head">
        <div>
          <strong>{t.title}</strong>
          <span>{t.local}{enabled && ` · ${sourceStatus === "live" ? t.live : stale ? t.cached : sourceDetail === "incompatible" ? t.incompatible : t.unavailable}`}</span>
        </div>
        <label><input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} /> {t.enableLocal}</label>
        <button type="button" onClick={() => void refresh()} disabled={!enabled || loading} aria-label={t.refresh} title={t.refresh}>
          <RefreshCw size={14} className={loading ? "pane-quota__spinning" : undefined} aria-hidden="true" />
        </button>
      </header>
      <label className="pane-quota__filter">
        <span>{t.sharing.source}</span>
        <select value={selectedSource} onChange={(event) => {
          const next = event.target.value;
          setSourceFilter(next);
          try { localStorage.setItem("island-pane-quota-source", next); } catch { /* current view still applies */ }
        }}>
          <option value="all">{t.sharing.all}</option>
          <option value="local">{t.local}</option>
          <option value="shared">{t.sharing.shared}</option>
          {share.sources.map((source) => <option key={source.id} value={source.id}>{source.label}</option>)}
        </select>
      </label>
      <div className="pane-quota__scroll">
        {showLocal && enabled && <>
          {stale && <p className="pane-quota__notice"><WifiOff size={13} aria-hidden="true" />{synced ? t.synced(synced) : t.never}</p>}
          <div className="pane-quota__grid">
            {groups.length ? groups.map((group) => <ProductGroup key={`${group.product}\0${group.plan ?? ""}`} sourceId="local" {...group} />)
              : <p className="pane-quota__empty">{loading ? "…" : t.noAccounts}</p>}
          </div>
        </>}
        {shared.map((source) => {
          const sourceGroups = groupPaneQuota(source.snapshot?.providers ?? []);
          const sync = source.lastSuccessfulSync ? dateTime(new Date(source.lastSuccessfulSync).toISOString()) : "";
          return <section className="pane-quota__source" key={source.id}>
            <p className="pane-quota__notice">{source.label} · {t.sharing.status[source.status] ?? t.sharing.error}{sync ? ` · ${t.synced(sync)}` : ""}</p>
            <div className="pane-quota__grid">
              {sourceGroups.map((group) => <ProductGroup key={`${group.product}\0${group.plan ?? ""}`} sourceId={source.id} {...group} />)}
            </div>
          </section>;
        })}
        <PaneShareSettings share={share} />
      </div>
    </section>
  );
}
