import { StrictMode, act } from "react";
import { createRoot } from "react-dom/client";
import { mockIPC } from "@tauri-apps/api/mocks";
import { emit } from "@tauri-apps/api/event";
import "../../src/styles/tokens.css";
import "../../src/styles/base.css";
import "../../src/features/messages/qq-notifications/QQNotifications.css";
import { I18nProvider, LOCALE_STORAGE_KEY } from "../../src/i18n";
import { AuthenticatorPanel } from "../../src/features/authenticator/AuthenticatorPanel";

Object.assign(globalThis, { isTauri: true, IS_REACT_ACT_ENVIRONMENT: true });
localStorage.setItem(LOCALE_STORAGE_KEY, "zh-CN");
const calls: { command: string; args: Record<string, unknown> }[] = [];
let listError = true;
let delayed: ((value: { code: string; validUntil: number }) => void) | undefined;
let expiry = Date.now() + 10_000;
mockIPC((command, payload) => {
  if (!command.startsWith("plugin:ente-auth|")) return null;
  const args = payload as Record<string, unknown>;
  calls.push({ command, args });
  if (command.endsWith("_list")) {
    if (listError) return Promise.reject("missingCli");
    return { version: "0.4.7", source: args.online ? "synced" : "cache", entries: [
      { id: "fixture-1", name: "Example", account: "personal@example.invalid" },
      { id: "fixture-2", name: "Example", account: "work@example.invalid" },
    ] };
  }
  if (command.endsWith("_read")) {
    if (args.id === "fixture-2") return new Promise((resolve) => { delayed = resolve; });
    return { code: "012345", validUntil: expiry };
  }
  return null;
}, { shouldMockEvents: true });

const fixture = document.getElementById("fixture")!;
fixture.style.cssText = "width:300px;height:280px;margin:24px";
const root = createRoot(fixture);
const checks: string[] = [];
const check = (value: unknown, text: string) => {
  if (!value) throw new Error(text);
  checks.push(`PASS ${text}`);
};
const action = (text: string, index = 0) => [...fixture.querySelectorAll<HTMLButtonElement>("button")]
  .filter((button) => button.getAttribute("aria-label") === text || button.textContent?.trim() === text)[index];
const click = (text: string, index = 0) => act(async () => action(text, index)!.click());

try {
  await act(async () => root.render(<StrictMode><I18nProvider><AuthenticatorPanel /></I18nProvider></StrictMode>));
  check(calls.length === 0 && !fixture.querySelector(".ente-auth__code"), "进入面板默认锁定且不调用 CLI");
  await click("查看授权码条目");
  check(fixture.querySelector("[role='alert']")?.textContent?.includes("未找到 Ente CLI"), "CLI 缺失有明确提示");
  listError = false;
  await click("查看授权码条目");
  const opened = calls.filter(({ command }) => command.endsWith("_list")).pop()!;
  check(opened.args.online === false && fixture.querySelectorAll(".ente-auth__entry").length === 2
    && fixture.querySelectorAll(".ente-auth__mask").length === 2, "默认离线列出同名条目，验证码已遮挡");
  check(fixture.scrollWidth <= fixture.clientWidth, "窄面板在有两条记录时不横向溢出");
  expiry = Date.now() + 900;
  await click("查看或隐藏验证码");
  check(fixture.querySelector("code")?.textContent === "012345" && fixture.querySelector(".ente-auth__code small")?.textContent?.includes("秒"),
    "只显示主动查看的验证码，前导零和倒计时完整");
  await act(async () => { await new Promise((resolve) => window.setTimeout(resolve, 1250)); });
  check(!fixture.querySelector("code"), "过期后清除数字且不再请求 CLI");
  await click("复制验证码", 1);
  const copy = calls.filter(({ command }) => command.endsWith("_copy")).pop()!;
  check(copy.args.id === "fixture-2" && Object.keys(copy.args).length === 2
    && !fixture.querySelector("code"), "复制按条目 ID 由后端完成，前端保持遮挡");
  await click("查看或隐藏验证码", 1);
  await act(async () => { await emit("ente-auth-closed", opened.args.sessionId); });
  await act(async () => { delayed?.({ code: "654321", validUntil: Date.now() + 30_000 }); });
  check(!fixture.textContent?.includes("654321") && action("查看授权码条目") && calls.some(({ command }) => command.endsWith("_close")),
    "会话失效关闭窗口数据，迟到的验证码不会重新出现");
  await click("在线同步");
  check(calls.filter(({ command }) => command.endsWith("_list")).pop()?.args.online === true && fixture.textContent?.includes("条目已同步"),
    "在线同步只在明确操作后执行");
  await act(async () => root.unmount());
  check(calls.filter(({ command }) => command.endsWith("_close")).length >= 2, "离开子页释放原生会话");
  document.documentElement.dataset.testResult = "passed";
} catch (error) {
  checks.push(`FAIL ${String(error)}`);
  document.documentElement.dataset.testResult = "failed";
}
document.getElementById("results")!.textContent = checks.join("\n");
