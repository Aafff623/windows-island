import { useEffect, useRef, useState } from "react";
import { SettingsLinkButton } from "../../components/settings/SettingsLinkButton";
import { useTranslation } from "../../i18n";
import { IslandPreview } from "../appearance/IslandPreview";
import type { IslandSettings } from "../appearance/types";
import { RECOMMENDED_APPEARANCE, snapshotAppearance } from "./recommendedPreset";
import { loadRecommendation, saveRecommendation } from "./recommendedStorage";
import "./RecommendedAppearance.css";

export function RecommendedAppearance({ settings, onApply, onClose }: {
  settings: IslandSettings;
  onApply: (patch: Partial<IslandSettings>) => void;
  onClose: () => void;
}) {
  const t = useTranslation().fileSearch.recommendation;
  const dialog = useRef<HTMLDialogElement>(null);
  const [preview, setPreview] = useState(true);
  const [error, setError] = useState(false);
  const decision = loadRecommendation();
  useEffect(() => { dialog.current?.showModal(); }, []);

  function dismiss() {
    if (!decision && !saveRecommendation({ choice: "skipped" })) { setError(true); return; }
    onClose();
  }

  function apply() {
    const previous = decision?.choice === "applied" ? decision.previous : snapshotAppearance(settings);
    if (!saveRecommendation({ choice: "applied", previous })) { setError(true); return; }
    onApply(RECOMMENDED_APPEARANCE);
    onClose();
  }

  function restore() {
    if (decision?.choice !== "applied") return;
    if (!saveRecommendation({ choice: "skipped" })) { setError(true); return; }
    onApply(decision.previous);
    onClose();
  }

  return (
    <dialog ref={dialog} className="recommended-appearance" aria-label={t.title}
      onCancel={(event) => { event.preventDefault(); dismiss(); }} onClick={(event) => event.stopPropagation()}>
      <h2>{t.title}</h2>
      <p>{t.hint}</p>
      <SettingsLinkButton onClick={() => setPreview((value) => !value)}>{preview ? t.current : t.recommended}</SettingsLinkButton>
      <IslandPreview settings={preview ? { ...settings, ...RECOMMENDED_APPEARANCE } : settings} />
      {error && <p role="alert">{t.error}</p>}
      <footer>
        <SettingsLinkButton onClick={dismiss}>{t.keep}</SettingsLinkButton>
        {decision?.choice === "applied" && <SettingsLinkButton onClick={restore}>{t.restore}</SettingsLinkButton>}
        <SettingsLinkButton onClick={apply}>{t.apply}</SettingsLinkButton>
      </footer>
    </dialog>
  );
}
