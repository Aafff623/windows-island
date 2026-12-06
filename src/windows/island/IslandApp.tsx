import { useEffect, useMemo, useRef } from "react";
import { visibleCollapsedSlots } from "../../features/appearance/collapsedLayout";
// First: the message panels it loads bring CSS that must come before the page panels' and the shell's.
import { quotaAlertText } from "../../features/agent-status/QuotaAlertPopup";
import { collapsedMessageText } from "../../features/messages/messagePreview";
import { useIslandNotices } from "./useIslandNotices";
// The page panels; before IslandShell so their CSS keeps its place in the cascade.
import { IslandPages } from "./IslandPages";
import { useTranslation } from "../../i18n";
import { useSettingsPresentation } from "../settings/useSettingsPresentation";
import { useSettingsNavigation } from "./useSettingsNavigation";
import { useIslandSettings } from "../../features/appearance/useIslandSettings";
import { useDocumentTheme } from "../../features/appearance/useDocumentTheme";
import { resolveSchemeColors } from "../../features/appearance/theme";
// Imported after the page panels so its CSS keeps its place in the cascade.
import { IslandShell } from "./IslandShell";
import type { TodoItem } from "../../features/todos/types";
import { useIslandWindow } from "./useIslandWindow";
import { getExpandedIslandHeight } from "./expandedHeight";
import { getIslandStageStyle } from "./stageStyle";
import { shapedSettings } from "../../features/appearance/islandShape";
import { useCollapsedTodo } from "./useCollapsedTodo";
import { useCollapsedWidthMotion } from "./useCollapsedWidthMotion";
import { useMessageNotice } from "./useMessageNotice";
import { useGameMode } from "./useGameMode";
import { useIslandKeyboard } from "./useIslandKeyboard";
import { useCtrlWheelPages, wheelPageOrder } from "./useCtrlWheelPages";
import { useIslandFeatures } from "./useIslandFeatures";
import { useIslandAgentAlerts } from "./useIslandAgentAlerts";
import { useIslandAgents } from "./useIslandAgents";
import { useQuotaAlert } from "../../features/agent-status/useQuotaAlert";
import { useAgentIndicator } from "./useAgentIndicator";
import { usageLineCount } from "../../features/agent-status/usage";
import { agentPresenceProviders } from "../../features/agent-status/nativeAgents";
import { useIslandNavigation } from "./useIslandNavigation";
import { useFileTransfer } from "../../features/file-transfer/useFileTransfer";
import { useIslandShelf } from "./useIslandShelf";
import { useIslandTodos } from "./useIslandTodos";
import { useIslandTucking } from "./useIslandTucking";
import { useIslandHover } from "./useIslandHover";
import { useIslandTranslation } from "./useIslandTranslation";
import { useMessageView } from "./useMessageView";
import { useSettingsPageHeight } from "./useSettingsPageHeight";
import { useIslandMemoryPressure } from "./useIslandMemoryPressure";
import { useIslandPickerOpen } from "../../lib/islandPicker";
import { TODO_DATE_PICKER_EXPANDED_ISLAND_HEIGHT } from "./layout";
import { IslandRecommendation } from "./IslandRecommendation";
import { PerformanceSampling } from "../../features/performance/PerformanceSampling";
import { CompactPerformance } from "../../features/performance/PerformancePanel";
// Must stay the last import: IslandApp.css overrides the feature styles above.
import "./IslandApp.css";

// Stands in for the todo list while todos are switched off, so the collapsed island shows none.
const NO_TODOS: TodoItem[] = [];

/**
 * The island window: puts the feature hooks together and hands their state to the shell and the
 * page panels. Each concern's wiring lives in its own use* hook next to this file; add new wiring
 * there rather than here, so parallel changes do not all meet in this file.
 */
