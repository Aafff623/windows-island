import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeftRight, Check, Clipboard, Copy, LoaderCircle, Send, Square, Trash2 } from "lucide-react";
import { useTranslation } from "../../i18n";
import { readTranslationClipboard } from "../translation/api";
import { getLocalDateString } from "../../utils/date";
import { executeTodoTool } from "../todos/assistantTools";
import { cancelAiStream, hasLlmSecret, listenAiStream, startAiStream, type ChatMessage } from "./api";
import { AI_MODES, modeById, splitTranslation, type AiModeId } from "./modes";
import { loadAiPrompts } from "./prompts";
import { loadAiPreferences, saveAiPreferences } from "./preferences";
import { providerFor } from "./providers";
import { useLlmSettings } from "./useLlmSettings";
import "./AiPanel.css";

const LANGUAGES = [
  { code: "auto", label: "自动识别 / Auto" },
  { code: "zh", label: "中文" },
  { code: "en", label: "English" },
  { code: "ja", label: "日本語" },
  { code: "ko", label: "한국어" },
  { code: "fr", label: "Français" },
  { code: "de", label: "Deutsch" },
  { code: "es", label: "Español" },
  { code: "ru", label: "Русский" },
];

function languageLabel(code: string) {
  return LANGUAGES.find((language) => language.code === code)?.label ?? code;
}

function appendAnswer(messages: ChatMessage[], text: string) {
  const last = messages[messages.length - 1];
  return last?.role === "assistant" ? [...messages.slice(0, -1), { ...last, content: (last.content ?? "") + text }] : messages;
}

function withoutEmptyAnswer(messages: ChatMessage[]) {
  return messages.filter((message) => message.role !== "assistant" || message.content || message.tool_calls?.length);
}

