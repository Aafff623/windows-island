import type { MessageSource } from "../../features/messages/messagePreview";
import { DEFAULT_SOURCE_ORDER } from "../../features/messages/sourceOrder.ts";
import type { BuiltinPage, IslandPage } from "./types";

/** Which core modules are switched on; an off module is hidden on the island. */
export type IslandFeatures = {
  todo: boolean;
  shelf: boolean;
  qq: boolean;
  wechat: boolean;
  qqMail: boolean;
  telegram?: boolean;
  dingtalk?: boolean;
  feishu?: boolean;
  wecom?: boolean;
  agents: boolean;
  translation: boolean;
  /** Retained while the remaining old pages are removed; never shown. */
  music?: boolean;
  clipboard?: boolean;
  battery?: boolean;
  offWorkCountdown?: boolean;
  history?: boolean;
  plugin?: boolean;
};

/** The five product entries: Agent, schedule (todo), messages, AI, transfer. */
const PAGE_ORDER: BuiltinPage[] = ["todo", "qq", "agents", "translation", "shelf"];

export function isPageEnabled(page: IslandPage, features: IslandFeatures): boolean {
  if (page === "settings") return true;
  // Messages is one of the five product entries. Its seven sources are always listed;
  // whether each client is running only changes its place and brightness.
  if (page === "qq") return true;
  if (page === "todo" || page === "shelf" || page === "agents" || page === "translation") {
    return features[page] === true;
  }
  return false;
}

/** `page` when it is on, otherwise the first page that is, or null when every page is off. */
export function resolveIslandPage(page: IslandPage, features: IslandFeatures): IslandPage | null {
  if (isPageEnabled(page, features)) return page;
  return PAGE_ORDER.find((candidate) => isPageEnabled(candidate, features)) ?? null;
}

/** Kept for callers that used to special-case a detached clipboard page. */
export function islandPageFor(page: IslandPage, features: IslandFeatures, _clipboardDetached: boolean): IslandPage | null {
  return resolveIslandPage(page, features);
}

/** `source` when it is a real source; the retired plugin placeholder resolves to WeChat. */
export function resolveMessageSource(source: MessageSource, _features: IslandFeatures): MessageSource {
  if (source !== "plugin") return source;
  return DEFAULT_SOURCE_ORDER.find((candidate) => candidate !== "plugin") ?? source;
}
