import "../../src/styles/tokens.css";
import "../../src/styles/base.css";
import { act } from "react";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { emit } from "@tauri-apps/api/event";
import { createRoot } from "react-dom/client";
import { I18nProvider } from "../../src/i18n";
import { AiPanel } from "../../src/features/ai/AiPanel";
import { AI_CONVERSATIONS_KEY, loadConversations } from "../../src/features/ai/conversationStorage";
import type { ChatMessage } from "../../src/features/ai/api";

// The quick translation window in each colour scheme: ?theme=dark|light|system (the island
// settings' colorScheme). With ?test=1 it checks the window follows the scheme and stays readable.
const query = new URLSearchParams(location.search);
if (query.has("test")) {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  localStorage.removeItem(AI_CONVERSATIONS_KEY);
}
const theme = query.get("theme") ?? "dark";
localStorage.setItem("fly-island-settings", JSON.stringify({ colorScheme: theme }));
localStorage.setItem("fly-island-llm-providers", JSON.stringify({
  providers: [
    { id: "test", name: "Test", baseUrl: "http://localhost:1234", model: "mock", requiresKey: false },
    { id: "other", name: "Different provider with a long name", baseUrl: "http://localhost:1234", model: "another-model", requiresKey: false },
  ],
  defaultProviderId: "test",
}));
localStorage.setItem("fly-island-ai-preferences", JSON.stringify({ mode: "translate" }));
localStorage.setItem("fly-island-web-search", JSON.stringify({ enabled: false }));
const requests: { requestId: string; providerId: string; messages: ChatMessage[]; options?: unknown }[] = [];
mockWindows("translation");
let nativePinned = false;
mockIPC((command, args) => {
  switch (command) {
    case "has_llm_secret": return false;
    case "start_ai_stream": requests.push(args as (typeof requests)[number]); return undefined;
    case "set_translation_shortcut": return "Ctrl+Alt+T";
    case "plugin:window|set_always_on_top":
      nativePinned = (args as { value: boolean }).value;
      return;
    default: return null;
  }
}, { shouldMockEvents: true });
const { TranslationWindow } = await import("../../src/windows/translation/TranslationWindow");
const { applyDocumentTheme } = await import("../../src/features/appearance/useDocumentTheme");
const { loadSettings } = await import("../../src/features/appearance/storage");
// As main.tsx does before the first paint.
applyDocumentTheme(loadSettings());

const root = createRoot(document.getElementById("root")!);
const render = (withIsland = false) => root.render(<I18nProvider>
  <TranslationWindow />
  {withIsland && <AiPanel variant="island" isOpen onOpenSettings={() => undefined} onExpand={() => emit("translation-window-opened")} />}
</I18nProvider>);

