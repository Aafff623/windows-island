import { useEffect, useId, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ChevronDown, Flame, Globe2, Shield, Sparkles } from "lucide-react";
import { SettingsLinkButton } from "../../components/settings/SettingsLinkButton";
import { SettingsRow } from "../../components/settings/SettingsRow";
import { SettingsSecretRow } from "../../components/settings/SettingsSecretRow";
import { SettingsSelect } from "../../components/settings/SettingsSelect";
import { SettingsSwitch } from "../../components/settings/SettingsSwitch";
import { hasLlmSecret } from "../../features/ai/api";
import type { LlmSettings } from "../../features/ai/providers";
import { cancelWebSearch, deleteWebSearchKey, hasWebSearchKey, runWebSearch, saveWebSearchKey } from "../../features/web-search/api";
import {
  isOfficialDeepSeek, SEARCH_PROVIDER_NAMES, searchSources, type SearchProvider, type WebSearchSettings,
} from "../../features/web-search/settings";
import { useTranslation } from "../../i18n";

const sourceIcons = { deepseek: Sparkles, tavily: Globe2, brave: Shield, firecrawl: Flame };
const standalone = "standalone";
const auto = "";
type KeyState = "checking" | "ready" | "missing" | "unknown";
type Feedback = { kind: "success"; count: number } | { kind: "testFailure"; detail: string } | { kind: "credentialFailure" };

function credentialState(present: boolean): KeyState {
  return present ? "ready" : "missing";
}

