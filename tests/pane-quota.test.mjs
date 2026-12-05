import assert from "node:assert/strict";
import test from "node:test";
import { groupPaneQuota } from "../src/features/agent-status/paneQuotaModel.ts";

const provider = (accountKey, productName, plan) => ({
  providerId: `provider_${accountKey}`,
  providerFamily: "codex",
  accountKey,
  accountLabel: accountKey,
  productName,
  plan,
  cacheState: "live",
  stale: false,
  resources: [],
});

test("Pane accounts group by product and subscription, never by account name", () => {
  const groups = groupPaneQuota([
    provider("a", "ChatGPT", "Team"),
    provider("b", "ChatGPT", "Enterprise"),
    provider("c", "ChatGPT", "Team"),
    provider("d", "Claude", "Pro"),
  ]);
  assert.deepEqual(groups.map(({ product, plan, providers }) => [product, plan, providers.map((item) => item.accountKey)]), [
    ["ChatGPT", "Enterprise", ["b"]],
    ["ChatGPT", "Team", ["a", "c"]],
    ["Claude", "Pro", ["d"]],
  ]);
});