export function IslandApp() {
  const t = useTranslation();
  const navigation = useIslandNavigation();
  const { mode, isTucked, page, setPage, collapseIsland, tuckIsland, revealIsland, minimizeToEdge, openIslandPage } = navigation;
  useIslandMemoryPressure(mode);
  const [settings, setSettings] = useIslandSettings();
  const performanceMode = !settings.performanceEnabled || isTucked ? "off" : mode === "expanded"
    ? page === "performance" ? "full" : "off"
    : settings.performanceCompact ? "compact" : "off";
  const fileTransfer = useFileTransfer();
  const { fileShelf, isShelfDropping } = useIslandShelf(settings, navigation);
  const seenReceive = useRef<string | null>(null);
  useEffect(() => {
    const receive = fileTransfer.snapshot.receive;
    if (!receive || receive.accepted || seenReceive.current === receive.sessionId) return;
    seenReceive.current = receive.sessionId;
    openIslandPage("shelf");
  }, [fileTransfer.snapshot.receive, openIslandPage]);
  const detachedSettings = useSettingsPresentation();
  const { openSettings, changePresentation } = useSettingsNavigation(openIslandPage, setPage);
  const { settingsContentHeight, reportSettingsHeight } = useSettingsPageHeight();
  // Quiet while a full-screen app (usually a game) is in front, if game mode asks for it.
  const game = useGameMode(settings, { mode, isTucked, tuckSource: navigation.tuckSource, collapseIsland, tuckForGame: navigation.tuckForGame, revealIsland });
  const notices = useIslandNotices(settings, { mode, isTucked, quiet: game.quiet });
  const { qqNotifications, wechatReminders, qqMail, telegram, preview, hasMessagePreview } = notices;
  const { agentStatus, agentSessions, listedAgentSessions, activeAgentSessionCount, unseenAgentSessions, agentRemoval, agentSession, runningAgents, agentUsages, alertUsages } =
    useIslandAgents(settings);
  const quotaAlert = useQuotaAlert(alertUsages, settings.agentStatusEnabled ? settings.agentQuotaAlertPercent : 0, {
    quiet: game.quiet,
    canPopUp: !game.quiet && mode === "collapsed" && !isTucked,
  });
  const { todos, activeTodoId, activeTodoIds, timer, timers, todoPageMode, todoListHeight, notebookProps } = useIslandTodos({ settings, navigation, quiet: game.quiet });

  const { agentVisualState, agentStatusLabel } = useAgentIndicator(agentStatus, settings, activeAgentSessionCount, agentSessions, t);

  const { messageSource, setMessageSource, openMessages } = useMessageView(qqMail.closeReader, openIslandPage);


  const { features, openEnabledPage } = useIslandFeatures({
    settings,
    qqEnabled: qqNotifications.snapshot.enabled,
    wechatEnabled: wechatReminders.snapshot.enabled,
    telegramEnabled: telegram.active,
    qqMail,
    page,
    hasBattery: false,
    messageSource,
    setPage,
    setMessageSource,
    openIslandPage,
  });
  const collapsed = mode === "collapsed" && !isTucked;
  const { collapsedTaskTitle, collapsedTodoCount, collapsedItem, peekedAgent, switchCollapsedItem, collapsedIslandWidth: collapsedWidthTarget, statusFit, idleDisplay, todoRotation, collapsedTimer } =
    useCollapsedTodo(
      settings.todoEnabled ? todos : NO_TODOS,
      settings.todoEnabled ? activeTodoId : null,
      settings.todoEnabled ? settings : { ...settings, showIdleTodoCount: false },
      !collapsed || !settings.showCollapsedText || hasMessagePreview,
      agentSession?.title ?? null,
      { agentActive: activeAgentSessionCount > 0 || agentVisualState === "running" || Boolean(agentStatus.others?.some((agent) => agent.phase === "running")),
        runningAgents, agentPeekAllowed: collapsed && !hasMessagePreview,
        timer: settings.todoEnabled ? timer : null,
        activeIds: settings.todoEnabled ? activeTodoIds : [], timers: settings.todoEnabled ? timers : [],
        // The extra is the source icon and the spacing round the sender's dot, or the code's button.
        notice: collapsed && preview ? { text: collapsedMessageText(preview, t.messages), extraWidth: preview.otpCode ? 140 : 30 } : null,
        alertText: quotaAlert ? quotaAlertText(quotaAlert, t.agent.quota) : null },
    );
  const notice = useMessageNotice(preview, settings, { mode, isTucked, quiet: game.quiet, collapsedIslandWidth: collapsedWidthTarget });
  const performanceWidth = performanceMode === "compact" ? Math.max(345, collapsedWidthTarget) : collapsedWidthTarget;
  const widthMotion = useCollapsedWidthMotion(notice.size?.width ?? performanceWidth, collapsed);
  const collapsedIslandWidth = widthMotion.width;
  useIslandTucking({
    settings,
    navigation,
    hasMessagePreview,
    activity: { agentVisualState, activeAgentSessionCount, collapsedItem, activeTodoId, timer },
    gameHolds: game.quiet || game.tuck,
    browserOnIslandMonitor: game.browserOnIslandMonitor,
  });
  const { alertedSession, approvals: agentApprovals, agentCardHeight } = useIslandAgentAlerts({
    sessions: agentSessions,
    unseen: unseenAgentSessions.keys,
    settings,
    enabled: features.agents && !game.quiet,
    mode,
    page,
    openIslandPage,
    collapseIsland,
  });
  const pickerOpen = useIslandPickerOpen();
  const agentPresence = page === "agents" ? agentPresenceProviders(settings) : [];
  const expandedIslandHeight = Math.max(pickerOpen && page === "todo" ? TODO_DATE_PICKER_EXPANDED_ISLAND_HEIGHT : 0, getExpandedIslandHeight({
    page,
    todoPageMode,
    todos,
    todoListHeight,
    messageSource,
    isReadingMail: qqMail.wantsTallPanel,
    maxPanelHeight: settings.maxPanelHeight,
    todoVisibleRows: settings.todoVisibleRows,
    agentVisibleRows: settings.agentVisibleRows,
    agentSessionView: settings.agentSessionView,
    fontScale: settings.islandFontPercent / 100,
    showAgentRings: agentPresence.length > 0 || (settings.agentShowUsage && usageLineCount(agentUsages) > 0),
    agentAlertRowHeight: agentCardHeight,
    settingsContentHeight,
  }));
  const scheme = useDocumentTheme(settings);
  const colors = useMemo(() => resolveSchemeColors(settings, scheme), [settings, scheme]);
  const stageStyle = useMemo(
    () => getIslandStageStyle(shapedSettings(settings), colors, collapsedIslandWidth, expandedIslandHeight, notice.size?.height),
    [collapsedIslandWidth, colors, expandedIslandHeight, settings, notice.size?.height],
  );


  const {
    isPositionDetached,
    nativeGlassState,
    minimizeIsland,
    startIslandDrag,
    resetIslandPosition,
  } = useIslandWindow({
    mode,
    isTucked,
    settings,
    setSettings,
    expandedIslandHeight,
    collapsedIslandWidth: widthMotion.hitWidth,
    notice: { ...notice.nativeNotice, width: notice.nativeNotice.width === null ? null : widthMotion.hitWidth },
    onCollapse: collapseIsland,
  });

  const tuckedHover = useIslandHover({
    settings,
    navigation,
    quiet: game.quiet,
    browserOnIslandMonitor: game.browserOnIslandMonitor,
    hasMessagePreview,
    namesAgent: settings.showCollapsedText && collapsedItem === "agent" && !quotaAlert,
    openEnabledPage,
  });

  useIslandKeyboard(collapseIsland);

  useCtrlWheelPages({
    enabled: settings.ctrlWheelPages,
    headerEnabled: settings.headerWheelPages,
    mode,
    page,
    pages: wheelPageOrder(settings.pageOrder, features, false),
    onPageChange: setPage,
  });

  const { openTranslator } = useIslandTranslation(
    settings.translationEnabled,
    features.translation,
    mode,
    page,
    openIslandPage,
    collapseIsland,
  );

  return (
    <main className={`stage stage--font-${settings.fontFamily}`} data-tone={colors.tone} style={stageStyle}>
      <PerformanceSampling mode={performanceMode} interval={settings.performanceIntervalMs} />
      <IslandShell
        qqMail={qqMail}
        qqNotifications={qqNotifications}
        wechatReminders={wechatReminders}
        telegram={telegram}
        onOpenMessages={openMessages}
        preview={preview}
        notice={notice.size}
        mode={mode}
        page={page}
        expandedHeight={expandedIslandHeight}
        material={settings.material}
        nativeGlassState={nativeGlassState}
        isTucked={isTucked}
        tuckStyle={settings.tuckStyle}
        topEdgeShoulders={settings.topEdgeShoulders}
        islandCornerShape={settings.islandCornerShape}
        positionLocked={settings.positionLocked}
        isDetached={isPositionDetached || settings.marginY > 0}
        islandShape={settings.islandShape}
        showTitle={settings.showTitle}
        widthMoving={widthMotion.enabled}
        brandText={idleDisplay.brand}
        pendingText={idleDisplay.pending}
        showCollapsedText={settings.showCollapsedText}
        collapsedTaskTitle={collapsedTaskTitle}
        todoRotation={todoRotation}
        todoTimer={settings.todoEnabled ? collapsedTimer : null}
        collapsedTodoCount={collapsedTodoCount}
        collapsedItem={collapsedItem}
        onSwitchCollapsedItem={switchCollapsedItem}
        collapsedOrder={settings.collapsedLayout}
        collapsedPerformance={performanceMode === "compact" && <CompactPerformance />}
        collapsedLayout={visibleCollapsedSlots(settings.collapsedLayout, [...settings.collapsedHidden,
          ...(statusFit.clock ? [] : ["clock" as const]), ...(statusFit.weather ? [] : ["weather" as const])])}
        pageOrder={settings.pageOrder}
        pageButtonStyle={settings.pageButtonStyle}
        onPageOrderChange={(pageOrder) => setSettings({ ...settings, pageOrder })}
        agentSession={peekedAgent ?? agentSession}
        activeAgentSessionCount={activeAgentSessionCount}
        agentVisualState={agentVisualState}
        agentStatusLabel={agentStatusLabel}
        features={features}
        shelfCount={null}
        quotaAlert={quotaAlert}
        onOpenPage={openEnabledPage}
        onWindowDragStart={startIslandDrag}
        onCollapse={collapseIsland}
        onResetPosition={resetIslandPosition}
        minimizesToTray={settings.minimizeAction === "tray"}
        onMinimize={settings.minimizeAction === "tray" ? minimizeIsland : minimizeToEdge}
        onOpenTranslator={settings.translationEnabled ? openTranslator : null}
        onOpenSettings={openSettings}
        onTuck={tuckIsland}
        onContextTuck={minimizeToEdge}
        onReveal={tuckedHover.hoverTucked}
        onClickTucked={tuckedHover.clickTucked}
        onPageChange={setPage}
      >
        <IslandPages
          agentPresence={agentPresence}
          page={page}
          mode={mode}
          settings={settings}
          onSettingsChange={setSettings}
          detachedSettings={detachedSettings}
          onDetachedSettingsChange={(value) => void changePresentation(value)}
          onSettingsHeight={reportSettingsHeight}
          features={features}
          qqMail={qqMail}
          qqNotifications={qqNotifications}
          wechatReminders={wechatReminders}
          telegram={telegram}
          messageSource={messageSource}
          openMessages={openMessages}
          agentSessions={listedAgentSessions}
          unseenAgentSessions={unseenAgentSessions}
          agentRemoval={agentRemoval}
          fileShelf={fileShelf}
          isShelfDropping={isShelfDropping}
          alertedSession={alertedSession}
          agentApprovals={agentApprovals}
          agentUsages={agentUsages}
          notebookProps={notebookProps}
        />
      </IslandShell>
      <IslandRecommendation manuallyOpened={navigation.hasOpenedManually} expanded={mode === "expanded"}
        settings={settings} onApply={setSettings} onClose={navigation.clearManualOpening} />
    </main>
  );
}
