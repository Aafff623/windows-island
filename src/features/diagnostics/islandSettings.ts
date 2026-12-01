import type { IslandSettings } from "../appearance/types";
import { logDiagnostic } from "./api";

export function diagnosticIslandSettings(settings: IslandSettings) {
  const { autoTuck, neverAutoTuck, tuckStyle, tuckDelaySeconds, tuckEdgeHeight, autoTuckRetract, autoTuckRetractDelayMs,
    keepVisibleWhileAgentRunning, keepVisibleWhileLyrics, keepVisibleWhileTodoRunning, gameAutoTuck, gameDoNotDisturb,
    collapsedAutoWidth, collapsedWidth, islandFontPercent, islandMonitor, minimizeAction, expandTrigger,
    islandShape, material, revealOnMessage } = settings;
  return { autoTuck, neverAutoTuck, tuckStyle, tuckDelaySeconds, tuckEdgeHeight, autoTuckRetract, autoTuckRetractDelayMs,
    keepVisibleWhileAgentRunning, keepVisibleWhileLyrics, keepVisibleWhileTodoRunning, gameAutoTuck, gameDoNotDisturb,
    collapsedAutoWidth, collapsedWidth, islandFontPercent, islandMonitor, minimizeAction, expandTrigger,
    islandShape, material, revealOnMessage };
}

export function logStartupSettings(settings: IslandSettings) {
  logDiagnostic("startup", "settings", diagnosticIslandSettings(settings));
}
