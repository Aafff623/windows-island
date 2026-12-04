import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { History, Maximize2, Plus } from "lucide-react";
import { useTranslation } from "../../i18n";
import { hasLlmSecret, type ChatMessage } from "./api";
import { requestConversation, withoutLocalToolCalls } from "./assistantTurn";
import { DEFAULT_CHAT_PROMPT, loadAiPrompts } from "./prompts";
import { loadAiPreferences, saveAiPreferences } from "./preferences";
import { providerFor } from "./providers";
import { useLlmSettings } from "./useLlmSettings";
import { useAssistantTurn, type UsedSource } from "./useAssistantTurn";
import { AiComposer } from "./AiComposer";
import { AiWorkspace } from "./AiWorkspace";
import { AiConversationHistory } from "./AiConversationHistory";
import { conversationToolNames, useAiConversations, type Conversation } from "./useAiConversations";
import { clearAssistantWindowHandoff, stageAssistantWindow, takeAssistantWindowHandoff } from "./windowHandoff";
import "./AiPanel.css";

function updateReply(messages: ChatMessage[], part: "content" | "reasoning_content", value: string) {
  const last = messages[messages.length - 1];
  return last?.role === "assistant" ? [...messages.slice(0, -1), { ...last, [part]: value }] : messages;
}

