import { invoke } from "@tauri-apps/api/core";
import { getIdentifier } from "@tauri-apps/api/app";
import { listen } from "@tauri-apps/api/event";
import type { LocaleCode } from "../../i18n";
import { loadDetachedSettings, requestSettingsFocus, type SettingsFocusSection } from "./storage";

// Mirrors SETTINGS_OPEN_REQUESTED_EVENT in src-tauri/src/settings_window/mod.rs: the tray
// and other windows ask the island to open settings where the user keeps them.
export const SETTINGS_OPEN_REQUESTED_EVENT = "settings-open-requested";
export const DOCKED_SETTINGS_REQUESTED_EVENT = "docked-settings-requested";
/** Same-window request for the island to open settings using the saved presentation. */
export const OPEN_SETTINGS_PAGE_EVENT = "fly-island-open-settings-page";
// Mirrors src-tauri/src/tray.rs. Timeout fallback does not emit a saved preference.
export const TRAY_VISIBILITY_EVENT = "tray-visibility-changed";
export const TRAY_CHECK_UPDATES_EVENT = "tray-check-updates";

export async function isDevelopmentBuild() {
  return await getIdentifier() === "com.ainativeisland.app.dev";
}

export function setTrayLanguage(language: LocaleCode) {
  return invoke<void>("set_tray_language", { language });
}

export function setTrayVisible(visible: boolean) {
  return invoke<void>("set_tray_visible", { visible });
}

export function listenTrayVisibilityChanged(handler: (visible: boolean) => void) {
  return listen<boolean>(TRAY_VISIBILITY_EVENT, (event) => handler(event.payload));
}

export function listenTrayCheckUpdates(handler: () => void) {
  return listen(TRAY_CHECK_UPDATES_EVENT, handler);
}

const isMainWindow = new URLSearchParams(window.location.search).get("window") === null;

/**
 * Queues the destination before handing navigation to the island or its standalone window.
 */
export function openSettingsWindow(section?: SettingsFocusSection) {
  if (section) requestSettingsFocus(section);
  if (isMainWindow) {
    window.dispatchEvent(new Event(OPEN_SETTINGS_PAGE_EVENT));
    return;
  }
  const opened = loadDetachedSettings()
    ? openStandaloneSettingsWindow().catch((error) => {
      console.error("Failed to open standalone settings", error);
      return invoke<void>("request_docked_settings");
    })
    : invoke<void>("request_docked_settings");
  void opened.catch((error) => {
    console.error("Failed to open settings", error);
  });
}

/** Opens (or brings forward) the standalone settings window. */
export function openStandaloneSettingsWindow() {
  return invoke<void>("open_settings_window");
}

export function prepareStandaloneSettingsWindow() {
  return invoke<void>("prepare_settings_window");
}

/** Moves settings back into the island and closes the standalone window. */
export function dockSettingsWindow() {
  return invoke<void>("dock_settings_window");
}

export function listenSettingsOpenRequested(handler: () => void) {
  return listen(SETTINGS_OPEN_REQUESTED_EVENT, handler);
}

export function listenDockedSettingsRequested(handler: () => void) {
  return listen(DOCKED_SETTINGS_REQUESTED_EVENT, handler);
}

/** Draws this window's title bar and background in the page's colour scheme (settings_window/mod.rs). */
export function setSettingsWindowTheme(dark: boolean) {
  return invoke<void>("set_settings_window_theme", { dark });
}

/** Shows this window, which a fresh open creates hidden until the page has painted. */
export function showSettingsWindow() {
  return invoke("show_settings_window");
}

export function readLaunchAtStartup() {
  return invoke<boolean>("get_launch_at_startup");
}

export function readLaunchAtStartupDisabled() {
  return invoke<boolean>("is_launch_at_startup_disabled");
}

export function saveLaunchAtStartup(enabled: boolean) {
  return invoke("set_launch_at_startup", { enabled });
}

/** Quits the island, as the tray menu's Quit does. */
export function quitIsland() {
  return invoke<void>("quit_island");
}
