import "../../src/styles/tokens.css";
import "../../src/styles/base.css";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { emit } from "@tauri-apps/api/event";
import { I18nProvider, LOCALE_STORAGE_KEY } from "../../src/i18n";
import { AiPanel } from "../../src/features/ai/AiPanel";
import { AI_CONVERSATIONS_KEY } from "../../src/features/ai/conversationStorage";
import type { AiStreamEvent, ChatMessage } from "../../src/features/ai/api";
import { WEB_SEARCH_CHANGED, WEB_SEARCH_STORAGE_KEY } from "../../src/features/web-search/settings";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
localStorage.setItem(LOCALE_STORAGE_KEY, "zh-CN");
localStorage.setItem("fly-island-ai-preferences", JSON.stringify({ mode: "butler" }));
localStorage.setItem("fly-island-ai-conversations", JSON.stringify({
  threads: [{
    id: "old-thread", title: "旧管家会话", mode: "butler", providerId: "relay", updated: 1,
    messages: [{ role: "user", content: "旧问题" }, { role: "assistant", content: "旧答复" }],
  }],
}));
localStorage.setItem("fly-island-llm-providers", JSON.stringify({
  providers: [{ id: "relay", name: "Third-party model", baseUrl: "https://relay.example", model: "mock", requiresKey: false }],
  defaultProviderId: "relay",
}));
const enableSearch = (enabled: boolean) => localStorage.setItem(WEB_SEARCH_STORAGE_KEY, JSON.stringify({
  enabled, order: ["brave", "tavily"], enabledSources: ["brave", "tavily"],
}));
enableSearch(true);
type Stream = { requestId: string; messages: ChatMessage[]; options?: { tools?: Array<{ function: { name: string } }> } };
const streams: Stream[] = [];
let hasSearchKey = true;
const searches: Array<{ requestId: string; query: string; sources: Array<{ provider: string }> }> = [];
let holdSearch = false;
let releaseSearch: (() => void) | undefined;
const cancelled = new Set<string>();
let rejectSearch = false;
mockWindows("translation");
mockIPC((command, payload) => {
  if (command === "has_web_search_key") return hasSearchKey;
  if (command === "start_ai_stream") streams.push(payload as Stream);
  if (command === "run_web_search") {
    searches.push((payload as { args: (typeof searches)[number] }).args);
    const result = { provider: "tavily", results: [{ title: "Source", url: "https://example.com/fact", snippet: "Evidence" }] };
    if (rejectSearch) return Promise.reject(new Error("Search service unavailable"));
    if (holdSearch) return new Promise((resolve) => { releaseSearch = () => resolve(result); });
    return result;
  }
  if (command === "cancel_web_search") cancelled.add((payload as { requestId: string }).requestId);
  return false;
}, { shouldMockEvents: true });

const root = createRoot(document.getElementById("fixture")!);
const checks: string[] = [];
const check = (result: unknown, label: string) => checks.push(`${result ? "PASS" : "FAIL"} ${label}`);
const lastStream = () => streams[streams.length - 1];
const input = () => document.querySelector<HTMLTextAreaElement>(".ai-panel__input")!;
const primary = () => document.querySelector<HTMLButtonElement>(".ai-panel__primary")!;
const type = (value = "Check public release notes.") => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(input(), value);
  input().dispatchEvent(new Event("input", { bubbles: true }));
});
const event = (payload: AiStreamEvent) => act(async () => { await emit("ai-stream", payload); });
const searchCall = (requestId: string) => event({
  type: "done", requestId, finishReason: "tool_calls", reasoningContent: "Need a source",
  toolCalls: [{ id: "search", name: "web_search", arguments: '{"query":"public release notes"}' }],
});
const answer = (text: string) => Array.from(document.querySelectorAll(".ai-panel__answer"))
  .find((element) => element.textContent?.includes(text));
const flushHistory = () => act(async () => { await navigator.locks.request(AI_CONVERSATIONS_KEY, () => undefined); });

