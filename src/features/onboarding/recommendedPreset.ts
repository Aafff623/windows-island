import type { IslandSettings } from "../appearance/types";

export const RECOMMENDED_APPEARANCE = {
  fontFamily: "system",
  islandFontPercent: 100,
  pageButtonStyle: "icon",
  opacity: 100,
  collapsedScale: 0.92,
  collapsedAutoWidth: true,
  collapsedAutoWidthMin: 240,
  collapsedAutoWidthMax: 275,
  collapsedWidth: 280,
  collapsedHeight: 32,
  collapsedPadding: 15,
  expandedScale: 1,
  marginY: 0,
  positionLocked: false,
  islandMonitor: "primary",
  islandCornerRadius: 17,
  collapsedCornerRadius: 11,
  islandCornerShape: "squircle",
  islandShape: "notch",
  topEdgeShoulders: false,
  topEdgeShoulderSize: 10,
  maxPanelHeight: 490,
  expandTrigger: "click",
  minimizeAction: "tuck",
  tuckStyle: "line",
} as const satisfies Partial<IslandSettings>;

type AppearanceKey = keyof typeof RECOMMENDED_APPEARANCE;
export type PreviousAppearance = Pick<IslandSettings, AppearanceKey>;

export function snapshotAppearance(settings: IslandSettings): PreviousAppearance {
  return Object.fromEntries(
    Object.keys(RECOMMENDED_APPEARANCE).map((key) => [key, settings[key as AppearanceKey]]),
  ) as PreviousAppearance;
}
