import { getLocalDateString } from "../../utils/date.ts";
import type { ScheduledTodo, TodoItem } from "./types";
import { normalizeReminderAt } from "./scheduledReminder.ts";

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Whether `value` is a real calendar day written as YYYY-MM-DD. */
export function isDateString(value: unknown): value is string {
  if (typeof value !== "string" || !DATE_PATTERN.test(value)) return false;
  const date = new Date(`${value}T00:00:00`);
  return !Number.isNaN(date.getTime()) && getLocalDateString(date) === value;
}

/** The local date `days` after `date` (YYYY-MM-DD), across months and DST changes. */
export function addDays(date: string, days: number) {
  const next = new Date(`${date}T00:00:00`);
  next.setDate(next.getDate() + days);
  return getLocalDateString(next);
}

/** Scheduled todos by date, then in the order they were added. */
export function sortScheduledTodos(todos: ScheduledTodo[]) {
  return [...todos].sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt);
}

/** Splits scheduled todos into those due on or before `date` and those still ahead. */
export function splitDueTodos(todos: ScheduledTodo[], date: string) {
  const sorted = sortScheduledTodos(todos);
  return {
    due: sorted.filter((todo) => todo.date <= date),
    later: sorted.filter((todo) => todo.date > date),
  };
}

/** An inclusive end date only when it is a real day on or after `start`. */
export function normalizeEndDate(start: string, end: unknown): string | undefined {
  return isDateString(end) && end >= start ? end : undefined;
}

/** Due scheduled todos as list items, earliest first at the top of the list. */
export function toTodoItems(todos: ScheduledTodo[]): TodoItem[] {
  return todos.map(({ id, title, date, endDate, createdAt, remindAt }) => ({
    id, title, completed: false,
    ...(endDate ? { startDate: date, endDate } : {}),
    createdAt, ...normalizeReminderAt(remindAt),
  }));
}

export function normalizeScheduledTodo(value: Partial<ScheduledTodo>): ScheduledTodo | null {
  const title = typeof value.title === "string" ? value.title.trim() : "";
  if (!title || !isDateString(value.date) || typeof value.id !== "string" || !value.id) return null;
  const endDate = normalizeEndDate(value.date, value.endDate);
  return {
    id: value.id,
    title,
    date: value.date,
    ...(endDate ? { endDate } : {}),
    ...normalizeReminderAt(value.remindAt),
    createdAt: typeof value.createdAt === "number" ? value.createdAt : 0,
  };
}
