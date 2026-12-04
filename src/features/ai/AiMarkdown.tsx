import { useMemo, type MouseEvent } from "react";
import DOMPurify from "dompurify";
import { Marked, Renderer } from "marked";
import { isTauri } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { webResultUrl } from "./assistantTurn";
import "./AiMarkdown.css";

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;",
  })[character] ?? character);
}

class AssistantMarkdownRenderer extends Renderer {
  html() {
    return "";
  }

  image({ text }: { text: string }) {
    return text ? `<span class="ai-markdown__image-alt">${escapeHtml(text)}</span>` : "";
  }

  link({ href, title, tokens }: { href: string; title?: string | null; tokens: Parameters<Renderer["link"]>[0]["tokens"] }) {
    const safe = webResultUrl(href);
    const content = this.parser.parseInline(tokens);
    if (!safe) return content;
    const titleAttribute = title ? ` title="${escapeHtml(title)}"` : "";
    return `<a href="${escapeHtml(safe)}" target="_blank" rel="noreferrer noopener"${titleAttribute}>${content}</a>`;
  }
}

const assistantMarkdown = new Marked({
  async: false,
  gfm: true,
  breaks: true,
  renderer: new AssistantMarkdownRenderer(),
});

export function renderAssistantMarkdown(value: string) {
  const unsafe = assistantMarkdown.parse(value, { async: false });
  const clean = DOMPurify.sanitize(unsafe, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ["img", "iframe", "object", "embed", "video", "audio", "source", "style", "form"],
    ALLOWED_URI_REGEXP: /^https?:/i,
  });
  return clean.replace(/<table>/g, '<div class="ai-markdown__table"><table>')
    .replace(/<\/table>/g, "</table></div>");
}

export function AiMarkdown({ children, className = "" }: { children: string; className?: string }) {
  const html = useMemo(() => renderAssistantMarkdown(children), [children]);
  const openLink = (event: MouseEvent<HTMLDivElement>) => {
    const anchor = event.target instanceof Element ? event.target.closest("a") : null;
    if (!anchor) return;
    event.preventDefault();
    const url = webResultUrl(anchor.getAttribute("href") ?? "");
    if (!url) return;
    if (isTauri()) void openUrl(url).catch(() => undefined);
    else window.open(url, "_blank", "noopener,noreferrer");
  };
  return <div className={`ai-markdown${className ? ` ${className}` : ""}`} onClick={openLink}
    dangerouslySetInnerHTML={{ __html: html }} />;
}
