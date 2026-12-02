import type { ScheduledTodo, TodoItem } from "./types";

export function normalizeReminderAt(value: unknown): { remindAt?: number } {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value <= 8_640_000_000_000_000
    ? { remindAt: value }
    : {};
}

export function reminderAt(date: string, time: string | undefined): number | undefined {
  if (!time || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return undefined;
  return normalizeReminderAt(new Date(`${date}T${time}:00`).getTime()).remindAt;
}

export function pendingReminders(todos: TodoItem[], fired: ReadonlySet<string>) {
  return todos.flatMap((todo) => !todo.completed && todo.remindAt !== undefined && !fired.has(todo.id)
    ? [{ id: todo.id, title: todo.title, at: todo.remindAt }]
    : []);
}

/** The unfinished reminders the native scheduler mirrors; `at` is Unix milliseconds. */
export function reminderMirror(todos: TodoItem[], scheduledTodos: ScheduledTodo[]) {
  const seen = new Set<string>();
  const rows = [...todos, ...scheduledTodos].flatMap((todo) => {
    if ("completed" in todo && todo.completed) return [];
    if (todo.remindAt === undefined || "kind" in todo && todo.kind === "update" || seen.has(todo.id)) return [];
    seen.add(todo.id);
    return [{ id: todo.id, title: todo.title, dueAt: todo.remindAt }];
  });
  return rows.sort((a, b) => a.dueAt - b.dueAt || a.id.localeCompare(b.id));
}
