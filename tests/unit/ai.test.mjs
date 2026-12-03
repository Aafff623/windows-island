import test from "node:test";
import assert from "node:assert/strict";
import { splitTranslation } from "../../src/features/ai/modes.ts";
import { loadLlmSettings, normalizeLlmSettings, saveLlmSettings } from "../../src/features/ai/providers.ts";
import { executeTodoTool } from "../../src/features/todos/assistantTools.ts";
import { TODOS_CHANGED_EVENT } from "../../src/features/todos/storage.ts";

function withStorage(entries, run) {
  const values = new Map(entries);
  const events = [];
  const localStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  };
  const previousWindow = globalThis.window;
  globalThis.window = { localStorage, dispatchEvent: (event) => events.push(event.type) };
  try {
    return run(values, events);
  } finally {
    globalThis.window = previousWindow;
  }
}

test("a translation reply splits into copyable text and analysis", () => {
  assert.deepEqual(splitTranslation("Hello\n---\nA greeting."), { translation: "Hello", analysis: "A greeting." });
  assert.deepEqual(splitTranslation("Hello"), { translation: "Hello", analysis: "" });
  assert.deepEqual(splitTranslation("A\n---\n\nB\n---\nC"), { translation: "A", analysis: "B\n---\nC" });
});

test("provider settings drop invalid rows and keep the default valid", () => {
  const normalized = normalizeLlmSettings({
    providers: [
      { id: "deepseek", name: "DeepSeek", baseUrl: "https://api.deepseek.com", model: "chat" },
      { id: "", name: "bad", baseUrl: "https://x" },
    ],
    defaultProviderId: "missing",
  });
  assert.equal(normalized.providers.length, 1);
  assert.equal(normalized.defaultProviderId, "deepseek");
});

test("deleting the last migrated provider does not restore the legacy config", () => withStorage([
  ["fly-island-translation-settings", JSON.stringify({ provider: "deepseek" })],
], () => {
  assert.equal(loadLlmSettings().providers[0].id, "deepseek");
  saveLlmSettings({ providers: [], defaultProviderId: null });
  assert.deepEqual(loadLlmSettings(), { providers: [], defaultProviderId: null });
}));

test("butler tools create, list and update real todos, and save a note", () => withStorage([
  ["fly-island-current-date", "2026-12-02"],
  ["fly-island-todos", "[]"],
  ["fly-island-scheduled-todos", "[]"],
  ["fly-island-archives", "[]"],
  ["fly-island-daily-note", ""],
], (_values, events) => {
  const created = executeTodoTool("create_todo", JSON.stringify({ title: "Review", date: "2026-12-02" }));
  assert.equal(created.ok, true);
  assert.ok(events.includes(TODOS_CHANGED_EVENT));
  const later = executeTodoTool("create_todo", JSON.stringify({ title: "Trip", date: "2026-12-03", endDate: "2026-12-05" }));
  assert.equal(later.ok, true);
  const listed = executeTodoTool("list_todos", JSON.stringify({ startDate: "2026-12-02", endDate: "2026-12-05" }));
  assert.deepEqual(listed.todos.map((todo) => todo.title), ["Review", "Trip"]);
  const updated = executeTodoTool("update_todo", JSON.stringify({ title: "Review", completed: true, newTitle: "Reviewed" }));
  assert.equal(updated.ok, true);
  const after = executeTodoTool("list_todos", JSON.stringify({ completed: "done" }));
  assert.deepEqual(after.todos.map((todo) => todo.title), ["Reviewed"]);
  const note = executeTodoTool("save_daily_note", JSON.stringify({ date: "2026-12-02", content: "Done today" }));
  assert.equal(note.ok, true);
  const read = executeTodoTool("get_daily_note", JSON.stringify({ date: "2026-12-02" }));
  assert.equal(read.content, "Done today");
}));

test("the butler rejects ambiguous edits, clears one explicit reminder and preserves note formatting", () => withStorage([
  ["fly-island-current-date", "2026-12-02"],
  ["fly-island-todos", "[]"],
  ["fly-island-scheduled-todos", "[]"],
], () => {
  const call = (name, args) => executeTodoTool(name, JSON.stringify(args));
  const first = call("create_todo", { title: "Review", date: "2026-12-02", remindAt: "2026-12-02T11:15" });
  const next = call("create_todo", { title: "Review", date: "2026-12-03" });
  assert.equal(call("update_todo", { title: "Review", completed: true }).ok, false);
  assert.equal(call("update_todo", { id: next.id, completed: true }).ok, false);
  assert.equal(call("update_todo", { id: first.id, remindAt: "" }).ok, true);
  assert.equal(call("list_todos", {}).todos.find((todo) => todo.id === first.id).remindAt, undefined);
  const note = "    code\n\n";
  call("save_daily_note", { date: "2026-12-02", content: note });
  assert.deepEqual(call("list_todos", {}).notes, [{ date: "2026-12-02", content: note }]);
}));
