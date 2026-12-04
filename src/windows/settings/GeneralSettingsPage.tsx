import { useTranslation, type LocaleCode } from "../../i18n";
import { SettingsGroup } from "../../components/settings/SettingsGroup";
import { SettingsRow } from "../../components/settings/SettingsRow";
import { SettingsSelect } from "../../components/settings/SettingsSelect";
import { BehaviorSettingsSection } from "../../features/appearance/BehaviorSettingsSection";
import { ExpandRows, GameModeRow, PositionRows, TuckRows } from "../../features/appearance/IslandBehaviorRows";
import { BrowserTuckRows } from "../../features/appearance/BrowserTuckRows";
import { KeepVisibleRows } from "../../features/appearance/KeepVisibleRows";
import type { IslandSettings } from "../../features/appearance/types";
import { requestIslandPositionReset } from "./storage";
import { useLaunchAtStartup } from "./useLaunchAtStartup";
import { ConfigTransferSection } from "../../features/config-transfer/ConfigTransferSection";
import { TrayIconRow } from "./TrayIconRow";

/**
 * Settings → General: how the island behaves, most used first (docs/design/settings.md): startup
 * and language; opening and closing; global shortcuts; the position; tucking to the edge, with
 * when not to under auto-tuck; game mode; backup and transfer. How it looks, tucked included, is
 * on appearance.
 */
export function GeneralSettingsPage({
  locale,
  settings,
  detachedSettings,
  onLocaleChange,
  onSettingsChange,
  onDetachedSettingsChange,
}: {
  locale: LocaleCode;
  settings: IslandSettings;
  detachedSettings: boolean;
  onLocaleChange: (locale: LocaleCode) => void;
  onSettingsChange: (settings: IslandSettings) => void;
  onDetachedSettingsChange: (detached: boolean) => void;
}) {
  const t = useTranslation();
  const [launchAtStartup, updateLaunchAtStartup, launchAtStartupDisabled, development] = useLaunchAtStartup();
  const rows = { settings, onSettingsChange };

  return (
    <>
      <BehaviorSettingsSection
        launchAtStartup={launchAtStartup}
        locale={locale}
        detachedSettings={detachedSettings}
        onDetachedSettingsChange={onDetachedSettingsChange}
        onLaunchAtStartupChange={updateLaunchAtStartup}
        launchAtStartupDisabled={launchAtStartupDisabled}
        development={development}
        onLocaleChange={onLocaleChange}
      >
        <SettingsRow
          title={t.settings.behavior.sidebarMode}
          description={t.settings.behavior.sidebarModeHint}
          control={<SettingsSelect
            value={settings.settingsSidebarMode}
            ariaLabel={t.settings.behavior.sidebarMode}
            options={[
              { value: "auto", label: t.settings.behavior.sidebarAuto },
              { value: "expanded", label: t.settings.behavior.sidebarExpanded },
              { value: "compact", label: t.settings.behavior.sidebarCompact },
            ]}
            onChange={(settingsSidebarMode) => onSettingsChange({ ...settings, settingsSidebarMode })}
          />}
        />
        <TrayIconRow />
      </BehaviorSettingsSection>
      <SettingsGroup title={t.settings.expand.title}>
        <ExpandRows {...rows} />
      </SettingsGroup>
      <SettingsGroup title={t.settings.position.title} footer={settings.positionLocked ? undefined : t.settings.position.moveHint}>
        <PositionRows {...rows} onResetPosition={requestIslandPositionReset} />
      </SettingsGroup>
      <SettingsGroup
        title={t.settings.expand.tuckTitle}
        footer={settings.autoTuck
          ? <>{t.settings.keepVisible.hint}<br />{t.settings.expand.tuckLookHint}</>
          : t.settings.expand.tuckLookHint}
      >
        <TuckRows {...rows} />
        <KeepVisibleRows {...rows} />
        <BrowserTuckRows {...rows} />
      </SettingsGroup>
      <SettingsGroup title={t.settings.layout.gameTitle}>
        <GameModeRow {...rows} />
      </SettingsGroup>
      <ConfigTransferSection />
    </>
  );
}
