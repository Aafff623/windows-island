import "../../src/styles/tokens.css";
import "../../src/styles/base.css";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { mockIPC } from "@tauri-apps/api/mocks";
import { I18nProvider, LOCALE_STORAGE_KEY } from "../../src/i18n";
import { LLM_SETTINGS_KEY, loadLlmSettings } from "../../src/features/ai/providers";
import { LlmSettingsPage } from "../../src/windows/settings/LlmSettingsPage";

const query = new URLSearchParams(location.search);
localStorage.setItem(LOCALE_STORAGE_KEY, "zh-CN");
localStorage.setItem(LLM_SETTINGS_KEY, JSON.stringify({ providers: [], defaultProviderId: null }));
document.documentElement.dataset.theme = query.get("theme") === "light" ? "light" : "dark";
Object.assign(globalThis, { isTauri: true, IS_REACT_ACT_ENVIRONMENT: true });
const fixture = document.querySelector<HTMLElement>("#fixture")!;
const results = document.querySelector<HTMLElement>("#results")!;
const root = createRoot(fixture);
const calls: Array<{ command: string; args: Record<string, unknown> }> = [];
const credentials = new Map<string, string>();
mockIPC((command, payload) => {
  const args = (payload ?? {}) as Record<string, unknown>;
  calls.push({ command, args });
  if (command === "has_llm_secret") return credentials.has(String(args.providerId));
  if (command === "save_llm_secret") {
    credentials.set(String(args.providerId), String(args.secret));
    return null;
  }
  if (command === "list_llm_models") return ["local-test-model"];
  if (command === "test_llm_provider") return "pong";
  return null;
});

function button(label: string) {
  const match = Array.from(fixture.querySelectorAll("button")).find((item) =>
    (item.getAttribute("aria-label") ?? item.textContent ?? "").trim().startsWith(label));
  if (!match) throw new Error(`Missing button: ${label}`);
  return match;
}

async function click(label: string) {
  await act(async () => { button(label).click(); });
}

async function input(selector: string, value: string) {
  const field = fixture.querySelector<HTMLInputElement>(selector);
  if (!field) throw new Error(`Missing field: ${selector}`);
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

const checks: string[] = [];
function check(condition: unknown, label: string) {
  checks.push(`${condition ? "PASS" : "FAIL"} ${label}`);
}

async function run() {
  await act(async () => { root.render(<I18nProvider><LlmSettingsPage /></I18nProvider>); });
  await click("添加供应商");
  if (query.has("preview")) return;
  check(fixture.querySelectorAll(".llm-catalog__card").length === 144, "all visible Claude Code presets are listed");
  check(fixture.querySelectorAll(".llm-catalog__card img").length === 144, "each preset uses a bundled provider logo");
  await click("账号登录");
  check(button("Claude Official").getAttribute("aria-disabled") === "true", "account-only presets show their connection limitation");
  await click("全部");
  await input("input[type=search]", "11434");
  check(fixture.textContent?.includes("Ollama") && !fixture.textContent?.includes("DeepSeek"), "search matches a domain or port");
  await click("Ollama");
  check(!fixture.querySelector("#llm-provider-key"), "local preset defaults to no authentication");
  await click("拉取模型");
  check(calls.some(({ command, args }) => command === "list_llm_models"
    && (args.args as Record<string, unknown>).requiresKey === false), "model discovery follows the selected authentication mode");
  await input("#llm-provider-model", "local-test-model");
  await click("测试连接");
  check(calls.some(({ command }) => command === "test_llm_provider") && loadLlmSettings().providers.length === 0, "testing a draft does not save it");
  await click("保存");
  check(loadLlmSettings().providers[0]?.model === "local-test-model" && credentials.size === 0, "saving a local provider never creates a credential");

  await click("添加供应商");
  await click("自定义");
  await input("#llm-provider-name", "兼容网关");
  await input("#llm-provider-url", "https://example.com/v1");
  await input("#llm-provider-model", "gateway-model");
  await click("保存");
  check(fixture.querySelector("[role=alert]")?.textContent?.includes("API Key"), "key authentication requires a key");
  await input("#llm-provider-key", "test-credential");
  await click("保存");
  const saved = loadLlmSettings().providers.find(({ name }) => name === "兼容网关");
  check(saved && credentials.get(saved.id) === "test-credential" && !localStorage.getItem(LLM_SETTINGS_KEY)?.includes("test-credential"),
    "API keys go through native credential storage only");
  const row = Array.from(fixture.querySelectorAll("article")).find((element) => element.textContent?.includes("兼容网关"));
  const edit = Array.from(row?.querySelectorAll("button") ?? []).find((element) => element.textContent?.trim() === "编辑");
  await act(async () => { edit?.click(); });
  await input("#llm-provider-url", "https://other.example/v1");
  const testsBefore = calls.filter(({ command }) => command === "test_llm_provider").length;
  await click("测试连接");
  check(fixture.querySelector("[role=alert]")?.textContent?.includes("旧密钥")
    && calls.filter(({ command }) => command === "test_llm_provider").length === testsBefore, "changing the URL never tests against a new host with a saved key");
}

void run().catch((error: unknown) => checks.push(`FAIL ${String(error)}`)).finally(() => {
  if (query.has("preview")) return;
  results.textContent = checks.join("\n");
  document.documentElement.dataset.testResult = checks.some((line) => line.startsWith("FAIL")) ? "failed" : "passed";
});
