import { useState, type ComponentProps } from "react";
import { Gauge, MessageSquare } from "lucide-react";
import { useTranslation } from "../../i18n";
import { AgentSessionsPanel } from "./AgentSessionsPanel";
import { PaneQuotaPanel } from "./PaneQuotaPanel";
import type { PaneQuotaController } from "./usePaneQuota";
import { usePaneShares } from "./usePaneShares";
import "./AgentPage.css";

const VIEW_KEY = "island-agent-page-view";

export function AgentPage({ quota, ...props }: ComponentProps<typeof AgentSessionsPanel> & { quota: PaneQuotaController }) {
  const t = useTranslation().agent.paneQuota;
  const [view, setView] = useState<"sessions" | "quota">(() => {
    try { return localStorage.getItem(VIEW_KEY) === "quota" ? "quota" : "sessions"; } catch { return "sessions"; }
  });
  const choose = (next: "sessions" | "quota") => {
    setView(next);
    try { localStorage.setItem(VIEW_KEY, next); } catch { /* current view still applies */ }
  };
  const showingAlert = Boolean(props.reveal || props.approvals?.current);
  const shown = showingAlert ? "sessions" : view;
  return (
    <div className="agent-page">
      {!showingAlert && (
        <div className="agent-page__switch" role="tablist" aria-label={t.title}>
          <button type="button" role="tab" aria-selected={shown === "sessions"} onClick={() => choose("sessions")}>
            <MessageSquare size={12} aria-hidden="true" />{t.tabSessions}
          </button>
          <button type="button" role="tab" aria-selected={shown === "quota"} onClick={() => choose("quota")}>
            <Gauge size={12} aria-hidden="true" />{t.tabQuota}
          </button>
        </div>
      )}
      <div className="agent-page__body">
        {shown === "sessions" ? <AgentSessionsPanel {...props} /> : <QuotaView quota={quota} />}
      </div>
    </div>
  );
}

function QuotaView({ quota }: { quota: PaneQuotaController }) {
  return <PaneQuotaPanel quota={quota} share={usePaneShares()} />;
}
