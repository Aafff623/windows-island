import assert from "node:assert/strict";
import test from "node:test";
import { collectCalendarRange, collectCalendarTodos, dayDots, dayHeading, getMonthGrid, monthOf, rangeTotals, relativeDay, shiftMonth } from "../../src/features/todos/calendar.ts";
import { en, zhCN } from "../../src/i18n/sections/notebook.ts";
import { normalizeTodoClock, rollOverTodos } from "../../src/features/todos/schedule.ts";

const todo = (id, title, completed = false, extra = {}) => ({ id, title, completed, createdAt: 0, ...extra });
const archive = (date, todos) => ({ date, todos, dailyNote: "", savedAt: 0, savedToDisk: false });

test("day headings read today, yesterday, tomorrow or a short date", () => {
  assert.equal(relativeDay("2026-11-01", "2026-11-01"), "today");
  assert.equal(relativeDay("2026-10-31", "2026-11-01"), "yesterday");
  assert.equal(relativeDay("2026-11-02", "2026-11-01"), "tomorrow");
  assert.equal(relativeDay("2026-11-05", "2026-11-01"), null);
  assert.equal(dayHeading("2026-11-10", "2026-11-11", zhCN), "昨天");
  assert.equal(dayHeading("2026-11-09", "2026-11-11", zhCN), "11月9日 周一");
  assert.equal(dayHeading("2026-11-09", "2026-11-11", en), "Mon, Nov 9");
  assert.equal(dayHeading("2026-11-11", "2026-11-11", en), "Today");
  assert.equal(dayHeading("legacy-date", "2026-11-11", en), "legacy-date");
});

test("month helpers cross years", () => {
  assert.equal(monthOf("2026-11-11"), "2026-11");
  assert.equal(shiftMonth("2026-12", 1), "2027-01");
  assert.equal(shiftMonth("2026-01", -1), "2025-12");
});

test("month grid is the whole Monday-first weeks covering the month", () => {
  // 2026-11-01 is a Sunday: six weeks from Oct 26 to Dec 6.
  const november = getMonthGrid("2026-11");
  assert.equal(november.length, 42);
  assert.equal(november[0], "2026-10-26");
  assert.equal(november[6], "2026-11-01");
  assert.equal(november[41], "2026-12-06");
  // February 2027 starts on a Monday and has 28 days: exactly four weeks.
  const february = getMonthGrid("2027-02");
  assert.deepEqual([february.length, february[0], february[27]], [28, "2027-02-01", "2027-02-28"]);
  assert.equal(getMonthGrid("2026-12").length, 35);
});

test("day dots: up to three, open ones first", () => {
  const item = (completed, scheduled = false) => ({ id: "x", title: "x", completed, scheduled });
  assert.deepEqual(dayDots([]), []);
  assert.deepEqual(dayDots([item(true), item(false)]), ["open", "done"]);
  assert.deepEqual(dayDots([item(false, true), item(true), item(true), item(true)]), ["open", "done", "done"]);
});

test("calendar collects archived, current and scheduled todos by day", () => {
  const days = collectCalendarTodos({
    archives: [
      archive("2026-11-10", [todo("a", "A", true)]),
      archive("2026-11-11", [todo("old", "saved today")]),
      archive("2026-11-10", [todo("duplicate", "Older archive")]),
    ],
    todos: [todo("t", "Today"), todo("u", "update", false, { kind: "update" })],
    currentDate: "2026-11-11",
    scheduledTodos: [{ id: "s", title: "Later", date: "2026-11-20", createdAt: 0 }],
  });
  assert.deepEqual(days.get("2026-11-10"), [{ id: "a", title: "A", completed: true, scheduled: false }]);
  assert.deepEqual(days.get("2026-11-11").map((item) => item.id), ["t"]);
  assert.deepEqual(days.get("2026-11-20"), [{ id: "s", title: "Later", completed: false, scheduled: true }]);
  assert.equal(days.has("2026-11-12"), false);
});

test("a todo with a date span appears on every day it covers, without duplicates", () => {
  const days = collectCalendarTodos({
    archives: [],
    todos: [todo("t", "Span", false, { startDate: "2026-11-11", endDate: "2026-11-13" })],
    currentDate: "2026-11-11",
    scheduledTodos: [{ id: "s", title: "Trip", date: "2026-11-20", endDate: "2026-11-22", createdAt: 0 }],
  });
  assert.deepEqual(["11", "12", "13"].map((d) => days.get(`2026-11-${d}`)?.[0]?.id), ["t", "t", "t"]);
  assert.deepEqual(["20", "21", "22"].map((d) => days.get(`2026-11-${d}`)?.[0]?.id), ["s", "s", "s"]);
  assert.equal(days.get("2026-11-12").length, 1);
});

test("a range lists only days with content and counts a multi-day task once", () => {
  const days = collectCalendarTodos({
    archives: [],
    todos: [todo("t", "Span", false, { startDate: "2026-11-11", endDate: "2026-11-13" })],
    currentDate: "2026-11-11",
    scheduledTodos: [],
  });
  const range = collectCalendarRange(days, "2026-11-10", "2026-11-14");
  assert.deepEqual(range.map((day) => day.date), ["2026-11-11", "2026-11-12", "2026-11-13"]);
  assert.deepEqual(rangeTotals(range), { total: 1, done: 0 });
});

test("a current completion supersedes older span snapshots and overdue items stay visible", () => {
  const span = { startDate: "2026-11-10", endDate: "2026-11-11" };
  const days = collectCalendarTodos({
    archives: [archive("2026-11-10", [todo("x", "Span", false, span)])],
    todos: [todo("x", "Span", true, span), todo("y", "Overdue", false, span)],
    currentDate: "2026-11-12",
    scheduledTodos: [],
  });
  assert.equal(days.get("2026-11-11").find((item) => item.id === "x").completed, true);
  assert.deepEqual(days.get("2026-11-12").map((item) => item.id), ["x", "y"]);
  const notes = new Map([["2027-03-01", "Note without a todo"]]);
  const range = collectCalendarRange(days, "2026-11-10", "2027-03-01", notes);
  assert.equal(range.at(-1).date, "2027-03-01");
  assert.deepEqual(rangeTotals(range), { total: 2, done: 1 });
});

test("rollover preserves scheduled spans and running tasks with their original ids", () => {
  const span = todo("span", "Span", false, { startDate: "2026-11-10", endDate: "2026-11-12", startTime: "09:00" });
  const running = todo("running", "Running");
  const carried = rollOverTodos([span, running, todo("done", "Done", true), todo("other", "Other")], "2026-11-11", false, ["running"]);
  assert.deepEqual(carried.map(({ id, delayed }) => [id, delayed]), [["span", false], ["running", true]]);
  assert.equal(carried[0].startTime, "09:00");
  assert.equal(rollOverTodos([span], "2026-11-13", true, [])[0].delayed, true);
  assert.deepEqual(normalizeTodoClock({ startTime: "16:30", endTime: "09:15" }, true), { startTime: "16:30" });
  assert.deepEqual(normalizeTodoClock({ startTime: "16:30", endTime: "09:15" }, false), { startTime: "16:30", endTime: "09:15" });
});
