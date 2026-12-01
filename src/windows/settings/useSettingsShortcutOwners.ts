import type { IslandSettings } from "../../features/appearance/types";
import { APPROVAL_HOTKEYS } from "../../features/agent-status/approvals/api";
import type { TranslationSettings } from "../../features/translation/storage";
import { useTranslation } from "../../i18n";
import { collectShortcutOwners } from "./shortcutConflicts";
import { useNativePlugins } from "../../features/plugins/native";
import { useScreenshotSettings } from "../../features/screenshot/useScreenshotSettings";

/** Each shortcut page supplies the live settings it already uses; labels stay in this window layer. */
export function useSettingsShortcutOwners(settings: IslandSettings, translation: TranslationSettings) {
  const t = useTranslation();
  const screenshot = useScreenshotSettings();
  const screenshotEnabled = useNativePlugins().screenshot;
  const owners = collectShortcutOwners({
    translation: { id: "translation", label: t.settings.shortcuts.openTranslation, shortcut: translation.shortcut, enabled: settings.translationEnabled && translation.shortcutEnabled },
    // Approval keys must stay free for a future permission card, even when approval is currently off.
    approvals: APPROVAL_HOTKEYS.map((hotkey) => ({ id: `approval-${hotkey.action}`, label: t.settings.shortcuts.approval, shortcut: hotkey.shortcut })),
  });
  if (screenshotEnabled && screenshot.shortcutEnabled) owners.push({ id: "screenshot", label: t.screenshot.plugin.shortcut, shortcut: screenshot.shortcut });
  return owners;
}
