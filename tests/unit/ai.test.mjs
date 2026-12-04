import test from "node:test";
import assert from "node:assert/strict";
import { loadLlmSettings, normalizeLlmSettings, saveLlmSettings } from "../../src/features/ai/providers.ts";

function withStorage(entries, run) {
  const values = new Map(entries);
  const localStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  };
  const previousWindow = globalThis.window;
  globalThis.window = { localStorage, dispatchEvent: () => {} };
  try {
    return run();
  } finally {
    globalThis.window = previousWindow;
  }
}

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
