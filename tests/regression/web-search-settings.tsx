import "../../src/styles/tokens.css";
import "../../src/styles/base.css";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { mockIPC } from "@tauri-apps/api/mocks";
import { I18nProvider, LOCALE_STORAGE_KEY } from "../../src/i18n";
import { LLM_SETTINGS_KEY, type LlmSettings } from "../../src/features/ai/providers";
import { loadWebSearchSettings, WEB_SEARCH_STORAGE_KEY } from "../../src/features/web-search/settings";
import { WebSearchSettingsPage } from "../../src/windows/settings/WebSearchSettingsPage";

const query = new URLSearchParams(location.search);
document.documentElement.dataset.theme = query.get("theme") === "light" ? "light" : "dark";
localStorage.setItem(LOCALE_STORAGE_KEY, "zh-CN");
localStorage.removeItem(WEB_SEARCH_STORAGE_KEY);
const llm: LlmSettings = {
  providers: [
    { id: "official", name: "DeepSeek 官方", presetId: "deepseek", model: "deepseek-test", baseUrl: "https://api.deepseek.com/v1", requiresKey: true },
    { id: "proxy", name: "DeepSeek 转发", presetId: "deepseek", model: "deepseek-test", baseUrl: "https://example.com/v1", requiresKey: true },
  ],
  defaultProviderId: "proxy",
};
localStorage.setItem(LLM_SETTINGS_KEY, JSON.stringify(llm));
Object.assign(globalThis, { isTauri: true, IS_REACT_ACT_ENVIRONMENT: true });

const fixture = document.querySelector<HTMLElement>("#fixture")!;
const results = document.querySelector<HTMLElement>("#results")!;
fixture.toggleAttribute("data-narrow", query.has("narrow"));
const root = createRoot(fixture);
const calls: { command: string; args: Record<string, unknown> }[] = [];
const credentials = new Map<string, string>();
mockIPC((command, payload) => {
  const args = (payload ?? {}) as Record<string, unknown>;
  calls.push({ command, args });
  if (command === "has_llm_secret") return args.providerId === "official";
  if (command === "has_web_search_key") return credentials.has(String(args.provider));
  if (command === "save_web_search_key") return void credentials.set(String(args.provider), String(args.secret));
  if (command === "delete_web_search_key") return void credentials.delete(String(args.provider));
  if (command === "run_web_search") return { provider: "deepseek", results: [{ title: "Example", url: "https://example.com", snippet: "" }] };
  return null;
});

const lines: string[] = [];
function check(condition: unknown, label: string) {
  lines.push(`${condition ? "PASS" : "FAIL"} ${label}`);
}

function find<T extends HTMLElement>(selector: string, scope: HTMLElement = fixture): T {
  const item = scope.querySelector<T>(selector);
  if (!item) throw new Error(`Missing ${selector}`);
  return item;
}

async function press(element: HTMLElement) {
  await act(async () => element.click());
}

async function run() {
  await act(async () => root.render(<I18nProvider><WebSearchSettingsPage /></I18nProvider>));
  const master = find<HTMLInputElement>('input[role="switch"]:not([aria-label])');
  const deepseek = find<HTMLElement>('[data-provider="deepseek"]');
  const tavily = find<HTMLElement>('[data-provider="tavily"]');
  check(new Set([...fixture.querySelectorAll<HTMLImageElement>(".web-search-provider-icon img")].map((icon) => icon.src)).size === 4,
    "all four sources show their real provider icons");
  check(!master.checked && !loadWebSearchSettings().enabled && !calls.some(({ command }) => command === "run_web_search"),
    "automatic searches default off and viewing settings sends no query");
  await press(find("summary", deepseek));
  await press(find("summary", tavily));
  if (query.has("preview")) return;

  if (query.has("narrow")) {
    check(fixture.scrollWidth === fixture.clientWidth, "at 326px, expanded sources fit without horizontal scrolling");
  }
  await press(master);
  await press(find('input[aria-label="启用 Tavily"]', tavily));
  await press(find('button[aria-label="提高 Tavily 的优先级"]', tavily));
  check(loadWebSearchSettings().enabled && loadWebSearchSettings().order[0] === "tavily"
    && loadWebSearchSettings().enabledSources.includes("tavily"), "toggles and priority are saved");

  await press(find('button[role="combobox"]', deepseek));
  check(find('[role="listbox"]', deepseek).textContent?.includes("DeepSeek 官方")
    && !find('[role="listbox"]', deepseek).textContent?.includes("DeepSeek 转发"), "only official profiles can be selected");
  await press(find('[data-value="official"]', deepseek));
  await press(find(".web-search-source__buttons button", deepseek));
  const test = calls.find(({ command }) => command === "run_web_search");
  check(JSON.stringify(test?.args.args).includes('"deepseekProviderId":"official"')
    && deepseek.querySelector('[role="status"]')?.textContent?.includes("连接成功"), "explicit test reuses the selected official key");

  await press(find('button[role="combobox"]', deepseek));
  await press(find('[data-value="standalone"]', deepseek));
  check(loadWebSearchSettings().deepseekProviderId === "standalone"
    && deepseek.querySelector('input[type="password"]')
    && find<HTMLButtonElement>(".web-search-source__buttons button", deepseek).disabled,
  "explicitly choosing a separate DeepSeek key does not reuse the LLM key");

  const field = find<HTMLInputElement>('input[type="password"]', tavily);
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(field, "test-search-credential");
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await press(find(".settings-row button", tavily));
  check(credentials.get("tavily") === "test-search-credential" && field.value === ""
    && !localStorage.getItem(WEB_SEARCH_STORAGE_KEY)?.includes("test-search-credential"),
  "password input clears after native save and the key stays out of web settings");
  await press(find(".web-search-source__buttons .settings-link-button--danger", tavily));
  check(!credentials.has("tavily"), "deleting an individual key clears only the native credential");
}

void run().catch((reason: unknown) => lines.push(`FAIL ${String(reason)}`)).finally(() => {
  if (query.has("preview")) return;
  results.textContent = lines.join("\n");
  document.documentElement.dataset.testResult = lines.some((entry) => entry.startsWith("FAIL")) ? "failed" : "passed";
});
