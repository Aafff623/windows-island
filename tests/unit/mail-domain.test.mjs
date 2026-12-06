import assert from "node:assert/strict";
import test from "node:test";
import { hasQQMailHelp, isGmailMailbox, mailWebUrl, maskMailbox } from "../../src/features/messages/mail/mailDomain.ts";

test("mailbox display conceals at least one prefix character and preserves the domain", () => {
  assert.equal(maskMailbox("1234567890@qq.com"), "12•••90@qq.com");
  assert.equal(maskMailbox("demo@qq.com"), "d•••@qq.com");
  assert.equal(maskMailbox("ab@example.com"), "•••@example.com");
  assert.equal(maskMailbox("bad input"), "•••");
});

test("the webmail link follows the mailbox domain and falls back to QQ Mail", () => {
  assert.equal(mailWebUrl("x@163.com"), "https://mail.163.com/");
  assert.equal(mailWebUrl(" X@Example.EDU.cn "), "https://mail.example.edu.cn/");
  assert.equal(mailWebUrl("x@qq.com"), "https://mail.qq.com/");
  assert.equal(mailWebUrl("x@foxmail.com"), "https://mail.qq.com/");
  assert.equal(mailWebUrl("x@gmail.com"), "https://mail.google.com/");
  assert.equal(mailWebUrl("x@googlemail.com"), "https://mail.google.com/");
  assert.equal(mailWebUrl(null), "https://mail.qq.com/");
  assert.equal(mailWebUrl("x@evil.com/path"), "https://mail.qq.com/");
  assert.equal(isGmailMailbox("x@gmail.com"), true);
  assert.equal(isGmailMailbox("x@googlemail.com"), true);
  assert.equal(isGmailMailbox("x@example.com"), false);
});

test("the QQ Mail help shows while the address is empty or a QQ address", () => {
  assert.equal(hasQQMailHelp(""), true);
  assert.equal(hasQQMailHelp("x@qq.com"), true);
  assert.equal(hasQQMailHelp("x@foxmail.com"), true);
  assert.equal(hasQQMailHelp("x@163.com"), false);
});
