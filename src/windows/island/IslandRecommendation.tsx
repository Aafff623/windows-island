import { useLayoutEffect, useSyncExternalStore } from "react";
import { isTauri } from "@tauri-apps/api/core";
import type { IslandSettings } from "../../features/appearance/types";
import { RecommendedAppearance } from "../../features/onboarding/RecommendedAppearance";
import { isFirstLaunch } from "../../features/onboarding/firstLaunch";
import { recommendationChoice, subscribeRecommendation } from "../../features/onboarding/recommendedStorage";
import { holdIsland } from "./islandHold";

export function IslandRecommendation({ manuallyOpened, expanded, settings, onApply, onClose }: {
  manuallyOpened: boolean;
  expanded: boolean;
  settings: IslandSettings;
  onApply: (next: IslandSettings) => void;
  onClose: () => void;
}) {
  const choice = useSyncExternalStore(subscribeRecommendation, recommendationChoice);
  const showing = isTauri() && !isFirstLaunch() && manuallyOpened && expanded && !choice;
  useLayoutEffect(() => {
    if (showing) return holdIsland("recommended-appearance");
  }, [showing]);
  return showing ? <RecommendedAppearance automatic settings={settings} onApply={onApply} onClose={onClose} /> : null;
}
