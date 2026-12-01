import test from "node:test";
import assert from "node:assert/strict";
import { PLUGINS_ENABLED, MAIL_OTP_ENABLED } from "../../src/features/releaseFlags.ts";
import { SETTINGS_CATEGORIES, SETTINGS_GROUPS, settingsCategoryFor } from "../../src/windows/settings/categories.ts";
import { isPageEnabled, resolveMessageSource } from "../../src/windows/island/features.ts";
import { normalizeSettings } from "../../src/features/appearance/settings.ts";

test("the slim product has no plugin market and keeps the core settings pages", () => {
  assert.equal(MAIL_OTP_ENABLED, false);
  assert.equal(PLUGINS_ENABLED, false);
  assert.equal(SETTINGS_CATEGORIES.includes("plugins"), false);
  assert.equal(SETTINGS_GROUPS.some((group) => group.categories.includes("plugins")), false);
  assert.equal(settingsCategoryFor("plugins"), "general");
  const features = { todo: false, shelf: false, agents: false, translation: false, qq: false, wechat: false, qqMail: false, plugin: false };
  assert.equal(isPageEnabled("qq", features), false);
  assert.equal(resolveMessageSource("plugin", { ...features, wechat: true }), "wechat");
  assert.equal(isPageEnabled("qq", { ...features, plugin: true }), false);
  assert.equal(resolveMessageSource("plugin", { ...features, plugin: true }), "qqMail");
  for (const autoCopyOtp of [true, false]) {
    assert.equal(normalizeSettings({ autoCopyOtp }).autoCopyOtp, autoCopyOtp);
  }
});
