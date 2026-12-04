import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeftRight, ChevronDown, Cpu, History, Languages, Lightbulb, MessageCircle, Sparkles } from "lucide-react";
import { useTranslation } from "../../i18n";
import { readTranslationClipboard } from "../translation/api";
import { getLocalDateString } from "../../utils/date";
import { hasLlmSecret, type ChatMessage } from "./api";
import { requestConversation } from "./assistantTurn";
import { modeById, splitTranslation, type AiModeId } from "./modes";
import { loadAiPrompts } from "./prompts";
import { loadAiPreferences, saveAiPreferences } from "./preferences";
import { providerFor } from "./providers";
import { useLlmSettings } from "./useLlmSettings";
import { useAssistantTurn, type UsedSource } from "./useAssistantTurn";
import { AiWorkspace } from "./AiWorkspace";
import { AiConversationHistory } from "./AiConversationHistory";
import { conversationMode, conversationToolNames, useAiConversations, type Conversation } from "./useAiConversations";
import "./AiPanel.css";
import "./AiNavigation.css";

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

function replaceReasoning(messages: ChatMessage[], text: string) {
  const last = messages[messages.length - 1];
  return last?.role === "assistant" ? [...messages.slice(0, -1), { ...last, reasoning_content: text }] : messages;
}

export function AiPanel({
  variant,
  isOpen,
  onOpenSettings,
  onOpenSearchSettings,
  focusSignal = 0,
}: {
  variant: "island" | "window";
  isOpen: boolean;
  onOpenSettings: () => void;
  onOpenSearchSettings?: () => void;
  focusSignal?: number;
}) {
  const t = useTranslation();
  const text = t.translator;
  const [llm] = useLlmSettings();
  const [prefs, setPrefs] = useState(loadAiPreferences);
  const provider = providerFor(llm, prefs.providerId);
  const mode = modeById(prefs.mode);
  const [drafts, setDrafts] = useState<Partial<Record<AiModeId, string>>>({});
  const input = drafts[mode.id] ?? "";
  const setInput = useCallback((value: string) => {
    setDrafts((current) => ({ ...current, [mode.id]: value }));
  }, [mode.id]);
  const [outputs, setOutputs] = useState<Record<"translate" | "explain", string>>({ translate: "", explain: "" });
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [butler, setButler] = useState<ChatMessage[]>([]);
  const [sources, setSources] = useState<Partial<Record<AiModeId, UsedSource[]>>>({});
  const [toolNames, setToolNames] = useState<Partial<Record<AiModeId, string[]>>>({});
  const [conversationId, setConversationId] = useState<Partial<Record<"chat" | "butler", string>>>({});
  const [historyOpen, setHistoryOpen] = useState(false);
  const chatHistory = useAiConversations("chat");
  const butlerHistory = useAiConversations("butler");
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
    complete: (key, messages) => {
      if ((key !== "chat" && key !== "butler") || !provider) return;
      const completed = requestConversation(messages);
      if (key === "chat") setChat(completed);
      else setButler(completed);
      setToolNames((current) => ({ ...current, [key]: conversationToolNames(completed) }));
      const id = conversationId[key] ?? crypto.randomUUID();
      if (!conversationId[key]) setConversationId((current) => ({ ...current, [key]: id }));
      const holder = key === "chat" ? chatHistory : butlerHistory;
      holder.save({
        id, mode: key, providerId: provider.id, messages: completed,
        sources: sources[key] ?? [],
      });
    },
    history: (key, messages) => {
      if (key === "chat") setChat(messages);
      else if (key === "butler") setButler(messages);
    },
    reasoning: (key, value) => {
      if (key === "chat") setChat((current) => replaceReasoning(current, value));
      else if (key === "butler") setButler((current) => replaceReasoning(current, value));
    },
    tools: (key, names) => setToolNames((current) => ({ ...current, [key]: [...new Set(names)] })),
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
  const visibleMessages = useMemo(() => messages.filter((message) =>
    message.role === "user"
    || (message.role === "assistant" && (Boolean(message.content) || Boolean(message.reasoning_content) || !message.tool_calls?.length))
  ), [messages]);
  const activeHistory = mode.id === "butler" ? butlerHistory : chatHistory;
  const threadMode = conversationMode(mode.id);
  const activeConversationId = threadMode ? conversationId[threadMode] : undefined;
  const translation = splitTranslation(outputs.translate);
  const messageToolNames = useMemo(() => conversationToolNames(messages), [messages]);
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
    if (threadMode) setConversationId((current) => ({ ...current, [threadMode]: undefined }));
    setError("");
    setSources((current) => ({ ...current, [mode.id]: [] }));
    setToolNames((current) => ({ ...current, [mode.id]: [] }));
    setAnalysisOpen(false);
    setDidCopy(false);
  }, [clearTranscript, mode.id, setInput, stop, threadMode]);
  const openHistory = () => {
    if (!threadMode) return;
    stop();
    setHistoryOpen(true);
  };
  const openConversation = (thread: Conversation) => {
    stop();
    setHistoryOpen(false);
    setConversationId((current) => ({ ...current, [thread.mode]: thread.id }));
    const next = requestConversation(thread.messages);
    if (thread.mode === "chat") setChat(next);
    else setButler(next);
    setToolNames((current) => ({ ...current, [thread.mode]: conversationToolNames(next) }));
    setSources((current) => ({ ...current, [thread.mode]: thread.sources }));
    const historicalProvider = llm.providers.find(({ id }) => id === thread.providerId);
    if (historicalProvider) setPrefs((current) => ({ ...current, providerId: historicalProvider.id }));
    setError("");
    setDidCopy(false);
  };
  const removeConversation = (id: string) => {
    const thread = activeHistory.threads.find((item) => item.id === id);
    if (!thread) return;
    if (thread.mode === "butler") butlerHistory.remove(id);
    else chatHistory.remove(id);
    if (activeConversationId === id) {
      setConversationId((current) => ({ ...current, [thread.mode]: undefined }));
    }
  };

  const send = (retryChat = false) => {
    const previousChat = retryChat ? chatAttempt.current : null;
    const content = (previousChat?.content ?? input).trim();
    if (!content || busy || !listening) return;
    if (!provider) { setError(text.noProvider); return; }
    if (provider.requiresKey && !hasKey) { setError(text.configureProvider); return; }
    setError("");
    setSources((current) => ({ ...current, [mode.id]: [] }));
    setToolNames((current) => ({ ...current, [mode.id]: [] }));
    setDidCopy(false);
    setAnalysisOpen(false);
    let requestMessages: ChatMessage[];
    if (mode.id === "butler") {
      const user: ChatMessage = { role: "user", content };
      const history = [...requestConversation(butler), user];
      setButler([...history, { role: "assistant", content: "" }]);
      setInput("");
      turn.start(mode.id, provider, [
        { role: "system", content: `${mode.systemPrompt}\n当前本地日期：${getLocalDateString()}` }, ...history,
      ]);
      return;
    }
    const system: ChatMessage = {
      role: "system",
      content: mode.id === "chat" ? loadAiPrompts().chat ?? mode.systemPrompt : mode.systemPrompt,
    };
    if (mode.id === "chat") {
      const user: ChatMessage = { role: "user", content };
      const history = previousChat?.history ?? [...requestConversation(chat), user];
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
  const applyPromptCard = (prompt: string) => {
    setInput(prompt);
    window.setTimeout(() => inputRef.current?.focus(), 0);
  };

  if (historyOpen && threadMode) {
    return <AiConversationHistory threads={activeHistory.threads} onOpen={openConversation}
      onRemove={removeConversation} onBack={() => setHistoryOpen(false)} />;
  }

  return (
    <section className={`ai-panel ai-panel--${variant}`} aria-label={text.aiTitle}>
      <header className="ai-panel__toolbar">
        <nav className="ai-panel__sections" aria-label={text.aiTitle}>
          <button type="button" aria-pressed={mode.id === "chat"} onClick={() => switchMode("chat")}>
            <MessageCircle size={15} aria-hidden="true" />{text.aiChat}
          </button>
          <button type="button" aria-pressed={mode.id === "butler"} onClick={() => switchMode("butler")}>
            <Sparkles size={15} aria-hidden="true" />{text.butler}
          </button>
        </nav>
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
        {threadMode && (
          <button type="button" className="ai-panel__history-button" aria-label={text.history} title={text.history} onClick={openHistory}>
            <History size={15} aria-hidden="true" />
          </button>
        )}
      </header>
      {mode.id === "chat" && chat.length === 0 && <div className="ai-panel__prompt-cards" aria-label={text.promptCards}>
        <button type="button" onClick={() => applyPromptCard("请把下面内容翻译成：\n")}>
          <Languages size={17} aria-hidden="true" /><strong>{text.translate}</strong><small>{text.translateCardHint}</small>
        </button>
        <button type="button" onClick={() => applyPromptCard("请用通俗但准确的语言解释这个概念：\n")}>
          <Lightbulb size={17} aria-hidden="true" /><strong>{text.explain}</strong><small>{text.explainCardHint}</small>
        </button>
        <button type="button" onClick={() => applyPromptCard("请帮我整理以下内容，并给出清晰结论：\n")}>
          <MessageCircle size={17} aria-hidden="true" /><strong>{text.organize}</strong><small>{text.organizeCardHint}</small>
        </button>
      </div>}
      <AiWorkspace mode={mode} variant={variant} input={input} inputRef={inputRef}
        busy={busy} listening={listening} error={error} searching={turn.searching} sources={sources[mode.id] ?? []}
        toolNames={messageToolNames.length ? messageToolNames : toolNames[mode.id] ?? []}
        messages={visibleMessages} output={mode.id === "translate" ? translation.translation : output}
        analysis={translation.analysis} analysisOpen={analysisOpen} onToggleAnalysis={() => setAnalysisOpen((open) => !open)}
        onInput={(value) => { setInput(value); setError(""); setDidCopy(false); }}
        onPaste={() => void paste()} onClear={clear} onCopy={() => void copy()} didCopy={didCopy} canCopy={Boolean(copyText.trim())}
        canRetryChat={Boolean(error && !input.trim() && mode.id === "chat" && chatAttempt.current)}
        onSend={send} onStop={stop} canClear={Boolean(input || output || messages.length)}
        setupLabel={needsSetup ? provider ? text.noKey : text.noProvider : undefined} onOpenSettings={onOpenSettings}
        onOpenSearchSettings={onOpenSearchSettings}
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
