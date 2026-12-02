import { useEffect, useState } from "react";
import { loadLlmSettings, saveLlmSettings, type LlmSettings } from "./providers.ts";

/** Provider list shared by the AI window and settings; changes in another window arrive by storage event. */
export function useLlmSettings() {
  const [settings, setSettings] = useState<LlmSettings>(loadLlmSettings);
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === "fly-island-llm-providers") setSettings(loadLlmSettings());
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);
  const update = (next: LlmSettings) => {
    setSettings(next);
    saveLlmSettings(next);
  };
  return [settings, update] as const;
}
