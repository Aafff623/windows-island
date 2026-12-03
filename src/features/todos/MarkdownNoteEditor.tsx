import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import DOMPurify from "dompurify";
import { marked } from "marked";
import { ExternalLink, Eye, Maximize2, Minimize2, Pencil } from "lucide-react";
import { isTauri } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useTranslation } from "../../i18n";
import { holdIslandPicker } from "../../lib/islandPicker";
import { MarkdownToolbar } from "./MarkdownToolbar";
import "./MarkdownNoteEditor.css";

export function MarkdownNoteEditor({
  value,
  onChange,
  expanded,
  onExpand,
  onCollapse,
  onExternal,
  externalError,
  templateControl,
}: {
  value: string;
  onChange: (value: string) => void;
  expanded: boolean;
  onExpand: () => void;
  onCollapse: () => void;
  onExternal: () => void;
  externalError: string;
  templateControl: ReactNode;
}) {
  const t = useTranslation().notebook;
  const textarea = useRef<HTMLTextAreaElement>(null);
  const [preview, setPreview] = useState(false);
  const [error, setError] = useState("");
  const html = useMemo(() => preview ? DOMPurify.sanitize(marked.parse(value, { async: false }), {
    USE_PROFILES: { html: true },
  }) : "", [preview, value]);
  useLayoutEffect(() => expanded ? holdIslandPicker() : undefined, [expanded]);

  const change = (next: string, start: number, end: number) => {
    onChange(next);
    requestAnimationFrame(() => {
      textarea.current?.focus();
      textarea.current?.setSelectionRange(start, end);
    });
  };

  return (
    <div className={expanded ? "md-note md-note--expanded" : "md-note"} onKeyDown={(event) => {
      if (event.key !== "Escape" || !expanded || event.nativeEvent.isComposing) return;
      event.stopPropagation();
      onCollapse();
    }}>
      <div className="md-note__head">
        {templateControl}
        <div className="md-note__view-actions">
          <button type="button" className="md-note__icon md-note__view" data-preview={preview} onClick={() => setPreview((current) => !current)}>
            {preview ? <Pencil size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
            {preview ? t.mdEdit : t.mdPreview}
          </button>
          {expanded && <button type="button" className="md-note__icon" onClick={onExternal} title={t.mdExternal} aria-label={t.mdExternal}><ExternalLink size={14} /></button>}
          <button type="button" className="md-note__icon" aria-label={expanded ? t.noteCollapse : t.mdExpand} title={expanded ? t.noteCollapse : t.mdExpand} onClick={expanded ? onCollapse : onExpand}>
            {expanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </button>
        </div>
      </div>
      {!preview && <MarkdownToolbar textarea={textarea} onChange={change} />}
      {preview ? <div className="md-note__preview" onClick={(event) => {
        const link = event.target instanceof Element ? event.target.closest("a") : null;
        const href = link?.getAttribute("href");
        if (!link) return;
        event.preventDefault();
        if (!href || !/^(https?:\/\/|mailto:)/i.test(href)) return;
        setError("");
        if (isTauri()) void openUrl(href).catch((reason: unknown) => setError(String(reason)));
        else window.open(href, "_blank", "noopener,noreferrer");
      }} dangerouslySetInnerHTML={{ __html: html }} /> : (
        <textarea ref={textarea} className="md-note__input" value={value} spellCheck={false}
          placeholder={t.dailyPlaceholder}
          aria-label={t.dailyNoteLabel} onChange={(event) => onChange(event.currentTarget.value)} />
      )}
      {(error || externalError) && <p className="md-note__error" role="alert">{error || externalError}</p>}
    </div>
  );
}
