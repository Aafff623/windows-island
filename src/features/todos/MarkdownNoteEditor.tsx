import { useMemo, useRef, useState } from "react";
import DOMPurify from "dompurify";
import { marked } from "marked";
import { X } from "lucide-react";
import { useTranslation } from "../../i18n";
import { MarkdownToolbar } from "./MarkdownToolbar";
import "./MarkdownNoteEditor.css";

export function MarkdownNoteEditor({
  value,
  onChange,
  expanded,
  onExpand,
  onCollapse,
  onExternal,
}: {
  value: string;
  onChange: (value: string) => void;
  expanded: boolean;
  onExpand: () => void;
  onCollapse: () => void;
  onExternal: () => void;
}) {
  const t = useTranslation().notebook;
  const textarea = useRef<HTMLTextAreaElement>(null);
  const [preview, setPreview] = useState(false);
  const html = useMemo(() => DOMPurify.sanitize(marked.parse(value, { async: false }) as string), [value]);

  const change = (next: string, start: number, end: number) => {
    onChange(next);
    requestAnimationFrame(() => {
      textarea.current?.focus();
      textarea.current?.setSelectionRange(start, end);
    });
  };

  return (
    <div className={expanded ? "md-note md-note--expanded" : "md-note"}>
      <div className="md-note__head">
        <MarkdownToolbar textarea={textarea} preview={preview} onTogglePreview={() => setPreview((current) => !current)} onExpand={onExpand} onChange={change} />
        {expanded && <button type="button" className="md-note__icon" aria-label={t.noteCollapse} title={t.noteCollapse} onClick={onCollapse}><X size={15} /></button>}
      </div>
      {preview ? <div className="md-note__preview" dangerouslySetInnerHTML={{ __html: html }} /> : (
        <textarea ref={textarea} className="md-note__input" value={value} spellCheck={false}
          aria-label={t.dailyNoteLabel} onChange={(event) => onChange(event.currentTarget.value)} />
      )}
      {expanded && <button type="button" className="md-note__external" onClick={onExternal}>{t.mdExternal}</button>}
    </div>
  );
}