export function WebSearchSourceSettings({
  provider, settings, llm, canMoveUp, canMoveDown, onMove, onEnabled, onCredentialChange,
}: {
  provider: SearchProvider;
  settings: WebSearchSettings;
  llm: LlmSettings;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onMove: (direction: -1 | 1) => void;
  onEnabled: (enabled: boolean) => void;
  onCredentialChange: (id: string | null) => void;
}) {
  const text = useTranslation();
  const t = text.settings.webSearch;
  const name = SEARCH_PROVIDER_NAMES[provider];
  const Icon = sourceIcons[provider];
  const [keyCheck, setKeyCheck] = useState<{ id: string | undefined; separate: KeyState; linked: KeyState }>();
  const [feedback, setFeedback] = useState<Feedback>();
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const requestRef = useRef<string | null>(null);
  const testSource = searchSources({ ...settings, enabled: true, enabledSources: [provider] }, llm)[0];
  const linkedId = testSource?.deepseekBaseUrl ? testSource.deepseekProviderId : undefined;
  const credentialId = settings.deepseekProviderId ?? auto;
  const invalidProfile = provider === "deepseek" && credentialId !== auto && credentialId !== standalone && !linkedId;
  const useDedicatedKey = provider !== "deepseek" || credentialId === auto || credentialId === standalone;
  const linkedKey = keyCheck?.id === linkedId ? keyCheck?.linked ?? "checking" : "checking";
  const separateKey = keyCheck?.separate ?? "checking";
  const keyState = invalidProfile ? "missing"
    : linkedId && !(credentialId === auto && linkedKey === "missing") ? linkedKey : separateKey;
  const isEnabled = settings.enabledSources.includes(provider);
  const statusId = useId();
  const names = {
    checking: t.checkingKey,
    ready: t.savedKey,
    missing: t.missingKey,
    unknown: t.keyStatusUnavailable,
  };

  useEffect(() => {
    let live = true;
    const separate = hasWebSearchKey(provider).then(credentialState, () => "unknown" as const);
    const linked: Promise<KeyState> | KeyState = linkedId
      ? hasLlmSecret(linkedId).then(credentialState, () => "unknown" as const) : "missing";
    void Promise.all([separate, linked]).then(([separate, linked]) => {
      if (live) setKeyCheck({ id: linkedId, separate, linked });
    });
    return () => { live = false; };
  }, [linkedId, provider]);

  useEffect(() => () => {
    const requestId = requestRef.current;
    requestRef.current = null;
    if (requestId) void cancelWebSearch(requestId).catch(() => undefined);
  }, []);

  const updateSecret = async (raw: string, remove = false) => {
    const key = raw.trim();
    if (saving || testing || (!key && !remove)) return false;
    setSaving(true);
    setFeedback(undefined);
    try {
      if (remove) await deleteWebSearchKey(provider);
      else await saveWebSearchKey(provider, key);
      setKeyCheck({ id: linkedId, separate: credentialState(!remove), linked: linkedKey });
      return true;
    } catch {
      setFeedback({ kind: "credentialFailure" });
      return false;
    } finally {
      setSaving(false);
    }
  };

  const test = async () => {
    if (!testSource || invalidProfile || requestRef.current || saving) return;
    const requestId = crypto.randomUUID();
    requestRef.current = requestId;
    setTesting(true);
    setFeedback(undefined);
    try {
      const response = await runWebSearch({ requestId, query: "example.com", sources: [testSource] });
      if (requestRef.current === requestId) setFeedback({ kind: "success", count: response.results.length });
    } catch (reason) {
      const detail = typeof reason === "string" ? reason : reason instanceof Error ? reason.message : "";
      if (requestRef.current === requestId) setFeedback({ kind: "testFailure", detail });
    } finally {
      if (requestRef.current === requestId) {
        requestRef.current = null;
        setTesting(false);
      }
    }
  };

  const credentials = [
    { value: auto, label: t.autoKey },
    { value: standalone, label: t.separateKey },
    ...llm.providers.filter(isOfficialDeepSeek).map((entry) => ({ value: entry.id, label: t.llmKey(entry.name) })),
  ];
  if (provider === "deepseek" && !credentials.some(({ value }) => value === credentialId)) {
    credentials.push({ value: credentialId, label: t.missingProfile });
  }

  return (
    <div className="web-search-source" data-provider={provider}>
      <div className="web-search-source__header">
        <details className="web-search-source__details">
          <summary className="web-search-source__summary" aria-describedby={statusId}>
            <span className="web-search-source__icon" aria-hidden="true"><Icon size={16} strokeWidth={1.8} /></span>
            <span className="web-search-source__identity">
              <strong>{name}</strong>
              <small id={statusId} data-ready={keyState === "ready"}>{invalidProfile ? t.missingProfile : names[keyState]}</small>
            </span>
            <ChevronDown className="web-search-source__chevron" size={15} aria-hidden="true" />
          </summary>
          <div className="web-search-source__configuration">
            {provider === "deepseek" && <div className="web-search-source__credential"><SettingsRow title={t.credential} control={
              <SettingsSelect ariaLabel={t.credential} value={credentialId} options={credentials} disabled={saving || testing}
                onChange={(id) => { setFeedback(undefined); onCredentialChange(id || null); }} />
            } /></div>}
            {useDedicatedKey && <SettingsSecretRow title={text.translator.secret} saveLabel={text.translator.saveSecret}
              placeholder={text.translator.enterSecret} disabled={saving || testing} onSave={updateSecret} />}
            {!useDedicatedKey && !invalidProfile && keyState === "missing" && <p className="web-search-settings__notice">{t.linkedKeyMissing}</p>}
            <div className="web-search-source__buttons">
              <SettingsLinkButton disabled={saving || testing || keyState === "missing" || keyState === "checking"}
                onClick={() => void test()}>{testing ? t.testing : t.test}</SettingsLinkButton>
              {useDedicatedKey && separateKey === "ready" && <SettingsLinkButton tone="danger" disabled={saving || testing}
                onClick={() => void updateSecret("", true)}>{t.removeKey}</SettingsLinkButton>}
            </div>
            {feedback && <p className="web-search-settings__notice" data-error={feedback.kind !== "success" || undefined}
              role={feedback.kind === "success" ? "status" : "alert"}>
              {feedback.kind === "success" ? t.testSuccess(feedback.count)
                : feedback.kind === "testFailure" ? feedback.detail || t.testFailure : t.credentialFailure}
            </p>}
          </div>
        </details>
        <div className="web-search-source__controls">
          <button type="button" disabled={!canMoveUp} aria-label={t.moveUp(name)} title={t.moveUp(name)}
            onClick={() => onMove(-1)}><ArrowUp size={15} aria-hidden="true" /></button>
          <button type="button" disabled={!canMoveDown} aria-label={t.moveDown(name)} title={t.moveDown(name)}
            onClick={() => onMove(1)}><ArrowDown size={15} aria-hidden="true" /></button>
          <SettingsSwitch size="small" ariaLabel={t.sourceToggle(name)} checked={isEnabled} onChange={onEnabled} />
        </div>
      </div>
    </div>
  );
}
