import { useEffect, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import type { IslandSettings } from "../../features/appearance/types";
import { RecommendedAppearance } from "../../features/onboarding/RecommendedAppearance";
import { isFirstLaunch } from "../../features/onboarding/firstLaunch";
import { loadRecommendation } from "../../features/onboarding/recommendedStorage";
import { holdIsland } from "./islandHold";

export function IslandRecommendation({ manuallyOpened, expanded, settings, onApply }: {
  manuallyOpened: boolean;
  expanded: boolean;
  settings: IslandSettings;
  onApply: (patch: Partial<IslandSettings>) => void;
}) {
  const [dismissed, setDismissed] = useState(false);
  const showing = isTauri() && !isFirstLaunch() && manuallyOpened && expanded && !dismissed && !loadRecommendation();
  useEffect(() => {
    if (showing) return holdIsland("recommended-appearance");
  }, [showing]);
  return showing ? <RecommendedAppearance settings={settings} onApply={onApply} onClose={() => setDismissed(true)} /> : null;
}
