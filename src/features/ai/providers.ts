import { readJson, writeJson } from "../../lib/storage.ts";
import ccSwitchPresets from "./ccSwitchPresets.json" with { type: "json" };

export type LlmProvider = {
  /** Stable id; also the Windows credential account name. */
  id: string;
  name: string;
  presetId: string;
  baseUrl: string;
  model: string;
  /** Providers that do not need a key can skip the credential row. */
  requiresKey: boolean;
};

export type LlmSettings = {
  providers: LlmProvider[];
  defaultProviderId: string | null;
};

export type ProviderPreset = {
  id: string;
  name: string;
  baseUrl: string;
  model: string;
  category: ProviderPresetCategory;
  family?: string;
  icon?: string;
  domain?: string;
};

export type ProviderPresetCategory = "accounts" | "vendors" | "gateways" | "cloud" | "local";

export const LLM_SETTINGS_KEY = "fly-island-llm-providers";

export const PROVIDER_PRESETS: readonly ProviderPreset[] = [
  ...ccSwitchPresets.map(([id, name, category, family, icon, domain, baseUrl, model]) => ({
    id, name, category: category as ProviderPresetCategory, family, icon, domain, baseUrl, model,
  })),
  { id: "custom", name: "自定义接口", baseUrl: "", model: "", category: "gateways" },
];

// The old translation settings stored model overrides without preserving the preset URL.
const legacyTranslationDefaults: Record<string, Pick<LlmProvider, "name" | "baseUrl" | "model">> = {
  deepseek: { name: "DeepSeek", baseUrl: "https://api.deepseek.com", model: "deepseek-chat" },
  openai: { name: "OpenAI", baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini" },
  moonshot: { name: "Kimi", baseUrl: "https://api.moonshot.cn/v1", model: "moonshot-v1-8k" },
  glm: { name: "智谱 GLM", baseUrl: "https://open.bigmodel.cn/api/paas/v4", model: "glm-4-flash" },
  minimax: { name: "MiniMax", baseUrl: "https://api.minimax.chat/v1", model: "MiniMax-Text-01" },
  openrouter: { name: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", model: "" },
  siliconflow: { name: "硅基流动", baseUrl: "https://api.siliconflow.cn/v1", model: "" },
};

export const EMPTY_LLM_SETTINGS: LlmSettings = { providers: [], defaultProviderId: null };

function cleanProvider(value: unknown): LlmProvider | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Partial<LlmProvider>;
  const id = typeof raw.id === "string" ? raw.id.trim() : "";
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  const baseUrl = typeof raw.baseUrl === "string" ? raw.baseUrl.trim() : "";
  if (!id || !name || !baseUrl) return null;
  return {
    id: id.slice(0, 64),
    name: name.slice(0, 60),
    presetId: typeof raw.presetId === "string" ? raw.presetId : "custom",
    baseUrl: baseUrl.slice(0, 500),
    model: typeof raw.model === "string" ? raw.model.trim().slice(0, 200) : "",
    requiresKey: raw.requiresKey !== false,
  };
}

export function normalizeLlmSettings(value: unknown): LlmSettings {
  if (!value || typeof value !== "object") return { ...EMPTY_LLM_SETTINGS };
  const raw = value as { providers?: unknown; defaultProviderId?: unknown };
  const providers = Array.isArray(raw.providers)
    ? raw.providers.map(cleanProvider).filter((provider): provider is LlmProvider => provider !== null)
    : [];
  const ids = new Set(providers.map((provider) => provider.id));
  const defaultProviderId = typeof raw.defaultProviderId === "string" && ids.has(raw.defaultProviderId)
    ? raw.defaultProviderId : providers[0]?.id ?? null;
  return { providers, defaultProviderId };
}

export function loadLlmSettings(): LlmSettings {
  const raw = readJson(LLM_SETTINGS_KEY);
  if (raw && typeof raw === "object" && "providers" in raw && Array.isArray(raw.providers)) return normalizeLlmSettings(raw);
  const migrated = migrateTranslationSettings();
  if (migrated) saveLlmSettings(migrated);
  return migrated ?? EMPTY_LLM_SETTINGS;
}

export function saveLlmSettings(settings: LlmSettings) {
  return writeJson(LLM_SETTINGS_KEY, settings);
}

/** One-time bridge from the old translation-only provider selection. */
function migrateTranslationSettings(): LlmSettings | null {
  try {
    const value = readJson("fly-island-translation-settings");
    if (!value || typeof value !== "object") return null;
    const raw = value as Record<string, unknown>;
    const providerId = typeof raw.provider === "string" ? raw.provider : "deepseek";
    const known = Object.prototype.hasOwnProperty.call(legacyTranslationDefaults, providerId);
    const preset = known ? legacyTranslationDefaults[providerId] : { name: "自定义接口", baseUrl: "", model: "" };
    const models = raw.models && typeof raw.models === "object" ? raw.models as Record<string, unknown> : {};
    const model = typeof models[providerId] === "string" ? models[providerId] as string : preset.model;
    const baseUrl = providerId === "custom" && typeof raw.customBaseUrl === "string"
      ? raw.customBaseUrl.trim() : preset.baseUrl;
    if (!baseUrl) return null;
    const provider: LlmProvider = {
      id: providerId, name: preset.name, presetId: known ? providerId : "custom", baseUrl, model, requiresKey: true,
    };
    return { providers: [provider], defaultProviderId: provider.id };
  } catch {
    return null;
  }
}

export function newProvider(preset: ProviderPreset): LlmProvider {
  return {
    id: crypto.randomUUID(), name: preset.name, presetId: preset.id,
    baseUrl: preset.baseUrl, model: preset.model, requiresKey: preset.category !== "local",
  };
}

export function providerFor(settings: LlmSettings, id?: string | null): LlmProvider | null {
  return settings.providers.find((provider) => provider.id === id)
    ?? settings.providers.find((provider) => provider.id === settings.defaultProviderId)
    ?? settings.providers[0] ?? null;
}
