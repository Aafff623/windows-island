import type { NativePluginId } from "./catalog.ts";

/**
 * The market is gone, so the remaining built-in features are no longer gated by
 * install state. Core message/Agent adapters are always on; the island extras
 * that this product no longer ships stay off until their code is removed.
 */
const CORE_FEATURES: readonly NativePluginId[] = [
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
  "relay",
  "calendarMarks",
];

const ENABLED = Object.fromEntries(
  (
    [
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
    ] as const
  ).map((id) => [id, CORE_FEATURES.includes(id)]),
) as Record<NativePluginId, boolean>;

/** Which built-in features are active. Always the same set; kept as a hook for callers. */
export function useNativePlugins(): Record<NativePluginId, boolean> {
  return ENABLED;
}
