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
  const [mode, setMode] = useState<(typeof EDITABLE_AI_MODES)[number]>("translate");
  const change = (mode: (typeof EDITABLE_AI_MODES)[number], value?: string) => {
    const next = { ...prompts, [mode]: value };
    if (saveAiPrompts(next)) setPrompts(next);
  };

  return (
    <SettingsGroup title={t.translator.systemPrompt}>
      <div className="ai-prompt-settings">
        <div className="ai-prompt-settings__modes" role="group" aria-label={t.translator.systemPrompt}>
          {EDITABLE_AI_MODES.map((item) => (
            <button type="button" key={item} aria-pressed={mode === item} onClick={() => setMode(item)}>
              {t.translator[item]}
            </button>
          ))}
        </div>
        <textarea aria-label={t.translator[mode]} rows={6} maxLength={4000}
          value={prompts[mode] ?? modeById(mode).systemPrompt}
          onChange={(event) => change(mode, event.currentTarget.value)} />
        <div className="ai-prompt-settings__actions">
          <SettingsLinkButton disabled={prompts[mode] === undefined} onClick={() => change(mode)}>
            {t.translator.resetPrompt}
          </SettingsLinkButton>
        </div>
      </div>
    </SettingsGroup>
  );
}
