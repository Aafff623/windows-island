import { useCallback, useEffect, useMemo, useState } from "react";
import { AppearanceSettingsPage } from "./AppearanceSettingsPage";
import { DEFAULT_SETTINGS_CATEGORY, settingsGroups, type SettingsCategory } from "./categories";
import { GeneralSettingsPage } from "./GeneralSettingsPage";
import { AgentSettingsPage } from "./AgentSettingsPage";
import { AgentConnectSettingsPage } from "./AgentConnectSettingsPage";
import { LayoutEditor } from "./LayoutEditor";
import { MessagesSettingsPage } from "./MessagesSettingsPage";
import { SETTINGS_FOCUS_STORAGE_KEY, takeFocusRequest, requestPanelPreview } from "./storage";
import { TodosSettingsPage } from "./TodosSettingsPage";
import { TranslationSettingsPage } from "./TranslationSettingsPage";
import { LlmSettingsPage } from "./LlmSettingsPage";
import { WebSearchSettingsPage } from "./WebSearchSettingsPage";
import { NetworkSettingsPage } from "./NetworkSettingsPage";
import { TransferSettingsPage } from "./TransferSettingsPage";
import { PerformanceSettingsPage } from "./PerformanceSettingsPage";
import { DEFAULT_SETTINGS, withAppearanceFrom } from "../../features/appearance/settings";
import { ResetAppearanceButton } from "../../features/appearance/ResetAppearanceButton";
import { withColorBackup } from "../../features/appearance/storage";
import type { IslandSettings } from "../../features/appearance/types";
import type { QQNotificationsController } from "../../features/messages/qq-notifications/QQNotifications";
import type { WeChatRemindersController } from "../../features/messages/wechat/WeChatReminders";
import { useSaveDirectorySetting } from "../../features/todos/useSaveDirectorySetting";
import { useLocale } from "../../i18n";
import { useCategoryTitle } from "./useCategoryTitle";
import { useSettingsSearch, type SettingsSearchTarget } from "./useSettingsSearch";

/**
 * Every settings page with its sidebar. Shown as a page of the island or in the
 * standalone settings window; the host owns the settings and where they are saved.
 */
export function SettingsPanel({
  settings,
  onSettingsChange,
  qqNotifications,
  wechatReminders,
  detached,
  onDetachedChange,
  onContentHeight,
}: {
  settings: IslandSettings;
  onSettingsChange: (settings: IslandSettings | ((current: IslandSettings) => IslandSettings)) => void;
  qqNotifications: QQNotificationsController;
  wechatReminders: WeChatRemindersController;
  /** Whether settings open in their own window (General → Separate settings window). */
  detached: boolean;
  onDetachedChange: (detached: boolean) => void;
  /** As a page of the island: told the height the open page needs, to size the island to it. */
  onContentHeight?: (height: number) => void;
}) {
  const { locale, setLocale } = useLocale();
  const setSettings = onSettingsChange;
  const saveDirectory = useSaveDirectorySetting();
  const [category, setCategory] = useState<SettingsCategory>(DEFAULT_SETTINGS_CATEGORY);
  const [searchTarget, setSearchTarget] = useState<SettingsSearchTarget | null>(null);
  const categoryTitle = useCategoryTitle();
  const categoryList = useMemo(() => settingsGroups().flatMap((group) => group.categories), []);

  const pageFor = (entry: SettingsCategory) => {
    return (
      <>
        {entry === "general" && (
          <GeneralSettingsPage
            locale={locale}
            settings={settings}
            detachedSettings={detached}
            onLocaleChange={setLocale}
            onSettingsChange={setSettings}
            onDetachedSettingsChange={onDetachedChange}
          />
        )}
        {entry === "appearance" && (
          <AppearanceSettingsPage settings={settings} onSettingsChange={setSettings} />
        )}
        {entry === "network" && <NetworkSettingsPage />}
        {entry === "todos" && (
          <TodosSettingsPage
            settings={settings}
            saveDirectory={saveDirectory}
            onSettingsChange={setSettings}
          />
        )}
        {entry === "messages" && (
          <MessagesSettingsPage settings={settings} qqNotifications={qqNotifications} wechatReminders={wechatReminders} onSettingsChange={setSettings} />
        )}
        {entry === "translation" && <TranslationSettingsPage settings={settings} onSettingsChange={setSettings} onOpenProviders={() => changeCategory("llm")} />}
        {entry === "llm" && <LlmSettingsPage />}
        {entry === "webSearch" && <WebSearchSettingsPage onOpenProviders={() => changeCategory("llm")} />}
        {entry === "performance" && <PerformanceSettingsPage settings={settings} onSettingsChange={setSettings} />}
        {entry === "transfer" && <TransferSettingsPage settings={settings} onSettingsChange={setSettings} />}
        {entry === "agents" && <AgentSettingsPage settings={settings} onSettingsChange={setSettings} onOpenConnect={() => setCategory("agentConnect")} />}
        {entry === "agentConnect" && <AgentConnectSettingsPage />}
      </>
    );
  };

  const search = useSettingsSearch({
    renderPage: pageFor,
    categories: categoryList,
    titleFor: categoryTitle,
    revision: settings,
    onOpen: (target) => {
      setSearchTarget(target);
      setCategory(target.category);
    },
  });
  const clearSearch = search.clear;

  const changeCategory = useCallback((next: SettingsCategory) => {
    setSearchTarget(null);
    clearSearch();
    setCategory(next);
  }, [clearSearch]);

  const activeCategory = categoryList.includes(category) ? category : DEFAULT_SETTINGS_CATEGORY;
  const highlightSaveDirectory = saveDirectory.highlight;

  // The island asks for the save path when an export has nowhere to go; it lives on the todos page.
  const focusSavePath = useCallback(() => {
    changeCategory("todos");
    highlightSaveDirectory();
  }, [changeCategory, highlightSaveDirectory]);
  // A part of the island (or the translation window) asked for one of the pages.
  const focusRequestedSection = useCallback(() => {
    const section = takeFocusRequest();
    if (section === "savePath") focusSavePath();
    if (section === "translation") changeCategory("translation");
    if (section === "llm") changeCategory("llm");
    if (section === "webSearch") changeCategory("webSearch");
    if (section === "mail") changeCategory("messages");
  }, [changeCategory, focusSavePath]);

  useEffect(() => {
    focusRequestedSection();
    const onRequest = (event: StorageEvent) => {
      if (event.key === SETTINGS_FOCUS_STORAGE_KEY && event.newValue !== null) focusRequestedSection();
    };
    window.addEventListener("storage", onRequest);
    return () => window.removeEventListener("storage", onRequest);
  }, [focusRequestedSection]);

  const resetAppearance = useCallback(() => {
    const next = withColorBackup(settings, withAppearanceFrom(settings, DEFAULT_SETTINGS));
    setSettings(next);
    if (next !== settings) requestPanelPreview("collapsed");
  }, [settings, setSettings]);

  return (
    <LayoutEditor
      key={activeCategory}
      category={activeCategory}
      sidebarMode={settings.settingsSidebarMode}
      onCategoryChange={changeCategory}
      onContentHeight={onContentHeight}
      titleAction={activeCategory === "appearance" && <ResetAppearanceButton onReset={resetAppearance} />}
      search={search}
      target={searchTarget}
    >
      {pageFor(activeCategory)}
    </LayoutEditor>
  );
}
