import { useId, useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { Check, ChevronDown, Clipboard, Copy, ExternalLink, Globe2, LoaderCircle, Send, Square, Trash2 } from "lucide-react";
import { isTauri } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useTranslation } from "../../i18n";
import { SEARCH_PROVIDER_NAMES } from "../web-search/settings";
import type { ChatMessage } from "./api";
import type { AiMode } from "./modes";
import type { UsedSource } from "./useAssistantTurn";
import { AiMarkdown } from "./AiMarkdown";
import { AiSearchStatus } from "./AiSearchStatus";
import "./AiWebSources.css";

type WorkspaceProps = {
  mode: AiMode;
  variant: "island" | "window";
  input: string;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  busy: boolean;
  listening: boolean;
  error: string;
  searching: boolean;
  sources: UsedSource[];
  toolNames: string[];
  messages: ChatMessage[];
  output: string;
  analysis: string;
  analysisOpen: boolean;
  onToggleAnalysis: () => void;
  onInput: (value: string) => void;
  onPaste: () => void;
  onClear: () => void;
  onCopy: () => void;
  didCopy: boolean;
  canCopy: boolean;
  canRetryChat: boolean;
  onSend: (retry: boolean) => void;
  onStop: () => void;
  canClear: boolean;
  setupLabel?: string;
  onOpenSettings: () => void;
  onOpenSearchSettings?: () => void;
  languagePair?: ReactNode;
};

