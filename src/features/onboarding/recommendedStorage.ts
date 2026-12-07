import { readJson, readString, removeItem, writeJson, writeString } from "../../lib/storage.ts";
import { normalizeSettings } from "../appearance/settings.ts";
import { loadSettings, saveSettings, STORAGE_KEY } from "../appearance/storage.ts";
import type { IslandSettings } from "../appearance/types.ts";
import { RECOMMENDED_APPEARANCE, snapshotAppearance, type PreviousAppearance } from "./recommendedPreset.ts";

export const RECOMMENDATION_KEY = "fly-island-recommended-appearance-v0.0.2";

type Decision = { choice: "skipped" } | { choice: "applied"; previous: PreviousAppearance };

export function loadRecommendation(): Decision | null {
  const value = readJson(RECOMMENDATION_KEY);
  if (!value || typeof value !== "object" || !("choice" in value)) return null;
  if (value.choice === "skipped") return { choice: "skipped" };
  if (value.choice === "applied" && "previous" in value && value.previous && typeof value.previous === "object") {
    return { choice: "applied", previous: snapshotAppearance(normalizeSettings(value.previous)) };
  }
  return null;
}

export function subscribeRecommendation(listener: () => void) {
  const sync = (event: StorageEvent) => {
    if (event.key === null || event.key === RECOMMENDATION_KEY) listener();
  };
  window.addEventListener("storage", sync);
  window.addEventListener(RECOMMENDATION_KEY, listener);
  return () => {
    window.removeEventListener("storage", sync);
    window.removeEventListener(RECOMMENDATION_KEY, listener);
  };
}

export function recommendationChoice() {
  return loadRecommendation()?.choice ?? null;
}

export function commitRecommendation(action: "dismiss" | "apply" | "restore", automatic: boolean) {
  const commit = (): { settings?: IslandSettings } | null => {
    const decision = loadRecommendation();
    if (automatic && decision) return {};
    if (action === "dismiss" && decision) return {};
    if (action === "restore" && decision?.choice !== "applied") return {};
    if (action === "dismiss") {
      if (!writeJson(RECOMMENDATION_KEY, { choice: "skipped" })) return null;
      window.dispatchEvent(new Event(RECOMMENDATION_KEY));
      return {};
    }
    const current = loadSettings();
    const previous = decision?.choice === "applied" ? decision.previous : snapshotAppearance(current);
    const settings = { ...current, ...(action === "apply" ? RECOMMENDED_APPEARANCE : previous) };
    const savedSettings = readString(STORAGE_KEY);
    if (!saveSettings(settings)) return null;
    const next: Decision = action === "apply" ? { choice: "applied", previous } : { choice: "skipped" };
    if (!writeJson(RECOMMENDATION_KEY, next)) {
      if (savedSettings === null) removeItem(STORAGE_KEY);
      else writeString(STORAGE_KEY, savedSettings);
      return null;
    }
    window.dispatchEvent(new Event(RECOMMENDATION_KEY));
    return { settings };
  };
  return navigator.locks ? navigator.locks.request(RECOMMENDATION_KEY, commit) : Promise.resolve(commit());
}
