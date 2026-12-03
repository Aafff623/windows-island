import "../../src/styles/tokens.css";
import "../../src/styles/base.css";
import { act } from "react";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { emit } from "@tauri-apps/api/event";
import { createRoot } from "react-dom/client";
import { I18nProvider } from "../../src/i18n";
import type { ChatMessage } from "../../src/features/ai/api";

// The quick translation window in each colour scheme: ?theme=dark|light|system (the island
// settings' colorScheme). With ?test=1 it checks the window follows the scheme and stays readable.
const query = new URLSearchParams(location.search);
if (query.has("test")) Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const theme = query.get("theme") ?? "dark";
localStorage.setItem("fly-island-settings", JSON.stringify({ colorScheme: theme }));
localStorage.setItem("fly-island-llm-providers", JSON.stringify({
  providers: [{ id: "test", name: "Test", baseUrl: "http://localhost:1234", model: "mock", requiresKey: false }],
  defaultProviderId: "test",
}));
localStorage.setItem("fly-island-ai-preferences", JSON.stringify({ mode: "translate" }));
localStorage.setItem("fly-island-web-search", JSON.stringify({ enabled: false }));
const requests: { requestId: string; messages: ChatMessage[] }[] = [];
mockWindows("translation");
mockIPC((command, args) => {
  switch (command) {
    case "has_llm_secret": return false;
    case "start_ai_stream": requests.push(args as (typeof requests)[number]); return undefined;
    case "set_translation_shortcut": return "Ctrl+Alt+T";
    case "read_translation_clipboard": return "";
    default: return null;
  }
}, { shouldMockEvents: true });
const { TranslationWindow } = await import("../../src/windows/translation/TranslationWindow");
const { applyDocumentTheme } = await import("../../src/features/appearance/useDocumentTheme");
const { loadSettings } = await import("../../src/features/appearance/storage");
// As main.tsx does before the first paint.
applyDocumentTheme(loadSettings());

const root = createRoot(document.getElementById("root")!);
const render = () => root.render(<I18nProvider><TranslationWindow /></I18nProvider>);

