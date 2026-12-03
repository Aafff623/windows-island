import { invoke } from "@tauri-apps/api/core";
import { listen, type EventCallback } from "@tauri-apps/api/event";

export const AI_STREAM_EVENT = "ai-stream";

export type ChatRole = "system" | "user" | "assistant" | "tool";

export type ToolCall = { id: string; name: string; arguments: string };

export type ChatMessage = {
  role: ChatRole;
  content: string | null;
  reasoning_content?: string;
  tool_calls?: { id: string; type: "function"; function: { name: string; arguments: string } }[];
  tool_call_id?: string;
  name?: string;
};

export type AiStreamEvent =
  | { type: "delta"; requestId: string; seq: number; channel: "content" | "reasoning"; text: string }
  | { type: "done"; requestId: string; finishReason: string | null; toolCalls: ToolCall[]; reasoningContent?: string; usage?: unknown }
  | { type: "error"; requestId: string; message: string }
  | { type: "cancelled"; requestId: string };

export type TestProviderArgs = {
  providerId: string;
  baseUrl: string;
  model: string;
  apiKey?: string;
  requiresKey?: boolean;
};

export function hasLlmSecret(providerId: string) {
  return invoke<boolean>("has_llm_secret", { providerId });
}

export function saveLlmSecret(providerId: string, secret: string) {
  return invoke<void>("save_llm_secret", { providerId, secret });
}

export function deleteLlmSecret(providerId: string) {
  return invoke<void>("delete_llm_secret", { providerId });
}

export function testLlmProvider(args: TestProviderArgs) {
  return invoke<string>("test_llm_provider", { args });
}

export function listLlmModels(args: Omit<TestProviderArgs, "model">) {
  return invoke<string[]>("list_llm_models", { args });
}

export function startAiStream(args: {
  requestId: string;
  providerId: string;
  baseUrl: string;
  model: string;
  messages: ChatMessage[];
  options?: Record<string, unknown>;
  requiresKey?: boolean;
}) {
  return invoke<void>("start_ai_stream", args);
}

export function cancelAiStream(requestId: string) {
  return invoke<boolean>("cancel_ai_stream", { requestId });
}

export function listenAiStream(handler: EventCallback<AiStreamEvent>) {
  return listen<AiStreamEvent>(AI_STREAM_EVENT, handler);
}
