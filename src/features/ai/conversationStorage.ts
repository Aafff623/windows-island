import { readJson, writeString } from "../../lib/storage.ts";
import type { ChatMessage } from "./api";
import { boundConversation, TOOL_STATUSES, type AssistantMessage } from "./assistantTurn.ts";
import type { UsedSource } from "./useAssistantTurn";

export type Conversation = {
  id: string;
  title: string;
  mode: "chat" | "butler";
  providerId: string;
  created: string;
  updated: number;
  revision?: string;
  messages: AssistantMessage[];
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
    const messages = boundConversation(item.messages.flatMap((message): AssistantMessage[] => {
      if (!message || typeof message !== "object" || !["user", "assistant", "tool"].includes(message.role)
        || (message.content !== null && typeof message.content !== "string")) return [];
      const toolCalls = normalizedToolCalls(message.tool_calls);
      const toolCallId = typeof message.tool_call_id === "string" ? message.tool_call_id.slice(0, 120) : undefined;
      if (message.role === "tool" && (!toolCallId || typeof message.content !== "string")) return [];
      const toolStatus = TOOL_STATUSES.find((status) => status === message.toolStatus);
      return [{
        role: message.role,
        content: typeof message.content === "string" ? message.content.slice(0, MAX_CONTENT) : null,
        ...(typeof message.reasoning_content === "string"
          ? { reasoning_content: message.reasoning_content.slice(0, MAX_CONTENT) } : {}),
        ...(message.role === "assistant" && message.stopped === true ? { stopped: true } : {}),
        ...(message.role === "tool" && toolStatus ? {
          toolStatus: toolStatus === "queued" || toolStatus === "running" ? "cancelled" : toolStatus,
        } : {}),
        ...(toolCalls ? { tool_calls: toolCalls } : {}),
        ...(toolCallId ? { tool_call_id: toolCallId } : {}),
        ...(typeof message.name === "string" ? { name: message.name.slice(0, 120) } : {}),
      }];
    }), MAX_MESSAGES);
    if (!messages.length) return [];
    const sources = Array.isArray(item.sources) ? item.sources.filter((source): source is UsedSource =>
      Boolean(source && typeof source === "object" && ["deepseek", "tavily", "brave", "firecrawl"].includes(source.provider)
        && typeof source.url === "string" && typeof source.title === "string" && typeof source.snippet === "string")) : [];
    return [{
      id: item.id.slice(0, 80), title: item.title.trim().slice(0, 80) || UNTITLED,
      mode: item.mode, providerId: typeof item.providerId === "string" ? item.providerId.slice(0, 64) : "",
      created: typeof item.created === "string" ? item.created.slice(0, 40) : "",
      updated: Number.isFinite(item.updated) ? Number(item.updated) : 0,
      ...(typeof item.revision === "string" ? { revision: item.revision.slice(0, 80) } : {}),
      messages, sources: sources.slice(0, 12),
    }];
  }).sort((left, right) => right.updated - left.updated).slice(0, MAX_THREADS);
}

export function loadConversations() {
  return normalizeConversations(readJson(AI_CONVERSATIONS_KEY));
}

function write(threads: Conversation[]) {
  const bounded = normalizeConversations(threads);
  while (bounded.length > 1 && JSON.stringify({ threads: bounded }).length > MAX_BYTES) bounded.pop();
  return writeString(AI_CONVERSATIONS_KEY, JSON.stringify({ threads: bounded }));
}

export function conversationVersion(thread: Conversation) {
  return thread.revision ?? String(thread.updated);
}

type Draft = Pick<Conversation, "providerId" | "messages" | "sources">;

export async function saveConversation(draft: Draft, base?: Conversation) {
  return navigator.locks.request(AI_CONVERSATIONS_KEY, () => {
    const current = loadConversations();
    const previous = base && current.find(({ id }) => id === base.id);
    const branched = Boolean(base && (!previous || conversationVersion(previous) !== conversationVersion(base)));
    const title = draft.messages.find(({ role }) => role === "user")?.content?.trim().slice(0, 40);
    const thread: Conversation = {
      ...draft,
      id: !branched && base ? base.id : crypto.randomUUID(),
      mode: "chat",
      title: base?.title || title || UNTITLED,
      created: base?.created || new Date().toISOString(),
      updated: Date.now(),
      revision: crypto.randomUUID(),
    };
    const threads = [thread, ...current.filter(({ id }) => id !== thread.id)];
    if (!write(threads)) return null;
    const saved = loadConversations();
    return { thread, threads: saved, branched };
  });
}

export async function removeConversation(id: string) {
  return navigator.locks.request(AI_CONVERSATIONS_KEY, () => {
    const threads = loadConversations().filter((thread) => thread.id !== id);
    return write(threads) ? threads : null;
  });
}
