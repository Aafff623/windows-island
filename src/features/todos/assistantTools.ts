import { getLocalDateString } from "../../utils/date.ts";
import { createTodoId, loadCurrentTodoDate, loadDailyNote, loadScheduledTodos, loadTodoArchives, loadTodos, saveDailyNote, saveScheduledTodos, saveTodoArchives, saveTodos } from "./storage.ts";
import { normalizeEndDate, sortScheduledTodos } from "./schedule.ts";
import { normalizeReminderAt } from "./scheduledReminder.ts";
import type { ScheduledTodo, TodoArchive, TodoItem } from "./types.ts";
import { isDateString } from "./schedule.ts";

export const TODOS_CHANGED_EVENT = "fly-island-todos-changed";

export function notifyTodosChanged() {
  window.dispatchEvent(new Event(TODOS_CHANGED_EVENT));
}

/** The tools the butler may call; anything else is refused before touching storage. */
export const TODO_TOOLS = [
  {
    type: "function",
    function: {
      name: "list_todos",
      description: "List todos and daily notes in a date range. Use the current local date when the user says today/this week.",
      parameters: {
        type: "object",
        properties: {
          startDate: { type: "string", description: "YYYY-MM-DD, inclusive" },
          endDate: { type: "string", description: "YYYY-MM-DD, inclusive" },
          completed: { type: "string", enum: ["any", "done", "open"] },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "create_todo",
      description: "Create a real todo. date defaults to today; endDate makes a multi-day task.",
      parameters: {
        type: "object",
        required: ["title"],
        properties: {
          title: { type: "string" },
          date: { type: "string", description: "YYYY-MM-DD" },
          endDate: { type: "string", description: "YYYY-MM-DD, optional" },
          remindAt: { type: "string", description: "Local date and time, e.g. 2026-12-03T15:00" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "update_todo",
      description: "Update a todo by id or exact title: mark it done, rename it, or change its reminder.",
      parameters: {
        type: "object",
        properties: {
          id: { type: "string" },
          title: { type: "string", description: "Current title when id is unknown" },
          newTitle: { type: "string" },
          completed: { type: "boolean" },
          remindAt: { type: "string", description: "Local date and time, or empty to clear" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_daily_note",
      description: "Read the daily note for a date; today by default.",
      parameters: { type: "object", properties: { date: { type: "string" } } },
    },
  },
  {
    type: "function",
    function: {
      name: "save_daily_note",
      description: "Replace the daily note for a date; today by default.",
      parameters: {
        type: "object",
        required: ["content"],
        properties: { date: { type: "string" }, content: { type: "string" } },
      },
    },
  },
] as const;

type Args = Record<string, unknown>;

function argString(args: Args, key: string) {
  const value = args[key];
  return typeof value === "string" ? value.trim() : "";
}

function localDate(value: string) {
  return isDateString(value) ? value : getLocalDateString();
}

function reminderTime(value: string): number | undefined {
  if (!value) return undefined;
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) {
    const timestamp = new Date(value).getTime();
    return Number.isSafeInteger(timestamp) ? timestamp : undefined;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const timestamp = new Date(`${value}T09:00:00`).getTime();
    return Number.isSafeInteger(timestamp) ? timestamp : undefined;
  }
  return undefined;
}

function inRange(date: string, endDate: string | undefined, start?: string, end?: string) {
  const last = endDate ?? date;
  return (!start || last >= start) && (!end || date <= end);
}

function listRange(args: Args) {
  const today = loadCurrentTodoDate() || getLocalDateString();
  const start = argString(args, "startDate") || undefined;
  const end = argString(args, "endDate") || undefined;
  const filter = argString(args, "completed");
  const rows: { id: string; title: string; date: string; endDate?: string; completed: boolean; remindAt?: number; scheduled: boolean }[] = [];
  for (const todo of loadTodos()) {
    if (!inRange(today, todo.endDate, start, end)) continue;
    if (filter === "done" && !todo.completed || filter === "open" && todo.completed) continue;
    rows.push({ id: todo.id, title: todo.title, date: todo.startDate ?? today, ...(todo.endDate ? { endDate: todo.endDate } : {}), completed: todo.completed, ...(todo.remindAt ? { remindAt: todo.remindAt } : {}), scheduled: false });
  }
  for (const todo of loadScheduledTodos()) {
    if (!inRange(todo.date, todo.endDate, start, end)) continue;
    if (filter === "done") continue;
    rows.push({ id: todo.id, title: todo.title, date: todo.date, ...(todo.endDate ? { endDate: todo.endDate } : {}), completed: false, ...(todo.remindAt ? { remindAt: todo.remindAt } : {}), scheduled: true });
  }
  for (const archive of loadTodoArchives()) {
    for (const todo of archive.todos) {
      if (!inRange(archive.date, todo.endDate, start, end)) continue;
      if (filter === "done" && !todo.completed || filter === "open" && todo.completed) continue;
      rows.push({ id: todo.id, title: todo.title, date: archive.date, ...(todo.endDate ? { endDate: todo.endDate } : {}), completed: todo.completed, ...(todo.remindAt ? { remindAt: todo.remindAt } : {}), scheduled: false });
    }
  }
  return rows.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
}

function createTodo(args: Args) {
  const title = argString(args, "title");
  if (!title) return { ok: false, error: "title is required" };
  const today = loadCurrentTodoDate() || getLocalDateString();
  const date = localDate(argString(args, "date"));
  const endDate = normalizeEndDate(date, argString(args, "endDate"));
  const remindAt = reminderTime(argString(args, "remindAt"));
  const id = createTodoId();
  if (date > today) {
    const todo: ScheduledTodo = { id, title, date, createdAt: Date.now(), ...(endDate ? { endDate } : {}), ...normalizeReminderAt(remindAt) };
    saveScheduledTodos(sortScheduledTodos([...loadScheduledTodos(), todo]));
  } else {
    const todo: TodoItem = {
      id, title, completed: false, createdAt: Date.now(),
      ...(endDate ? { startDate: date, endDate } : {}),
      ...normalizeReminderAt(remindAt),
    };
    saveTodos([todo, ...loadTodos()]);
  }
  notifyTodosChanged();
  return { ok: true, id, title, date, endDate: endDate ?? null, remindAt: remindAt ?? null };
}

function updateTodo(args: Args) {
  const id = argString(args, "id");
  const title = argString(args, "title");
  const completed = typeof args.completed === "boolean" ? args.completed : undefined;
  const newTitle = argString(args, "newTitle");
  const reminderRaw = argString(args, "remindAt");
  const reminder = reminderRaw ? reminderTime(reminderRaw) : null;
  let found = false;
  const apply = <T extends TodoItem | ScheduledTodo>(todo: T): T => {
    if ((id && todo.id !== id) || (!id && todo.title !== title)) return todo;
    found = true;
    return {
      ...todo,
      ...(newTitle ? { title: newTitle } : {}),
      ...(completed !== undefined && "completed" in todo ? { completed } : {}),
      ...(reminder === null ? {} : reminder ? { remindAt: reminder } : { remindAt: undefined }),
    } as T;
  };
  const todos = loadTodos().map(apply);
  const scheduled = loadScheduledTodos().map(apply);
  if (found) {
    saveTodos(todos);
    saveScheduledTodos(sortScheduledTodos(scheduled));
    notifyTodosChanged();
  }
  return found ? { ok: true, id: id || title } : { ok: false, error: "todo not found" };
}

function noteFor(date: string) {
  if (date === (loadCurrentTodoDate() || getLocalDateString())) return loadDailyNote();
  return loadTodoArchives().find((archive) => archive.date === date)?.dailyNote ?? "";
}

function saveNote(args: Args) {
  const date = localDate(argString(args, "date"));
  const content = argString(args, "content");
  if (date === (loadCurrentTodoDate() || getLocalDateString())) {
    saveDailyNote(content);
  } else {
    const archives = loadTodoArchives();
    const existing = archives.find((archive) => archive.date === date);
    const next: TodoArchive = existing
      ? { ...existing, dailyNote: content, savedAt: Date.now() }
      : { date, todos: [], dailyNote: content, savedAt: Date.now(), savedToDisk: false };
    saveTodoArchives([next, ...archives.filter((archive) => archive.date !== date)].sort((a, b) => b.date.localeCompare(a.date)));
  }
  notifyTodosChanged();
  return { ok: true, date, content };
}

/** Runs one allow-listed tool; the model only ever sees this JSON result. */
export function executeTodoTool(name: string, rawArguments: string) {
  let args: Args = {};
  try {
    const parsed = JSON.parse(rawArguments || "{}");
    if (parsed && typeof parsed === "object") args = parsed as Args;
  } catch {
    return { ok: false, error: "arguments are not valid JSON" };
  }
  try {
    switch (name) {
      case "list_todos": return { ok: true, todos: listRange(args) };
      case "create_todo": return createTodo(args);
      case "update_todo": return updateTodo(args);
      case "get_daily_note": {
        const date = localDate(argString(args, "date"));
        return { ok: true, date, content: noteFor(date) };
      }
      case "save_daily_note": return saveNote(args);
      default: return { ok: false, error: `tool not allowed: ${name}` };
    }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}
