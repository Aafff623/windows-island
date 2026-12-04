import { useId, type RefObject } from "react";
import { ChevronDown, Cpu, Globe2, Languages, Lightbulb, Send, Square } from "lucide-react";
import { useTranslation } from "../../i18n";
import { AiSearchStatus } from "./AiSearchStatus";
import type { LlmProvider } from "./providers";
import "./AiComposer.css";

export function AiComposer({ input, inputRef, focusInput, busy, listening, error, searching, provider, providers,
  onProvider, onInput, canRetry, onSend, onStop, setupLabel, onOpenSettings, onOpenSearchSettings }: {
  input: string;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  focusInput: () => void;
  busy: boolean;
  listening: boolean;
  error: string;
  searching: boolean;
  provider: LlmProvider | null;
  providers: LlmProvider[];
  onProvider: (id: string) => void;
  onInput: (value: string) => void;
  canRetry: boolean;
  onSend: (retry: boolean) => void;
  onStop: () => void;
  setupLabel?: string;
  onOpenSettings: () => void;
  onOpenSearchSettings?: () => void;
}) {
  const t = useTranslation();
  const text = t.translator;
  const hintId = useId();
  const shortcuts = [
    { id: "translate", Icon: Languages, label: text.translate, hint: text.translateCardHint, prompt: text.translatePrompt },
    { id: "explain", Icon: Lightbulb, label: text.explainAction, hint: text.explainCardHint, prompt: text.explainPrompt },
  ];
  const applyShortcut = (prompt: string) => {
    const previous = shortcuts.find((shortcut) => input.startsWith(shortcut.prompt));
    const draft = previous ? input.slice(previous.prompt.length) : input;
    onInput(prompt + draft);
    focusInput();
  };
  const canSend = Boolean((input.trim() || canRetry) && listening && !setupLabel && !busy);
  const submit = () => { if (canSend) onSend(canRetry); };

  return (
    <div className="ai-panel__composer">
      <textarea ref={inputRef} className="ai-panel__input" value={input} rows={2}
        aria-label={text.inputLabel} placeholder={text.ask}
        onChange={(event) => onInput(event.target.value)}
        onKeyDown={(event) => {
          if (!event.nativeEvent.isComposing && event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            submit();
          }
        }} />
      {error && <p className="ai-panel__error" role="alert">{error}</p>}
      {setupLabel && <div className="ai-panel__setup">
        <span>{setupLabel}</span>
        <button type="button" onClick={onOpenSettings}>{text.configureProvider}</button>
      </div>}
      <div className="ai-panel__actions">
        <div className="ai-panel__tools-row">
          <div className="ai-panel__shortcuts" role="group" aria-label={text.promptCards}>
            {shortcuts.map(({ id, Icon, label, hint, prompt }) => (
              <div key={id} className="ai-panel__shortcut">
                <button type="button" onClick={() => applyShortcut(prompt)} aria-describedby={`${hintId}-${id}`}>
                  <Icon size={14} aria-hidden="true" />{label}
                </button>
                <span id={`${hintId}-${id}`} className="ai-panel__shortcut-hint" role="tooltip">{hint}</span>
              </div>
            ))}
          </div>
          {searching
            ? <span className="ai-search-status" data-state="searching" role="status"><Globe2 size={14} aria-hidden="true" />{t.settings.webSearch.searching}</span>
            : <AiSearchStatus onOpenSettings={onOpenSearchSettings} />}
        </div>
        <div className="ai-panel__delivery">
          {provider && <label className="ai-panel__provider" title={`${provider.name} · ${provider.model}`}>
            <Cpu size={14} aria-hidden="true" />
            <select aria-label={text.provider} value={provider.id} disabled={busy} onChange={(event) => onProvider(event.target.value)}>
              {providers.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.model}</option>)}
            </select>
            <ChevronDown size={12} aria-hidden="true" />
          </label>}
          {busy
            ? <button type="button" className="ai-panel__primary ai-panel__primary--stop" onClick={onStop}><Square size={13} aria-hidden="true" />{text.stop}</button>
            : <button type="button" className="ai-panel__primary" onClick={submit} disabled={!canSend}>
              {canRetry ? t.common.retry : text.send}<Send size={13} aria-hidden="true" />
            </button>}
        </div>
      </div>
    </div>
  );
}
