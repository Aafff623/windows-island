import { invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";

// Mirrors SearchPage in src-tauri/src/everything.rs.
export type SearchPage = { paths: string[]; hasMore: boolean };

export const openEverythingDownloads = () => openUrl("https://www.voidtools.com/downloads/");
export const searchEverything = (requestId: string, query: string, offset: number) =>
  invoke<SearchPage>("search_everything", { requestId, query, offset });
export const cancelEverythingSearch = (requestId: string) =>
  invoke<void>("cancel_everything_search", { requestId });
export const openSearchResult = (path: string, reveal = false) =>
  invoke<void>("everything_open_result", { path, reveal });
export const openSearchWindow = () => invoke<void>("open_everything_window");
