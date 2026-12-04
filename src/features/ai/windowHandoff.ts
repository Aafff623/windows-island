import { readJson, removeItem, writeJson } from "../../lib/storage";
import { normalizeConversations, type Conversation } from "./conversationStorage";

export const ASSISTANT_WINDOW_HANDOFF_KEY = "fly-island-assistant-window-handoff";

export function stageAssistantWindow(input: string, thread: Omit<Conversation, "title" | "created" | "updated">) {
  const [normalized] = normalizeConversations([{ ...thread, title: "", created: "", updated: 0 }]);
  return writeJson(ASSISTANT_WINDOW_HANDOFF_KEY, {
    at: Date.now(),
    input: input.slice(0, 80_000),
    providerId: thread.providerId,
    thread: normalized,
    unsaved: thread.id === "draft",
  });
}

export function clearAssistantWindowHandoff() {
  removeItem(ASSISTANT_WINDOW_HANDOFF_KEY);
}

export function takeAssistantWindowHandoff() {
  const pending = readJson(ASSISTANT_WINDOW_HANDOFF_KEY) as {
    at?: unknown; input?: unknown; thread?: unknown; providerId?: unknown; unsaved?: unknown;
  } | null | undefined;
  if (!pending) return null;
  clearAssistantWindowHandoff();
  if (typeof pending.at !== "number" || Math.abs(Date.now() - pending.at) > 30_000
    || typeof pending.input !== "string" || typeof pending.providerId !== "string") return null;
  return {
    input: pending.input,
    providerId: pending.providerId,
    thread: normalizeConversations([pending.thread])[0],
    unsaved: pending.unsaved === true,
  };
}
