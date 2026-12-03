import { Fragment, useEffect, useMemo, useState } from "react";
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
  const [newPreset, setNewPreset] = useState(PROVIDER_PRESETS[0].id);
  const [savedKeys, setSavedKeys] = useState<Record<string, boolean>>({});
  const [test, setTest] = useState<{ id: string; busy: boolean; message: string; ok: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);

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
    const preset = PROVIDER_PRESETS.find((item) => item.id === newPreset) ?? PROVIDER_PRESETS[0];
    setDraft({ ...providerDraft(newProvider(preset, settings.providers)), apiKey: "" });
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

  const defaultProvider = providerFor(settings);

  return (
    <div className="llm-settings">
      {!draft && error && <p role="alert" className="llm-settings__test">{error}</p>}
      <SettingsGroup title={t.providersTitle} footer={t.providersHint}>
        {settings.providers.length === 0 ? <p className="llm-settings__empty">{t.noProvider}</p> : settings.providers.map((provider) => (
          <Fragment key={provider.id}>
            <SettingsRow
              title={provider.name}
              description={<>{provider.baseUrl}<br />{provider.model}{provider.requiresKey && <><br />{savedKeys[provider.id] ? t.savedKey : t.noKey}</>}</>}
              control={
                <div className="llm-settings__actions">
                  {provider.id === defaultProvider?.id && <span className="llm-settings__badge">{t.defaultLabel}</span>}
                  {provider.id !== defaultProvider?.id && (
                    <SettingsLinkButton onClick={() => persist({ ...settings, defaultProviderId: provider.id })}>{t.defaultLabel}</SettingsLinkButton>
                  )}
                  <SettingsLinkButton disabled={test?.id === provider.id && test.busy} onClick={() => void runTest(provider)}>{t.test}</SettingsLinkButton>
                  <SettingsLinkButton onClick={() => setDraft(providerDraft(provider))}>{t.edit}</SettingsLinkButton>
                  <SettingsLinkButton tone="danger" onClick={() => void remove(provider)}>{t.deleteProvider}</SettingsLinkButton>
                </div>
              }
            />
            {provider.requiresKey && <SettingsSecretRow
              title={t.secret}
              description={savedKeys[provider.id] ? t.savedKey : t.noKey}
              saveLabel={t.save}
              placeholder={t.savedKey}
              onSave={async (secret) => {
                if (!secret.trim()) {
                  await deleteLlmSecret(provider.id);
                  setSavedKeys((current) => ({ ...current, [provider.id]: false }));
                  return true;
                }
                await saveLlmSecret(provider.id, secret);
                setSavedKeys((current) => ({ ...current, [provider.id]: true }));
                return true;
              }}
            />}
            {test?.id === provider.id && <p className={test.ok ? "llm-settings__test llm-settings__test--ok" : "llm-settings__test"} role="status">{test.message}</p>}
          </Fragment>
        ))}
        <div className="llm-settings__add">
          <SettingsSelect value={newPreset} options={presetOptions} ariaLabel={t.preset} onChange={setNewPreset} />
          <SettingsLinkButton onClick={startAdd}>{t.addProvider}</SettingsLinkButton>
        </div>
      </SettingsGroup>

      {draft && (
        <SettingsGroup title={draft.name || t.addProvider} footer={error ?? undefined}>
          <SettingsRow title={t.preset}>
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
          </SettingsRow>
          <SettingsRow title={t.name}>
            <SettingsInput value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.currentTarget.value })} />
          </SettingsRow>
          <SettingsRow title={t.baseUrl}>
            <SettingsInput monospace value={draft.baseUrl} onChange={(event) => setDraft({ ...draft, baseUrl: event.currentTarget.value })} />
          </SettingsRow>
          <SettingsRow title={t.model}>
            <SettingsInput monospace value={draft.model} onChange={(event) => setDraft({ ...draft, model: event.currentTarget.value })} />
          </SettingsRow>
          <SettingsToggleRow title={t.requiresKey} checked={draft.requiresKey}
            onChange={(requiresKey) => setDraft({ ...draft, requiresKey, apiKey: requiresKey ? draft.apiKey : "" })} />
          {draft.requiresKey && <SettingsRow title={t.secret}>
            <SettingsInput type="password" autoComplete="off" value={draft.apiKey} placeholder={t.enterSecret}
              onChange={(event) => setDraft({ ...draft, apiKey: event.currentTarget.value })} />
          </SettingsRow>}
          <div className="llm-settings__draft-actions">
            <SettingsLinkButton disabled={test?.id === draft.id && test.busy} onClick={() => void runTest(draft, draft.apiKey)}>{t.test}</SettingsLinkButton>
            <SettingsLinkButton onClick={() => void saveDraft()}>{t.save}</SettingsLinkButton>
            <SettingsLinkButton onClick={() => { setDraft(null); setError(null); }}>{t.cancel}</SettingsLinkButton>
          </div>
          {test?.id === draft.id && <p className={test.ok ? "llm-settings__test llm-settings__test--ok" : "llm-settings__test"} role="status">{test.message}</p>}
        </SettingsGroup>
      )}
    </div>
  );
}
