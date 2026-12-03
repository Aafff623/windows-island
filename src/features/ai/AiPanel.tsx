import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeftRight, ChevronDown, Cpu, Languages, Lightbulb, MessageCircle, Sparkles } from "lucide-react";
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
import { AiWorkspace } from "./AiWorkspace";
import "./AiPanel.css";

const MODE_ICONS = { translate: Languages, chat: MessageCircle, explain: Lightbulb, butler: Sparkles };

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
  const [drafts, setDrafts] = useState<Partial<Record<AiModeId, string>>>({});
  const input = drafts[mode.id] ?? "";
  const setInput = useCallback((value: string) => {
    setDrafts((current) => ({ ...current, [mode.id]: value }));
  }, [mode.id]);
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
  const chatAttempt = useRef<{ content: string; history: ChatMessage[] } | null>(null);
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
  const translation = splitTranslation(outputs.translate);
  const copyText = mode.supportsConversation
    ? [...visibleMessages].reverse().find((message) => message.role === "assistant" && message.content)?.content ?? ""
    : mode.id === "translate" ? translation.translation : output;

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
        if (key === "chat" && payload.type !== "error") chatAttempt.current = null;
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
    chatAttempt.current = null;
    setBusy(false);
  }, []);

  const clear = useCallback(() => {
    stop();
    setInput("");
    if (mode.id === "chat") {
      setChat([]);
    } else if (mode.id === "butler") {
      setButler([]);
      butlerRef.current = [];
      roundRef.current = 0;
    } else {
      const modeId = mode.id;
      setOutputs((current) => ({ ...current, [modeId]: "" }));
    }
    setError("");
    setAnalysisOpen(false);
    setDidCopy(false);
  }, [mode.id, setInput, stop]);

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

  const send = useCallback(async (retryChat = false) => {
    const previousChat = retryChat ? chatAttempt.current : null;
    const content = (previousChat?.content ?? input).trim();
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
      const history = previousChat?.history ?? [...withoutEmptyAnswer(latest.current.chat), user];
      chatAttempt.current = { content, history };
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
    if (mode.id === "chat") setInput("");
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
  }, [busy, hasKey, input, launchButler, listening, mode, outputs.explain, outputs.translate, prefs.source, prefs.target, provider, setInput, text]);

  const copy = useCallback(async () => {
    if (!copyText.trim()) return;
    try {
      await navigator.clipboard.writeText(copyText);
      setDidCopy(true);
      window.setTimeout(() => setDidCopy(false), 1400);
    } catch (reason) {
      setError(String(reason));
    }
  }, [copyText]);

  const paste = useCallback(async () => {
    try {
      const value = await readTranslationClipboard();
      if (value) { setInput(value); setError(""); }
    } catch (reason) { setError(String(reason)); }
  }, [setInput]);

  const switchMode = (next: AiModeId) => {
    if (next === mode.id) return;
    stop();
    setPrefs((current) => ({ ...current, mode: next }));
    setError("");
    setAnalysisOpen(false);
    setDidCopy(false);
  };
  const setLanguage = (key: "source" | "target", value: string) => setPrefs((current) => ({ ...current, [key]: value }));
  const swapLanguages = () => {
    if (prefs.source === "auto") return;
    setPrefs((current) => ({ ...current, source: current.target, target: current.source }));
  };
  const needsSetup = !provider || (provider.requiresKey && !hasKey);

  return (
    <section className={`ai-panel ai-panel--${variant}`} aria-label={text.aiTitle}>
      <header className="ai-panel__toolbar">
        {!fixedMode && (
          <div className="ai-panel__modes" role="group" aria-label={text.aiTitle}>
            {AI_MODES.map((item) => {
              const Icon = MODE_ICONS[item.id];
              return (
                <button key={item.id} type="button" aria-pressed={mode.id === item.id}
                  className="ai-panel__mode" onClick={() => switchMode(item.id)}>
                  <Icon size={14} aria-hidden="true" />{text[item.labelKey]}
                </button>
              );
            })}
          </div>
        )}
        {provider && (
          <label className="ai-panel__provider" title={variant === "window" ? `${provider.name} · ${provider.model}` : undefined}>
            <Cpu size={14} aria-hidden="true" />
            <select aria-label={text.provider} value={provider.id} disabled={busy}
              onChange={(event) => setPrefs((current) => ({ ...current, providerId: event.target.value }))}>
              {llm.providers.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.model}</option>)}
            </select>
            <ChevronDown size={12} aria-hidden="true" />
          </label>
        )}
      </header>
      <AiWorkspace mode={mode} variant={variant} input={input} inputRef={inputRef}
        busy={busy} listening={listening} error={error}
        messages={visibleMessages} output={mode.id === "translate" ? translation.translation : output}
        analysis={translation.analysis} analysisOpen={analysisOpen} onToggleAnalysis={() => setAnalysisOpen((open) => !open)}
        onInput={(value) => { setInput(value); setError(""); setDidCopy(false); }}
        onPaste={() => void paste()} onClear={clear} onCopy={() => void copy()} didCopy={didCopy} canCopy={Boolean(copyText.trim())}
        canRetryChat={Boolean(error && !input.trim() && mode.id === "chat" && chatAttempt.current)}
        onSend={(retry) => void send(retry)} onStop={stop} canClear={Boolean(input || output || messages.length)}
        setupLabel={needsSetup ? provider ? text.noKey : text.noProvider : undefined} onOpenSettings={onOpenSettings}
        languagePair={mode.showLanguagePair ? (
          <div className="ai-panel__languages">
            <select aria-label={text.source} value={prefs.source} onChange={(event) => setLanguage("source", event.target.value)}>
              {LANGUAGES.map((language) => <option key={language.code} value={language.code}>{language.code === "auto" ? text.auto : language.label}</option>)}
            </select>
            <button type="button" aria-label={text.direction} title={variant === "window" ? text.direction : undefined} disabled={prefs.source === "auto"} onClick={swapLanguages}><ArrowLeftRight size={14} /></button>
            <select aria-label={text.direction} value={prefs.target} onChange={(event) => setLanguage("target", event.target.value)}>
              {LANGUAGES.filter((language) => language.code !== "auto").map((language) => <option key={language.code} value={language.code}>{language.label}</option>)}
            </select>
          </div>
        ) : undefined}
      />
    </section>
  );
}
