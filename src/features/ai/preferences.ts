import { readJson, writeJson } from "../../lib/storage.ts";
import type { AiModeId } from "./modes.ts";

export type AiPreferences = {
  mode: AiModeId;
  providerId: string | null;
  source: string;
  target: string;
};

export const AI_PREFERENCES_KEY = "fly-island-ai-preferences";

const DEFAULT: AiPreferences = { mode: "translate", providerId: null, source: "auto", target: "zh" };

export function loadAiPreferences(): AiPreferences {
  const raw = readJson(AI_PREFERENCES_KEY);
  if (!raw || typeof raw !== "object") return { ...DEFAULT };
  const value = raw as Partial<AiPreferences>;
  return {
    mode: value.mode === "chat" || value.mode === "explain" || value.mode === "translate" ? value.mode : "translate",
    providerId: typeof value.providerId === "string" ? value.providerId : null,
    source: typeof value.source === "string" ? value.source : "auto",
    target: typeof value.target === "string" ? value.target : "zh",
  };
}

export function saveAiPreferences(preferences: AiPreferences) {
  writeJson(AI_PREFERENCES_KEY, preferences);
}
