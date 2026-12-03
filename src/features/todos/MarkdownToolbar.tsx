import { Bold, Code2, Eye, Heading1, Image, Italic, List, ListOrdered, ListTodo, Maximize2, Pencil, Quote, Sigma, Strikethrough, Underline } from "lucide-react";
import { useTranslation } from "../../i18n";

type TextArea = HTMLTextAreaElement;

function apply(textarea: TextArea, transform: (value: string, start: number, end: number) => { value: string; start: number; end: number }) {
  const result = transform(textarea.value, textarea.selectionStart, textarea.selectionEnd);
  return result;
}

export function MarkdownToolbar({
  textarea,
  preview,
  onTogglePreview,
  onExpand,
  onChange,
}: {
  textarea: React.RefObject<HTMLTextAreaElement | null>;
  preview: boolean;
  onTogglePreview: () => void;
  onExpand: () => void;
  onChange: (value: string, start: number, end: number) => void;
}) {
  const t = useTranslation().notebook;
  const run = (transform: (value: string, start: number, end: number) => { value: string; start: number; end: number }) => {
    if (!textarea.current) return;
    const result = apply(textarea.current, transform);
    onChange(result.value, result.start, result.end);
  };
  const wrap = (before: string, after = before, fallback = "") => run((value, start, end) => {
    const selected = value.slice(start, end) || fallback;
    return { value: value.slice(0, start) + before + selected + after + value.slice(end), start: start + before.length, end: start + before.length + selected.length };
  });
  const prefixLines = (prefix: string, stripPrefix?: RegExp) => run((value, start, end) => {
    const lineStart = start === 0 ? 0 : value.lastIndexOf("\n", start - 1) + 1;
    const lastSelected = start < end && value[end - 1] === "\n" ? end - 1 : end;
    const lineEnd = value.indexOf("\n", lastSelected);
    const before = value.slice(0, lineStart);
    const body = value.slice(lineStart, lineEnd < 0 ? value.length : lineEnd);
    const lines = body.split("\n").map((line) => prefix + (
      stripPrefix ? line.replace(stripPrefix, "") : line.startsWith(prefix) ? line.slice(prefix.length) : line
    )).join("\n");
    return { value: before + lines + value.slice(lineEnd < 0 ? value.length : lineEnd), start: lineStart, end: lineStart + lines.length };
  });
  const insert = (text: string, cursorOffset = text.length) => run((value, start, end) => ({
    value: value.slice(0, start) + text + value.slice(end), start: start + cursorOffset, end: start + cursorOffset,
  }));
  const heading = (level: string) => prefixLines(level, /^ {0,3}#{1,6}(?:\s+|$)/);
  const list = (prefix: string) => prefixLines(prefix);

  return (
    <div className="md-toolbar" role="toolbar" aria-label={t.mdEdit}>
      <span className="md-toolbar__heading-icon" aria-hidden="true"><Heading1 size={14} /></span>
      <select className="md-toolbar__heading" aria-label={t.mdHeading} value="" onChange={(event) => { heading(event.currentTarget.value); event.currentTarget.value = ""; }}>
        <option value="" disabled>{t.mdHeading}</option>
        <option value="# ">H1</option>
        <option value="## ">H2</option>
        <option value="### ">H3</option>
        <option value="#### ">H4</option>
      </select>
      <span className="md-toolbar__separator" />
      <button type="button" title={t.mdList} aria-label={t.mdList} onClick={() => list("- ")}><List size={14} /></button>
      <button type="button" title={t.mdList} aria-label={t.mdList} onClick={() => list("1. ")}><ListOrdered size={14} /></button>
      <button type="button" title={t.mdList} aria-label={t.mdList} onClick={() => list("- [ ] ")}><ListTodo size={14} /></button>
      <span className="md-toolbar__separator" />
      <button type="button" title={t.mdBold} aria-label={t.mdBold} onClick={() => wrap("**")}><Bold size={14} /></button>
      <button type="button" title={t.mdItalic} aria-label={t.mdItalic} onClick={() => wrap("*")}><Italic size={14} /></button>
      <button type="button" title={t.mdUnderline} aria-label={t.mdUnderline} onClick={() => wrap("<u>", "</u>")}><Underline size={14} /></button>
      <button type="button" title={t.mdStrike} aria-label={t.mdStrike} onClick={() => wrap("~~")}><Strikethrough size={14} /></button>
      <span className="md-toolbar__separator" />
      <button type="button" title={t.mdCode} aria-label={t.mdCode} onClick={() => wrap("`")}><Code2 size={14} /></button>
      <button type="button" title={t.mdQuote} aria-label={t.mdQuote} onClick={() => list("> ")}><Quote size={14} /></button>
      <button type="button" title={t.mdImage} aria-label={t.mdImage} onClick={() => insert(`![${t.mdImage}](url)`, 2)}><Image size={14} /></button>
      <button type="button" title={t.mdFormula} aria-label={t.mdFormula} onClick={() => wrap("$")}><Sigma size={14} /></button>
      <span className="md-toolbar__separator" />
      <button type="button" className={preview ? "md-toolbar__active" : ""} title={preview ? t.mdEdit : t.mdPreview} aria-label={preview ? t.mdEdit : t.mdPreview} onClick={onTogglePreview}>
        {preview ? <Pencil size={14} /> : <Eye size={14} />}
      </button>
      <button type="button" title={t.mdExpand} aria-label={t.mdExpand} onClick={onExpand}><Maximize2 size={14} /></button>
    </div>
  );
}