if (query.has("test")) {
  await act(async () => render());
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 100)); });
  const messages: string[] = [];
  const check = (ok: unknown, label: string) => { messages.push(`${ok ? "PASS" : "FAIL"} ${label}`); };
  const luminance = (color: string) => {
    // color-mix() values come back as color(srgb r g b) on a 0-1 scale.
    const scale = color.startsWith("color(") ? 1 : 255;
    const [r, g, b] = (color.match(/[\d.]+/g) ?? []).map(Number).map((channel) => {
      const value = channel / scale;
      return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const expected = theme === "system" ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : theme;
  const windowElement = document.querySelector<HTMLElement>(".translation-window")!;
  const surface = luminance(getComputedStyle(windowElement).backgroundColor);
  const text = luminance(getComputedStyle(windowElement).color);
  const contrast = (Math.max(surface, text) + 0.05) / (Math.min(surface, text) + 0.05);
  check(document.documentElement.dataset.theme === expected, `窗口按配色写入 data-theme=${expected}`);
  check(expected === "light" ? surface > 0.8 : surface < 0.05, `窗口底色跟随配色（亮度 ${surface.toFixed(2)}）`);
  check(contrast >= 7, `文字和底色的对比度足够（${contrast.toFixed(1)}:1）`);
  const stage = document.querySelector<HTMLElement>(".translation-stage")!;
  const composer = document.querySelector<HTMLElement>(".ai-panel__composer")!;
  const result = document.querySelector<HTMLElement>(".ai-panel__result")!;
  stage.style.width = "480px";
  stage.style.height = "380px";
  check(result.offsetTop < composer.offsetTop, "窄窗口里对话在上、编辑栏在下");
  check(composer.scrollWidth <= composer.clientWidth && result.scrollWidth <= result.clientWidth, "窄窗口没有横向溢出");
  stage.style.width = "820px";
  check(composer.scrollWidth <= composer.clientWidth && result.scrollWidth <= result.clientWidth, "宽窗口中的会话和编辑栏仍完整容纳");
  stage.style.removeProperty("width");
  stage.style.removeProperty("height");
  await act(async () => document.querySelectorAll<HTMLButtonElement>(".ai-panel__sections button")[1].click());
  const input = document.querySelector<HTMLTextAreaElement>(".ai-panel__input")!;
  const type = (value: string) => act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const submit = () => act(async () => document.querySelector<HTMLButtonElement>(".ai-panel__primary")!.click());
  await type("Show today's note");
  check(composer.offsetTop > result.offsetTop, "管家输入区排在对话下方");
  await submit();
  const first = requests[0]?.requestId;
  check(first, "免密钥供应商可以发起管家对话");
  if (first) {
    await act(async () => {
      await emit("ai-stream", { type: "delta", requestId: first, seq: 1, channel: "content", text: "Checking" });
      await emit("ai-stream", {
        type: "done", requestId: first, finishReason: "tool_calls",
        toolCalls: [{ id: "note", name: "get_daily_note", arguments: "{}" }],
      });
    });
    const next = requests[1];
    check(next?.messages.some((message) => message.tool_call_id === "note")
      && next.messages.some((message) => message.role === "assistant" && message.content === "Checking"),
    "管家回传工具结果和同一轮正文");
    if (next) {
      await act(async () => {
        await emit("ai-stream", { type: "delta", requestId: next.requestId, seq: 1, channel: "content", text: "Here is your note" });
        await emit("ai-stream", { type: "done", requestId: next.requestId, finishReason: "stop", toolCalls: [] });
      });
      check(document.querySelector(".ai-panel__chat")?.textContent?.includes("Here is your note"), "管家显示后续流式正文");
      await act(async () => document.querySelectorAll<HTMLButtonElement>(".ai-panel__sections button")[0].click());
      check(!document.querySelector(".ai-panel__translation")?.textContent?.includes("Checking"), "管家正文不会混进普通对话");
      const translateCard = Array.from(document.querySelectorAll<HTMLButtonElement>(".ai-panel__prompt-cards button"))
        .find((item) => item.textContent?.includes("翻译"));
      await act(async () => translateCard?.click());
      check(input.value.startsWith("请把下面内容翻译成"), "翻译模式卡片把提示词注入同一个会话输入框");
      await type("Translate this");
      await submit();
      check(requests[2]?.messages[0]?.role === "system"
        && requests[2]?.messages[requests[2].messages.length - 1]?.content === "Translate this", "翻译提示随对话消息发送");
      await act(async () => {
        await emit("ai-stream", { type: "done", requestId: requests[2].requestId, finishReason: "stop", toolCalls: [] });
      });
    }
  }
  await act(async () => document.querySelectorAll<HTMLButtonElement>(".ai-panel__sections button")[0].click());
  await type("Retry my question");
  await submit();
  const failedChat = requests[requests.length - 1];
  await act(async () => {
    await emit("ai-stream", { type: "error", requestId: failedChat.requestId, seq: 1, message: "Test failure" });
  });
  check(document.querySelector(".ai-panel__composer [role='alert']")?.textContent === "Test failure", "失败显示在送出操作旁边");
  await submit();
  const retriedChat = requests[requests.length - 1];
  check(retriedChat.requestId !== failedChat.requestId
    && JSON.stringify(retriedChat.messages) === JSON.stringify(failedChat.messages),
  "重试沿用同一历史，不重复追加问题");
  const results = document.getElementById("results")!;
  const failed = messages.some((line) => line.startsWith("FAIL"));
  results.textContent = `${messages.join("\n")}\n${failed ? "FAILED" : "ALL PASS"}`;
  document.documentElement.dataset.testResult = failed ? "failed" : "passed";
} else {
  render();
}
