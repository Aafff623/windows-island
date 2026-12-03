import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeftRight, ChevronDown, Cpu, Languages, Lightbulb, MessageCircle, Sparkles } from "lucide-react";
import { useTranslation } from "../../i18n";
import { readTranslationClipboard } from "../translation/api";
import { getLocalDateString } from "../../utils/date";
import { hasLlmSecret, type ChatMessage } from "./api";
import { publicConversation } from "./assistantTurn";
import { AI_MODES, modeById, splitTranslation, type AiModeId } from "./modes";
import { loadAiPrompts } from "./prompts";
import { loadAiPreferences, saveAiPreferences } from "./preferences";
import { providerFor } from "./providers";
import { useLlmSettings } from "./useLlmSettings";
import { useAssistantTurn, type UsedSource } from "./useAssistantTurn";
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

function replaceAnswer(messages: ChatMessage[], text: string) {
  const last = messages[messages.length - 1];
  return last?.role === "assistant" ? [...messages.slice(0, -1), { ...last, content: text }] : messages;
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
  const [sources, setSources] = useState<Partial<Record<AiModeId, UsedSource[]>>>({});
  const [error, setError] = useState("");
  const [keyProvider, setKeyProvider] = useState<string | null>(null);
  const hasKey = keyProvider !== null && keyProvider === provider?.id;
  const [didCopy, setDidCopy] = useState(false);
  const [analysisOpen, setAnalysisOpen] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const chatAttempt = useRef<{ content: string; history: ChatMessage[] } | null>(null);
  const turn = useAssistantTurn({
    answer: (key, value) => {
      if (key === "chat") setChat((current) => replaceAnswer(current, value));
      else if (key === "butler") setButler((current) => replaceAnswer(current, value));
      else setOutputs((current) => ({ ...current, [key]: value }));
    },
    sources: (key, list) => setSources((current) => {
      const unique = new Map([...(current[key] ?? []), ...list].map((item) => [item.url, item]));
      return { ...current, [key]: [...unique.values()].slice(0, 12) };
    }),
    finish: (key, error) => {
      if (error) setError(error);
      else if (key === "chat") chatAttempt.current = null;
    },
  });
  const { busy, listening } = turn;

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

  const stopTurn = turn.stop;
  const clearTranscript = turn.clearTranscript;
  const stop = useCallback(() => {
    stopTurn();
    chatAttempt.current = null;
  }, [stopTurn]);

  const clear = useCallback(() => {
    stop();
    clearTranscript(mode.id);
    setInput("");
    if (mode.id === "chat") {
      setChat([]);
    } else if (mode.id === "butler") {
      setButler([]);
    } else {
      const modeId = mode.id;
      setOutputs((current) => ({ ...current, [modeId]: "" }));
    }
    setError("");
    setSources((current) => ({ ...current, [mode.id]: [] }));
    setAnalysisOpen(false);
    setDidCopy(false);
  }, [clearTranscript, mode.id, setInput, stop]);

  const send = (retryChat = false) => {
    const previousChat = retryChat ? chatAttempt.current : null;
    const content = (previousChat?.content ?? input).trim();
    if (!content || busy || !listening) return;
    if (!provider) { setError(text.noProvider); return; }
    if (provider.requiresKey && !hasKey) { setError(text.configureProvider); return; }
    setError("");
    setSources((current) => ({ ...current, [mode.id]: [] }));
    setDidCopy(false);
    setAnalysisOpen(false);
    let requestMessages: ChatMessage[];
    if (mode.id === "butler") {
      const user: ChatMessage = { role: "user", content };
      const history = [...publicConversation(butler), user];
      setButler([...history, { role: "assistant", content: "" }]);
      setInput("");
      turn.start(mode.id, provider, [
        { role: "system", content: `${mode.systemPrompt}\n当前本地日期：${getLocalDateString()}` }, ...history,
      ]);
      return;
    }
    const system: ChatMessage = { role: "system", content: loadAiPrompts()[mode.id] ?? mode.systemPrompt };
    if (mode.id === "chat") {
      const user: ChatMessage = { role: "user", content };
      const history = previousChat?.history ?? [...publicConversation(chat), user];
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
    turn.start(mode.id, provider, requestMessages);
  };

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
        busy={busy} listening={listening} error={error} searching={turn.searching} sources={sources[mode.id] ?? []}
        messages={visibleMessages} output={mode.id === "translate" ? translation.translation : output}
        analysis={translation.analysis} analysisOpen={analysisOpen} onToggleAnalysis={() => setAnalysisOpen((open) => !open)}
        onInput={(value) => { setInput(value); setError(""); setDidCopy(false); }}
        onPaste={() => void paste()} onClear={clear} onCopy={() => void copy()} didCopy={didCopy} canCopy={Boolean(copyText.trim())}
        canRetryChat={Boolean(error && !input.trim() && mode.id === "chat" && chatAttempt.current)}
        onSend={send} onStop={stop} canClear={Boolean(input || output || messages.length)}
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
