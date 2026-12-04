import { useCallback, useEffect, useRef, useState } from "react";
import { History, Maximize2, Plus } from "lucide-react";
import { useTranslation } from "../../i18n";
import { hasLlmSecret } from "./api";
import { requestConversation, stoppedAttempt, withoutLocalToolCalls, type AssistantMessage } from "./assistantTurn";
import { conversationVersion, loadConversations, type Conversation } from "./conversationStorage";
import { DEFAULT_CHAT_PROMPT, loadAiPrompts } from "./prompts";
import { loadAiPreferences, saveAiPreferences } from "./preferences";
import { providerFor } from "./providers";
import { useLlmSettings } from "./useLlmSettings";
import { useAssistantTurn, type UsedSource } from "./useAssistantTurn";
import { AiComposer } from "./AiComposer";
import { AiWorkspace } from "./AiWorkspace";
import { AiConversationHistory } from "./AiConversationHistory";
import { useAiConversations } from "./useAiConversations";
import { clearAssistantWindowHandoff, stageAssistantWindow, takeAssistantWindowHandoff } from "./windowHandoff";
import "./AiPanel.css";

function updateReply(messages: AssistantMessage[], part: "content" | "reasoning_content", value: string) {
  const last = messages[messages.length - 1];
  return last?.role === "assistant" ? [...messages.slice(0, -1), { ...last, [part]: value }] : messages;
}

