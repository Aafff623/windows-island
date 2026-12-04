import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Check, Copy, ExternalLink, Globe2, LoaderCircle } from "lucide-react";
import { isTauri } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useTranslation } from "../../i18n";
import { SEARCH_PROVIDER_NAMES } from "../web-search/settings";
import { toolResultsAfter, WEB_SEARCH_TOOL, type AssistantMessage, type ToolStatus } from "./assistantTurn";
import type { UsedSource } from "./useAssistantTurn";
import { AiMarkdown } from "./AiMarkdown";
import "./AiWebSources.css";

function CopyAnswer({ content }: { content: string }) {
  const t = useTranslation();
  const [status, setStatus] = useState<"idle" | "copied" | "error">("idle");
  const label = status === "copied" ? t.translator.copied : t.clipboard.copy;
  return <>
    <button type="button" className="ai-panel__icon ai-panel__copy" aria-label={label} title={label}
      onClick={() => void navigator.clipboard.writeText(content).then(() => setStatus("copied"), () => setStatus("error"))}>
      {status === "copied" ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
    </button>
    {status === "error" && <span className="ai-panel__copy-error" role="alert">{t.translator.copyFailed}</span>}
  </>;
}

function Reasoning({ content, streaming, label }: { content: string; streaming: boolean; label: string }) {
  const [open, setOpen] = useState(streaming);
  useEffect(() => { setOpen(streaming); }, [streaming]);
  return <details className="ai-panel__thinking" open={open}
    onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary>{label}</summary>
    <p>{content}</p>
  </details>;
}

function historicalToolStatus(result: AssistantMessage | undefined): ToolStatus {
  if (!result) return "error";
  if (result.toolStatus) return result.toolStatus;
  try {
    const payload = JSON.parse(result.content ?? "null") as unknown;
    if (payload && typeof payload === "object" && "error" in payload) return "error";
  } catch { return "success"; }
  return "success";
}

function ToolCalls({ message, results }: { message: AssistantMessage; results: AssistantMessage[] }) {
  const text = useTranslation().translator;
  const calls = message.tool_calls;
  if (!calls?.length) return null;
  const active = results.some(({ toolStatus }) => toolStatus === "running");
  return (
    <details className="ai-panel__tools" open={active || undefined}>
      <summary>{text.toolCalls}<span>{calls.length}</span></summary>
      <ul aria-live="polite">{calls.map(({ id, function: call }) => {
        const status = historicalToolStatus(results.find(({ tool_call_id }) => tool_call_id === id));
        const name = call.name === WEB_SEARCH_TOOL.function.name ? text.webSearchTool : call.name;
        return <li key={id} data-state={status}><span>{name}</span><strong>{text.toolStates[status]}</strong></li>;
      })}</ul>
    </details>
  );
}

export function AiWorkspace({ messages, busy, sources, children }: {
  messages: AssistantMessage[];
  busy: boolean;
  sources: UsedSource[];
  children: ReactNode;
}) {
  const t = useTranslation();
  const text = t.translator;
  const resultsRef = useRef<HTMLDivElement>(null);
  const followOutput = useRef(true);
  const lastUser = messages.filter(({ role }) => role === "user").pop();
  const latestAnswer = messages.filter(({ role, content }) => role === "assistant" && Boolean(content)).pop();

  useLayoutEffect(() => { followOutput.current = true; }, [lastUser]);

  useLayoutEffect(() => {
    const viewport = resultsRef.current;
    if (viewport && followOutput.current) viewport.scrollTop = viewport.scrollHeight;
  }, [messages]);

  return (
    <div className="ai-panel__workspace">
      <section className="ai-panel__result" aria-label={text.aiChat}>
        <div ref={resultsRef} className="ai-panel__result-content" aria-live="polite" aria-busy={busy}
          onScroll={(event) => {
            const viewport = event.currentTarget;
            followOutput.current = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight < 32;
          }}>
          <div className="ai-panel__chat">
            {messages.map((message, index) => {
              if (message.role === "user") return <p key={index} className="ai-panel__question">{message.content}</p>;
              if (message.role !== "assistant") return null;
              return <div key={index} className="ai-panel__assistant-turn">
                {message.reasoning_content && <Reasoning content={message.reasoning_content}
                  streaming={busy && index === messages.length - 1 && !message.content} label={text.thinking} />}
                {message.tool_calls?.length ? <ToolCalls message={message} results={toolResultsAfter(messages, index)} /> : null}
                {message.content && <AiMarkdown className="ai-panel__answer">{message.content}</AiMarkdown>}
                {busy && index === messages.length - 1 && !message.content && <LoaderCircle className="ai-panel__spinner" size={15} aria-hidden="true" />}
                {message.stopped && <small className="ai-panel__stopped" role="status">{text.stopped}</small>}
                {!busy && message === latestAnswer && message.content && <CopyAnswer key={message.content} content={message.content} />}
              </div>;
            })}
          </div>
          {sources.length > 0 && (
            <details className="ai-panel__web-sources">
              <summary><Globe2 size={14} aria-hidden="true" />{t.settings.webSearch.sources}<span>{sources.length}</span></summary>
              <ul>{sources.map((item) => (
                <li key={item.url}>
                  <a href={item.url} target="_blank" rel="noreferrer noopener"
                    onClick={(event) => {
                      if (!isTauri()) return;
                      event.preventDefault();
                      void openUrl(item.url).catch(() => undefined);
                    }}>
                    <span>{item.title || new URL(item.url).hostname}</span>
                    <ExternalLink size={12} aria-hidden="true" />
                  </a>
                  <small>{new URL(item.url).hostname} · {SEARCH_PROVIDER_NAMES[item.provider]}</small>
                </li>
              ))}</ul>
            </details>
          )}
        </div>
      </section>
      {children}
    </div>
  );
}
