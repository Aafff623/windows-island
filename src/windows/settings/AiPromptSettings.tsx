import { useState } from "react";
import { SettingsGroup } from "../../components/settings/SettingsGroup";
import { SettingsLinkButton } from "../../components/settings/SettingsLinkButton";
import { useTranslation } from "../../i18n";
import { modeById } from "../../features/ai/modes";
import { EDITABLE_AI_MODES, loadAiPrompts, saveAiPrompts } from "../../features/ai/prompts";
import "./AiPromptSettings.css";

export function AiPromptSettings() {
  const t = useTranslation();
  const [prompts, setPrompts] = useState(loadAiPrompts);
  const change = (mode: (typeof EDITABLE_AI_MODES)[number], value?: string) => {
    const next = { ...prompts, [mode]: value };
    if (saveAiPrompts(next)) setPrompts(next);
  };

  return (
    <SettingsGroup title={t.translator.systemPrompt}>
      {EDITABLE_AI_MODES.map((mode) => (
        <div className="ai-prompt-settings" key={mode}>
          <label htmlFor={`ai-prompt-${mode}`}>{t.translator[mode]}</label>
          <SettingsLinkButton disabled={prompts[mode] === undefined} onClick={() => change(mode)}>
            {t.translator.resetPrompt}
          </SettingsLinkButton>
          <textarea id={`ai-prompt-${mode}`} rows={3} maxLength={4000}
            value={prompts[mode] ?? modeById(mode).systemPrompt}
            onChange={(event) => change(mode, event.currentTarget.value)} />
        </div>
      ))}
    </SettingsGroup>
  );
}
