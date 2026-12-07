import type { MailContent } from "./api";
import DOMPurify from "dompurify";

/** Inert parsing keeps notification text readable without loading a mail's images or links. */
export function mailContentText(content: MailContent): string {
  if (content.contentType === "text/plain") return content.content.trim();
  const inert = document.createElement("template");
  const body = inert.content.appendChild(document.createElement("div"));
  body.innerHTML = content.content;
  DOMPurify.sanitize(body, {
    IN_PLACE: true,
    ALLOWED_TAGS: ["p", "br", "div", "span", "h1", "h2", "h3", "h4", "li", "tr", "td", "th", "blockquote", "pre", "a", "b", "strong", "em", "i", "ul", "ol", "table", "tbody"],
    ALLOWED_ATTR: [],
    FORBID_TAGS: ["template"],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
  });
  body.querySelectorAll("br").forEach((node) => node.replaceWith("\n"));
  body.querySelectorAll("p, div, h1, h2, h3, h4, li, tr, blockquote, pre").forEach((node) => node.append("\n"));
  body.querySelectorAll("td, th").forEach((node) => node.append("\t"));
  return (body.textContent ?? "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

