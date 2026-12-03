import { getLocalDateString } from "../../utils/date.ts";
import type { ScheduledTodo, TodoClock, TodoItem } from "./types";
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

export function normalizeTodoClock(clock: TodoClock | undefined, sameDay: boolean): TodoClock {
  const pattern = /^([01]\d|2[0-3]):[0-5]\d$/;
  const startTime = typeof clock?.startTime === "string" && pattern.test(clock.startTime) ? clock.startTime : undefined;
  const endTime = typeof clock?.endTime === "string" && pattern.test(clock.endTime) &&
    (!sameDay || !startTime || clock.endTime >= startTime) ? clock.endTime : undefined;
  return { ...(startTime ? { startTime } : {}), ...(endTime ? { endTime } : {}) };
}

export function todoClockLabel({ startTime, endTime }: TodoClock) {
  if (startTime && endTime) return startTime === endTime ? startTime : `${startTime} – ${endTime}`;
  return startTime ?? endTime ?? "";
}

export function todoScheduleLabel(
  todo: TodoItem,
  dates: Intl.DateTimeFormat,
  range: (start: string, end: string) => string,
  showStartDate = false,
) {
  const clock = todoClockLabel(todo);
  if (!todo.startDate) return clock;
  const day = (value: string) => dates.format(new Date(`${value}T00:00:00`));
  if (!todo.endDate || todo.startDate === todo.endDate) {
    return showStartDate ? [day(todo.startDate), clock].filter(Boolean).join(" · ") : clock;
  }
  const start = [day(todo.startDate), todo.startTime].filter(Boolean).join(" ");
  const end = [day(todo.endDate), todo.endTime].filter(Boolean).join(" ");
  return range(start, end);
}

/** Keep the same task and timer across day boundaries. Only overdue work is delayed. */
export function rollOverTodos(todos: TodoItem[], nextDate: string, carry: boolean, activeIds: readonly string[]): TodoItem[] {
  return todos.flatMap((todo) => {
    if (todo.completed || todo.kind === "update") return [];
    const inRange = todo.endDate !== undefined && todo.endDate >= nextDate;
    if (!inRange && !carry && !activeIds.includes(todo.id)) return [];
    const delayed = !inRange;
    return [todo.delayed === delayed ? todo : { ...todo, delayed }];
  });
}

/** Due scheduled todos as list items, earliest first at the top of the list. */
export function toTodoItems(todos: ScheduledTodo[], today?: string): TodoItem[] {
  return todos.map(({ id, title, date, endDate, createdAt, remindAt, startTime, endTime }) => ({
    id, title, completed: false,
    startDate: date, ...(endDate ? { endDate } : {}),
    ...normalizeTodoClock({ startTime, endTime }, !endDate || endDate === date),
    ...(today && (endDate ?? date) < today ? { delayed: true } : {}),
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
    ...normalizeTodoClock(value, !endDate || endDate === value.date),
    ...normalizeReminderAt(value.remindAt),
    createdAt: typeof value.createdAt === "number" ? value.createdAt : 0,
  };
}
