import assert from "node:assert/strict";
import test from "node:test";
import { normalizeWebSearchSettings, searchSources, isOfficialDeepSeek } from "../../src/features/web-search/settings.ts";
import { assistantToolMessage, searchQuery, webResultUrl } from "../../src/features/ai/assistantTurn.ts";

const official = {
  id: "official", name: "Official DeepSeek", baseUrl: "https://api.deepseek.com/v1",
  model: "test", presetId: "deepseek", requiresKey: true,
};
const relay = { ...official, id: "relay", baseUrl: "https://api.deepseek.com.example.org/v1" };
const llm = { providers: [relay, official], defaultProviderId: "relay" };

test("search is off by default and normalized order does not duplicate or accept unknown sources", () => {
  assert.deepEqual(searchSources(normalizeWebSearchSettings(null), llm), []);
  const settings = normalizeWebSearchSettings({
    enabled: true, order: ["brave", "deepseek", "brave", "unknown"], enabledSources: ["deepseek", "brave"],
  });
  assert.deepEqual(searchSources(settings, llm), [
    { provider: "brave" },
    { provider: "deepseek", deepseekProviderId: "official", deepseekBaseUrl: official.baseUrl, deepseekFallback: true },
  ]);
});

test("DeepSeek reuse is limited to official HTTPS credentials", () => {
  for (const baseUrl of [relay.baseUrl, "http://api.deepseek.com", "https://api.deepseek.com:444/v1", "https://api.deepseek.com/v1?q=1"]) {
    assert.equal(isOfficialDeepSeek({ ...official, baseUrl }), false);
  }
  const enabled = normalizeWebSearchSettings({ enabled: true });
  assert.deepEqual(searchSources({ ...enabled, deepseekProviderId: "relay" }, llm), [
    { provider: "deepseek", deepseekProviderId: "relay" },
  ]);
  assert.deepEqual(searchSources({ ...enabled, deepseekProviderId: "standalone" }, llm), [{ provider: "deepseek" }]);
});

test("tool arguments reject empty, private-looking and oversized queries", () => {
  assert.equal(searchQuery('{"query":"  object   storage  "}'), "object storage");
  for (const query of ["", "a".repeat(129), "me@example.com", "sk-AbCdEfGhIjKlMnOp"]) {
    assert.equal(searchQuery(JSON.stringify({ query })), null);
  }
  for (const url of ["javascript:alert(1)", "file:///C:/","https://user@example.com"]) assert.equal(webResultUrl(url), null);
  const call = { id: "call1", name: "web_search", arguments: '{"query":"test"}' };
  assert.equal(assistantToolMessage([call], "", "").reasoning_content, "");
  assert.equal(assistantToolMessage([call], "", undefined).reasoning_content, undefined);
});
