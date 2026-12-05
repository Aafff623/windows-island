import { act } from "react";
import { createRoot } from "react-dom/client";
import { mockIPC } from "@tauri-apps/api/mocks";
import { I18nProvider } from "../../src/i18n";
import { PaneQuotaPanel } from "../../src/features/agent-status/PaneQuotaPanel";
import { usePaneQuota } from "../../src/features/agent-status/usePaneQuota";
import { usePaneShares } from "../../src/features/agent-status/usePaneShares";
import "../../src/styles/tokens.css";

Object.assign(globalThis, { isTauri: true, IS_REACT_ACT_ENVIRONMENT: true });
const results = document.getElementById("results")!;
let checks = 0;
let failed = 0;
const check = (condition: unknown, label: string) => {
  checks += 1;
  if (condition) results.textContent += `PASS ${label}\n`;
  else { failed += 1; results.textContent += `FAIL ${label}\n`; }
};
const provider = (accountKey: string, label: string, plan: string, family = "codex") => ({
  providerId: `provider_${accountKey}`, providerFamily: family, accountKey, accountLabel: label,
  productName: family === "codex" ? "ChatGPT" : "Claude", plan,
  observedAt: "2026-12-05T07:59:30Z", cacheState: "stale", stale: true,
  resources: [
    { resourceId: `res_${accountKey}`, label: "Weekly", kind: "consumption", unit: "percent", used: 33, limit: 100, remaining: 67, utilization: 0.33, resetsAt: "2026-12-10T08:00:00Z", windowSeconds: 604800, estimated: false, observedAt: "2026-12-05T07:59:30Z" },
    { resourceId: `usd_${accountKey}`, label: "Monthly", kind: "consumption", unit: "usd", used: 200, limit: 500, remaining: 300, utilization: 0.4, resetsAt: "2027-01-01T00:00:00Z", windowSeconds: 2592000, estimated: false },
  ],
});
mockIPC((command) => {
  if (command === "get_pane_shares") return [{
    id: "shared-team", label: "Demo LAN", status: "offline", expiresAt: Date.now() + 3600_000,
    lastSuccessfulSync: Date.now() - 3600_000,
    snapshot: { schema: "openusage.limits.v2", generatedAt: "2026-12-05T08:00:00Z", errors: [], providers: [
      provider("shared", "Visitor", "Team"),
      { ...provider("unlimited", "Enterprise viewer", "Enterprise"), resources: [
        { resourceId: "res_unlimited", label: "7-day quota", kind: "consumption", unit: "credits", unlimited: true, estimated: false },
      ] },
    ] },
  }];
  if (command !== "get_pane_quota") throw new Error(`Unexpected command ${command}`);
  return {
    sourceStatus: "cached", sourceDetail: "unavailable", lastSuccessfulSync: Date.now() - 3_600_000,
    snapshot: {
      schema: "openusage.limits.v2", generatedAt: "2026-12-05T08:00:00Z", errors: [],
      providers: [
        provider("a", "Team seat A", "Team"),
        provider("b", "Team seat B", "Team"),
        provider("c", "Enterprise seat", "Enterprise"),
        provider("d", "Claude Pro", "Pro", "claude"),
      ],
    },
  };
});

const root = createRoot(document.getElementById("fixture")!);
function Fixture() {
  return <PaneQuotaPanel quota={usePaneQuota(true)} share={usePaneShares()} />;
}
localStorage.setItem("island-pane-quota-enabled", "true");
localStorage.setItem("island-pane-quota-source", "local");
await act(async () => {
  root.render(<I18nProvider><Fixture /></I18nProvider>);
  await new Promise((resolve) => setTimeout(resolve, 80));
});
const products = [...document.querySelectorAll<HTMLElement>(".pane-quota__product")];
check(products.length === 3, "同一产品按订阅拆分，不同账号没有被合并成大卡");
check(products[0]?.textContent?.includes("Enterprise") && products[1]?.textContent?.includes("Team"), "Enterprise 与 Team 独立显示");
const team = products.find((product) => product.textContent?.includes("Team"))!;
const select = team.querySelector<HTMLSelectElement>("select");
check(select?.options.length === 2, "同套餐两个账号收进一个紧凑选择器");
await act(async () => {
  select!.value = "b";
  select!.dispatchEvent(new Event("change", { bubbles: true }));
});
check(team.textContent?.includes("Team seat B"), "账号胶囊切换后显示对应账号");
check(document.querySelector(".pane-quota__notice")?.textContent?.includes("最后同步"), "离线快照明确标出最后成功同步时间");
check([...document.querySelectorAll(".pane-quota__resource-meta")].some((node) => node.textContent?.includes("采集")), "采集时间与最后同步时间分开显示");
check([...document.querySelectorAll(".pane-quota__resource-meta")].some((node) => node.textContent?.includes("剩余 300 USD")), "美元额度不被换算成百分比");
check(document.documentElement.scrollWidth <= document.documentElement.clientWidth, "窄窗口无横向溢出");
const source = document.querySelector<HTMLSelectElement>(".pane-quota__filter select")!;
await act(async () => {
  source.value = "shared";
  source.dispatchEvent(new Event("change", { bubbles: true }));
});
check(document.querySelectorAll(".pane-quota__product").length === 2, "共享筛选隐藏本机账号");
check(document.querySelector(".pane-quota__source")?.textContent?.includes("Demo LAN · 离线"), "远端离线仍展示授权快照及来源");
check(document.querySelector(".pane-quota__source")?.textContent?.includes("最后同步"), "共享显示最后同步时间");
check(document.querySelector(".pane-quota__source")?.textContent?.includes("无限制"), "无限制额度使用明确语义，不伪造百分比");
const details = document.querySelector<HTMLDetailsElement>(".pane-quota__share")!;
details.open = true;
check(Boolean(details.querySelector('input[name="fingerprint"]') && details.querySelector('textarea[name="invitation"]')), "共享来源配对表单可操作");
check(localStorage.getItem("island-pane-quota-source") === "shared", "来源筛选持久化");
document.documentElement.dataset.testResult = failed ? "failed" : "passed";
results.textContent += failed ? `SOME FAILED: ${failed}/${checks}\n` : `ALL PASS: ${checks}\n`;
