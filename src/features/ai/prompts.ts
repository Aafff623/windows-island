import { readJson, writeJson } from "../../lib/storage.ts";
import type { AiModeId } from "./modes.ts";

export const AI_PROMPTS_KEY = "fly-island-ai-prompts";
export const EDITABLE_AI_MODES = ["translate", "chat", "explain"] as const satisfies readonly AiModeId[];
type EditableAiMode = (typeof EDITABLE_AI_MODES)[number];
export type AiPromptOverrides = Partial<Record<EditableAiMode, string>>;

export function loadAiPrompts(): AiPromptOverrides {
  const raw = readJson(AI_PROMPTS_KEY);
  if (!raw || typeof raw !== "object") return {};
  const values = raw as Record<string, unknown>;
  const prompts: AiPromptOverrides = {};
  for (const mode of EDITABLE_AI_MODES) {
    const prompt = values[mode];
    if (typeof prompt === "string" && prompt.trim()) prompts[mode] = prompt.slice(0, 4000);
  }
  return prompts;
}

export function saveAiPrompts(prompts: AiPromptOverrides) {
  return writeJson(AI_PROMPTS_KEY, prompts);
}
