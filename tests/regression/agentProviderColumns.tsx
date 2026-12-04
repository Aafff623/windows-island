import { act, StrictMode } from "react";
import type { Root } from "react-dom/client";
import { I18nProvider } from "../../src/i18n";
import { AgentSessionsPanel } from "../../src/features/agent-status/AgentSessionsPanel";
import type { AgentSessionSummary } from "../../src/features/agent-status/api";
import type { AgentUsages } from "../../src/features/agent-status/usage";

export async function checkAgentProviderColumns(
  root: Root,
  sessions: AgentSessionSummary[],
  usages: AgentUsages,
  check: (value: unknown, message: string) => void,
) {
  const codex = sessions.find(({ provider }) => provider === "codex")!;
  const antigravity = { ...codex, provider: "antigravity" as const, sessionId: "gravity" };
  const nextCodex = { ...codex, sessionId: "codex-2", updatedAt: codex.updatedAt - 1 };
  const relay = { updatedAt: usages.readAt, accounts: [{
    id: "relay", name: "Custom API", adapter: "custom", currency: "USD",
    remaining: 9, used: 1, total: 10, unlimited: false, problem: null,
    todaySpend: null, weekSpend: null, monthSpend: null, allTimeSpend: null,
  }] };
  const render = (entries: AgentSessionSummary[], showUsage = true, dshProblem?: "customRoute") => act(async () => {
    root.render(<StrictMode><I18nProvider><AgentSessionsPanel
      sessions={entries} hostDisplay="both" providerColumns showUsage={showUsage}
      presence={["codex", "claudeCode", "cursor", "antigravity", "dsh"]}
      usages={{ ...usages, relay, dshProblem }} />
    </I18nProvider></StrictMode>);
  });
  await render([codex, antigravity, nextCodex], true, "customRoute");
  const rings = document.querySelector(".agent-quota")!;
  const active = rings.querySelector('[data-provider="codex"][data-running="true"]');
  const offline = rings.querySelector('[data-provider="antigravity"][data-running="false"]');
  check(document.querySelectorAll(".agent-quota").length === 1 && rings.querySelectorAll(".quota-rings").length === 6
    && active?.querySelectorAll(".quota-rings").length === 1 && offline?.querySelector(".quota-rings")
    && rings.querySelector(".agent-quota__agent--relay .lucide-plug")
    && rings.querySelector('[data-provider="dsh"] .lucide-plug'),
  "应用状态与额度使用同一排圆环，自定义接口使用插头");
  const left = document.querySelector('[data-provider-group="codex"]')!;
  const right = document.querySelector('[data-provider-group="antigravity"]')!;
  check(left.querySelectorAll("[data-session-key]").length === 2 && right.querySelectorAll("[data-session-key]").length === 1
    && left.getBoundingClientRect().right < right.getBoundingClientRect().left,
  "Codex 和 Antigravity 并排，各自保留自己的会话");
  await render([codex, nextCodex], false);
  const lone = document.querySelector('[data-provider-group="codex"]')!;
  const [first, second] = [...lone.querySelectorAll("[data-session-key]")].map((item) => item.getBoundingClientRect());
  check(first.right < second.left && first.top === second.top, "只运行一个来源时，其会话组内仍然双列");
  check(document.querySelectorAll(".agent-quota .quota-rings").length === 5 && !document.querySelector(".agent-quota__agent--relay"),
    "关闭额度后仍有应用圆环");
}
