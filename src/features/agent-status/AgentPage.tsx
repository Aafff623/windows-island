import { useState, type ComponentProps } from "react";
import { Gauge, MessageSquare } from "lucide-react";
import { useTranslation } from "../../i18n";
import { AgentSessionsPanel } from "./AgentSessionsPanel";
import { PaneQuotaPanel } from "./PaneQuotaPanel";
import "./AgentPage.css";

const VIEW_KEY = "island-agent-page-view";

export function AgentPage(props: ComponentProps<typeof AgentSessionsPanel>) {
  const t = useTranslation().agent.paneQuota;
  const [view, setView] = useState<"sessions" | "quota">(() => {
    try { return localStorage.getItem(VIEW_KEY) === "quota" ? "quota" : "sessions"; } catch { return "sessions"; }
  });
  const choose = (next: "sessions" | "quota") => {
    setView(next);
    try { localStorage.setItem(VIEW_KEY, next); } catch { /* current view still applies */ }
  };
  const approval = Boolean(props.approvals?.current);
  const shown = approval ? "sessions" : view;
  return (
    <div className="agent-page">
      {!props.reveal && !approval && (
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
        {shown === "sessions" ? <AgentSessionsPanel {...props} /> : <PaneQuotaPanel />}
      </div>
    </div>
  );
}
