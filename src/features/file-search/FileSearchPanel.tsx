import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import {
  ArrowUpRight, ChevronLeft, ChevronRight, Copy, Download, FileSearch, FileText,
  FolderOpen, Info, LocateFixed, Plus, Search, SearchX, Sparkles, X,
} from "lucide-react";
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
      <header className="file-search__header">
        <div className="file-search__heading">
          <span className="file-search__heading-icon"><FileSearch size={15} aria-hidden="true" /></span>
          <strong>{t.title}</strong>
          {search.executed && <span className="file-search__count" aria-label={t.results}>{search.paths.length}{search.hasMore ? "+" : ""}</span>}
        </div>
        <div className="file-search__header-actions">
          <button type="button" className="file-search__download" onClick={() => perform(openEverythingDownloads())}>
            <Download size={13} aria-hidden="true" />{t.downloads}
          </button>
          {!standalone && <button type="button" className="icon-button" aria-label={t.expand} onClick={() => perform(openSearchWindow())}>
            <ArrowUpRight size={16} aria-hidden="true" />
          </button>}
        </div>
      </header>
      <div className="file-search__setup">
        <Info size={14} aria-hidden="true" />
        <p>{t.setup}</p>
      </div>
      <div className="file-search__modes" role="group" aria-label={t.title}>
        <button type="button" aria-pressed={!ai} onClick={() => { intent.stop(); setAi(false); }}>
          <Search size={13} aria-hidden="true" />{t.normal}
        </button>
        <button type="button" aria-pressed={ai} onClick={() => setAi(true)}>
          <Sparkles size={13} aria-hidden="true" />{t.ai}
        </button>
      </div>
      {ai && (
        <form className="file-search__ai" onSubmit={(event) => { event.preventDefault(); clearResults(); setError(""); void intent.convert(natural); }}>
          <div className="file-search__composer">
            <Sparkles className="file-search__lead-icon" size={15} aria-hidden="true" />
            <input aria-label={t.ai} placeholder={t.example} value={natural} onChange={(event) => setNatural(event.target.value)} maxLength={500} />
            <button className="file-search__convert" type="submit" disabled={intent.working || !natural.trim()}>{t.convert}</button>
            {intent.working && <button className="file-search__cancel" type="button" aria-label={t.cancel} title={t.cancel} onClick={intent.stop}>
              <X size={14} aria-hidden="true" />
            </button>}
          </div>
          <p className="file-search__privacy">{t.privacy}</p>
        </form>
      )}
      <form className="file-search__composer" onSubmit={(event) => { event.preventDefault(); void run(); }}>
        <Search className="file-search__lead-icon" size={15} aria-hidden="true" />
        <input aria-label={t.query} placeholder={t.query} value={query} maxLength={500}
          onKeyDown={moveSelection} onChange={(event) => { setQuery(event.target.value); clearResults(); }} />
        <span className="file-search__divider" aria-hidden="true" />
        <input className="file-search__extension" aria-label={t.extension} placeholder={t.extension} value={extension}
          maxLength={17} onChange={(event) => { setExtension(event.target.value); clearResults(); }} />
        <button type="submit" className="file-search__submit" aria-label={t.title} title={t.title}><Search size={15} aria-hidden="true" /></button>
        {busy && <button className="file-search__cancel" type="button" aria-label={t.cancel} title={t.cancel} onClick={() => { cancel(); setBusy(false); }}>
          <X size={14} aria-hidden="true" />
        </button>}
      </form>
      {error && <p className="file-search__status file-search__status--error" role="alert">{errorMessage}</p>}
      {notice && <p className="file-search__status" role="status">{notice}</p>}
      <div className="file-search__body">
        {!search.executed ? (
          <div className="file-search__empty">
            <span className="file-search__empty-icon"><FileSearch size={26} strokeWidth={1.5} aria-hidden="true" /></span>
            <strong>{t.ready}</strong>
            <span>{t.readyHint}</span>
          </div>
        ) : !search.paths.length ? (
          <div className="file-search__empty" role="status">
            <span className="file-search__empty-icon"><SearchX size={26} strokeWidth={1.5} aria-hidden="true" /></span>
            <strong>{t.empty}</strong>
          </div>
        ) : (
          <ul className="file-search__results" aria-label={t.title} aria-busy={busy}>
            {search.paths.map((result, index) => (
              <li key={result}>
                <button type="button" className="file-search__result" aria-current={index === active}
                  ref={(element) => { if (element) resultButtons.current[index] = element; }}
                  onKeyDown={moveSelection} onFocus={() => setActive(index)} onClick={() => setActive(index)}
                  onDoubleClick={() => perform(openSearchResult(result))}
                  onKeyUp={(event) => { if (event.key === "Enter") perform(openSearchResult(result)); }}
                  >
                  <span className="file-search__result-icon"><FileText size={16} strokeWidth={1.7} aria-hidden="true" /></span>
                  <span className="file-search__result-text">
                    <strong>{result.slice(result.lastIndexOf("\\") + 1) || result}</strong>
                    <span>{result}</span>
                  </span>
                  <ChevronRight className="file-search__result-chevron" size={15} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {path && (
        <footer className="file-search__actions">
          <button type="button" className="file-search__action" onClick={() => perform(openSearchResult(path))}><FolderOpen size={14} aria-hidden="true" />{t.open}</button>
          <button type="button" className="file-search__action" onClick={() => perform(openSearchResult(path, true))}><LocateFixed size={14} aria-hidden="true" />{t.reveal}</button>
          <button type="button" className="file-search__action" onClick={() => perform(navigator.clipboard.writeText(path), t.copied)}><Copy size={14} aria-hidden="true" />{t.copy}</button>
          <button type="button" className="file-search__action" onClick={() => perform(addFileShelfPaths([path]), t.added)}><Plus size={14} aria-hidden="true" />{t.shelf}</button>
          {search.offset > 0 && <button type="button" className="file-search__action" disabled={busy} onClick={() => void run(search.offset - 50)}><ChevronLeft size={14} aria-hidden="true" />{t.previous}</button>}
          {search.hasMore && <button type="button" className="file-search__action" disabled={busy} onClick={() => void run(search.offset + 50)}>{t.next}<ChevronRight size={14} aria-hidden="true" /></button>}
        </footer>
      )}
    </section>
  );
}
