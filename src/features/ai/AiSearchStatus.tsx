import { useEffect, useState } from "react";
import { CircleHelp, Globe2 } from "lucide-react";
import { useTranslation } from "../../i18n";
import { hasWebSearchKey } from "../web-search/api";
import { loadWebSearchSettings, searchSources, WEB_SEARCH_CHANGED, WEB_SEARCH_STORAGE_KEY, type SearchSource } from "../web-search/settings";
import { hasLlmSecret } from "./api";
import { LLM_SETTINGS_KEY, loadLlmSettings } from "./providers";
import "./AiSearchStatus.css";

type SearchStatus = "off" | "checking" | "on" | "setup";

async function hasCredential(source: SearchSource) {
  const { provider, deepseekProviderId, deepseekBaseUrl, deepseekFallback } = source;
  if (provider === "deepseek" && deepseekProviderId) {
    if (!deepseekBaseUrl) return false;
    if (await hasLlmSecret(deepseekProviderId)) return true;
    if (!deepseekFallback) return false;
  }
  return hasWebSearchKey(provider);
}

export function AiSearchStatus({ onOpenSettings }: { onOpenSettings?: () => void }) {
  const text = useTranslation().settings.webSearch;
  const [status, setStatus] = useState<SearchStatus>(() => loadWebSearchSettings().enabled ? "checking" : "off");

  useEffect(() => {
    let generation = 0;
    const refresh = () => {
      const current = ++generation;
      const settings = loadWebSearchSettings();
      if (!settings.enabled) {
        setStatus("off");
        return;
      }
      setStatus("checking");
      const sources = searchSources(settings, loadLlmSettings());
      void Promise.all(sources.map((source) => hasCredential(source).catch(() => false))).then((ready) => {
        if (current === generation) setStatus(ready.some(Boolean) ? "on" : "setup");
      });
    };
    const onStorage = ({ key }: StorageEvent) => {
      if (key === null || key === WEB_SEARCH_STORAGE_KEY || key === LLM_SETTINGS_KEY) refresh();
    };
    refresh();
    window.addEventListener("storage", onStorage);
    window.addEventListener(WEB_SEARCH_CHANGED, refresh);
    window.addEventListener("focus", refresh);
    return () => {
      generation++;
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(WEB_SEARCH_CHANGED, refresh);
      window.removeEventListener("focus", refresh);
    };
  }, []);

  const label = { on: text.composerOn, off: text.composerOff, setup: text.composerSetup, checking: text.checkingKey }[status];
  return (
    <div className="ai-search-status" data-state={status}>
      <span className="ai-search-status__label" role="status"><Globe2 size={14} aria-hidden="true" />{label}</span>
      {onOpenSettings && (status === "off" || status === "setup") && (
        <button type="button" aria-label={text.openSearchSettings} onClick={onOpenSettings}>
          <CircleHelp size={14} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