if (query.has("test")) {
  await act(async () => render());
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 100)); });
  const messages: string[] = [];
  const check = (ok: unknown, label: string) => { messages.push(`${ok ? "PASS" : "FAIL"} ${label}`); };
  const pin = document.querySelector<HTMLButtonElement>(".translation-window__actions button[aria-pressed]")!;
  await act(async () => pin.click());
  check(nativePinned && pin.getAttribute("aria-pressed") === "true", "置顶按钮调用原生窗口并显示选中状态");
  await act(async () => pin.click());
  check(!nativePinned && pin.getAttribute("aria-pressed") === "false", "再次点击取消置顶");
  const { stageAssistantWindow, ASSISTANT_WINDOW_HANDOFF_KEY } = await import("../../src/features/ai/windowHandoff");
  stageAssistantWindow("继续对话的草稿", {
    id: "draft", mode: "chat", providerId: "test", messages: [], sources: [],
  });
  await act(async () => { await emit("translation-window-opened"); });
  const transferredInput = document.querySelector<HTMLTextAreaElement>(".ai-panel__input")!;
  check(transferredInput.value === "继续对话的草稿" && localStorage.getItem(ASSISTANT_WINDOW_HANDOFF_KEY) === null,
    "独立窗口读取并清理一次性草稿");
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
  stage.style.width = "380px";
  stage.style.height = "380px";
  check(result.offsetTop < composer.offsetTop, "窄窗口里对话在上、编辑栏在下");
  check(composer.scrollWidth <= composer.clientWidth && result.scrollWidth <= result.clientWidth, "窄窗口没有横向溢出");
  const provider = composer.querySelector<HTMLButtonElement>(".ai-panel__provider .select-control__trigger")!;
  const composeActions = composer.querySelectorAll("button, .ai-search-status");
  const bounds = composer.getBoundingClientRect();
  check(provider && Array.from(composeActions).every((control) => {
    const rect = control.getBoundingClientRect();
    return rect.left >= bounds.left && rect.right <= bounds.right && rect.bottom <= bounds.bottom;
  }), "窄窗口中模型、快捷入口、联网状态和发送都完整显示");
  await act(async () => { provider.click(); });
  const menu = composer.querySelector<HTMLElement>(".select-control__menu")!;
  const menuBounds = menu.getBoundingClientRect();
  check(menuBounds.bottom <= provider.getBoundingClientRect().top && menuBounds.top >= result.getBoundingClientRect().top
    && menu.closest('.select-control[data-placement="above"]') && menu.querySelector('[role="option"][aria-selected="true"]'),
  "模型选项沿用项目菜单并向上展开");
  await act(async () => { provider.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true })); });
  await act(async () => { provider.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
  check(provider.textContent?.includes("another-model") && !composer.querySelector(".select-control__menu"),
    "键盘可选择模型并关闭菜单");
  stage.style.width = "820px";
  check(composer.scrollWidth <= composer.clientWidth && result.scrollWidth <= result.clientWidth, "宽窗口中的会话和编辑栏仍完整容纳");
  stage.style.removeProperty("width");
  stage.style.removeProperty("height");
  const input = document.querySelector<HTMLTextAreaElement>(".ai-panel__input")!;
  const type = (value: string) => act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const submit = () => act(async () => document.querySelector<HTMLButtonElement>(".ai-panel__primary")!.click());
  const flushHistory = () => act(async () => { await navigator.locks.request(AI_CONVERSATIONS_KEY, () => undefined); });
  await type("Translate this");
  const translate = composer.querySelector<HTMLButtonElement>(".ai-panel__shortcut button")!;
  await act(async () => { translate.click(); });
  check(input.value.startsWith("请翻译下面的内容") && requests.length === 0, "翻译按钮只预填提示");
  await submit();
  const first = requests[0];
  check(first?.providerId === "other" && !first.options
    && first.messages[1]?.content?.endsWith("Translate this"), "快捷提示用编辑栏选中的模型发送");
  await act(async () => {
    await emit("ai-stream", { type: "delta", requestId: first.requestId, seq: 1, channel: "content", text: "First reply" });
    await emit("ai-stream", { type: "done", requestId: first.requestId, finishReason: "stop", toolCalls: [] });
  });
  await flushHistory();
  check(document.querySelector(".ai-panel__answer p")?.textContent === "First reply"
    && composer.querySelectorAll(".ai-panel__shortcut button").length === 2,
  "已有回复后仍能在同一会话使用两个快捷入口");
  await type("Retry my question");
  await submit();
  const failedChat = requests[requests.length - 1];
  check(failedChat.messages.some(({ content }) => content === "First reply"), "后续问题继续同一消息链");
  await act(async () => {
    await emit("ai-stream", { type: "error", requestId: failedChat.requestId, seq: 1, message: "Test failure" });
  });
  check(document.querySelector(".ai-panel__composer [role='alert']")?.textContent === "Test failure", "失败显示在送出操作旁边");
  await submit();
  const retriedChat = requests[requests.length - 1];
  check(retriedChat.requestId !== failedChat.requestId
    && JSON.stringify(retriedChat.messages) === JSON.stringify(failedChat.messages),
  "重试沿用同一历史，不重复追加问题");
  const assistantPanel = (variant: "island" | "window") => document.querySelector<HTMLElement>(`.ai-panel--${variant}`)!;
  const enterMessage = async (variant: "island" | "window", value: string) => {
    const panel = assistantPanel(variant);
    const field = panel.querySelector<HTMLTextAreaElement>("textarea")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field, value);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => panel.querySelector<HTMLButtonElement>(".ai-panel__primary")!.click());
    return requests[requests.length - 1];
  };
  const reply = async (requestId: string, value: string) => {
    await act(async () => {
      await emit("ai-stream", { type: "delta", requestId, seq: 1, channel: "content", text: value });
      await emit("ai-stream", { type: "done", requestId, finishReason: "stop", toolCalls: [] });
    });
    await flushHistory();
  };
  const clickIn = (variant: "island" | "window", selector: string) => act(async () => {
    assistantPanel(variant).querySelector<HTMLButtonElement>(selector)!.click();
  });
  await reply(retriedChat.requestId, "Recovered response");
  await act(async () => render(true));
  const original = await enterMessage("island", "Island initial question");
  await reply(original.requestId, "Island initial answer");
  const threadId = loadConversations().find(({ title }) => title === "Island initial question")?.id;
  await clickIn("island", ".ai-panel__toolbar button:nth-child(2)");
  check(assistantPanel("window").textContent?.includes("Island initial answer"), "展开后沿用岛内同一条会话");
  const fromWindow = await enterMessage("window", "Continue in the window");
  await reply(fromWindow.requestId, "Answer from the window");
  const backOnIsland = await enterMessage("island", "Continue on the island");
  check(backOnIsland.messages.some(({ content }) => content === "Answer from the window"), "回到岛内发送时使用另一窗口保存的最新上下文");
  await reply(backOnIsland.requestId, "Answer from the island");
  check(loadConversations().find(({ id }) => id === threadId)?.messages.some(({ content }) => content === "Answer from the window"),
    "切回岛内继续对话后仍保留另一窗口的回答");
  const racingWindow = await enterMessage("window", "Concurrent window question");
  const racingIsland = await enterMessage("island", "Concurrent island question");
  await act(async () => {
    await emit("ai-stream", { type: "delta", requestId: racingWindow.requestId, seq: 1, channel: "content", text: "Concurrent window answer" });
    await emit("ai-stream", { type: "delta", requestId: racingIsland.requestId, seq: 1, channel: "content", text: "Concurrent island answer" });
    await emit("ai-stream", { type: "done", requestId: racingWindow.requestId, finishReason: "stop", toolCalls: [] });
    await emit("ai-stream", { type: "done", requestId: racingIsland.requestId, finishReason: "stop", toolCalls: [] });
  });
  await flushHistory();
  const histories = loadConversations().filter(({ title }) => title === "Island initial question");
  check(histories.length === 2 && histories.some(({ id }) => id === threadId)
    && ["Concurrent window answer", "Concurrent island answer"].every((answer) =>
      histories.filter(({ messages }) => messages.some(({ content }) => content === answer)).length === 1)
    && Array.from(document.querySelectorAll(".ai-panel__notice")).filter((notice) => notice.textContent?.includes("另存")).length === 1,
  "同时生成时保存两份完整结果，并提示已另存");
  const toStop = await enterMessage("window", "Question to stop");
  await act(async () => {
    await emit("ai-stream", { type: "delta", requestId: toStop.requestId, seq: 1, channel: "content", text: "Partial answer" });
  });
  await clickIn("window", ".ai-panel__primary--stop");
  await flushHistory();
  check(assistantPanel("window").querySelector(".ai-panel__stopped") && loadConversations().some(({ messages }) =>
    messages.some(({ content, stopped }) => content === "Partial answer" && stopped)), "停止后保留半截回复及已停止状态");
  await clickIn("window", ".ai-panel__toolbar button:last-child");
  await act(async () => {
    document.querySelector<HTMLButtonElement>(".translation-window .ai-history__open")!.click();
  });
  await clickIn("window", ".ai-panel__primary");
  const retryStopped = requests[requests.length - 1];
  check(retryStopped.requestId !== toStop.requestId && !retryStopped.messages.some(({ content }) => content === "Partial answer")
    && retryStopped.messages.filter(({ content }) => content === "Question to stop").length === 1,
  "重新打开历史仍可重试停止的回复，并沿用原问题");
  const results = document.getElementById("results")!;
  const failed = messages.some((line) => line.startsWith("FAIL"));
  results.textContent = `${messages.join("\n")}\n${failed ? "FAILED" : "ALL PASS"}`;
  document.documentElement.dataset.testResult = failed ? "failed" : "passed";
} else {
  render();
}
