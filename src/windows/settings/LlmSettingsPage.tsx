import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ChevronDown, Download, Plus } from "lucide-react";
import { SettingsGroup } from "../../components/settings/SettingsGroup";
import { SettingsInput } from "../../components/settings/SettingsInput";
import { SettingsLinkButton } from "../../components/settings/SettingsLinkButton";
import { SettingsRow } from "../../components/settings/SettingsRow";
import { SettingsSecretRow } from "../../components/settings/SettingsSecretRow";
import { SettingsSelect } from "../../components/settings/SettingsSelect";
import { useTranslation } from "../../i18n";
import { deleteLlmSecret, hasLlmSecret, listLlmModels, saveLlmSecret, testLlmProvider } from "../../features/ai/api";
import {
  loadLlmSettings, newProvider, PROVIDER_PRESETS, providerFor, saveLlmSettings,
  type LlmProvider, type LlmSettings, type ProviderPreset,
} from "../../features/ai/providers";
import { LlmProviderCatalog } from "./LlmProviderCatalog";
import { LlmProviderMark } from "./LlmProviderMark";
import "./LlmSettingsPage.css";

type Draft = LlmProvider & { apiKey: string };

function providerDraft(provider: LlmProvider): Draft {
  return { ...provider, apiKey: "" };
}

