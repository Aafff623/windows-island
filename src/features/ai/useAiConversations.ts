import { useCallback, useEffect, useState } from "react";
import type { ChatMessage } from "./api";
import type { UsedSource } from "./useAssistantTurn";
import type { AiModeId } from "./modes";

export type Conversation = {
  id: string;
  title: string;
  mode: "chat" | "butler";
  providerId: string;
  created: string;
  updated: number;
  messages: ChatMessage[];
  sources: UsedSource[];
};

export const AI_CONVERSATIONS_KEY = "fly-island-ai-conversations";
const MAX_THREADS = 50;
const MAX_BYTES = 1_500_000;
const MAX_MESSAGES = 200;
const MAX_CONTENT = 80_000;
const UNTITLED = "New conversation";

function normalizedToolCalls(value: unknown): ChatMessage["tool_calls"] {
  if (!Array.isArray(value)) return undefined;
  const calls = value.flatMap((candidate): NonNullable<ChatMessage["tool_calls"]> => {
    if (!candidate || typeof candidate !== "object") return [];
    const item = candidate as { id?: unknown; type?: unknown; function?: { name?: unknown; arguments?: unknown } };
    if (typeof item.id !== "string" || item.type !== "function"
      || typeof item.function?.name !== "string" || typeof item.function.arguments !== "string") return [];
    return [{
      id: item.id.slice(0, 120),
      type: "function",
      function: { name: item.function.name.slice(0, 120), arguments: item.function.arguments.slice(0, 50_000) },
    }];
  });
  return calls.length ? calls.slice(0, 12) : undefined;
}

export function normalizeConversations(value: unknown): Conversation[] {
  const raw = value && typeof value === "object" && "threads" in value
    ? (value as { threads?: unknown }).threads : value;
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((candidate) => {
    if (!candidate || typeof candidate !== "object") return [];
    const item = candidate as Partial<Conversation>;
    if (typeof item.id !== "string" || !/^[\w.-]{1,80}$/.test(item.id)
      || typeof item.title !== "string" || (item.mode !== "chat" && item.mode !== "butler")
      || !Array.isArray(item.messages)) return [];
    const messages = item.messages.flatMap((message): ChatMessage[] => {
      if (!message || typeof message !== "object" || !["user", "assistant", "tool"].includes(message.role)
        || (message.content !== null && typeof message.content !== "string")) return [];
      const toolCalls = normalizedToolCalls(message.tool_calls);
      const toolCallId = typeof message.tool_call_id === "string" ? message.tool_call_id.slice(0, 120) : undefined;
      if (message.role === "tool" && (!toolCallId || typeof message.content !== "string")) return [];
      return [{
        role: message.role,
        content: typeof message.content === "string" ? message.content.slice(0, MAX_CONTENT) : null,
        ...(typeof message.reasoning_content === "string"
          ? { reasoning_content: message.reasoning_content.slice(0, MAX_CONTENT) } : {}),
        ...(toolCalls ? { tool_calls: toolCalls } : {}),
        ...(toolCallId ? { tool_call_id: toolCallId } : {}),
        ...(typeof message.name === "string" ? { name: message.name.slice(0, 120) } : {}),
      }];
    }).slice(-MAX_MESSAGES);
    if (!messages.length) return [];
    const sources = Array.isArray(item.sources) ? item.sources.filter((source): source is UsedSource =>
      Boolean(source && typeof source === "object" && ["deepseek", "tavily", "brave", "firecrawl"].includes(source.provider)
        && typeof source.url === "string" && typeof source.title === "string" && typeof source.snippet === "string")) : [];
    return [{
      id: item.id.slice(0, 80), title: item.title.trim().slice(0, 80) || UNTITLED,
      mode: item.mode, providerId: typeof item.providerId === "string" ? item.providerId.slice(0, 64) : "",
      created: typeof item.created === "string" ? item.created.slice(0, 40) : "",
      updated: Number.isFinite(item.updated) ? Number(item.updated) : 0,
      messages, sources: sources.slice(0, 12),
    }];
  }).sort((left, right) => right.updated - left.updated).slice(0, MAX_THREADS);
}

function load() {
  try {
    return normalizeConversations(JSON.parse(localStorage.getItem(AI_CONVERSATIONS_KEY) ?? "null"));
  } catch {
    return [];
  }
}

function write(threads: Conversation[]) {
  let bounded = normalizeConversations(threads);
  while (bounded.length > 1 && JSON.stringify({ threads: bounded }).length > MAX_BYTES) bounded = bounded.slice(0, -1);
  try {
    localStorage.setItem(AI_CONVERSATIONS_KEY, JSON.stringify({ threads: bounded }));
    return true;
  } catch {
    return false;
  }
}

export function useAiConversations(mode: "chat" | "butler") {
  const [threads, setThreads] = useState(load);
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === null || event.key === AI_CONVERSATIONS_KEY) setThreads(load());
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);

  const save = useCallback((thread: Omit<Conversation, "title" | "created" | "updated"> & Partial<Pick<Conversation, "title" | "created" | "updated">>) => {
    const current = load();
    const previous = current.find(({ id }) => id === thread.id);
    const firstUser = thread.messages.find(({ role }) => role === "user")?.content?.trim() ?? "";
    const next: Conversation = {
      ...thread,
      title: thread.title || previous?.title || firstUser.slice(0, 40) || UNTITLED,
      created: thread.created || previous?.created || new Date().toISOString(),
      updated: Date.now(),
    };
    const list = [next, ...current.filter(({ id }) => id !== next.id)].slice(0, MAX_THREADS);
    if (write(list)) setThreads(list);
  }, []);

  const remove = useCallback((id: string) => {
    const list = load().filter((thread) => thread.id !== id);
    if (write(list)) setThreads(list);
  }, []);

  return { threads: threads.filter(({ mode: threadMode }) => threadMode === mode), save, remove };
}

export function conversationMode(mode: AiModeId): "chat" | "butler" | null {
  return mode === "chat" || mode === "butler" ? mode : null;
}

export function conversationToolNames(messages: ChatMessage[]) {
  return [...new Set(messages.flatMap(({ tool_calls }) => tool_calls?.map(({ function: call }) => call.name) ?? []))];
}