async function run() {
  let openedSearchSettings = false;
  await act(async () => root.render(<I18nProvider><div className="island-ai-page"><AiPanel variant="island" isOpen onOpenSettings={() => undefined} onOpenSearchSettings={() => { openedSearchSettings = true; }} /></div></I18nProvider>));
  const searchStatus = () => document.querySelector(".ai-search-status")?.getAttribute("data-state");
  check(searchStatus() === "on", "the composer shows enabled when a source has a saved key");
  hasSearchKey = false;
  await act(async () => { window.dispatchEvent(new Event("focus")); });
  check(searchStatus() === "setup", "an enabled source without a key asks for setup");
  hasSearchKey = true;
  await act(async () => { window.dispatchEvent(new Event(WEB_SEARCH_CHANGED)); });
  const fixture = document.getElementById("fixture")!;
  fixture.className = "il-page";
  fixture.style.cssText = "width:560px;height:490px;box-sizing:border-box;overflow:hidden;border-radius:96px;padding:18px 10px 40px";
  await act(async () => new Promise((resolve) => requestAnimationFrame(() => resolve(undefined))));
  const composerBox = document.querySelector(".island-ai-page .ai-panel__composer")?.getBoundingClientRect()
    ?? document.querySelector(".ai-panel__composer")?.getBoundingClientRect();
  const panel = document.querySelector<HTMLElement>(".ai-panel")!;
  check(Boolean(composerBox && composerBox.bottom <= panel.getBoundingClientRect().bottom)
    && panel.scrollWidth <= panel.clientWidth
    && primary().getBoundingClientRect().bottom <= (composerBox?.bottom ?? 0),
  "the chat editor stays inside a 96px-radius island without horizontal overflow");
  const shortcuts = Array.from(document.querySelectorAll<HTMLButtonElement>(".ai-panel__shortcuts button"));
  check(shortcuts.map((button) => button.textContent).join() === "翻译,解释"
    && shortcuts.every((button) => button.querySelector("svg") && button.getAttribute("aria-describedby"))
    && !panel.textContent?.includes("AI 管家"), "an old Butler preference opens the single chat with two icon shortcuts");
  await type("A draft");
  await act(async () => shortcuts[0].click());
  check(input().value.startsWith("请翻译下面的内容") && input().value.endsWith("A draft"), "translation pre-fills the prompt without discarding a draft");
  await act(async () => { shortcuts[1].click(); });
  check(input().value.startsWith("请用通俗但准确的语言") && input().value.endsWith("A draft")
    && !input().value.includes("关键表达的取舍") && streams.length === 0, "choosing another prompt replaces its prefix without sending");
  {
    const name = "对话";
    await type();
    await act(async () => primary().click());
    const request = lastStream();
    check(request.options?.tools?.some(({ function: tool }) => tool.name === "web_search"), `${name} advertises the search tool`);
    await searchCall(request.requestId);
    check(searches[searches.length - 1]?.sources.map(({ provider }) => provider).join(",") === "brave,tavily", `${name} passes ordered enabled providers`);
    const resumed = lastStream();
    check(resumed.requestId !== request.requestId && resumed.messages.some((message) => message.tool_call_id === "search"
      && message.content?.includes("Evidence")) && resumed.messages.some((message) => message.reasoning_content === "Need a source"), `${name} resumes with sources and reasoning`);
    const heading = `### ${name}：翻译结果`;
    const continuation = [
      "系统**。",
      "- 保留 `Linux`",
      "",
      "> 以语境为准",
      "",
      "[参考资料](https://example.com/linux) [本机文件](file:///C:/example.txt) <img alt=\"远程图片\">",
      "",
      "```sh",
      `echo ${"long-command-argument-".repeat(16)}`,
      "```",
      "",
      "| 原词 | 译文 |",
      "| --- | --- |",
      "| Linux | Linux 操作系统 |",
    ].join("\n");
    await event({ type: "delta", requestId: resumed.requestId, seq: 1, channel: "content", text: `${heading}\n\n- **Linux 操作` });
    check(answer(`${name}：翻译结果`)?.querySelector("h3"), `${name} renders Markdown while the reply is streaming`);
    await event({ type: "delta", requestId: resumed.requestId, seq: 2, channel: "content", text: continuation });
    const rendered = answer(`${name}：翻译结果`);
    check(rendered?.querySelector("ul li strong")?.textContent === "Linux 操作系统"
      && rendered.querySelector("li code")?.textContent === "Linux"
      && rendered.querySelector("blockquote")?.textContent?.includes("以语境为准")
      && rendered.querySelector("pre code")?.textContent?.startsWith("echo ")
      && rendered.querySelector("table tbody td")?.textContent === "Linux", `${name} renders lists, emphasis, quotes, code and tables`);
    check(rendered?.querySelectorAll("a[href]").length === 1
      && rendered.querySelector("a[href]")?.getAttribute("href") === "https://example.com/linux"
      && !rendered.querySelector("img"), `${name} displays web links without loading images or allowing local links`);
    const codeBlock = rendered?.querySelector("pre");
    check(codeBlock && codeBlock.scrollWidth > codeBlock.clientWidth
      && panel.scrollWidth <= panel.clientWidth, `${name} keeps wide code inside the island`);
    await event({ type: "done", requestId: resumed.requestId, finishReason: "stop", toolCalls: [] });
    await flushHistory();
    check(document.querySelector(".ai-panel__web-sources a")?.getAttribute("href") === "https://example.com/fact"
      && document.querySelector(".ai-panel__thinking")?.textContent?.includes("Need a source")
      && document.querySelector(".ai-panel__tools li[data-state='success']")?.textContent?.includes("网页搜索"),
    `${name} exposes sources, collapsed reasoning and successful tool calls`);
    const stored = JSON.parse(localStorage.getItem("fly-island-ai-conversations") ?? "{}") as {
      threads?: Array<{ messages?: ChatMessage[] }>;
    };
    check(stored.threads?.[0]?.messages?.some((message) => message.tool_call_id === "search")
      && stored.threads[0].messages.some((message) => message.reasoning_content === "Need a source")
      && stored.threads[0].messages.some((message) => message.content?.startsWith(heading)),
      "finished conversations persist the raw Markdown and full tool chain for app restarts");
    const openHistory = () => act(async () => document.querySelector<HTMLButtonElement>('button[aria-label="历史会话"]')?.click());
    await openHistory();
    const recent = document.querySelectorAll<HTMLButtonElement>(".ai-history__open");
    check(recent[0]?.textContent?.includes("Check public release notes")
      && recent[1]?.textContent?.includes("旧管家会话"), "the unified history shows recent chat and the legacy thread in time order");
    await act(async () => recent[1].click());
    check(answer("旧答复"), "a previously saved Butler conversation opens in the single chat");
    await openHistory();
    await act(async () => document.querySelector<HTMLButtonElement>(".ai-history__open")?.click());
    check(answer(`${name}：翻译结果`)?.querySelector("ul li strong"), "reopened history renders its saved Markdown");
  }
  rejectSearch = true;
  await type("Show the search failure.");
  await act(async () => primary().click());
  await searchCall(lastStream().requestId);
  check(document.querySelector(".ai-panel__tools li[data-state='error']")?.textContent?.includes("失败")
    && lastStream().messages.some((message) => message.role === "tool" && message.content?.includes("could not return results")),
  "a failing search shows its own state and passes an error result back to the model");
  rejectSearch = false;
  await event({ type: "delta", requestId: lastStream().requestId, seq: 1, channel: "content", text: "Search unavailable." });
  await event({ type: "done", requestId: lastStream().requestId, finishReason: "stop", toolCalls: [] });
  await flushHistory();
  holdSearch = true;
  await type();
  await act(async () => primary().click());
  await event({
    type: "done", requestId: lastStream().requestId, finishReason: "tool_calls",
    toolCalls: ["search-first", "search-second"].map((id) => ({
      id, name: "web_search", arguments: '{"query":"public release notes"}',
    })),
  });
  check(searchStatus() === "searching" && document.querySelector(".ai-panel__tools[open] li[data-state='running']")
    && document.querySelector(".ai-panel__tools[open] li[data-state='queued']"),
  "two calls to the same tool visibly retain their own running and queued states");
  const pending = searches[searches.length - 1].requestId;
  const streamCount = streams.length;
  await act(async () => primary().click());
  await act(async () => releaseSearch?.());
  await flushHistory();
  check(cancelled.has(pending) && streams.length === streamCount, "stop cancels search and ignores a late reply");
  check(document.querySelectorAll(".ai-panel__tools li[data-state='cancelled']").length === 2
    && document.querySelector(".ai-panel__stopped"), "stopping marks both the running and queued calls as cancelled");
  await act(async () => document.querySelector<HTMLButtonElement>('button[aria-label="历史会话"]')?.click());
  await act(async () => document.querySelector<HTMLButtonElement>(".ai-history__open")?.click());
  check(document.querySelectorAll(".ai-panel__tools li[data-state='cancelled']").length === 2
    && document.querySelector(".ai-panel__stopped"), "history retains the cancelled calls and stopped state");
  await act(async () => { enableSearch(false); window.dispatchEvent(new Event(WEB_SEARCH_CHANGED)); });
  await act(async () => document.querySelector<HTMLButtonElement>(".ai-search-status button")?.click());
  check(searchStatus() === "off" && openedSearchSettings, "turning search off updates the composer and the question mark opens search settings");
  await type();
  await act(async () => primary().click());
  check(!lastStream()?.options?.tools?.some(({ function: tool }) => tool.name === "web_search"), "the master switch applies on the next turn");
}

void run().catch((error: unknown) => checks.push(`FAIL ${String(error)}`)).finally(() => {
  document.getElementById("results")!.textContent = checks.join("\n");
  document.documentElement.dataset.testResult = checks.some((line) => line.startsWith("FAIL")) ? "failed" : "passed";
});