export function LlmSettingsPage() {
  const t = useTranslation().translator;
  const [settings, setSettings] = useState<LlmSettings>(loadLlmSettings);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [catalog, setCatalog] = useState(false);
  const [models, setModels] = useState<string[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [savedKeys, setSavedKeys] = useState<Record<string, boolean>>({});
  const [credentialBusy, setCredentialBusy] = useState(false);
  const [test, setTest] = useState<{ id: string; busy: boolean; message: string; ok: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const draftId = draft?.id;
  const original = settings.providers.find((provider) => provider.id === draftId);
  const preset = PROVIDER_PRESETS.find((preset) => preset.id === draft?.presetId);
  const busy = credentialBusy || loadingModels || Boolean(test?.busy);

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

  const persist = (next: LlmSettings) => {
    const normalized: LlmSettings = {
      providers: next.providers,
      defaultProviderId: next.providers.some((provider) => provider.id === next.defaultProviderId)
        ? next.defaultProviderId : next.providers[0]?.id ?? null,
    };
    if (!saveLlmSettings(normalized)) return false;
    setSettings(normalized);
    return true;
  };

  const editDraft = (next: Draft | null) => {
    setDraft(next);
    setError(null);
    setTest(null);
    setModels([]);
  };
  const pickPreset = (preset: ProviderPreset) => {
    const provider = newProvider(preset);
    editDraft(providerDraft({ ...provider, name: preset.id === "custom" ? "" : preset.name }));
    setCatalog(false);
  };
  const checkDraft = (value: Draft, modelRequired: boolean) => {
    if (modelRequired && (!value.name.trim() || !value.model.trim())) return t.catalogRequired;
    try {
      const url = new URL(value.baseUrl.trim());
      const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
      if ((url.protocol !== "https:" && !(url.protocol === "http:" && loopback))
        || url.username || url.password || url.search || url.hash) return t.catalogInvalidUrl;
    } catch {
      return t.catalogInvalidUrl;
    }
    if (original && value.baseUrl.trim() !== original.baseUrl && savedKeys[value.id] !== false) return t.catalogEndpointKey;
    if (value.requiresKey && !value.apiKey.trim() && !savedKeys[value.id]) return t.catalogKeyMissing;
    return null;
  };
  const saveDraft = async () => {
    if (!draft || busy) return;
    const validation = checkDraft(draft, true);
    if (validation) { setError(validation); return; }
    const provider: LlmProvider = {
      id: draft.id, name: draft.name.trim(), presetId: draft.presetId,
      baseUrl: draft.baseUrl.trim(), model: draft.model.trim(), requiresKey: draft.requiresKey,
    };
    const exists = settings.providers.some((item) => item.id === provider.id);
    const providers = exists
      ? settings.providers.map((item) => item.id === provider.id ? provider : item)
      : [...settings.providers, provider];
    setCredentialBusy(true);
    if (!persist({ providers, defaultProviderId: settings.defaultProviderId ?? provider.id })) {
      setCredentialBusy(false);
      setError(t.catalogSaveFailed);
      return;
    }
    try {
      if (draft.requiresKey && draft.apiKey.trim()) {
        await saveLlmSecret(provider.id, draft.apiKey);
        setSavedKeys((current) => ({ ...current, [provider.id]: true }));
      }
      editDraft(null);
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : String(reason);
      setError(persist(settings) ? message : `${message} ${t.catalogSaveFailed}`);
    } finally {
      setCredentialBusy(false);
    }
  };
  const remove = async (provider: LlmProvider) => {
    if (busy) return;
    setCredentialBusy(true);
    if (!persist({
      providers: settings.providers.filter((item) => item.id !== provider.id),
      defaultProviderId: settings.defaultProviderId === provider.id ? null : settings.defaultProviderId,
    })) {
      setCredentialBusy(false);
      setError(t.catalogSaveFailed);
      return;
    }
    try {
      await deleteLlmSecret(provider.id);
      setError(null);
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : String(reason);
      setError(persist(settings) ? message : `${message} ${t.catalogSaveFailed}`);
    } finally {
      setCredentialBusy(false);
    }
  };
  const runTest = async (provider: LlmProvider, draftKey?: string) => {
    if (busy) return;
    if (draft && provider.id === draft.id) {
      const validation = checkDraft(draft, true);
      if (validation) { setError(validation); return; }
    }
    setError(null);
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
  const discover = async () => {
    if (!draft || busy) return;
    const validation = checkDraft(draft, false);
    if (validation) { setError(validation); return; }
    setError(null);
    setModels([]);
    setLoadingModels(true);
    try {
      const found = await listLlmModels({
        providerId: draft.id, baseUrl: draft.baseUrl.trim(), requiresKey: draft.requiresKey,
        apiKey: draft.apiKey.trim() || undefined,
      });
      setModels(found);
      if (!found.length) setError(t.catalogNoModels);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setLoadingModels(false);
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

  if (catalog) return <LlmProviderCatalog onPick={pickPreset} onBack={() => setCatalog(false)} />;

  return (
    <div className="llm-settings">
      {!draft && error && <p role="alert" className="llm-settings__test" data-result="error">{error}</p>}
      {!draft && <SettingsGroup title={t.providersTitle} footer={t.providersHint} action={
        <SettingsLinkButton disabled={busy} onClick={() => { setError(null); setCatalog(true); }}><Plus size={14} aria-hidden="true" />{t.addProvider}</SettingsLinkButton>
      }>
        {settings.providers.length === 0 ? <p className="llm-settings__empty">{t.noProvider}</p> : settings.providers.map((provider) => (
          <article className="llm-settings__provider" key={provider.id}>
            <div className="llm-settings__identity">
              <LlmProviderMark icon={PROVIDER_PRESETS.find((preset) => preset.id === provider.presetId)?.icon} />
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
              <SettingsLinkButton disabled={busy} onClick={() => void runTest(provider)}>{t.test}</SettingsLinkButton>
              <SettingsLinkButton disabled={busy} onClick={() => editDraft(providerDraft(provider))}>{t.edit}</SettingsLinkButton>
              {provider.id !== defaultProvider?.id && (
                <SettingsLinkButton disabled={busy} onClick={() => setError(persist({ ...settings, defaultProviderId: provider.id }) ? null : t.catalogSaveFailed)}>{t.defaultLabel}</SettingsLinkButton>
              )}
              <SettingsLinkButton tone="danger" disabled={busy} onClick={() => void remove(provider)}>{t.deleteProvider}</SettingsLinkButton>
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
      </SettingsGroup>}

      {draft && (
        <>
        <header className="llm-catalog__heading">
          <button className="llm-catalog__back" type="button" disabled={busy} aria-label={t.cancel} onClick={() => editDraft(null)}><ArrowLeft size={18} /></button>
          <h2>{original ? t.edit : t.addProvider}</h2>
        </header>
        <SettingsGroup title={preset?.id === "custom" ? t.providers.custom : preset?.name ?? draft.name}
          icon={preset?.icon && <LlmProviderMark icon={preset.icon} />} action={!original ? (
          <SettingsLinkButton disabled={busy} onClick={() => { editDraft(null); setCatalog(true); }}>{t.catalogChange}</SettingsLinkButton>
        ) : undefined}>
          <SettingsRow title={t.name} labelFor="llm-provider-name">
            <SettingsInput id="llm-provider-name" ref={nameInput} maxLength={60} disabled={busy} value={draft.name} onChange={(event) => { setDraft({ ...draft, name: event.currentTarget.value }); setError(null); }} />
          </SettingsRow>
          <SettingsRow title={t.catalogAuth} control={<SettingsSelect ariaLabel={t.catalogAuth} disabled={busy}
            value={draft.requiresKey ? "key" : "none"} options={[{ value: "key", label: t.secret }, { value: "none", label: t.catalogNoAuth }]}
            onChange={(value) => editDraft({ ...draft, requiresKey: value === "key", apiKey: "" })} />} />
          {draft.requiresKey && <SettingsRow title={t.secret} labelFor="llm-provider-key">
            <SettingsInput id="llm-provider-key" type="password" autoComplete="off" maxLength={2000} disabled={busy} value={draft.apiKey}
              placeholder={savedKeys[draft.id] ? t.replaceSecret : t.enterSecret}
              onChange={(event) => editDraft({ ...draft, apiKey: event.currentTarget.value })} />
          </SettingsRow>}
          <SettingsRow title={t.baseUrl} labelFor="llm-provider-url"
            description={preset && preset.id !== "custom" && !preset.baseUrl ? t.catalogManualEndpoint : undefined}>
            <SettingsInput id="llm-provider-url" monospace maxLength={500} disabled={busy} value={draft.baseUrl} placeholder="https://…/v1"
              onChange={(event) => editDraft({ ...draft, baseUrl: event.currentTarget.value })} />
          </SettingsRow>
          <SettingsRow title={t.model} labelFor="llm-provider-model">
            <SettingsInput id="llm-provider-model" monospace maxLength={200} disabled={busy} value={draft.model}
              onChange={(event) => { setDraft({ ...draft, model: event.currentTarget.value }); setTest(null); setError(null); }} />
          </SettingsRow>
          <div className="llm-settings__discover">
            <SettingsLinkButton disabled={busy} onClick={() => void discover()}>
              <Download size={14} aria-hidden="true" />{loadingModels ? t.catalogFetchingModels : t.catalogFetchModels}
            </SettingsLinkButton>
            {models.length > 0 && <SettingsSelect ariaLabel={t.catalogPickModel} value={models.includes(draft.model) ? draft.model : ""}
              options={[{ value: "", label: t.catalogPickModel }, ...models.map((id) => ({ value: id, label: id }))]}
              onChange={(model) => { if (model) { setDraft({ ...draft, model }); setTest(null); } }} />}
          </div>
          {error && <p className="llm-settings__test" data-result="error" role="alert">{error}</p>}
          {test?.id === draft.id && (
            <p className="llm-settings__test" data-result={test.busy ? "busy" : test.ok ? "ok" : "error"} role="status">{test.message}</p>
          )}
          <div className="llm-settings__draft-actions">
            <SettingsLinkButton disabled={busy} onClick={() => void runTest(draft, draft.apiKey)}>{t.test}</SettingsLinkButton>
            <SettingsLinkButton disabled={busy} onClick={() => editDraft(null)}>{t.cancel}</SettingsLinkButton>
            <button type="button" className="llm-settings__save" disabled={busy} onClick={() => void saveDraft()}>{t.save}</button>
          </div>
        </SettingsGroup>
        </>
      )}
    </div>
  );
}
