import { readJson, writeJson } from "../../lib/storage.ts";
import type { LlmProvider, LlmSettings } from "../ai/providers.ts";

export const SEARCH_PROVIDERS = ["deepseek", "tavily", "brave", "firecrawl"] as const;
export const SEARCH_PROVIDER_NAMES = { deepseek: "DeepSeek", tavily: "Tavily", brave: "Brave Search", firecrawl: "Firecrawl" };
export type SearchProvider = (typeof SEARCH_PROVIDERS)[number];
export type SearchSource = {
  provider: SearchProvider;
  deepseekProviderId?: string;
  deepseekBaseUrl?: string;
  deepseekFallback?: boolean;
};
export type WebSearchSettings = {
  enabled: boolean;
  order: SearchProvider[];
  enabledSources: SearchProvider[];
  deepseekProviderId: string | null;
};

export const WEB_SEARCH_STORAGE_KEY = "fly-island-web-search";
export const WEB_SEARCH_CHANGED = "web-search-settings-changed";

export function normalizeWebSearchSettings(value: unknown): WebSearchSettings {
  const raw = value && typeof value === "object" ? value as Partial<WebSearchSettings> : {};
  const known = (items: unknown) => Array.isArray(items)
    ? items.filter((item): item is SearchProvider => SEARCH_PROVIDERS.includes(item)) : [];
  return {
    enabled: raw.enabled === true,
    order: [...new Set([...known(raw.order), ...SEARCH_PROVIDERS])],
    enabledSources: Array.isArray(raw.enabledSources) ? [...new Set(known(raw.enabledSources))] : ["deepseek"],
    deepseekProviderId: typeof raw.deepseekProviderId === "string" ? raw.deepseekProviderId.slice(0, 64) : null,
  };
}

export function loadWebSearchSettings() {
  return normalizeWebSearchSettings(readJson(WEB_SEARCH_STORAGE_KEY));
}

export function saveWebSearchSettings(settings: WebSearchSettings) {
  if (!writeJson(WEB_SEARCH_STORAGE_KEY, normalizeWebSearchSettings(settings))) return false;
  window.dispatchEvent(new Event(WEB_SEARCH_CHANGED));
  return true;
}

export function isOfficialDeepSeek(provider: LlmProvider) {
  try {
    const url = new URL(provider.baseUrl);
    return provider.requiresKey && url.origin === "https://api.deepseek.com"
      && !url.username && !url.password && !url.search && !url.hash
      && ["", "/v1", "/chat/completions", "/v1/chat/completions"].includes(url.pathname.replace(/\/+$/, ""));
  } catch {
    return false;
  }
}

export function searchSources(settings: WebSearchSettings, llm: LlmSettings): SearchSource[] {
  if (!settings.enabled) return [];
  const chosen = llm.providers.find((provider) => provider.id === settings.deepseekProviderId && isOfficialDeepSeek(provider));
  const official = chosen ?? (settings.deepseekProviderId === null
    ? llm.providers.find((provider) => provider.id === llm.defaultProviderId && isOfficialDeepSeek(provider))
      ?? llm.providers.find(isOfficialDeepSeek) : undefined);
  return settings.order.filter((provider) => settings.enabledSources.includes(provider)).map((provider) =>
    provider === "deepseek" && official
      ? {
        provider, deepseekProviderId: official.id, deepseekBaseUrl: official.baseUrl,
        deepseekFallback: settings.deepseekProviderId === null,
      } : provider === "deepseek" && settings.deepseekProviderId && settings.deepseekProviderId !== "standalone"
        ? { provider, deepseekProviderId: settings.deepseekProviderId } : { provider },
  );
}
