import { useEffect, useState } from "react";
import { SettingsGroup } from "../../components/settings/SettingsGroup";
import { SettingsInput } from "../../components/settings/SettingsInput";
import { SettingsLinkButton } from "../../components/settings/SettingsLinkButton";
import { SettingsRow } from "../../components/settings/SettingsRow";
import { SettingsSelect } from "../../components/settings/SettingsSelect";
import { loadLlmSettings } from "../../features/ai/providers";
import {
  networkClearPassword,
  networkGetStatus,
  networkSaveSettings,
  networkSetPassword,
  networkTest,
  type NetworkMode,
  type NetworkSettings,
  type NetworkStatus,
  type NetworkTestResult,
  type NetworkTestTarget,
  type ProxyProtocol,
} from "../../features/network/api";
import { loadWebSearchSettings } from "../../features/web-search/settings";
import { useTranslation } from "../../i18n";

const TARGETS: NetworkTestTarget[] = ["update", "llm", "search", "gmail"];

export function NetworkSettingsPage() {
  const t = useTranslation().settings.network;
  const [status, setStatus] = useState<NetworkStatus | null>(null);
  const [draft, setDraft] = useState<NetworkSettings | null>(null);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [tests, setTests] = useState<Partial<Record<NetworkTestTarget, NetworkTestResult | "checking">>>({});

  useEffect(() => {
    let cancelled = false;
    void networkGetStatus().then((next) => {
      if (cancelled) return;
      setStatus(next);
      setDraft(next.settings);
    }, (reason) => { if (!cancelled) setError(String(reason)); });
    return () => { cancelled = true; };
  }, []);

  const applyStatus = (next: NetworkStatus) => {
    setStatus(next);
    setDraft(next.settings);
  };
  const refreshStatus = async () => {
    setBusy(true);
    try {
      applyStatus(await networkGetStatus());
      setError("");
    } catch (reason) {
      setError(reasonText(String(reason)));
    } finally {
      setBusy(false);
    }
  };
  const update = (patch: Partial<NetworkSettings>) => {
    setDraft((current) => current ? { ...current, ...patch } : current);
    setMessage("");
    setError("");
  };
  const save = async () => {
    if (!draft || busy) return;
    setBusy(true);
    setError("");
    try {
      let next = await networkSaveSettings(draft);
      if (password) {
        next = await networkSetPassword(password);
        setPassword("");
      }
      applyStatus(next);
      setMessage(t.saved);
    } catch (reason) {
      setError(reasonText(String(reason)));
    } finally {
      setBusy(false);
    }
  };
  const removePassword = async () => {
    setBusy(true);
    try {
      applyStatus(await networkClearPassword());
      setPassword("");
    } catch (reason) {
      setError(reasonText(String(reason)));
    } finally {
      setBusy(false);
    }
  };
  const runTest = async (target: NetworkTestTarget) => {
    setTests((current) => ({ ...current, [target]: "checking" }));
    const providers = loadLlmSettings().providers;
    const llm = providers.find((provider) => provider.id === loadLlmSettings().defaultProviderId) ?? providers[0];
    const search = loadWebSearchSettings().enabledSources[0] ?? "deepseek";
    try {
      const result = await networkTest({ target, llmBaseUrl: llm?.baseUrl, searchProvider: search });
      setTests((current) => ({ ...current, [target]: result }));
    } catch (reason) {
      setTests((current) => ({ ...current, [target]: { target, ok: false, code: String(reason), status: null } }));
    }
  };
  const testAll = () => {
    for (const target of TARGETS) void runTest(target);
  };
  const reasonText = (code: string) => {
    const http = /^network:http:(\d+)$/.exec(code);
    return http ? t.httpError(Number(http[1])) : t.errors[code] ?? code;
  };
  const sourceText = status ? {
    environment: t.sourceEnvironment, system: t.sourceSystem, custom: t.sourceCustom, direct: t.sourceDirect,
  }[status.source] : "";
  const proxyText = status?.proxy ? `${status.proxy.protocol.toUpperCase()} · ${status.proxy.host}:${status.proxy.port}` : t.sourceDirect;
  const testLabel = (target: NetworkTestTarget) => ({ update: t.update, llm: t.llm, search: t.search, gmail: t.gmail })[target];
  const testDetail = (result: NetworkTestResult | "checking" | undefined) => {
    if (result === "checking") return t.checking;
    if (!result) return "";
    return result.ok ? t.ok(result.status) : reasonText(result.code);
  };

  if (!draft) return <SettingsGroup title={t.title}><p role={error ? "alert" : "status"}>{error || t.checking}</p></SettingsGroup>;
  const custom = draft.mode === "custom";
  return (
    <>
      <SettingsGroup title={t.title} footer={t.intro}>
        <SettingsRow title={t.mode} description={draft.mode === "auto" ? t.autoHint : draft.mode === "custom" ? t.customHint : t.directHint}
          control={<SettingsSelect ariaLabel={t.mode} value={draft.mode} options={[
            { value: "auto", label: t.auto }, { value: "custom", label: t.custom }, { value: "direct", label: t.direct },
          ]} onChange={(mode) => update({ mode: mode as NetworkMode })} />} />
        {custom && <>
          <SettingsRow title={t.protocol} control={<SettingsSelect ariaLabel={t.protocol} value={draft.protocol} options={[
            { value: "http", label: t.http }, { value: "https", label: t.https }, { value: "socks5", label: t.socks5 },
          ]} onChange={(protocol) => update({ protocol: protocol as ProxyProtocol })} />} />
          <SettingsRow title={t.address} control={<SettingsInput aria-label={t.address} value={draft.host} maxLength={253}
            placeholder="127.0.0.1" onChange={(event) => update({ host: event.currentTarget.value })} />} />
          <SettingsRow title={t.port} control={<SettingsInput aria-label={t.port} inputMode="numeric" maxLength={5}
            value={String(draft.port)} onChange={(event) => update({ port: Number(event.currentTarget.value.replace(/\D/g, "")) || 0 })} />} />
          <SettingsRow title={t.username} description={t.customHint} control={<SettingsInput aria-label={t.username}
            autoComplete="username" value={draft.username} maxLength={128} onChange={(event) => update({ username: event.currentTarget.value })} />} />
          {draft.username && <SettingsRow title={t.password} description={t.passwordHint} control={<SettingsInput aria-label={t.password}
            type="password" autoComplete="current-password" value={password} maxLength={2048}
            placeholder={status?.hasPassword ? "••••••••" : ""} onChange={(event) => setPassword(event.currentTarget.value)} />} />}
        </>}
        <SettingsRow title={t.source} description={proxyText} control={<span>
          <span role="status">{sourceText}</span>
          <SettingsLinkButton disabled={busy} onClick={() => void refreshStatus()}>{t.refresh}</SettingsLinkButton>
        </span>} />
        <SettingsRow title={t.bypass} description={status?.bypass.length ? status.bypass.join(" · ") : t.noBypass} />
        {status?.warnings.length ? <SettingsRow title={t.warnings} description={status.warnings.map((warning) => t.warningsText[warning] ?? warning).join(" ")} /> : null}
        <SettingsRow title={t.save} description={error || message || undefined} control={<span>
          {status?.hasPassword && <SettingsLinkButton disabled={busy} tone="danger" onClick={() => void removePassword()}>{t.clearPassword}</SettingsLinkButton>}
          <SettingsLinkButton disabled={busy} onClick={() => void save()}>{t.save}</SettingsLinkButton>
        </span>} />
      </SettingsGroup>
      <SettingsGroup title={t.tests} footer={t.testHint}>
        {TARGETS.map((target) => (
          <SettingsRow key={target} title={testLabel(target)} description={testDetail(tests[target]) || undefined}
            control={<SettingsLinkButton disabled={tests[target] === "checking"} onClick={() => void runTest(target)}>
              {tests[target] === "checking" ? t.checking : t.check}
            </SettingsLinkButton>} />
        ))}
        <SettingsRow title={t.testAll} control={<SettingsLinkButton onClick={testAll}>{t.testAll}</SettingsLinkButton>} />
      </SettingsGroup>
    </>
  );
}
