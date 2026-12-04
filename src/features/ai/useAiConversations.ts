import { useEffect, useState } from "react";
import { AI_CONVERSATIONS_KEY, loadConversations, removeConversation, saveConversation } from "./conversationStorage";

export function useAiConversations() {
  const [threads, setThreads] = useState(loadConversations);
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === null || event.key === AI_CONVERSATIONS_KEY) setThreads(loadConversations());
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);

  const save: typeof saveConversation = async (draft, base) => {
    const result = await saveConversation(draft, base);
    if (result) setThreads(result.threads);
    return result;
  };

  const remove = async (id: string) => {
    const remaining = await removeConversation(id);
    if (remaining) setThreads(remaining);
    return Boolean(remaining);
  };

  return { threads, save, remove };
}
