import { useState, useSyncExternalStore } from "react";
import { SettingsDialog } from "../../components/settings/SettingsDialog";
import { SettingsLinkButton } from "../../components/settings/SettingsLinkButton";
import { useTranslation } from "../../i18n";
import { IslandPreview } from "../appearance/IslandPreview";
import type { IslandSettings } from "../appearance/types";
import { RECOMMENDED_APPEARANCE } from "./recommendedPreset";
import { commitRecommendation, recommendationChoice, subscribeRecommendation } from "./recommendedStorage";
import "./RecommendedAppearance.css";

export function RecommendedAppearance({ settings, onApply, onClose, automatic = false }: {
  settings: IslandSettings;
  onApply: (next: IslandSettings) => void;
  onClose: () => void;
  automatic?: boolean;
}) {
  const t = useTranslation().fileSearch.recommendation;
  const [preview, setPreview] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const choice = useSyncExternalStore(subscribeRecommendation, recommendationChoice);

  const submit = async (action: Parameters<typeof commitRecommendation>[0]) => {
    if (busy) return;
    setBusy(true);
    setError(false);
    try {
      const result = await commitRecommendation(action, automatic);
      if (!result) { setError(true); return; }
      if (result.settings) onApply(result.settings);
      onClose();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };
  const dismiss = () => void submit("dismiss");

  return (
    <SettingsDialog title={t.title} className="recommended-appearance" onClose={dismiss} actions={<>
      {choice === "applied" && <SettingsLinkButton disabled={busy} onClick={() => void submit("restore")}>{t.restore}</SettingsLinkButton>}
      <SettingsLinkButton disabled={busy} onClick={dismiss}>{t.keep}</SettingsLinkButton>
      <button className="settings-dialog__primary" type="button" disabled={busy} onClick={() => void submit("apply")}>{t.apply}</button>
    </>}>
      <p className="recommended-appearance__hint">{t.hint}</p>
      <div className="recommended-appearance__preview">
        <div className="recommended-appearance__choices" role="group" aria-label={t.title}>
          <button type="button" aria-pressed={preview} onClick={() => setPreview(true)}>{t.recommended}</button>
          <button type="button" aria-pressed={!preview} onClick={() => setPreview(false)}>{t.current}</button>
        </div>
        <IslandPreview compact settings={preview ? { ...settings, ...RECOMMENDED_APPEARANCE } : settings} />
      </div>
      {error && <p className="recommended-appearance__error" role="alert">{t.error}</p>}
    </SettingsDialog>
  );
}
