import type { IslandSettings } from "../../features/appearance/types";
import { SettingsRow } from "../../components/settings/SettingsRow";
import { SettingsLinkButton } from "../../components/settings/SettingsLinkButton";
import { useTranslation } from "../../i18n";
import { ModuleSwitchSection } from "./ModuleSwitchSection";
import { TranslationShortcutRows } from "../../features/translation/TranslationShortcutRows";
import { useTranslationSettings } from "../../features/translation/useTranslationSettings";
import { findShortcutOwner } from "./shortcutConflicts";
import { SettingsGroup } from "../../components/settings/SettingsGroup";
import { useSettingsShortcutOwners } from "./useSettingsShortcutOwners";
import { AiPromptSettings } from "./AiPromptSettings";

export function TranslationSettingsPage({
  settings,
  onSettingsChange,
  onOpenProviders,
}: {
  settings: IslandSettings;
  onSettingsChange: (settings: IslandSettings) => void;
  onOpenProviders: () => void;
}) {
  const t = useTranslation();
  const [translationSettings, setTranslationSettings] = useTranslationSettings();
  const owners = useSettingsShortcutOwners(settings, translationSettings);
  const takenBy = (shortcut: string) => findShortcutOwner(shortcut, owners, "translation");

  return (
    <>
      <ModuleSwitchSection
        label={t.settings.modules.translation}
        checked={settings.translationEnabled}
        onChange={(translationEnabled) => onSettingsChange({ ...settings, translationEnabled })}
      />
      {settings.translationEnabled && (
        <SettingsGroup title={t.translator.providersTitle} footer={t.translator.providersHint}>
          <SettingsRow
            title={t.translator.provider}
            description={t.translator.configureProvider}
            control={<SettingsLinkButton onClick={onOpenProviders}>{t.translator.providersTitle}</SettingsLinkButton>}
          />
        </SettingsGroup>
      )}
      {settings.translationEnabled && (
        <SettingsGroup title={t.settings.categories.shortcuts} footer={t.settings.shortcuts.globalHint}>
          <TranslationShortcutRows settings={translationSettings} onSettingsChange={setTranslationSettings} takenBy={takenBy} />
        </SettingsGroup>
      )}
      {settings.translationEnabled && <AiPromptSettings />}
    </>
  );
}
