import type { SessionRemoval } from "../../features/agent-status/useHiddenSessions";
import { lazy, Suspense, type ReactNode } from "react";
import { MessagesPanel } from "../../features/messages/Messages";
import { AuthenticatorPanel } from "../../features/authenticator/AuthenticatorPanel";
import type { useQQNotifications } from "../../features/messages/qq-notifications/QQNotifications";
import type { useWeChatReminders } from "../../features/messages/wechat/WeChatReminders";
import type { TelegramNotificationsController } from "../../features/messages/telegram/useTelegramNotifications";
import type { useMail } from "../../features/messages/mail/MailPanel";
import { TodoNotebook } from "../../features/todos/TodoNotebook";
import type { useTodos } from "../../features/todos/useTodos";
import { openSettingsWindow } from "../settings/api";
import { SettingsPanel } from "../settings/SettingsPanel";
import "../settings/IslandSettingsPage.css";
import { AiPanel } from "../../features/ai/AiPanel";
import { openExpandedAssistantWindow } from "../../features/translation/api";
import { AgentSessionsPanel } from "../../features/agent-status/AgentSessionsPanel";
import type { AgentProvider, AgentSessionSummary } from "../../features/agent-status/api";
import type { UnseenSessions } from "../../features/agent-status/useUnseenSessions";
import type { AgentUsages } from "../../features/agent-status/usage";
import type { IslandSettings } from "../../features/appearance/types";
import { TransferPanel } from "../../features/file-transfer/TransferPanel";
import { getTodoScrollStartRows } from "./layout";
import type { useIslandAgentAlerts } from "./useIslandAgentAlerts";
import type { useIslandFeatures } from "./useIslandFeatures";
import type { FileShelfController } from "../../features/file-shelf/useFileShelf";
import type { useIslandNavigation } from "./useIslandNavigation";
import type { useMessageView } from "./useMessageView";
import { PerformancePanel } from "../../features/performance/PerformancePanel";

type MessageView = ReturnType<typeof useMessageView>;
type AgentAlerts = ReturnType<typeof useIslandAgentAlerts>;
const FileSearchPanel = lazy(() => import("../../features/file-search/FileSearchPanel").then(({ FileSearchPanel }) => ({ default: FileSearchPanel })));

type IslandPagesProps = {
  page: ReturnType<typeof useIslandNavigation>["page"];
  mode: ReturnType<typeof useIslandNavigation>["mode"];
  settings: IslandSettings;
  onSettingsChange: (settings: IslandSettings | ((current: IslandSettings) => IslandSettings)) => void;
  /** Whether settings open in their own window (then this page is not used). */
  detachedSettings: boolean;
  onDetachedSettingsChange: (detached: boolean) => void;
  /** The height the open settings page needs (useSettingsPageHeight). */
  onSettingsHeight: (height: number) => void;
  features: ReturnType<typeof useIslandFeatures>["features"];
  qqMail: ReturnType<typeof useMail>;
  qqNotifications: ReturnType<typeof useQQNotifications>;
  wechatReminders: ReturnType<typeof useWeChatReminders>;
  telegram: TelegramNotificationsController;
  messageSource: MessageView["messageSource"];
  openMessages: MessageView["openMessages"];
  agentSessions: AgentSessionSummary[];
  agentPresence: readonly AgentProvider[];
  unseenAgentSessions: UnseenSessions;
  agentRemoval: SessionRemoval;
  alertedSession: AgentAlerts["alertedSession"];
  agentApprovals: AgentAlerts["approvals"];
  agentUsages: AgentUsages;
  notebookProps: ReturnType<typeof useTodos>["notebookProps"];
  fileShelf: FileShelfController;
  isShelfDropping: boolean;
};

/** The expanded island's core page panels; the one for `page` shows. */
export function IslandPages({
  page,
  mode,
  settings,
  onSettingsChange,
  detachedSettings,
  onDetachedSettingsChange,
  onSettingsHeight,
  features,
  qqMail,
  qqNotifications,
  wechatReminders,
  telegram,
  messageSource,
  openMessages,
  agentSessions,
  agentPresence,
  unseenAgentSessions,
  agentRemoval,
  alertedSession,
  agentApprovals,
  agentUsages,
  notebookProps,
  fileShelf,
  isShelfDropping,
}: IslandPagesProps): ReactNode {
  return (
    <Suspense fallback={null}>
      {page === "settings" && (
        <div className="island-settings">
          <SettingsPanel
            settings={settings}
            onSettingsChange={onSettingsChange}
            qqNotifications={qqNotifications}
            wechatReminders={wechatReminders}
            detached={detachedSettings}
            onDetachedChange={onDetachedSettingsChange}
            onContentHeight={onSettingsHeight}
          />
        </div>
      )}
      {page === "qq" && (
        <div className="message-panel">
          <MessagesPanel qqMail={qqMail} qqNotifications={qqNotifications} wechatReminders={wechatReminders} telegram={telegram} source={messageSource} enabledSources={features} onSourceChange={openMessages} onOpenMailSettings={() => openSettingsWindow("mail")} />
        </div>
      )}
      {page === "authenticator" && mode === "expanded" && <div className="message-panel"><AuthenticatorPanel /></div>}
      {page === "file-search" && mode === "expanded" && <FileSearchPanel />}
      {features.performance && page === "performance" && mode === "expanded" && <PerformancePanel settings={settings}
        onChoose={(kind, id) => onSettingsChange(current => ({ ...current, performanceDevices: { ...current.performanceDevices, [kind]: id } }))} />}
      {page === "agents" && (
        <AgentSessionsPanel sessions={agentSessions} view={settings.agentSessionView} sort={settings.agentSessionSort} group={settings.agentSessionGroup} archiveMotion={settings.agentArchiveMotion} cardEffects={settings.agentCardEffects} hostDisplay={settings.agentHostDisplay} showElapsed={settings.agentShowElapsed} showModel={settings.agentShowModel} showActivity={settings.agentShowActivity} unseen={unseenAgentSessions} removal={agentRemoval} reveal={alertedSession} showUsage={settings.agentShowUsage} usages={agentUsages} approvals={agentApprovals} presence={agentPresence} providerColumns />
      )}
      {page === "translation" && (
        <div className="island-ai-page">
          <AiPanel variant="island" isOpen={mode === "expanded"} onExpand={openExpandedAssistantWindow} onOpenSettings={() => openSettingsWindow("llm")}
            onOpenSearchSettings={() => openSettingsWindow("webSearch")} />
        </div>
      )}
      {page === "shelf" && <TransferPanel shelf={fileShelf} isDropTarget={isShelfDropping} revealOnDoubleClick={settings.shelfDoubleClick === "reveal"} />}
      {page === "todo" && (
        <TodoNotebook
          {...notebookProps}
          enableTodoReorder={settings.enableTodoReorder}
          scrollStartRows={getTodoScrollStartRows(settings.maxPanelHeight)}
        />
      )}
    </Suspense>
  );
}
