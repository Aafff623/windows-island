import assert from "node:assert/strict";
import test from "node:test";
import { compileSearchIntent, makeEverythingQuery } from "../../src/features/file-search/query.ts";

test("local queries keep literal text inside Everything's exact-phrase group", () => {
  assert.equal(makeEverythingQuery("a file", "pdf"), "<a file> ext:pdf");
  assert.equal(makeEverythingQuery("", ".PDF"), "ext:PDF");
  assert.throws(() => makeEverythingQuery("x", 'pdf" ext:exe'));
});

test("AI conversion accepts only supported fields and values", () => {
  assert.equal(
    compileSearchIntent('```json\n{"terms":["项目 plan","2026"],"extensions":["pdf","docx"],"modified":"yesterday","minSize":"2mb","maxSize":"1gb"}\n```'),
    '"项目 plan" "2026" ext:pdf;docx dm:yesterday size:>=2mb size:<=1gb',
  );
  assert.equal(compileSearchIntent('{"terms":["report"]}'), '"report"');
});

test("AI conversion rejects commands, unknown fields and oversized values", () => {
  for (const payload of [
    '{"command":"del C:\\\\*"}',
    '{"terms":["x"],"sort":"name"}',
    '{"extensions":["pdf ext:exe"]}',
    '{"modified":"tomorrow"}',
    '{"minSize":"-2kb"}',
    '["C:\\\\"]',
    '{}',
  ]) assert.throws(() => compileSearchIntent(payload), /invalidIntent/);
});
