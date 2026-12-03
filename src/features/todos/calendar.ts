import { addDays, isDateString } from "./schedule.ts";
import { withoutUpdateTodo } from "./updateTodo.ts";
import type { ScheduledTodo, TodoArchive, TodoClock, TodoItem } from "./types";

/** A todo as the calendar shows it on its day. */
export type CalendarTodo = TodoClock & {
  id: string;
  title: string;
  completed: boolean;
  /** Planned for a later day and not yet on a list; it can be removed from there. */
  scheduled: boolean;
  /** Inclusive span for a task carried across several days. */
  startDate?: string;
  endDate?: string;
};

/** The inclusive dates from `start` to `end`; empty when either is invalid or the order is wrong. */
export function datesBetween(start: string, end: string): string[] {
  if (!isDateString(start) || !isDateString(end) || start > end) return [];
  const dates: string[] = [];
  for (let date = start; date <= end; date = addDays(date, 1)) {
    dates.push(date);
    if (date === end) break;
  }
  return dates;
}


/** The month a date falls in, "YYYY-MM". */
export function monthOf(date: string) {
  return date.slice(0, 7);
}

export function relativeDay(date: string, today: string): "today" | "yesterday" | "tomorrow" | null {
  if (date === today) return "today";
  if (date === addDays(today, -1)) return "yesterday";
  if (date === addDays(today, 1)) return "tomorrow";
  return null;
}

type DayHeadingText = { dayToday: string; dayYesterday: string; dayTomorrow: string; formatDay: (date: Date) => string };

export function dayHeading(date: string, today: string, text: DayHeadingText) {
  const relative = relativeDay(date, today);
  if (relative === "today") return text.dayToday;
  if (relative === "yesterday") return text.dayYesterday;
  if (relative === "tomorrow") return text.dayTomorrow;
  const parsed = new Date(`${date}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? date : text.formatDay(parsed);
}

/** The month `delta` months after `month` ("YYYY-MM"). */
export function shiftMonth(month: string, delta: number) {
  const [year, monthIndex] = month.split("-").map(Number);
  const next = new Date(year, monthIndex - 1 + delta, 1);
  return `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}`;
}

/** The whole weeks that cover `month`: four to six rows, Monday first unless specified. */
export function getMonthGrid(month: string, weekStart: 0 | 1 = 1): string[] {
  const first = `${month}-01`;
  const offset = (new Date(`${first}T00:00:00`).getDay() - weekStart + 7) % 7;
  const [year, monthIndex] = month.split("-").map(Number);
  const daysInMonth = new Date(year, monthIndex, 0).getDate();
  const start = addDays(first, -offset);
  return Array.from({ length: Math.ceil((offset + daysInMonth) / 7) * 7 }, (_, index) => addDays(start, index));
}

/** Up to three dots for a day: accent for open or scheduled todos, grey for done ones, open first. */
export function dayDots(items: CalendarTodo[]): ("open" | "done")[] {
  const open = items.filter((item) => !item.completed).length;
  return Array.from({ length: Math.min(items.length, 3) }, (_, index) => (index < open ? "open" : "done"));
}

/**
 * Every known todo by its day: archived lists for past days, the open list for
 * `currentDate`, and scheduled todos on the days they are planned for. A todo with an
 * explicit start/end date appears on every day it spans.
 */
export function collectCalendarTodos({
  archives,
  todos,
  currentDate,
  scheduledTodos,
}: {
  archives: TodoArchive[];
  todos: TodoItem[];
  currentDate: string;
  scheduledTodos: ScheduledTodo[];
}): Map<string, CalendarTodo[]> {
  const days = new Map<string, CalendarTodo[]>();
  const completion = new Map<string, boolean>();
  const add = (date: string, item: CalendarTodo) => {
    const existing = days.get(date);
    if (!existing) { days.set(date, [item]); return; }
    const index = existing.findIndex((other) => other.id === item.id);
    if (index === -1) existing.push(item);
    else existing[index] = item;
  };
  const fromList = (items: TodoItem[]): CalendarTodo[] =>
    withoutUpdateTodo(items).map(({ id, title, completed, startDate, endDate, startTime, endTime }) => ({
      id, title, completed, scheduled: false,
      ...(startDate ? { startDate, ...(endDate ? { endDate } : {}) } : {}),
      ...(startTime ? { startTime } : {}), ...(endTime ? { endTime } : {}),
    }));
  const addSpan = (item: CalendarTodo, fallbackDate: string) => {
    completion.set(item.id, item.completed);
    const start = item.startDate ?? fallbackDate;
    const end = item.endDate && item.endDate >= start ? item.endDate : start;
    for (const date of datesBetween(start, end)) add(date, item);
    if (fallbackDate < start || fallbackDate > end) add(fallbackDate, item);
  };
  const addScheduled = (todo: ScheduledTodo) => {
    const end = todo.endDate && todo.endDate >= todo.date ? todo.endDate : todo.date;
    const item: CalendarTodo = {
      id: todo.id, title: todo.title, completed: false, scheduled: true,
      ...(todo.endDate ? { startDate: todo.date, endDate: todo.endDate } : {}),
      ...(todo.startTime ? { startTime: todo.startTime } : {}), ...(todo.endTime ? { endTime: todo.endTime } : {}),
    };
    for (const date of datesBetween(todo.date, end)) add(date, item);
  };

  for (const todo of scheduledTodos) addScheduled(todo);
  const seenArchiveDates = new Set<string>();
  for (const archive of [...archives].sort((a, b) => a.date.localeCompare(b.date))) {
    if (archive.date === currentDate || seenArchiveDates.has(archive.date)) continue;
    seenArchiveDates.add(archive.date);
    for (const item of fromList(archive.todos)) addSpan(item, archive.date);
  }
  for (const item of fromList(todos)) addSpan(item, currentDate);
  for (const items of days.values()) {
    for (const [index, item] of items.entries()) {
      const completed = completion.get(item.id);
      if (completed !== undefined && completed !== item.completed) items[index] = { ...item, completed };
    }
  }
  return days;
}

export type CalendarRangeDay = { date: string; items: CalendarTodo[] };

/** Days in the selected range that contain a task or a note, in date order. */
export function collectCalendarRange(days: Map<string, CalendarTodo[]>, start: string, end: string, notes?: Map<string, string>): CalendarRangeDay[] {
  const dates = new Set([...days.keys(), ...notes?.keys() ?? []]);
  return [...dates].filter((date) => date >= start && date <= end && (days.get(date)?.length || notes?.get(date)?.trim()))
    .sort().map((date) => ({ date, items: days.get(date) ?? [] }));
}

/** Totals for a range, counting a multi-day task once by id. */
export function rangeTotals(range: CalendarRangeDay[]) {
  const latest = new Map<string, boolean>();
  for (const day of range) {
    for (const item of day.items) {
      latest.set(item.id, item.completed);
    }
  }
  return { total: latest.size, done: [...latest.values()].filter(Boolean).length };
}
