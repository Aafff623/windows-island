import assert from "node:assert/strict";
import test from "node:test";
import { normalizeWebSearchSettings, searchSources, isOfficialDeepSeek } from "../../src/features/web-search/settings.ts";
import { assistantToolMessage, boundConversation, providerConversation, searchQuery, stoppedAttempt, webResultUrl, withoutLocalToolCalls } from "../../src/features/ai/assistantTurn.ts";
import { normalizeConversations } from "../../src/features/ai/conversationStorage.ts";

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

test("conversation history is bounded, sorted and rejects malformed records", () => {
  const threads = normalizeConversations({ threads: [
    { id: "old", title: "Old", mode: "chat", providerId: "a", messages: [{ role: "user", content: "old" }], updated: 1 },
    { id: "new", title: "New", mode: "butler", providerId: "b", messages: [
      { role: "assistant", content: null, reasoning_content: "why", tool_calls: [{
        id: "search", type: "function", function: { name: "web_search", arguments: "{\"query\":\"new\"}" },
      }] },
      { role: "tool", tool_call_id: "search", content: "evidence" },
      { role: "assistant", content: "answer" }, { role: "user", content: "new" },
    ], updated: 2 },
    { id: "bad", title: "Bad", mode: "chat", messages: [{ role: "system", content: "hidden" }] },
  ] });
  assert.deepEqual(threads.map(({ id }) => id), ["new", "old"]);
  assert.equal(threads[0].messages[0].reasoning_content, "why");
  assert.equal(threads[0].messages[0].tool_calls?.[0].function.name, "web_search");
  assert.equal(threads[0].messages[1].tool_call_id, "search");
});

test("continuing an old Butler conversation retains web evidence and drops local tool payloads", () => {
  const calls = assistantToolMessage([
    { id: "local", name: "get_daily_note", arguments: "{}" },
    { id: "web", name: "web_search", arguments: '{"query":"reference"}' },
  ], "", undefined);
  const messages = withoutLocalToolCalls([
    { role: "user", content: "Question" },
    assistantToolMessage([{ id: "previous", name: "get_daily_note", arguments: "{}" }], "", "A local-only step"),
    { role: "tool", tool_call_id: "previous", content: "An earlier note" },
    calls,
    { role: "tool", tool_call_id: "local", content: "A stored note" },
    { role: "tool", tool_call_id: "web", content: "A public result" },
    { role: "assistant", content: "Answer" },
  ]);
  assert.deepEqual(messages.map(({ content }) => content), ["Question", null, "A public result", "Answer"]);
  assert.deepEqual(messages[1].tool_calls.map(({ id }) => id), ["web"]);
});

test("history truncation drops whole turns and legacy orphans before replay", () => {
  const call = { id: "search", name: "web_search", arguments: "{}" };
  const batch = assistantToolMessage([call], "", undefined);
  const result = { role: "tool", tool_call_id: call.id, content: "evidence" };
  const reply = { role: "assistant", content: "reply" };
  const next = { role: "user", content: "next" };
  const old = { role: "user", content: "old" };
  assert.deepEqual(boundConversation([old, batch, result, reply, next, reply], 4), [next, reply]);
  assert.deepEqual(boundConversation([old, batch, result, reply], 3), [old, reply]);
  assert.deepEqual(providerConversation([result, old, batch, reply]), [old, reply]);
  assert.deepEqual(providerConversation([old, batch, result, result, reply]), [old, reply]);
  assert.deepEqual(providerConversation([old, batch, result, reply]), [old, batch, result, reply]);
});

test("stopped responses retain retry context and keep UI state out of the model protocol", () => {
  const user = { role: "user", content: "question" };
  const call = assistantToolMessage([{ id: "search", name: "web_search", arguments: "{}" }], "", undefined);
  const result = { role: "tool", tool_call_id: "search", content: '{"error":"Cancelled"}' };
  const partial = { role: "assistant", content: "partial response" };
  const messages = [user, call, { ...result, toolStatus: "cancelled" }, { ...partial, stopped: true }];
  const [thread] = normalizeConversations([{ id: "stopped", mode: "chat", title: "question", messages }]);
  assert.deepEqual(thread.messages, messages);
  assert.deepEqual(stoppedAttempt(thread.messages), { content: user.content, history: [user] });
  assert.deepEqual(providerConversation(thread.messages), [user, call, result, partial]);
  assert.deepEqual(providerConversation([user, { role: "assistant", content: "", stopped: true }]), [user]);
});
