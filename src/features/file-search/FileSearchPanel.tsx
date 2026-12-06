import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { ArrowUpRight, Search } from "lucide-react";
import { SettingsLinkButton } from "../../components/settings/SettingsLinkButton";
import { useTranslation } from "../../i18n";
import { isTauri } from "@tauri-apps/api/core";
import { addFileShelfPaths } from "../file-shelf/api";
import { cancelEverythingSearch, openEverythingDownloads, openSearchResult, openSearchWindow, searchEverything } from "./api";
import { makeEverythingQuery } from "./query";
import { useSearchIntent } from "./useSearchIntent";
import "./FileSearchPanel.css";

export function FileSearchPanel({ standalone = false }: { standalone?: boolean }) {
  const t = useTranslation().fileSearch;
  const [query, setQuery] = useState("");
  const [extension, setExtension] = useState("");
  const [natural, setNatural] = useState("");
  const [ai, setAi] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState({ paths: [] as string[], offset: 0, hasMore: false, executed: false });
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(false);
  const request = useRef<string | null>(null);
  const resultButtons = useRef<HTMLButtonElement[]>([]);
  const intent = useSearchIntent((next) => { setQuery(next); setExtension(""); setError(""); }, setError);
  const cancel = () => {
    if (request.current) void cancelEverythingSearch(request.current).catch(() => undefined);
    request.current = null;
  };
  useEffect(() => cancel, []);
  async function run(offset = 0) {
    cancel();
    setError("");
    setNotice("");
    if (!isTauri()) { setError("requestFailed"); return; }
    try {
      const expression = makeEverythingQuery(query, extension);
      if (!expression) { setError("invalidQuery"); return; }
      const id = crypto.randomUUID();
      request.current = id;
      setBusy(true);
      try {
        const page = await searchEverything(id, expression, offset);
        if (request.current !== id) return;
        setSearch({ ...page, offset, executed: true });
        setActive(0);
      } catch (reason) {
        if (request.current === id) { setError(String(reason)); setSearch({ paths: [], offset: 0, hasMore: false, executed: false }); }
      } finally {
        if (request.current === id) { request.current = null; setBusy(false); }
      }
    } catch { setError("invalidQuery"); }
  }

  const clearResults = () => {
    cancel();
    setBusy(false);
    setSearch({ paths: [], offset: 0, hasMore: false, executed: false });
    setActive(0);
    setNotice("");
  };

  const perform = (operation: Promise<unknown>, success = "") =>
    void operation.then(() => { setNotice(success); setError(""); }, (reason) => setError(String(reason)));
  const path = search.paths[active];

  function moveSelection(event: KeyboardEvent) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    if (!search.paths.length) return;
    event.preventDefault();
    const onResult = resultButtons.current.includes(document.activeElement as HTMLButtonElement);
    const index = onResult ? Math.max(0, Math.min(search.paths.length - 1, active + (event.key === "ArrowDown" ? 1 : -1))) : active;
    setActive(index);
    resultButtons.current[index]?.focus();
  }

  const errorMessage = t.errors[error] ?? t.errors.requestFailed;
  return (
    <section className={`file-search${standalone ? " file-search--window" : ""}`} aria-label={t.title}>
      <header>
        <strong>{t.title}</strong>
        <SettingsLinkButton onClick={() => perform(openEverythingDownloads())}>{t.downloads}</SettingsLinkButton>
        {!standalone && <button type="button" className="icon-button" aria-label={t.expand} onClick={() => perform(openSearchWindow())}>
          <ArrowUpRight size={16} aria-hidden="true" />
        </button>}
      </header>
      <p>{t.setup}</p>
      <div className="file-search__modes">
        <button type="button" aria-pressed={!ai} onClick={() => { intent.stop(); setAi(false); }}>{t.normal}</button>
        <button type="button" aria-pressed={ai} onClick={() => setAi(true)}>{t.ai}</button>
      </div>
      {ai && (
        <form onSubmit={(event) => { event.preventDefault(); clearResults(); setError(""); void intent.convert(natural); }}>
          <p>{t.privacy}</p>
          <div className="file-search__input">
            <input aria-label={t.ai} placeholder={t.example} value={natural} onChange={(event) => setNatural(event.target.value)} maxLength={500} />
            <button className="settings-link-button" type="submit" disabled={intent.working || !natural.trim()}>{t.convert}</button>
            {intent.working && <SettingsLinkButton onClick={intent.stop}>{t.cancel}</SettingsLinkButton>}
          </div>
        </form>
      )}
      <form className="file-search__input" onSubmit={(event) => { event.preventDefault(); void run(); }}>
        <input aria-label={t.query} placeholder={t.query} value={query} maxLength={500}
          onKeyDown={moveSelection} onChange={(event) => { setQuery(event.target.value); clearResults(); }} />
        <input className="file-search__extension" aria-label={t.extension} placeholder={t.extension} value={extension}
          maxLength={17} onChange={(event) => { setExtension(event.target.value); clearResults(); }} />
        <button type="submit" className="icon-button" aria-label={t.title} title={t.title}><Search size={16} aria-hidden="true" /></button>
        {busy && <SettingsLinkButton onClick={() => { cancel(); setBusy(false); }}>{t.cancel}</SettingsLinkButton>}
      </form>
      {error && <p role="alert">{errorMessage}</p>}
      {notice && <p role="status">{notice}</p>}
      {search.executed && !search.paths.length && <p role="status">{t.empty}</p>}
      <ul className="file-search__results" aria-label={t.title} aria-busy={busy}>
        {search.paths.map((result, index) => (
          <li key={result}>
            <button type="button" aria-current={index === active}
              ref={(element) => { if (element) resultButtons.current[index] = element; }}
              onKeyDown={moveSelection} onFocus={() => setActive(index)} onClick={() => setActive(index)}
              onDoubleClick={() => perform(openSearchResult(result))}
              onKeyUp={(event) => { if (event.key === "Enter") perform(openSearchResult(result)); }}
              >
              <strong>{result.slice(result.lastIndexOf("\\") + 1) || result}</strong>
              <span>{result}</span>
            </button>
          </li>
        ))}
      </ul>
      {path && (
        <footer>
          <SettingsLinkButton onClick={() => perform(openSearchResult(path))}>{t.open}</SettingsLinkButton>
          <SettingsLinkButton onClick={() => perform(openSearchResult(path, true))}>{t.reveal}</SettingsLinkButton>
          <SettingsLinkButton onClick={() => perform(navigator.clipboard.writeText(path), t.copied)}>{t.copy}</SettingsLinkButton>
          <SettingsLinkButton onClick={() => perform(addFileShelfPaths([path]), t.added)}>{t.shelf}</SettingsLinkButton>
          {search.offset > 0 && <SettingsLinkButton disabled={busy} onClick={() => void run(search.offset - 50)}>{t.previous}</SettingsLinkButton>}
          {search.hasMore && <SettingsLinkButton disabled={busy} onClick={() => void run(search.offset + 50)}>{t.next}</SettingsLinkButton>}
        </footer>
      )}
    </section>
  );
}
