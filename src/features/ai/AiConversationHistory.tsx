import { ArrowLeft, History, MessageCircle, Trash2 } from "lucide-react";
import { useTranslation } from "../../i18n";
import type { Conversation } from "./conversationStorage";
import "./AiConversationHistory.css";

export function AiConversationHistory({
  threads, onOpen, onRemove, onBack, error,
}: {
  threads: Conversation[];
  onOpen: (thread: Conversation) => void;
  onRemove: (id: string) => void;
  onBack: () => void;
  error: string;
}) {
  const t = useTranslation().translator;
  return (
    <section className="ai-history" aria-label={t.history}>
      <header className="ai-history__header">
        <button type="button" aria-label={t.backToChat} title={t.backToChat} onClick={onBack}><ArrowLeft size={16} /></button>
        <History size={16} aria-hidden="true" />
        <h2>{t.history}</h2>
      </header>
      {error && <p className="ai-panel__error" role="alert">{error}</p>}
      {threads.length === 0 ? <div className="ai-history__empty">
        <History size={25} strokeWidth={1.4} aria-hidden="true" />
        <p>{t.historyEmpty}</p>
      </div> : <ol className="ai-history__list">
        {threads.map((thread) => (
          <li key={thread.id}>
            <button type="button" className="ai-history__open" onClick={() => onOpen(thread)}>
              <span className="ai-history__mark"><MessageCircle size={15} aria-hidden="true" /></span>
              <span>
                <strong>{thread.title}</strong>
                <small>{new Date(thread.updated).toLocaleString()} · {thread.messages.filter(({ role }) => role === "user").length} {t.historyPrompts}</small>
              </span>
            </button>
            <button type="button" className="ai-history__remove" aria-label={t.historyDelete(thread.title)}
              title={t.historyDelete(thread.title)} onClick={() => onRemove(thread.id)}><Trash2 size={14} /></button>
          </li>
        ))}
      </ol>}
    </section>
  );
}
