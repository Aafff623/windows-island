import assert from "node:assert/strict";
import test from "node:test";
import { RECOMMENDED_APPEARANCE, snapshotAppearance } from "../../src/features/onboarding/recommendedPreset.ts";
import { COLLAPSED_CORNER_RADIUS, COLLAPSED_HEIGHT, COLLAPSED_PADDING, COLLAPSED_WIDTH, ISLAND_CORNER_RADIUS } from "../../src/features/appearance/settingsLimits.ts";

test("recommended appearance stays inside the controls' accepted ranges", () => {
  for (const key of ["islandCornerRadius", "collapsedCornerRadius", "collapsedHeight", "collapsedWidth", "collapsedPadding"]) {
    assert.equal(typeof RECOMMENDED_APPEARANCE[key], "number", key);
  }
  assert.ok(RECOMMENDED_APPEARANCE.islandCornerRadius >= ISLAND_CORNER_RADIUS.min && RECOMMENDED_APPEARANCE.islandCornerRadius <= ISLAND_CORNER_RADIUS.max);
  assert.ok(RECOMMENDED_APPEARANCE.collapsedCornerRadius >= COLLAPSED_CORNER_RADIUS.min && RECOMMENDED_APPEARANCE.collapsedCornerRadius <= COLLAPSED_CORNER_RADIUS.max);
  assert.ok(RECOMMENDED_APPEARANCE.collapsedHeight >= COLLAPSED_HEIGHT.min && RECOMMENDED_APPEARANCE.collapsedHeight <= COLLAPSED_HEIGHT.max);
  assert.ok(RECOMMENDED_APPEARANCE.collapsedWidth >= COLLAPSED_WIDTH.min && RECOMMENDED_APPEARANCE.collapsedWidth <= COLLAPSED_WIDTH.max);
  assert.ok(RECOMMENDED_APPEARANCE.collapsedPadding >= COLLAPSED_PADDING.min && RECOMMENDED_APPEARANCE.collapsedPadding <= COLLAPSED_PADDING.max);
});

test("restoring snapshots only the fields the recommendation changes", () => {
  const current = { ...RECOMMENDED_APPEARANCE, islandCornerRadius: 24, localFontFamily: "Private Font", positionLocked: false };
  const previous = snapshotAppearance(current);
  assert.equal(previous.islandCornerRadius, 24);
  assert.equal(previous.positionLocked, false);
  assert.ok(!("localFontFamily" in previous));
});
