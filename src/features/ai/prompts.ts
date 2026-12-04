import { readJson, writeJson } from "../../lib/storage.ts";

export const DEFAULT_CHAT_PROMPT = "你是一个简洁、可靠的问答助手。根据用户问题和当前对话上下文直接回答；必要时使用例子和专业术语，区分事实与不确定内容。默认使用用户的语言。每轮按当前问题作答。";

export const AI_PROMPTS_KEY = "fly-island-ai-prompts";
export const EDITABLE_AI_MODES = ["chat"] as const;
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
