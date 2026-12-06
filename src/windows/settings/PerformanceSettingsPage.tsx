import { SettingsGroup } from "../../components/settings/SettingsGroup";
import { SettingsRow } from "../../components/settings/SettingsRow";
import { SettingsSelect } from "../../components/settings/SettingsSelect";
import { SettingsToggleRow } from "../../components/settings/SettingsToggleRow";
import { useTranslation } from "../../i18n";
import type { IslandSettings } from "../../features/appearance/types";
import { PERFORMANCE_INTERVALS } from "../../features/performance/model";

export function PerformanceSettingsPage({ settings, onSettingsChange }: {
  settings: IslandSettings; onSettingsChange: (settings: IslandSettings) => void;
}) {
  const { performance: text } = useTranslation();
  const update = (patch: Partial<IslandSettings>) => onSettingsChange({ ...settings, ...patch });
  const disabled = !settings.performanceEnabled;
  return <SettingsGroup title={text.title} footer={text.choices}>
    <SettingsToggleRow title={text.enabled} checked={!disabled} onChange={performanceEnabled => update({ performanceEnabled })} />
    <SettingsRow title={text.interval} disabled={disabled} control={<SettingsSelect ariaLabel={text.interval} disabled={disabled}
      value={String(settings.performanceIntervalMs)} onChange={value => update({ performanceIntervalMs: Number(value) })}
      options={PERFORMANCE_INTERVALS.map(ms => ({ value: String(ms), label: text.seconds(ms / 1000) }))} />} />
    <SettingsToggleRow title={text.compact} disabled={disabled} checked={settings.performanceCompact}
      onChange={performanceCompact => update({ performanceCompact })} />
    <SettingsToggleRow title={text.animate} disabled={disabled} checked={settings.performanceAnimate}
      onChange={performanceAnimate => update({ performanceAnimate })} />
  </SettingsGroup>;
}
