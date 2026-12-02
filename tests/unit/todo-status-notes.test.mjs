import test from "node:test";
import assert from "node:assert/strict";
import { normalizeTodo } from "../../src/features/todos/normalize.ts";
import { BUILTIN_TEMPLATES, loadCustomTemplates, NOTE_TEMPLATES_KEY, renderTemplate, saveCustomTemplates } from "../../src/features/todos/noteTemplates.ts";

function withStorage(entries) {
  const values = new Map(entries);
  const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { localStorage: { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)) }, crypto: globalThis.crypto },
  });
  return { values, restore: () => previous ? Object.defineProperty(globalThis, "window", previous) : delete globalThis.window };
}

test("a todo keeps its date span and delayed mark through normalization", () => {
  const todo = normalizeTodo({ id: "a", title: "Span", startDate: "2026-12-02", endDate: "2026-12-04", delayed: true, createdAt: 1 });
  assert.equal(todo.startDate, "2026-12-02");
  assert.equal(todo.endDate, "2026-12-04");
  assert.equal(todo.delayed, true);
  const invalid = normalizeTodo({ id: "b", title: "Bad", startDate: "2026-12-04", endDate: "2026-12-02", createdAt: 1 });
  assert.equal(invalid.endDate, undefined);
});

test("templates render the local date and custom templates persist", () => {
  const storage = withStorage([]);
  try {
    const daily = BUILTIN_TEMPLATES.find((template) => template.id === "daily");
    assert.match(renderTemplate(daily, "2026-12-02"), /2026-12-02/);
    saveCustomTemplates([{ id: "mine", name: "Mine", content: "date {{date}}" }]);
    assert.deepEqual(loadCustomTemplates().map((template) => template.name), ["Mine"]);
    assert.ok(storage.values.get(NOTE_TEMPLATES_KEY));
  } finally {
    storage.restore();
  }
});