export function AiPanel({ variant, isOpen, onOpenSettings, onOpenSearchSettings, onExpand, focusSignal = 0 }: {
  variant: "island" | "window";
  isOpen: boolean;
  onOpenSettings: () => void;
  onOpenSearchSettings?: () => void;
  onExpand?: () => Promise<void>;
  focusSignal?: number;
}) {
  const text = useTranslation().translator;
  const [llm] = useLlmSettings();
  const [prefs, setPrefs] = useState(loadAiPreferences);
  const provider = providerFor(llm, prefs.providerId);
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [sources, setSources] = useState<UsedSource[]>([]);
  const [conversationId, setConversationId] = useState<string>();
  const [historyOpen, setHistoryOpen] = useState(false);
  const history = useAiConversations();
  const [error, setError] = useState("");
  const [expanding, setExpanding] = useState(false);
  const [keyProvider, setKeyProvider] = useState<string | null>(null);
  const hasKey = keyProvider !== null && keyProvider === provider?.id;
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const chatAttempt = useRef<{ content: string; history: ChatMessage[] } | null>(null);
  const turn = useAssistantTurn({
    answer: (value) => setMessages((current) => updateReply(current, "content", value)),
    complete: (result, providerId, completedSources) => {
      const completed = requestConversation(result);
      setMessages(completed);
      const id = conversationId ?? crypto.randomUUID();
      setConversationId(id);
      history.save({ id, mode: "chat", providerId, messages: completed, sources: completedSources });
    },
    history: setMessages,
    reasoning: (value) => setMessages((current) => updateReply(current, "reasoning_content", value)),
    sources: setSources,
    finish: (failure) => {
      if (failure) setError(failure);
      else chatAttempt.current = null;
    },
  });
  const { busy, listening, stop: stopTurn, clearTranscript } = turn;
  const visibleMessages = useMemo(() => messages.filter(({ role, content, reasoning_content, tool_calls }) =>
    role === "user" || (role === "assistant" && (Boolean(content) || Boolean(reasoning_content) || !tool_calls?.length)),
  ), [messages]);
  const toolNames = useMemo(() => [...new Set([...conversationToolNames(messages), ...turn.toolNames])], [messages, turn.toolNames]);

  useEffect(() => { saveAiPreferences(prefs); }, [prefs]);

  useEffect(() => {
    if (!provider) return;
    let cancelled = false;
    void hasLlmSecret(provider.id).then((saved) => { if (!cancelled) setKeyProvider(saved ? provider.id : null); }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [provider, isOpen]);

  const focusInput = useCallback(() => {
    requestAnimationFrame(() => {
      const field = inputRef.current;
      if (!field) return;
      field.focus({ preventScroll: true });
      field.setSelectionRange(field.value.length, field.value.length);
    });
  }, []);

  useEffect(() => {
    if (isOpen && variant === "window") focusInput();
  }, [focusInput, focusSignal, isOpen, variant]);

  useEffect(() => {
    if (!isOpen || variant !== "window") return;
    const incoming = takeAssistantWindowHandoff();
    if (!incoming) return;
    stopTurn();
    clearTranscript();
    setInput(incoming.input);
    setMessages(incoming.thread?.messages ?? []);
    setSources(incoming.thread?.sources ?? []);
    setConversationId(incoming.unsaved ? undefined : incoming.thread?.id);
    setHistoryOpen(false);
    setError("");
    chatAttempt.current = null;
    if (incoming.providerId) setPrefs((current) => ({ ...current, providerId: incoming.providerId }));
  }, [clearTranscript, focusSignal, isOpen, stopTurn, variant]);

  const expand = async () => {
    if (!onExpand || busy || expanding) return;
    setExpanding(true);
    try {
      if (!stageAssistantWindow(input, {
        id: conversationId ?? "draft", mode: "chat", providerId: provider?.id ?? "",
        messages: requestConversation(messages), sources,
      })) throw new Error(text.expandFailed);
      await onExpand();
    } catch {
      clearAssistantWindowHandoff();
      setError(text.expandFailed);
    } finally {
      setExpanding(false);
    }
  };

  const stop = () => {
    turn.stop();
    chatAttempt.current = null;
  };

  const newChat = () => {
    stop();
    turn.clearTranscript();
    setInput("");
    setMessages([]);
    setSources([]);
    setConversationId(undefined);
    setError("");
    focusInput();
  };

  const openConversation = (thread: Conversation) => {
    stop();
    turn.clearTranscript();
    setHistoryOpen(false);
    setConversationId(thread.id);
    setMessages(requestConversation(thread.mode === "butler" ? withoutLocalToolCalls(thread.messages) : thread.messages));
    setSources(thread.sources);
    const historicalProvider = llm.providers.find(({ id }) => id === thread.providerId);
    if (historicalProvider) setPrefs((current) => ({ ...current, providerId: historicalProvider.id }));
    setError("");
    focusInput();
  };

  const send = (retry: boolean) => {
    const attempt = retry ? chatAttempt.current : null;
    const content = (attempt?.content ?? input).trim();
    if (!content || busy || !listening) return;
    if (!provider) { setError(text.noProvider); return; }
    if (provider.requiresKey && !hasKey) { setError(text.configureProvider); return; }
    const chain = attempt?.history ?? [...requestConversation(messages), { role: "user", content }];
    chatAttempt.current = { content, history: chain };
    setError("");
    setSources([]);
    setMessages([...chain, { role: "assistant", content: "" }]);
    setInput("");
    turn.start(provider, [{ role: "system", content: loadAiPrompts().chat ?? DEFAULT_CHAT_PROMPT }, ...chain]);
  };

  if (historyOpen) {
    return <AiConversationHistory threads={history.threads} onOpen={openConversation}
      onRemove={(id) => {
        history.remove(id);
        if (conversationId === id) setConversationId(undefined);
      }} onBack={() => setHistoryOpen(false)} />;
  }

  return (
    <section className={`ai-panel ai-panel--${variant}`} aria-label={text.aiTitle}>
      <header className="ai-panel__toolbar">
        <button type="button" className="ai-panel__icon" aria-label={text.newChat} title={text.newChat}
          onClick={newChat} disabled={!input && !messages.length && !error}><Plus size={16} aria-hidden="true" /></button>
        {onExpand && <button type="button" className="ai-panel__icon" aria-label={text.expandWindow} title={text.expandWindow}
          onClick={() => void expand()} disabled={busy || expanding}><Maximize2 size={16} aria-hidden="true" /></button>}
        <button type="button" className="ai-panel__icon" aria-label={text.history} title={text.history}
          onClick={() => { stop(); setHistoryOpen(true); }}><History size={16} aria-hidden="true" /></button>
      </header>
      <AiWorkspace messages={visibleMessages} busy={busy} sources={sources} toolNames={toolNames}>
        <AiComposer input={input} inputRef={inputRef} focusInput={focusInput} busy={busy} listening={listening}
          error={error} searching={turn.searching} provider={provider} providers={llm.providers}
          onProvider={(id) => setPrefs((current) => ({ ...current, providerId: id }))}
          onInput={(value) => { setInput(value); setError(""); }}
          canRetry={Boolean(error && !input.trim() && chatAttempt.current)} onSend={send} onStop={stop}
          setupLabel={!provider ? text.noProvider : provider.requiresKey && !hasKey ? text.noKey : undefined}
          onOpenSettings={onOpenSettings} onOpenSearchSettings={onOpenSearchSettings} />
      </AiWorkspace>
    </section>
  );
}
