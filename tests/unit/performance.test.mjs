import assert from "node:assert/strict";
import test from "node:test";
import { appendSample, selectedDevice, trendPath, memoryPercent } from "../../src/features/performance/model.ts";
import { normalizeSettings } from "../../src/features/appearance/settings.ts";

const point = (timestamp, cpu) => ({ timestamp, cpu, intervalMs: 1_000 });

test("history stays within one minute and never joins across a pause or counter reset", () => {
  let history = [];
  for (let step = 0; step < 90; step++) history = appendSample(history, point(step * 1_000, 0));
  assert.equal(history.length, 60);
  assert.equal(history[0].timestamp, 30_000);
  const withGap = [point(20_000, 3), point(21_000, 5), point(22_000, null), point(50_000, 30)];
  assert.equal(trendPath(withGap, 50_000, 100, sample => sample.cpu).match(/M/g).length, 2);
  assert.deepEqual(appendSample(history, point(1, 0)), [point(1, 0)]);
});

test("device selection uses identity rather than label and falls back to a connected device", () => {
  const devices = [{ id: "first", label: "same", connected: false }, { id: "second", label: "same", connected: true }];
  assert.equal(selectedDevice(devices, "missing").id, "second");
  assert.equal(selectedDevice(devices, "first").id, "first");
  assert.equal(memoryPercent({ memoryUsed: 0, memoryTotal: 64 }), 0);
  assert.equal(memoryPercent({ memoryUsed: null, memoryTotal: 64 }), null);
});

test("legacy settings enable navigation without starting collapsed sampling", () => {
  const settings = normalizeSettings({ pageOrder: ["shelf", "todo"], performanceIntervalMs: -42 });
  assert.equal(settings.performanceEnabled, true);
  assert.equal(settings.performanceCompact, false);
  assert.equal(settings.performanceIntervalMs, 1_000);
  assert.deepEqual(settings.pageOrder.slice(0, 2), ["shelf", "todo"]);
  assert.equal(settings.pageOrder.at(-1), "performance");
});