export function AiPanel({
  variant,
  isOpen,
  onOpenSettings,
  focusSignal = 0,
  fixedMode,
}: {
  variant: "island" | "window";
  isOpen: boolean;
  onOpenSettings: () => void;
  focusSignal?: number;
  fixedMode?: AiModeId;
}) {
  const t = useTranslation();
  const text = t.translator;
  const [llm] = useLlmSettings();
  const [prefs, setPrefs] = useState(loadAiPreferences);
  const provider = providerFor(llm, prefs.providerId);
  const mode = modeById(fixedMode ?? prefs.mode);
  const [input, setInput] = useState("");
  const [outputs, setOutputs] = useState<Record<"translate" | "explain", string>>({ translate: "", explain: "" });
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [butler, setButler] = useState<ChatMessage[]>([]);
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState("");
  const [keyProvider, setKeyProvider] = useState<string | null>(null);
  const hasKey = keyProvider !== null && keyProvider === provider?.id;
  const [didCopy, setDidCopy] = useState(false);
  const [analysisOpen, setAnalysisOpen] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const requestRef = useRef<string | null>(null);
  const activeMode = useRef<AiModeId>("translate");
  const butlerRef = useRef<ChatMessage[]>([]);
  const answerRef = useRef("");
  const roundRef = useRef(0);
  const latest = useRef({ chat, butler, provider });
  latest.current = { chat, butler, provider };
  const butlerDoneRef = useRef<(calls: { id: string; name: string; arguments: string }[]) => void>(() => {});

  const output = mode.id === "chat" || mode.id === "butler" ? "" : outputs[mode.id];
  const messages = mode.id === "butler" ? butler : chat;
  const visibleMessages = useMemo(() => messages.filter((message) => message.role === "user" || message.role === "assistant"), [messages]);

  useEffect(() => {
    saveAiPreferences(prefs);
  }, [prefs]);

  useEffect(() => {
    if (!provider) return;
    let cancelled = false;
    void hasLlmSecret(provider.id).then((saved) => { if (!cancelled) setKeyProvider(saved ? provider.id : null); }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [provider, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    if (variant === "window") requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
  }, [focusSignal, isOpen, variant]);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void listenAiStream(({ payload }) => {
      if (disposed || payload.requestId !== requestRef.current) return;
      const key = activeMode.current;
      if (payload.type === "delta") {
        if (payload.channel !== "content") return;
        if (key === "chat") {
          setChat((current) => appendAnswer(current, payload.text));
        } else if (key === "butler") {
          answerRef.current += payload.text;
          setButler((current) => appendAnswer(current, payload.text));
        } else {
          setOutputs((current) => ({ ...current, [key]: current[key] + payload.text }));
        }
      } else {
        requestRef.current = null;
        if (payload.type === "done" && key === "butler" && payload.toolCalls.length > 0) {
          butlerDoneRef.current(payload.toolCalls);
          return;
        }
        setBusy(false);
        if (payload.type === "error") setError(payload.message);
      }
    }).then((stop) => {
      if (disposed) stop();
      else { unlisten = stop; setListening(true); }
    }).catch((reason: unknown) => { if (!disposed) setError(String(reason)); });
    return () => {
      disposed = true;
      unlisten?.();
      const id = requestRef.current;
      requestRef.current = null;
      if (id) void cancelAiStream(id).catch(() => undefined);
    };
  }, []);

  const stop = useCallback(() => {
    if (requestRef.current) void cancelAiStream(requestRef.current).catch(() => undefined);
    requestRef.current = null;
    setBusy(false);
  }, []);

  const clear = useCallback(() => {
    stop();
    setInput("");
    setOutputs({ translate: "", explain: "" });
    setChat([]);
    setButler([]);
    butlerRef.current = [];
    roundRef.current = 0;
    setError("");
    setAnalysisOpen(false);
  }, [stop]);

  const launchButler = useCallback((history: ChatMessage[]) => {
    const prov = latest.current.provider;
    if (!prov) { setError(text.noProvider); setBusy(false); return Promise.resolve(); }
    const id = crypto.randomUUID();
    requestRef.current = id;
    answerRef.current = "";
    activeMode.current = "butler";
    setBusy(true);
    const butlerMode = modeById("butler");
    const system: ChatMessage = { role: "system", content: `${butlerMode.systemPrompt}
当前本地日期：${getLocalDateString()}` };
    return startAiStream({
      requestId: id, providerId: prov.id, baseUrl: prov.baseUrl, model: prov.model,
      requiresKey: prov.requiresKey, messages: [system, ...history],
      options: roundRef.current < 3 ? { tools: butlerMode.tools ?? [], tool_choice: "auto" } : undefined,
    }).then(() => {
      if (requestRef.current !== id) void cancelAiStream(id).catch(() => undefined);
    }).catch((reason: unknown) => {
      if (requestRef.current !== id) return;
      requestRef.current = null;
      setBusy(false);
      setError(reason instanceof Error ? reason.message : String(reason));
    });
  }, [text.noProvider]);

  const handleButlerTools = useCallback(async (calls: { id: string; name: string; arguments: string }[]) => {
    if (roundRef.current >= 3) { setBusy(false); return; }
    roundRef.current += 1;
    const assistant: ChatMessage = {
      role: "assistant", content: answerRef.current || null,
      tool_calls: calls.map((call) => ({ id: call.id, type: "function" as const, function: { name: call.name, arguments: call.arguments } })),
    };
    const results: ChatMessage[] = calls.map((call) => ({
      role: "tool", tool_call_id: call.id, content: JSON.stringify(executeTodoTool(call.name, call.arguments)),
    }));
    const history = [...butlerRef.current, assistant, ...results];
    butlerRef.current = history;
    setButler([...history, { role: "assistant", content: "" }]);
    await launchButler(history);
  }, [launchButler]);
  butlerDoneRef.current = (calls) => { void handleButlerTools(calls); };

  const send = useCallback(async () => {
    const content = input.trim();
    if (!content || busy || !listening) return;
    if (!provider) { setError(text.noProvider); return; }
    if (provider.requiresKey && !hasKey) { setError(text.configureProvider); return; }
    const id = crypto.randomUUID();
    requestRef.current = id;
    activeMode.current = mode.id;
    setBusy(true);
    setError("");
    setDidCopy(false);
    setAnalysisOpen(false);
    let requestMessages: ChatMessage[];
    if (mode.id === "butler") {
      const user: ChatMessage = { role: "user", content };
      const history = [...withoutEmptyAnswer(latest.current.butler), user];
      butlerRef.current = history;
      roundRef.current = 0;
      setButler([...history, { role: "assistant", content: "" }]);
      setInput("");
      await launchButler(history);
      return;
    }
    const system: ChatMessage = { role: "system", content: loadAiPrompts()[mode.id] ?? mode.systemPrompt };
    if (mode.id === "chat") {
      const user: ChatMessage = { role: "user", content };
      const history = [...withoutEmptyAnswer(latest.current.chat), user];
      setChat([...history, { role: "assistant", content: "" }]);
      requestMessages = [system, ...history];
    } else if (mode.id === "translate") {
      const instructions = `源语言：${languageLabel(prefs.source)}；目标语言：${languageLabel(prefs.target)}。\n\n${content}`;
      if (outputs.translate) setOutputs((current) => ({ ...current, translate: "" }));
      requestMessages = [system, { role: "user", content: instructions }];
    } else {
      if (outputs.explain) setOutputs((current) => ({ ...current, explain: "" }));
      requestMessages = [system, { role: "user", content }];
    }
    setInput("");
    try {
      await startAiStream({
        requestId: id, providerId: provider.id, baseUrl: provider.baseUrl, model: provider.model,
        messages: requestMessages, requiresKey: provider.requiresKey,
      });
      if (requestRef.current !== id) void cancelAiStream(id).catch(() => undefined);
    } catch (reason) {
      if (requestRef.current !== id) return;
      requestRef.current = null;
      setBusy(false);
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  }, [busy, hasKey, input, launchButler, listening, mode, outputs.explain, outputs.translate, prefs.source, prefs.target, provider, text]);

  const copy = useCallback(async () => {
    const source = mode.id === "chat"
      ? [...latest.current.chat].reverse().find((message) => message.role === "assistant")?.content ?? ""
      : mode.id === "butler" ? [...latest.current.butler].reverse().find((message) => message.role === "assistant")?.content ?? ""
      : mode.id === "translate" ? splitTranslation(outputs.translate).translation : outputs.explain;
    if (!source.trim()) return;
    try {
      await navigator.clipboard.writeText(source);
      setDidCopy(true);
      window.setTimeout(() => setDidCopy(false), 1400);
    } catch (reason) {
      setError(String(reason));
    }
  }, [mode.id, outputs.explain, outputs.translate]);

  const paste = useCallback(async () => {
    try {
      const value = await readTranslationClipboard();
      if (value) { setInput(value); setError(""); }
    } catch (reason) { setError(String(reason)); }
  }, []);

  useEffect(() => {
    if (variant !== "window") return;
    const onTab = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Tab" || event.isComposing || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return;
      event.preventDefault();
      void paste();
    };
    window.addEventListener("keydown", onTab, true);
    return () => window.removeEventListener("keydown", onTab, true);
  }, [paste, variant]);

  const switchMode = (next: AiModeId) => {
    if (next === mode.id) return;
    stop();
    setPrefs((current) => ({ ...current, mode: next }));
    setError("");
    setAnalysisOpen(false);
  };
  const setLanguage = (key: "source" | "target", value: string) => setPrefs((current) => ({ ...current, [key]: value }));
  const swapLanguages = () => {
    if (prefs.source === "auto") return;
    setPrefs((current) => ({ ...current, source: current.target, target: current.source }));
  };
  const translation = splitTranslation(outputs.translate);

  return (
    <section className={`ai-panel ai-panel--${variant}`} aria-label={text.aiTitle}>
      <div className="ai-panel__modes" role={fixedMode ? undefined : "tablist"} aria-label={fixedMode ? undefined : text.aiTitle}>
        {!fixedMode && AI_MODES.map((item) => (
          <button key={item.id} type="button" role="tab" aria-selected={mode.id === item.id}
            className={mode.id === item.id ? "ai-panel__mode ai-panel__mode--active" : "ai-panel__mode"}
            onClick={() => switchMode(item.id)}>
            {item.id === "translate" ? text.translate : item.id === "chat" ? text.chat : item.id === "butler" ? text.butler : text.explain}
          </button>
        ))}
        <span className="ai-panel__provider">
          {llm.providers.length > 0 ? (
            <select aria-label={text.provider} value={provider?.id ?? ""} disabled={busy}
              onChange={(event) => setPrefs((current) => ({ ...current, providerId: event.target.value }))}>
              {llm.providers.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.model}</option>)}
            </select>
          ) : <button type="button" className="ai-panel__setup" onClick={onOpenSettings}>{text.configureProvider}</button>}
        </span>
      </div>

      {mode.showLanguagePair && (
        <div className="ai-panel__languages">
          <select aria-label={text.source} value={prefs.source} onChange={(event) => setLanguage("source", event.target.value)}>
            {LANGUAGES.map((language) => <option key={language.code} value={language.code}>{language.label}</option>)}
          </select>
          <button type="button" aria-label={text.direction} disabled={prefs.source === "auto"} onClick={swapLanguages}><ArrowLeftRight size={14} /></button>
          <select aria-label={text.direction} value={prefs.target} onChange={(event) => setLanguage("target", event.target.value)}>
            {LANGUAGES.filter((language) => language.code !== "auto").map((language) => <option key={language.code} value={language.code}>{language.label}</option>)}
          </select>
        </div>
      )}

      <div className="ai-panel__body">
        <textarea ref={inputRef} className="ai-panel__input" value={input}
          aria-label={mode.id === "translate" ? text.source : text[mode.id]}
          placeholder={mode.id === "translate" ? text.panelPlaceholder : text[mode.id]}
          onChange={(event) => { setInput(event.target.value); setError(""); setDidCopy(false); }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send(); }
          }} />
        <div className="ai-panel__actions">
          <button type="button" className="ai-panel__icon" onClick={() => void paste()} aria-label={text.paste} disabled={busy}><Clipboard size={14} /></button>
          <button type="button" className="ai-panel__icon" onClick={clear} aria-label={text.clearChat} disabled={!input && !output && messages.length === 0}><Trash2 size={14} /></button>
          <button type="button" className="ai-panel__icon" onClick={() => void copy()} aria-label={didCopy ? text.copied : text.copy} disabled={busy && !output}>
            {didCopy ? <Check size={14} /> : <Copy size={14} />}
          </button>
          {busy ? (
            <button type="button" className="ai-panel__primary ai-panel__primary--stop" onClick={stop}><Square size={13} />{text.stop}</button>
          ) : (
            <button type="button" className="ai-panel__primary" onClick={() => void send()} disabled={!input.trim() || !listening}>
              {mode.id === "translate" ? text.translate : mode.id === "explain" ? text.explainAction : text.send}
              <Send size={14} />
            </button>
          )}
        </div>
      </div>

      <div className="ai-panel__result" aria-live="polite" aria-busy={busy}>
        {mode.id === "chat" || mode.id === "butler" ? (
          visibleMessages.length === 0 ? <span className="ai-panel__empty">{busy && <LoaderCircle className="ai-panel__spinner" size={14} />}{mode.id === "butler" ? text.butler : text.chat}</span> : (
            <div className="ai-panel__chat">
              {visibleMessages.map((message, index) => message.role === "user" ? (
                <p key={index} className="ai-panel__question">{message.content}</p>
              ) : (
                <p key={index} className="ai-panel__answer">{message.content || (busy && index === visibleMessages.length - 1 && <LoaderCircle className="ai-panel__spinner" size={14} />)}</p>
              ))}
            </div>
          )
        ) : (
          <>
            {mode.id === "translate" ? (
              <>
                <div className={translation.translation ? "ai-panel__translation ai-panel__translation--filled" : "ai-panel__translation"}>
                  {translation.translation || <span className="ai-panel__empty">{busy && <LoaderCircle className="ai-panel__spinner" size={14} />}{busy ? text.loading : text.emptyResult}</span>}
                </div>
                {translation.analysis && (
                  <div className="ai-panel__analysis">
                    <button type="button" aria-expanded={analysisOpen} onClick={() => setAnalysisOpen((open) => !open)}>{text.analysis}</button>
                    {analysisOpen && <p>{translation.analysis}</p>}
                  </div>
                )}
              </>
            ) : (
              <div className={outputs.explain ? "ai-panel__translation ai-panel__translation--filled" : "ai-panel__translation"}>
                {outputs.explain || <span className="ai-panel__empty">{busy && <LoaderCircle className="ai-panel__spinner" size={14} />}{busy ? text.loading : text.emptyResult}</span>}
              </div>
            )}
          </>
        )}
      </div>

      <div className="ai-panel__footer">
        {error ? <span className="ai-panel__error" role="alert">{error}</span>
          : !provider ? <button type="button" className="ai-panel__setup" onClick={onOpenSettings}>{text.noProvider}</button>
          : provider.requiresKey && !hasKey ? <button type="button" className="ai-panel__setup" onClick={onOpenSettings}>{text.configureProvider}</button>
          : <span className="ai-panel__hint">{provider.name} · {provider.model}</span>}
      </div>
    </section>
  );
}