function conversationMessages(thread: Conversation) {
  return requestConversation(thread.mode === "butler" ? withoutLocalToolCalls(thread.messages) : thread.messages);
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
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [sources, setSources] = useState<UsedSource[]>([]);
  const conversation = useRef<Conversation | undefined>(undefined);
  const [historyOpen, setHistoryOpen] = useState(false);
  const history = useAiConversations();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const [expanding, setExpanding] = useState(false);
  const [keyProvider, setKeyProvider] = useState<string | null>(null);
  const hasKey = keyProvider !== null && keyProvider === provider?.id;
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const chatAttempt = useRef<ReturnType<typeof stoppedAttempt>>(null);
  const turn = useAssistantTurn({
    answer: (value) => setMessages((current) => updateReply(current, "content", value)),
    complete: (result, providerId, completedSources) => {
      const completed = requestConversation(result);
      setMessages(completed);
      setSaving(true);
      void history.save({ providerId, messages: completed, sources: completedSources }, conversation.current)
        .then((result) => {
          if (!result) { setError(text.historySaveFailed); return; }
          conversation.current = result.thread;
          if (result.branched) setNotice(text.historyBranched);
        })
        .catch(() => setError(text.historySaveFailed))
        .finally(() => setSaving(false));
    },
    history: setMessages,
    reasoning: (value) => setMessages((current) => updateReply(current, "reasoning_content", value)),
    sources: setSources,
    finish: (failure) => {
      if (failure) setError(failure);
      else chatAttempt.current = null;
    },
  });
  const { busy, listening, stop: stopTurn } = turn;
  const controlsLocked = busy || saving || expanding;
  const stopped = stoppedAttempt(messages);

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
    if (!isOpen || variant !== "window" || busy || saving) return;
    const incoming = takeAssistantWindowHandoff();
    if (!incoming) return;
    setInput(incoming.input);
    const handedOff = incoming.thread;
    const latest = !incoming.unsaved && handedOff
      ? loadConversations().find(({ id }) => id === handedOff.id) ?? handedOff : handedOff;
    setMessages(latest ? conversationMessages(latest) : []);
    setSources(latest?.sources ?? []);
    conversation.current = incoming.unsaved ? undefined : latest;
    setHistoryOpen(false);
    setError("");
    setNotice("");
    chatAttempt.current = null;
    if (incoming.providerId) setPrefs((current) => ({ ...current, providerId: incoming.providerId }));
  }, [busy, focusSignal, isOpen, saving, variant]);

  const expand = async () => {
    if (!onExpand || controlsLocked) return;
    setExpanding(true);
    try {
      if (!stageAssistantWindow(input, {
        id: conversation.current?.id ?? "draft", mode: "chat", providerId: provider?.id ?? "",
        revision: conversation.current ? conversationVersion(conversation.current) : undefined,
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

  const newChat = () => {
    chatAttempt.current = null;
    setInput("");
    setMessages([]);
    setSources([]);
    conversation.current = undefined;
    setError("");
    setNotice("");
    focusInput();
  };

  const openConversation = (thread: Conversation) => {
    chatAttempt.current = null;
    setHistoryOpen(false);
    conversation.current = thread;
    setMessages(conversationMessages(thread));
    setSources(thread.sources);
    const historicalProvider = llm.providers.find(({ id }) => id === thread.providerId);
    if (historicalProvider) setPrefs((current) => ({ ...current, providerId: historicalProvider.id }));
    setError("");
    setNotice("");
    focusInput();
  };

  const send = (retry: boolean) => {
    const attempt = retry ? chatAttempt.current ?? stopped : null;
    const content = (attempt?.content ?? input).trim();
    if (!content || controlsLocked || !listening) return;
    if (!provider) { setError(text.noProvider); return; }
    if (provider.requiresKey && !hasKey) { setError(text.configureProvider); return; }
    let context = messages;
    const base = conversation.current;
    const latest = base && loadConversations().find(({ id }) => id === base.id);
    setNotice("");
    if (latest && base && conversationVersion(latest) !== conversationVersion(base)) {
      conversation.current = latest;
      context = conversationMessages(latest);
      setNotice(text.historyUpdated);
      if (attempt) {
        chatAttempt.current = null;
        setMessages(context);
        setSources(latest.sources);
        setInput(content);
        setError("");
        return;
      }
    }
    const chain: AssistantMessage[] = attempt?.history ?? [...requestConversation(context), { role: "user", content }];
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
        void history.remove(id).then((removed) => {
          if (removed && conversation.current?.id === id) conversation.current = undefined;
          if (!removed) setError(text.historySaveFailed);
        }).catch(() => setError(text.historySaveFailed));
      }} error={error} onBack={() => setHistoryOpen(false)} />;
  }

  return (
    <section className={`ai-panel ai-panel--${variant}`} aria-label={text.aiTitle}>
      <header className="ai-panel__toolbar">
        <button type="button" className="ai-panel__icon" aria-label={text.newChat} title={text.newChat}
          onClick={newChat} disabled={controlsLocked || (!input && !messages.length && !error)}><Plus size={16} aria-hidden="true" /></button>
        {onExpand && <button type="button" className="ai-panel__icon" aria-label={text.expandWindow} title={text.expandWindow}
          onClick={() => void expand()} disabled={controlsLocked}><Maximize2 size={16} aria-hidden="true" /></button>}
        <button type="button" className="ai-panel__icon" aria-label={text.history} title={text.history}
          onClick={() => { setError(""); setHistoryOpen(true); }} disabled={controlsLocked}><History size={16} aria-hidden="true" /></button>
      </header>
      <AiWorkspace messages={messages} busy={busy} sources={sources}>
        <AiComposer input={input} inputRef={inputRef} focusInput={focusInput} busy={busy} listening={listening && !saving}
          notice={notice}
          error={error} searching={turn.searching} provider={provider} providers={llm.providers}
          onProvider={(id) => setPrefs((current) => ({ ...current, providerId: id }))}
          onInput={(value) => { setInput(value); setError(""); }}
          canRetry={Boolean(!input.trim() && (stopped || (error && chatAttempt.current)))} onSend={send} onStop={stopTurn}
          setupLabel={!provider ? text.noProvider : provider.requiresKey && !hasKey ? text.noKey : undefined}
          onOpenSettings={onOpenSettings} onOpenSearchSettings={onOpenSearchSettings} />
      </AiWorkspace>
    </section>
  );
}