export function AiWorkspace({
  mode, variant, input, inputRef, busy, listening, error, searching, sources, toolNames, messages, output, analysis, analysisOpen,
  onToggleAnalysis, onInput, onPaste, onClear, onCopy, didCopy, canCopy, canRetryChat, onSend, onStop,
  canClear, setupLabel, onOpenSettings, onOpenSearchSettings, languagePair,
}: WorkspaceProps) {
  const t = useTranslation();
  const text = t.translator;
  const resultsRef = useRef<HTMLDivElement>(null);
  const followOutput = useRef(true);
  const usedTabPaste = useRef(false);
  const outputHeading = useId();
  const translation = mode.outputKind === "translation";
  const conversation = mode.supportsConversation;
  const submitLabel = translation ? text.translate : mode.id === "explain" ? text.explainAction : text.send;
  const copyLabel = didCopy ? text.copied : translation ? text.copy : t.clipboard.copy;
  const clearLabel = translation ? text.clearSource : text.clearChat;
  const submit = () => {
    followOutput.current = true;
    onSend(canRetryChat);
  };
  const copyButton = (
    <button type="button" className="ai-panel__icon" onClick={onCopy}
      title={variant === "window" ? copyLabel : undefined} aria-label={copyLabel} disabled={!canCopy}>
      {didCopy ? <Check size={15} /> : <Copy size={15} />}
    </button>
  );

  useLayoutEffect(() => {
    const viewport = resultsRef.current;
    if (viewport && conversation && followOutput.current) viewport.scrollTop = viewport.scrollHeight;
  }, [conversation, messages]);

  const source = (
    <div className="ai-panel__composer" key="composer">
      {translation && <div className="ai-panel__pane-title"><strong>{text.source}</strong>{languagePair}</div>}
      <textarea ref={inputRef} className="ai-panel__input" value={input} rows={2}
        aria-label={translation ? text.source : text.inputLabel}
        placeholder={translation ? text.panelPlaceholder : mode.id === "chat" ? text.ask : text[mode.labelKey]}
        onFocus={() => { usedTabPaste.current = false; }}
        onChange={(event) => onInput(event.target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            if (!setupLabel) submit();
          }
          if (variant === "window" && translation && event.key === "Tab" && !event.shiftKey
            && !event.altKey && !event.ctrlKey && !event.metaKey && !usedTabPaste.current && !input && !busy) {
            event.preventDefault();
            usedTabPaste.current = true;
            onPaste();
          }
        }} />
      {error && <p className="ai-panel__error" role="alert">{error}</p>}
      {setupLabel && <div className="ai-panel__setup">
        <span>{setupLabel}</span>
        <button type="button" onClick={onOpenSettings}>{text.configureProvider}</button>
      </div>}
      <div className="ai-panel__actions">
        <button type="button" className="ai-panel__icon" onClick={onPaste} title={variant === "window" ? text.paste : undefined} aria-label={text.paste} disabled={busy}><Clipboard size={15} /></button>
        <button type="button" className="ai-panel__icon" onClick={onClear} title={variant === "window" ? clearLabel : undefined} aria-label={clearLabel} disabled={!canClear}><Trash2 size={15} /></button>
        {conversation && copyButton}
        {conversation && !searching && <AiSearchStatus onOpenSettings={onOpenSearchSettings} />}
        {searching && <span className="ai-panel__search-status" role="status"><Globe2 size={14} aria-hidden="true" />{t.settings.webSearch.searching}</span>}
        {busy ? (
          <button type="button" className="ai-panel__primary ai-panel__primary--stop" onClick={onStop}><Square size={13} />{text.stop}</button>
        ) : (
          <button type="button" className="ai-panel__primary" onClick={submit}
            disabled={(!input.trim() && !canRetryChat) || !listening || Boolean(setupLabel)}>
            {canRetryChat ? t.common.retry : submitLabel}<Send size={13} />
          </button>
        )}
      </div>
    </div>
  );

  const result = (
    <section className={`ai-panel__result${conversation && messages.length === 0 ? " ai-panel__result--unstarted" : ""}`} key="result"
      aria-labelledby={conversation ? undefined : outputHeading} aria-label={conversation ? text[mode.labelKey] : undefined}>
      {!conversation && <header className="ai-panel__pane-title">
        <strong id={outputHeading}>{translation ? text.result : text.answer}</strong>
        {copyButton}
      </header>}
      <div ref={resultsRef} className="ai-panel__result-content" aria-live="polite" aria-busy={busy}
        onScroll={(event) => {
          const viewport = event.currentTarget;
          followOutput.current = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight < 32;
        }}>
        {conversation ? (
          <div className="ai-panel__chat">
            {messages.map((message, index) => {
              if (message.role === "user") return <p key={index} className="ai-panel__question">{message.content}</p>;
              if (message.role === "assistant") return <div key={index} className="ai-panel__assistant-turn">
                {message.reasoning_content && <details className="ai-panel__thinking">
                  <summary>{text.thinking}</summary>
                  <p>{message.reasoning_content}</p>
                </details>}
                {message.content && <AiMarkdown className="ai-panel__answer">{message.content}</AiMarkdown>}
                {busy && index === messages.length - 1 && !message.content && <LoaderCircle className="ai-panel__spinner" size={15} aria-hidden="true" />}
              </div>;
              if (busy && index === messages.length - 1) return <LoaderCircle key={index} className="ai-panel__spinner" size={15} aria-hidden="true" />;
              return null;
            })}
          </div>
        ) : (
          <>
            {output ? <AiMarkdown className="ai-panel__translation">{output}</AiMarkdown>
              : <div className="ai-panel__empty">
                {busy && <LoaderCircle className="ai-panel__spinner" size={15} aria-hidden="true" />}
                {translation ? busy ? text.loading : text.emptyResult : null}
              </div>}
            {translation && analysis && (
              <div className="ai-panel__analysis">
                <button type="button" aria-expanded={analysisOpen} onClick={onToggleAnalysis}><ChevronDown size={14} aria-hidden="true" />{text.analysis}</button>
                {analysisOpen && <p>{analysis}</p>}
              </div>
            )}
          </>
        )}
        {sources.length > 0 && (
          <details className="ai-panel__web-sources">
            <summary><Globe2 size={14} aria-hidden="true" />{t.settings.webSearch.sources}<span>{sources.length}</span></summary>
            <ul>{sources.map((item) => (
              <li key={item.url}>
                <a href={item.url} target="_blank" rel="noreferrer noopener"
                  onClick={(event) => {
                    if (!isTauri()) return;
                    event.preventDefault();
                    void openUrl(item.url).catch(() => undefined);
                  }}>
                  <span>{item.title || new URL(item.url).hostname}</span>
                  <ExternalLink size={12} aria-hidden="true" />
                </a>
                <small>{new URL(item.url).hostname} · {SEARCH_PROVIDER_NAMES[item.provider]}</small>
              </li>
            ))}</ul>
          </details>
        )}
        {toolNames.length > 0 && (
          <details className="ai-panel__tools">
            <summary>{text.toolCalls}<span>{toolNames.length}</span></summary>
            <ul>{toolNames.map((name) => <li key={name}>{name}</li>)}</ul>
          </details>
        )}
      </div>
    </section>
  );

  return (
    <div className={`ai-panel__workspace${conversation ? " ai-panel__workspace--conversation" : ""}${translation ? " ai-panel__workspace--translate" : ""}`}>
      {conversation ? [result, source] : [source, result]}
    </div>
  );
}
