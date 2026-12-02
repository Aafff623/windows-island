import test from "node:test";
import assert from "node:assert/strict";
import { queueMessageSources, sourcePriority } from "../../src/features/messages/sourceQueue.ts";

const BASE = ["wechat", "qq", "qqMail", "telegram", "dingtalk", "feishu", "wecom", "plugin"];
const on = (pending = false) => ({ running: true, pending });
const off = () => ({ running: false, pending: false });

test("priority puts running-with-reminder first, running second and offline last", () => {
  assert.equal(sourcePriority(on(true)), 0);
  assert.equal(sourcePriority(on(false)), 1);
  assert.equal(sourcePriority(off()), 2);
});

test("the queue keeps every live source and drops the retired plugin placeholder", () => {
  const queue = queueMessageSources(BASE, {});
  assert.deepEqual(queue.map((entry) => entry.source), BASE.slice(0, 7));
  assert.ok(queue.every((entry) => entry.priority === 2));
});

test("within a tier the user's base order is stable", () => {
  const queue = queueMessageSources(BASE, {
    wechat: on(false),
    qq: off(),
    qqMail: off(),
    telegram: on(true),
    dingtalk: off(),
    feishu: off(),
    wecom: on(false),
  });
  assert.deepEqual(queue.map((entry) => entry.source), [
    "telegram", "wechat", "wecom", "qq", "qqMail", "dingtalk", "feishu",
  ]);
});

test("the saved order is not rewritten by a tier change", () => {
  const activity = { wechat: on(true), qq: off(), qqMail: off(), telegram: on(true), dingtalk: off(), feishu: off(), wecom: off() };
  const first = queueMessageSources(BASE, activity);
  const second = queueMessageSources(first.map((entry) => entry.source), activity);
  assert.deepEqual(second.map((entry) => entry.source), first.map((entry) => entry.source));
});
