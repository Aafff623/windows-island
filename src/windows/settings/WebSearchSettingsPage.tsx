import { useState } from "react";
import { Search } from "lucide-react";
import { SettingsGroup } from "../../components/settings/SettingsGroup";
import { SettingsLinkButton } from "../../components/settings/SettingsLinkButton";
import { SettingsToggleRow } from "../../components/settings/SettingsToggleRow";
import { useLlmSettings } from "../../features/ai/useLlmSettings";
import {
  loadWebSearchSettings, saveWebSearchSettings, type SearchProvider, type WebSearchSettings,
} from "../../features/web-search/settings";
import { useTranslation } from "../../i18n";
import { WebSearchSourceSettings } from "./WebSearchSourceSettings";
import "./WebSearchSettingsPage.css";

export function WebSearchSettingsPage({ onOpenProviders }: { onOpenProviders?: () => void }) {
  const t = useTranslation().settings.webSearch;
  const [llm] = useLlmSettings();
  const [settings, setSettings] = useState(loadWebSearchSettings);
  const [saveFailed, setSaveFailed] = useState(false);

  const update = (next: WebSearchSettings) => {
    const saved = saveWebSearchSettings(next);
    setSaveFailed(!saved);
    if (saved) setSettings(next);
  };

  const move = (provider: SearchProvider, direction: -1 | 1) => {
    const order = [...settings.order];
    const index = order.indexOf(provider);
    const nextIndex = index + direction;
    if (index < 0 || nextIndex < 0 || nextIndex >= order.length) return;
    [order[index], order[nextIndex]] = [order[nextIndex], order[index]];
    update({ ...settings, order });
  };

  return (
    <div className="web-search-settings">
      <SettingsGroup footer={t.privacyHint}>
        <SettingsToggleRow title={t.permission} description={t.permissionHint} checked={settings.enabled}
          onChange={(enabled) => update({ ...settings, enabled })} />
      </SettingsGroup>
      <SettingsGroup footer={t.setupHint}>
        {onOpenProviders && <div className="web-search-source__buttons">
          <SettingsLinkButton onClick={onOpenProviders}>{t.openLlmSettings}</SettingsLinkButton>
        </div>}
      </SettingsGroup>
      {saveFailed && <p className="web-search-settings__notice" data-error role="alert">{t.saveFailure}</p>}
      <SettingsGroup title={t.priority} icon={<Search size={15} aria-hidden="true" />} footer={t.priorityHint}>
        {settings.order.map((provider, index) => (
          <WebSearchSourceSettings key={provider} provider={provider} settings={settings} llm={llm}
            canMoveUp={index > 0} canMoveDown={index < settings.order.length - 1}
            onMove={(direction) => move(provider, direction)}
            onEnabled={(enabled) => update({
              ...settings,
              enabledSources: enabled
                ? [...settings.enabledSources, provider] : settings.enabledSources.filter((item) => item !== provider),
            })}
            onCredentialChange={(deepseekProviderId) => update({ ...settings, deepseekProviderId })}
          />
        ))}
      </SettingsGroup>
    </div>
  );
}
