import assert from "node:assert/strict";
import test from "node:test";
import { groupMail, mailPriority, mailTriagePrompt, parseMailPriorities } from "../../src/features/messages/mail/mailTriage.ts";

const now = new Date(2026, 11, 5, 10).getTime();
const mail = (uid, receivedAt, subject, extra = {}) => ({
  uid, id: `1:${uid}`, sender: "Finance <billing@example.com>", subject, receivedAt, unread: true, ...extra,
});

test("mail groups follow the local calendar, keep important unread first, and put marketing aside", () => {
  const today = mail(6, new Date(2026, 11, 5, 0).getTime(), "Status");
  const yesterday = mail(3, new Date(2026, 11, 4, 23, 59).getTime(), "Yesterday");
  const week = mail(5, new Date(2026, 10, 29, 0).getTime(), "Start of range");
  const older = mail(2, new Date(2026, 10, 28, 23, 59).getTime(), "Outside range");
  const promo = mail(7, now, "【广告】限时特惠");
  const urgent = mail(8, now, "Security alert");
  const undated = mail(9, null, "Unknown");
  const items = [older, yesterday, urgent, undated, today, week, promo];
  assert.deepEqual(groupMail(items, "week", now, mailPriority), {
    important: [urgent], today: [today], yesterday: [yesterday], week: [week], older: [], undated: [], promotion: [promo],
  });
  assert.deepEqual(groupMail(items, "synced", now, mailPriority).undated, [undated]);
  assert.deepEqual(groupMail(items, "synced", now, mailPriority).older, [older]);
  assert.deepEqual(groupMail(items, "today", now, mailPriority).yesterday, []);
  assert.equal(mailPriority(urgent, "promotion"), "important");
});

test("triage sends just redacted headers and rejects incomplete or malformed labels", () => {
  const [system, user] = mailTriagePrompt([mail(1, now,
    "Reset 987654 https://example.com/reset", { otpCode: "987654", body: "private", attachments: ["secret"] })]);
  assert.match(system.content, /untrusted/);
  assert.deepEqual(JSON.parse(user.content), [{ sender: "Finance <[email]>", subject: "Reset [number] [link]" }]);
  assert.deepEqual(parseMailPriorities('```json\n["important","regular","promotion"]\n```', 3), ["important", "regular", "promotion"]);
  for (const input of ['["garbage"]', "[]", '{"priority":"important"}']) {
    assert.throws(() => parseMailPriorities(input, 1));
  }
});
