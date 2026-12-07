const ALL_SETTINGS_CATEGORIES = [
  "general",
  "appearance",
  "network",
  "todos",
  "messages",
  "performance",
  "translation",
  "llm",
  "webSearch",
  "transfer",
  "agents",
  "agentConnect",
] as const;

export type StaticSettingsCategory = (typeof ALL_SETTINGS_CATEGORIES)[number];
export type SettingsCategory = StaticSettingsCategory;
export const SETTINGS_CATEGORIES = ALL_SETTINGS_CATEGORIES;

export type SettingsGroup = "basics" | "features" | "agents";

/** Sidebar sections: app-wide settings, the core modules, and the two AI Agent pages. */
export const SETTINGS_GROUPS: readonly { label: SettingsGroup; categories: readonly SettingsCategory[] }[] = [
  { label: "basics", categories: ["general", "appearance", "network"] },
  { label: "features", categories: ["todos", "messages", "performance", "translation", "llm", "webSearch", "transfer"] },
  { label: "agents", categories: ["agents", "agentConnect"] },
];

export function settingsGroups() {
  return SETTINGS_GROUPS;
}

export const DEFAULT_SETTINGS_CATEGORY: SettingsCategory = "general";

/** Pages that were merged into another, by their old name: what the island or a link still asks for. */
const MERGED_CATEGORIES: Readonly<Record<string, SettingsCategory>> = {
  qq: "messages",
  wechat: "messages",
  mail: "messages",
  updates: "general",
  shelf: "todos",
  clipboard: "todos",
  music: "general",
  weather: "general",
  devices: "general",
  battery: "general",
  centeredClock: "general",
  clockWeather: "general",
  screenshot: "general",
  plugins: "general",
  about: "general",
  agentAlerts: "agents",
  sounds: "agents",
  agentApprovals: "agents",
};

/** The page a category name opens, old names included; null when there is no such page. */
export function settingsCategoryFor(name: string): SettingsCategory | null {
  if ((SETTINGS_CATEGORIES as readonly string[]).includes(name)) return name as SettingsCategory;
  return MERGED_CATEGORIES[name] ?? null;
}
