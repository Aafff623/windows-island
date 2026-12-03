import { useState } from "react";
import { SettingsGroup } from "../../components/settings/SettingsGroup";
import { SettingsLinkButton } from "../../components/settings/SettingsLinkButton";
import { useTranslation } from "../../i18n";
import { DEFAULT_CHAT_PROMPT } from "../../features/ai/modes";
import { EDITABLE_AI_MODES, loadAiPrompts, saveAiPrompts } from "../../features/ai/prompts";
import "./AiPromptSettings.css";

export function AiPromptSettings() {
  const t = useTranslation();
  const [prompts, setPrompts] = useState(loadAiPrompts);
  const mode = EDITABLE_AI_MODES[0];
  const change = (value?: string) => {
    const next = { ...prompts, [mode]: value };
    if (saveAiPrompts(next)) setPrompts(next);
  };

  return (
    <SettingsGroup title={t.translator.systemPrompt}>
      <div className="ai-prompt-settings">
        <textarea aria-label={t.translator.aiChat} rows={6} maxLength={4000}
          value={prompts[mode] ?? DEFAULT_CHAT_PROMPT}
          onChange={(event) => change(event.currentTarget.value)} />
        <div className="ai-prompt-settings__actions">
          <SettingsLinkButton disabled={prompts[mode] === undefined} onClick={() => change()}>
            {t.translator.resetPrompt}
          </SettingsLinkButton>
        </div>
      </div>
    </SettingsGroup>
  );
}
