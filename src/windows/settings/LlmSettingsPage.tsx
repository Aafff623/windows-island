import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Cpu, Plus } from "lucide-react";
import { SettingsGroup } from "../../components/settings/SettingsGroup";
import { SettingsInput } from "../../components/settings/SettingsInput";
import { SettingsLinkButton } from "../../components/settings/SettingsLinkButton";
import { SettingsRow } from "../../components/settings/SettingsRow";
import { SettingsSecretRow } from "../../components/settings/SettingsSecretRow";
import { SettingsSelect } from "../../components/settings/SettingsSelect";
import { SettingsToggleRow } from "../../components/settings/SettingsToggleRow";
import { useTranslation } from "../../i18n";
import { deleteLlmSecret, hasLlmSecret, saveLlmSecret, testLlmProvider } from "../../features/ai/api";
import {
  loadLlmSettings, newProvider, PROVIDER_PRESETS, providerFor, saveLlmSettings,
  type LlmProvider, type LlmSettings,
} from "../../features/ai/providers";
import "./LlmSettingsPage.css";

type Draft = LlmProvider & { apiKey: string };

function providerDraft(provider: LlmProvider): Draft {
  return { ...provider, apiKey: "" };
}

export function LlmSettingsPage() {
  const t = useTranslation().translator;
  const [settings, setSettings] = useState<LlmSettings>(loadLlmSettings);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [savedKeys, setSavedKeys] = useState<Record<string, boolean>>({});
  const [credentialBusy, setCredentialBusy] = useState(false);
  const [test, setTest] = useState<{ id: string; busy: boolean; message: string; ok: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const draftId = draft?.id;

  useEffect(() => {
    if (draftId) nameInput.current?.focus();
  }, [draftId]);

  useEffect(() => {
    let cancelled = false;
    for (const provider of settings.providers) {
      void hasLlmSecret(provider.id).then((has) => {
        if (!cancelled) setSavedKeys((current) => ({ ...current, [provider.id]: has }));
      }).catch(() => undefined);
    }
    return () => { cancelled = true; };
  }, [settings.providers]);

  const presetOptions = useMemo(() => PROVIDER_PRESETS.map((preset) => ({ value: preset.id, label: preset.name })), []);
  const persist = (next: LlmSettings) => {
    const normalized: LlmSettings = {
      providers: next.providers,
      defaultProviderId: next.providers.some((provider) => provider.id === next.defaultProviderId)
        ? next.defaultProviderId : next.providers[0]?.id ?? null,
    };
    setSettings(normalized);
    saveLlmSettings(normalized);
  };

  const startAdd = () => {
    setDraft(providerDraft(newProvider(PROVIDER_PRESETS[0], settings.providers)));
    setError(null);
  };
  const saveDraft = async () => {
    if (!draft) return;
    if (!draft.name.trim() || !draft.baseUrl.trim() || !draft.model.trim()) {
      setError(t.noProvider);
      return;
    }
    const provider: LlmProvider = {
      id: draft.id, name: draft.name.trim(), presetId: draft.presetId,
      baseUrl: draft.baseUrl.trim(), model: draft.model.trim(), requiresKey: draft.requiresKey,
    };
    const exists = settings.providers.some((item) => item.id === provider.id);
    const providers = exists
      ? settings.providers.map((item) => item.id === provider.id ? provider : item)
      : [...settings.providers, provider];
    try {
      if (draft.requiresKey && draft.apiKey.trim()) {
        await saveLlmSecret(provider.id, draft.apiKey);
        setSavedKeys((current) => ({ ...current, [provider.id]: true }));
      }
      persist({ providers, defaultProviderId: settings.defaultProviderId ?? provider.id });
      setDraft(null);
      setError(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  };
  const remove = async (provider: LlmProvider) => {
    try {
      await deleteLlmSecret(provider.id);
      persist({
        providers: settings.providers.filter((item) => item.id !== provider.id),
        defaultProviderId: settings.defaultProviderId === provider.id ? null : settings.defaultProviderId,
      });
      setError(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  };
  const runTest = async (provider: LlmProvider, draftKey?: string) => {
    setTest({ id: provider.id, busy: true, message: t.testing, ok: false });
    try {
      const reply = await testLlmProvider({
        providerId: provider.id, baseUrl: provider.baseUrl, model: provider.model,
        apiKey: draftKey?.trim() || undefined, requiresKey: provider.requiresKey,
      });
      setTest({ id: provider.id, busy: false, message: `${t.testOk}${reply ? ` · ${reply}` : ""}`, ok: true });
    } catch (reason) {
      setTest({ id: provider.id, busy: false, message: reason instanceof Error ? reason.message : String(reason), ok: false });
    }
  };
  const updateSecret = async (provider: LlmProvider, secret: string) => {
    setCredentialBusy(true);
    try {
      if (secret.trim()) await saveLlmSecret(provider.id, secret);
      else await deleteLlmSecret(provider.id);
      setSavedKeys((current) => ({ ...current, [provider.id]: Boolean(secret.trim()) }));
      setError(null);
      return true;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
      return false;
    } finally {
      setCredentialBusy(false);
    }
  };

  const defaultProvider = providerFor(settings);

  return (
    <div className="llm-settings">
      {!draft && error && <p role="alert" className="llm-settings__test" data-result="error">{error}</p>}
      <SettingsGroup title={t.providersTitle} footer={t.providersHint} action={
        <SettingsLinkButton disabled={Boolean(draft) || credentialBusy} onClick={startAdd}><Plus size={14} aria-hidden="true" />{t.addProvider}</SettingsLinkButton>
      }>
        {settings.providers.length === 0 ? <p className="llm-settings__empty">{t.noProvider}</p> : settings.providers.map((provider) => (
          <article className="llm-settings__provider" key={provider.id}>
            <div className="llm-settings__identity">
              <span className="llm-settings__mark"><Cpu size={17} strokeWidth={1.6} aria-hidden="true" /></span>
              <div>
                <div className="llm-settings__name">
                  <strong>{provider.name}</strong>
                  {provider.id === defaultProvider?.id && <span className="llm-settings__badge">{t.defaultLabel}</span>}
                </div>
                <p className="llm-settings__model">{provider.model}</p>
                <p className="llm-settings__endpoint">{provider.baseUrl}</p>
              </div>
            </div>
            <div className="llm-settings__actions">
              <SettingsLinkButton disabled={Boolean(test?.busy)} onClick={() => void runTest(provider)}>{t.test}</SettingsLinkButton>
              <SettingsLinkButton disabled={Boolean(draft) || credentialBusy} onClick={() => { setError(null); setDraft(providerDraft(provider)); }}>{t.edit}</SettingsLinkButton>
              {provider.id !== defaultProvider?.id && (
                <SettingsLinkButton onClick={() => persist({ ...settings, defaultProviderId: provider.id })}>{t.defaultLabel}</SettingsLinkButton>
              )}
              <SettingsLinkButton tone="danger" disabled={Boolean(draft) || credentialBusy} onClick={() => void remove(provider)}>{t.deleteProvider}</SettingsLinkButton>
            </div>
            {provider.requiresKey && (
              <details className="llm-settings__credentials">
                <summary><span>{t.secret}</span><small>{savedKeys[provider.id] ? t.savedKey : t.noKey}</small><ChevronDown size={14} aria-hidden="true" /></summary>
                <SettingsSecretRow title={t.secret} saveLabel={t.saveSecret}
                  placeholder={savedKeys[provider.id] ? t.replaceSecret : t.enterSecret} disabled={Boolean(draft) || credentialBusy}
                  onSave={async (secret) => Boolean(secret.trim()) && await updateSecret(provider, secret)} />
                {savedKeys[provider.id] && <div className="llm-settings__credential-actions">
                  <SettingsLinkButton tone="danger" disabled={Boolean(draft) || credentialBusy} onClick={() => void updateSecret(provider, "")}>{t.deleteSecret}</SettingsLinkButton>
                </div>}
              </details>
            )}
            {test?.id === provider.id && test.id !== draftId && (
              <p className="llm-settings__test" data-result={test.busy ? "busy" : test.ok ? "ok" : "error"} role="status">{test.message}</p>
            )}
          </article>
        ))}
      </SettingsGroup>

      {draft && (
        <SettingsGroup title={draft.name || t.addProvider}>
          <SettingsRow title={t.preset} control={
            <SettingsSelect
              value={draft.presetId}
              options={presetOptions}
              ariaLabel={t.preset}
              onChange={(presetId) => {
                const preset = PROVIDER_PRESETS.find((item) => item.id === presetId);
                if (!preset) return;
                setDraft({ ...draft, presetId, name: preset.name, baseUrl: preset.baseUrl, model: preset.model });
              }}
            />
          } />
          <SettingsRow title={t.name} labelFor="llm-provider-name">
            <SettingsInput id="llm-provider-name" ref={nameInput} value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.currentTarget.value })} />
          </SettingsRow>
          <SettingsRow title={t.baseUrl} labelFor="llm-provider-url">
            <SettingsInput id="llm-provider-url" monospace value={draft.baseUrl} onChange={(event) => setDraft({ ...draft, baseUrl: event.currentTarget.value })} />
          </SettingsRow>
          <SettingsRow title={t.model} labelFor="llm-provider-model">
            <SettingsInput id="llm-provider-model" monospace value={draft.model} onChange={(event) => setDraft({ ...draft, model: event.currentTarget.value })} />
          </SettingsRow>
          <SettingsToggleRow title={t.requiresKey} checked={draft.requiresKey}
            onChange={(requiresKey) => setDraft({ ...draft, requiresKey, apiKey: requiresKey ? draft.apiKey : "" })} />
          {draft.requiresKey && <SettingsRow title={t.secret} labelFor="llm-provider-key">
            <SettingsInput id="llm-provider-key" type="password" autoComplete="off" value={draft.apiKey} placeholder={savedKeys[draft.id] ? t.replaceSecret : t.enterSecret}
              onChange={(event) => setDraft({ ...draft, apiKey: event.currentTarget.value })} />
          </SettingsRow>}
          {error && <p className="llm-settings__test" data-result="error" role="alert">{error}</p>}
          {test?.id === draft.id && (
            <p className="llm-settings__test" data-result={test.busy ? "busy" : test.ok ? "ok" : "error"} role="status">{test.message}</p>
          )}
          <div className="llm-settings__draft-actions">
            <SettingsLinkButton disabled={Boolean(test?.busy)} onClick={() => void runTest(draft, draft.apiKey)}>{t.test}</SettingsLinkButton>
            <SettingsLinkButton onClick={() => { setDraft(null); setError(null); }}>{t.cancel}</SettingsLinkButton>
            <button type="button" className="llm-settings__save" onClick={() => void saveDraft()}>{t.save}</button>
          </div>
        </SettingsGroup>
      )}
    </div>
  );
}
