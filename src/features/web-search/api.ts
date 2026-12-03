import { invoke } from "@tauri-apps/api/core";
import type { SearchProvider, SearchSource } from "./settings";

export type WebSearchResult = { title: string; url: string; snippet: string };
export type WebSearchResponse = { provider: SearchProvider; results: WebSearchResult[] };

export const hasWebSearchKey = (provider: SearchProvider) => invoke<boolean>("has_web_search_key", { provider });
export const saveWebSearchKey = (provider: SearchProvider, secret: string) => invoke<void>("save_web_search_key", { provider, secret });
export const deleteWebSearchKey = (provider: SearchProvider) => invoke<void>("delete_web_search_key", { provider });
export const runWebSearch = (args: { requestId: string; query: string; sources: SearchSource[] }) =>
  invoke<WebSearchResponse>("run_web_search", { args });
export const cancelWebSearch = (requestId: string) => invoke<boolean>("cancel_web_search", { requestId });
