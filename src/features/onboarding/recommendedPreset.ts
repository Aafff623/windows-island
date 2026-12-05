import type { IslandSettings } from "../appearance/types";

export const RECOMMENDED_APPEARANCE = {
  fontFamily: "system",
  islandFontPercent: 100,
  pageButtonStyle: "iconLabel",
  opacity: 100,
  collapsedScale: 0.94,
  collapsedAutoWidth: true,
  collapsedAutoWidthMin: 240,
  collapsedAutoWidthMax: 275,
  collapsedWidth: 280,
  collapsedHeight: 32,
  collapsedPadding: 15,
  expandedScale: 0.94,
  marginY: 0,
  positionLocked: true,
  islandMonitor: "primary",
  islandCornerRadius: 83,
  collapsedCornerRadius: 28,
  islandCornerShape: "round",
  islandShape: "notch",
  topEdgeShoulders: true,
  topEdgeShoulderSize: 6,
  maxPanelHeight: 490,
  expandTrigger: "click",
  minimizeAction: "tuck",
  tuckStyle: "edge",
} as const satisfies Partial<IslandSettings>;

type AppearanceKey = keyof typeof RECOMMENDED_APPEARANCE;
export type PreviousAppearance = Pick<IslandSettings, AppearanceKey>;

export function snapshotAppearance(settings: IslandSettings): PreviousAppearance {
  return Object.fromEntries(
    Object.keys(RECOMMENDED_APPEARANCE).map((key) => [key, settings[key as AppearanceKey]]),
  ) as PreviousAppearance;
}
