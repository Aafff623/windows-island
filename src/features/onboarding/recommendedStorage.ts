import { readJson, writeJson } from "../../lib/storage.ts";
import { normalizeSettings } from "../appearance/settings.ts";
import { snapshotAppearance, type PreviousAppearance } from "./recommendedPreset.ts";

const KEY = "fly-island-recommended-appearance-v0.0.2";

type Decision = { choice: "skipped" } | { choice: "applied"; previous: PreviousAppearance };

export function loadRecommendation(): Decision | null {
  const value = readJson(KEY);
  if (!value || typeof value !== "object" || !("choice" in value)) return null;
  if (value.choice === "skipped") return { choice: "skipped" };
  if (value.choice === "applied" && "previous" in value && value.previous && typeof value.previous === "object") {
    return { choice: "applied", previous: snapshotAppearance(normalizeSettings(value.previous)) };
  }
  return null;
}

export function saveRecommendation(choice: Decision) {
  return writeJson(KEY, choice);
}
