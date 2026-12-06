import "../../src/styles/tokens.css";
import "../../src/styles/base.css";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { mockIPC } from "@tauri-apps/api/mocks";
import { I18nProvider, LOCALE_STORAGE_KEY } from "../../src/i18n";
import { LLM_SETTINGS_KEY } from "../../src/features/ai/providers";
import { WEB_SEARCH_STORAGE_KEY } from "../../src/features/web-search/settings";
import type { NetworkSettings, NetworkStatus } from "../../src/features/network/api";
import { NetworkSettingsPage } from "../../src/windows/settings/NetworkSettingsPage";

const query = new URLSearchParams(location.search);
document.documentElement.dataset.theme = query.get("theme") === "light" ? "light" : "dark";
localStorage.setItem(LOCALE_STORAGE_KEY, query.get("lang") === "en" ? "en" : "zh-CN");
localStorage.setItem(LLM_SETTINGS_KEY, JSON.stringify({
  providers: [{ id: "llm", name: "Demo", presetId: "custom", baseUrl: "https://llm.example/v1", model: "demo", requiresKey: true }],
  defaultProviderId: "llm",
}));
localStorage.setItem(WEB_SEARCH_STORAGE_KEY, JSON.stringify({ enabled: true, order: ["tavily", "deepseek"], enabledSources: ["tavily"], deepseekProviderId: null }));
Object.assign(globalThis, { isTauri: true, IS_REACT_ACT_ENVIRONMENT: true });

const fixture = document.querySelector<HTMLElement>("#fixture")!;
const results = document.querySelector<HTMLElement>("#results")!;
fixture.toggleAttribute("data-narrow", query.has("narrow"));
const root = createRoot(fixture);
const calls: { command: string; args: Record<string, unknown> }[] = [];
const base: NetworkStatus = {
  settings: { mode: "custom", protocol: "http", host: "proxy.example", port: 8080, username: "alice" },
  source: "custom",
  proxy: { protocol: "http", host: "proxy.example", port: 8080, username: "alice" },
  bypass: ["<local>", "*.corp.example"],
  hasPassword: false,
  warnings: ["passwordMissing", "pacUnsupported"],
};
let status = base;
const withSettings = (settings: NetworkSettings, hasPassword = status.hasPassword): NetworkStatus => ({
  ...status,
  settings,
  proxy: settings.mode === "custom" ? { protocol: settings.protocol, host: settings.host, port: settings.port, username: settings.username } : null,
  source: settings.mode === "auto" ? "system" : settings.mode,
  hasPassword,
});

mockIPC((command, payload) => {
  const args = (payload ?? {}) as Record<string, unknown>;
  calls.push({ command, args });
  if (command === "network_get_status") return status;
  if (command === "network_save_settings") {
    status = withSettings(args.settings as NetworkSettings);
    return status;
  }
  if (command === "network_set_password") {
    status = { ...status, hasPassword: true, warnings: status.warnings.filter((warning) => warning !== "passwordMissing") };
    return status;
  }
  if (command === "network_clear_password") {
    status = { ...status, hasPassword: false };
    return status;
  }
  if (command === "network_test") {
    const target = (args.request as { target: string }).target;
    return { target, ok: target !== "gmail", code: target === "gmail" ? "network:proxyRejected" : "ok", status: target === "gmail" ? null : 200 };
  }
  return null;
});

const lines: string[] = [];
const check = (condition: unknown, label: string) => lines.push(`${condition ? "PASS" : "FAIL"} ${label}`);
const element = <T extends HTMLElement>(selector: string, scope: HTMLElement = fixture) => {
  const found = scope.querySelector<T>(selector);
  if (!found) throw new Error(`Missing ${selector}`);
  return found;
};
const press = async (target: HTMLElement) => act(async () => target.click());
const flush = async () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
const type = async (input: HTMLInputElement, value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
});

async function run() {
  await act(async () => root.render(<I18nProvider><NetworkSettingsPage /></I18nProvider>));
  check(fixture.textContent?.includes("网络与代理") && fixture.textContent?.includes("自定义代理"),
    "the custom route and effective source are visible");
  check(element<HTMLInputElement>('input[aria-label="代理地址"]').value === "proxy.example"
    && fixture.textContent?.includes("HTTP · proxy.example:8080"), "address and effective proxy are shown");
  check(fixture.textContent?.includes("已填写用户名，但还没有保存密码")
    && fixture.textContent?.includes("PAC/WPAD"), "missing password and PAC limitations are visible");
  if (query.has("narrow")) check(fixture.scrollWidth === fixture.clientWidth, "at 326px, network settings do not scroll horizontally");

  await type(element<HTMLInputElement>('input[aria-label="密码"]'), "s3cret");
  await press([...fixture.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent === "保存并应用")!);
  await flush();
  const saved = calls.find((call) => call.command === "network_save_settings");
  const password = calls.find((call) => call.command === "network_set_password");
  check((saved?.args.settings as NetworkSettings).host === "proxy.example" && password?.args.password === "s3cret",
    "saving writes the redacted route and puts the password in the native credential command");
  check(!JSON.stringify(saved?.args).includes("s3cret"), "the password never enters the settings payload");

  await press([...fixture.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent === "全部检测")!);
  await flush();
  const tests = calls.filter((call) => call.command === "network_test");
  check(tests.length === 4 && tests.some((call) => call.args.request && (call.args.request as { target: string }).target === "gmail"),
    "all four protocols are checked separately");
  check(fixture.textContent?.includes("可连接") && fixture.textContent?.includes("代理拒绝了目标地址"),
    "successful and failed checks stay visible");
  results.dataset.result = lines.some((line) => line.startsWith("FAIL")) ? "failed" : "passed";
  results.textContent = lines.join("\n");
}

void run().catch((error) => {
  results.dataset.result = "failed";
  results.textContent = `${lines.join("\n")}\nFAIL ${String(error)}`;
});
