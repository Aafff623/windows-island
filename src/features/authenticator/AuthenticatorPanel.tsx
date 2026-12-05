import { useCallback, useEffect, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { ArrowUpRight, Copy, Eye, Lock, RefreshCw, ShieldCheck } from "lucide-react";
import { useTranslation } from "../../i18n";
import { closeAuthPanel, copyAuthCode, listAuthEntries, listenAuthClosed, readAuthCode, type AuthCode, type AuthEntries } from "./api";
import "./AuthenticatorPanel.css";

const INSTALL_GUIDE = "https://ente.com/help/cli/install";
const ACCOUNT_GUIDE = "https://ente.com/help/cli/accounts";
const errorKey = (failure: unknown): string => typeof failure === "string" ? failure : "requestFailed";

export function AuthenticatorPanel() {
  const { authenticator: t } = useTranslation();
  const [data, setData] = useState<AuthEntries>();
  const [revealed, setRevealed] = useState<(AuthCode & { id: string })>();
  const [remaining, setRemaining] = useState(0);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ notice?: string; error?: string }>({});
  const { error, notice } = feedback;
  const [account, setAccount] = useState("");
  const [query, setQuery] = useState("");
  const [ready, setReady] = useState(false);
  const session = useRef<string | null>(null);

  const release = useCallback(() => {
    const id = session.current;
    session.current = null;
    if (id) void closeAuthPanel(id).catch(() => undefined);
  }, []);

  const lock = useCallback(() => {
    release();
    setData(undefined);
    setRevealed(undefined);
    setFeedback({});
    setBusy(false);
    setQuery("");
  }, [release]);

  useEffect(() => {
    const onHidden = () => { if (document.hidden) lock(); };
    let disposed = false;
    let unlisten: (() => void) | undefined;
    if (isTauri()) {
      void listenAuthClosed(({ payload }) => {
        if (payload === session.current) lock();
      }).then((off) => {
        if (disposed) off();
        else { unlisten = off; setReady(true); }
      }).catch(() => { if (!disposed) setFeedback({ error: "requestFailed" }); });
      document.addEventListener("visibilitychange", onHidden);
      window.addEventListener("blur", lock);
    }
    return () => {
      disposed = true;
      unlisten?.();
      document.removeEventListener("visibilitychange", onHidden);
      window.removeEventListener("blur", lock);
      release();
    };
  }, [lock, release]);

  useEffect(() => {
    if (!revealed) return;
    const update = () => {
      const seconds = Math.max(0, Math.ceil((revealed.validUntil - Date.now()) / 1000));
      setRemaining(seconds);
      if (!seconds) setRevealed(undefined);
    };
    update();
    const timer = window.setInterval(update, 250);
    return () => window.clearInterval(timer);
  }, [revealed]);

  const load = (online: boolean) => {
    if (!ready || busy) return;
    release();
    const id = crypto.randomUUID();
    session.current = id;
    setRevealed(undefined);
    setFeedback({});
    setBusy(true);
    setData(undefined);
    void listAuthEntries(id, account.trim(), online).then((next) => {
      if (session.current !== id) { void closeAuthPanel(id).catch(() => undefined); return; }
      setData(next);
      if (next.source === "synced") setFeedback({ notice: t.synced });
      if (next.source === "stale") setFeedback({ notice: t.stale });
    }).catch((failure: unknown) => {
      if (session.current === id) setFeedback({ error: errorKey(failure) });
    }).finally(() => { if (session.current === id) setBusy(false); });
  };

  const requestCode = (entryId: string, copy: boolean) => {
    const id = session.current;
    if (!id || busy) return;
    setBusy(true);
    setFeedback({});
    setRevealed(undefined);
    const operation = copy ? copyAuthCode(id, entryId).then(() => {
      if (session.current === id) setFeedback({ notice: t.copied });
    }) : readAuthCode(id, entryId).then((code) => {
      if (session.current !== id || code.validUntil <= Date.now()) return;
      setRemaining(Math.ceil((code.validUntil - Date.now()) / 1000));
      setRevealed({ ...code, id: entryId });
    });
    void operation.catch((failure: unknown) => {
      if (session.current === id) setFeedback({ error: errorKey(failure) });
    }).finally(() => { if (session.current === id) setBusy(false); });
  };

  const guide = error === "missingCli" || error === "incompatibleCli" ? INSTALL_GUIDE : ACCOUNT_GUIDE;
  const term = query.trim().toLocaleLowerCase();
  const entries = data?.entries.filter((entry) => `${entry.name} ${entry.account}`.toLocaleLowerCase().includes(term));
  const helper = () => void openUrl(guide).catch(() => setFeedback({ error: "unavailable" }));

  return (
    <section className="qq-panel ente-auth" aria-label={t.title} aria-busy={busy}>
      <header className="qq-panel__header ente-auth__header">
        <h2>Ente Auth</h2>
        <div className="qq-panel__toolbar">
          <button className="icon-button" type="button" disabled={!ready || busy} aria-label={t.sync} title={t.sync} onClick={() => load(true)}><RefreshCw size={15} aria-hidden="true" /></button>
          <button className="icon-button" type="button" disabled={!session.current} aria-label={t.lock} title={t.lock} onClick={lock}><Lock size={15} aria-hidden="true" /></button>
        </div>
      </header>
      {error && <p className="qq-panel__error" role="alert">{Object.prototype.hasOwnProperty.call(t.errors, error) ? t.errors[error] : t.errors.requestFailed}</p>}
      {notice && <p className="ente-auth__notice" role="status">{notice}</p>}
      {!data ? (
        <div className="qq-panel__list ente-auth__setup">
          <ShieldCheck size={24} aria-hidden="true" />
          <p>{isTauri() ? t.readOnly : t.desktop}</p>
          <div className="ente-auth__actions">
            <button className="message-action" type="button" disabled={!ready || busy} onClick={() => load(false)}>{busy ? t.loading : t.open}</button>
            <button className="message-action" type="button" disabled={!isTauri()} onClick={helper}>{t.guide}<ArrowUpRight size={13} aria-hidden="true" /></button>
          </div>
          <label className="ente-auth__account"><span>{t.account}</span><input value={account} maxLength={100} autoComplete="off" spellCheck={false}
            disabled={busy} onChange={(event) => setAccount(event.target.value)} placeholder={t.defaultAccount} /></label>
        </div>
      ) : (
        <>
          <input className="ente-auth__search" type="search" value={query} aria-label={t.search} placeholder={t.search}
            onChange={(event) => setQuery(event.target.value)} />
          <div className="qq-panel__list ente-auth__entries">
            {!entries?.length && <div className="qq-panel__empty">{data.entries.length ? t.noMatches : t.empty}</div>}
            {entries?.map((entry) => <div key={entry.id} className="ente-auth__entry">
              <div className="ente-auth__identity"><strong>{entry.name || entry.account || t.title}</strong>
                {entry.account && <small>{entry.account}</small>}</div>
              {revealed?.id === entry.id && remaining > 0
                ? <span className="ente-auth__code"><code>{revealed.code}</code><small>{t.seconds(remaining)}</small></span>
                : <span className="ente-auth__mask" aria-hidden="true">••• •••</span>}
              <div className="ente-auth__actions">
                <button className="icon-button" type="button" disabled={busy} aria-label={t.show} title={t.show}
                  onClick={() => revealed?.id === entry.id ? setRevealed(undefined) : requestCode(entry.id, false)}><Eye size={15} aria-hidden="true" /></button>
                <button className="icon-button" type="button" disabled={busy} aria-label={t.copy} title={t.copy}
                  onClick={() => requestCode(entry.id, true)}><Copy size={15} aria-hidden="true" /></button>
              </div>
            </div>)}
          </div>
          <p className="ente-auth__footnote">Ente Auth · {t.cache} · {data.version}</p>
        </>
      )}
    </section>
  );
}
