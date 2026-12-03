import "../../src/styles/tokens.css";
import "../../src/styles/base.css";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { emit } from "@tauri-apps/api/event";
import { I18nProvider, LOCALE_STORAGE_KEY } from "../../src/i18n";
import { AiPanel } from "../../src/features/ai/AiPanel";
import type { AiStreamEvent, ChatMessage } from "../../src/features/ai/api";
import { WEB_SEARCH_STORAGE_KEY } from "../../src/features/web-search/settings";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
localStorage.setItem(LOCALE_STORAGE_KEY, "zh-CN");
localStorage.setItem("fly-island-ai-preferences", JSON.stringify({ mode: "translate" }));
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
const searches: Array<{ requestId: string; query: string; sources: Array<{ provider: string }> }> = [];
let holdSearch = false;
let releaseSearch: (() => void) | undefined;
const cancelled = new Set<string>();
mockWindows("translation");
mockIPC((command, payload) => {
  if (command === "start_ai_stream") streams.push(payload as Stream);
  if (command === "run_web_search") {
    searches.push((payload as { args: (typeof searches)[number] }).args);
    const result = { provider: "tavily", results: [{ title: "Source", url: "https://example.com/fact", snippet: "Evidence" }] };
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
const currentMode = (mode: number) => act(async () => { document.querySelectorAll<HTMLButtonElement>(".ai-panel__mode")[mode].click(); });
const submit = () => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(input(), "Check public release notes.");
  input().dispatchEvent(new Event("input", { bubbles: true }));
});
const event = (payload: AiStreamEvent) => act(async () => { await emit("ai-stream", payload); });
const searchCall = (requestId: string) => event({
  type: "done", requestId, finishReason: "tool_calls", reasoningContent: "Need a source",
  toolCalls: [{ id: "search", name: "web_search", arguments: '{"query":"public release notes"}' }],
});

async function run() {
  await act(async () => root.render(<I18nProvider><AiPanel variant="window" isOpen onOpenSettings={() => undefined} /></I18nProvider>));
  for (let mode = 0; mode < 4; mode += 1) {
    await currentMode(mode);
    await submit();
    await act(async () => primary().click());
    const request = lastStream();
    check(request.options?.tools?.some(({ function: tool }) => tool.name === "web_search"), `mode ${mode} advertises the search tool`);
    await searchCall(request.requestId);
    check(searches[searches.length - 1]?.sources.map(({ provider }) => provider).join(",") === "brave,tavily", `mode ${mode} passes ordered enabled providers`);
    const resumed = lastStream();
    check(resumed.requestId !== request.requestId && resumed.messages.some((message) => message.tool_call_id === "search"
      && message.content?.includes("Evidence")) && resumed.messages.some((message) => message.reasoning_content === "Need a source"), `mode ${mode} resumes with sources and reasoning`);
    await event({ type: "delta", requestId: resumed.requestId, seq: 1, channel: "content", text: "Verified answer." });
    await event({ type: "done", requestId: resumed.requestId, finishReason: "stop", toolCalls: [] });
    check(document.querySelector(".ai-panel__web-sources a")?.getAttribute("href") === "https://example.com/fact", `mode ${mode} displays source links`);
  }
  holdSearch = true;
  await currentMode(1);
  await submit();
  await act(async () => primary().click());
  await searchCall(lastStream().requestId);
  check(document.querySelector(".ai-panel__search-status"), "the composer shows search progress");
  const pending = searches[searches.length - 1].requestId;
  const streamCount = streams.length;
  await act(async () => primary().click());
  await act(async () => releaseSearch?.());
  check(cancelled.has(pending) && streams.length === streamCount, "stop cancels search and ignores a late reply");
  enableSearch(false);
  await submit();
  await act(async () => primary().click());
  check(!lastStream()?.options?.tools?.some(({ function: tool }) => tool.name === "web_search"), "the master switch applies on the next turn");
}

void run().catch((error: unknown) => checks.push(`FAIL ${String(error)}`)).finally(() => {
  document.getElementById("results")!.textContent = checks.join("\n");
  document.documentElement.dataset.testResult = checks.some((line) => line.startsWith("FAIL")) ? "failed" : "passed";
});
