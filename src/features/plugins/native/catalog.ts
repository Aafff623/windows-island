// Built-in feature ids. The market/install flow is gone; these ids remain only
// as internal feature gates while the product is being slimmed.

export type NativePluginId =
  | "dingtalk"
  | "feishu"
  | "wecom"
  | "telegram"
  | "cursor"
  | "kimiCode"
  | "codebuddy"
  | "antigravity"
  | "zcode"
  | "hermes"
  | "clockWeather"
  | "calendarMarks"
  | "battery"
  | "centeredClock"
  | "relay"
  | "appleMusicLyrics"
  | "screenshot"
  | "offWorkCountdown";

/** Where a built-in feature shows up; kept for callers that still narrow by kind. */
export type NativePluginKind = "messages" | "agent" | "island";

export const NATIVE_PLUGIN_IDS: readonly NativePluginId[] = [
  "dingtalk",
  "feishu",
  "wecom",
  "telegram",
  "cursor",
  "kimiCode",
  "codebuddy",
  "antigravity",
  "zcode",
  "hermes",
  "clockWeather",
  "calendarMarks",
  "battery",
  "centeredClock",
  "relay",
  "appleMusicLyrics",
  "screenshot",
  "offWorkCountdown",
];

export function isNativePluginId(value: unknown): value is NativePluginId {
  return typeof value === "string" && (NATIVE_PLUGIN_IDS as readonly string[]).includes(value);
}
