import { getLocalDateString } from "../../utils/date.ts";
import { createTodoId, loadCurrentTodoDate, loadDailyNote, loadScheduledTodos, loadTodoArchives, loadTodos, saveDailyNote, saveScheduledTodos, saveTodoArchives, saveTodos, TODOS_CHANGED_EVENT } from "./storage.ts";
import { isDateString, normalizeEndDate, normalizeTodoClock, sortScheduledTodos } from "./schedule.ts";
import { normalizeReminderAt } from "./scheduledReminder.ts";
import type { ScheduledTodo, TodoArchive, TodoItem } from "./types.ts";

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
          startTime: { type: "string", description: "Local start time, HH:mm, optional" },
          endTime: { type: "string", description: "Local due time, HH:mm, optional" },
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
  if (!value) return getLocalDateString();
  if (!isDateString(value)) throw new Error("date must be a valid YYYY-MM-DD");
  return value;
}

function reminderTime(value: string): number | undefined {
  if (!value) return undefined;
  if (!isDateString(value.slice(0, 10))) return undefined;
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
  if (start && !isDateString(start) || end && !isDateString(end) || start && end && start > end) {
    return { ok: false, error: "invalid date range" };
  }
  const rows = new Map<string, { id: string; title: string; date: string; endDate?: string; completed: boolean; remindAt?: number; scheduled: boolean }>();
  const archives = loadTodoArchives();
  for (const todo of loadScheduledTodos()) {
    if (!inRange(todo.date, todo.endDate, start, end)) continue;
    rows.set(todo.id, { ...todo, completed: false, scheduled: true });
  }
  const add = (todos: TodoItem[], day: string) => {
    for (const todo of todos) {
      if (todo.kind === "update") continue;
      const date = todo.startDate ?? day;
      if (!rows.has(todo.id) && !inRange(date, todo.endDate, start, end) && !inRange(day, undefined, start, end)) continue;
      rows.set(todo.id, { ...todo, date, scheduled: false });
    }
  };
  for (const archive of [...archives].sort((a, b) => a.date.localeCompare(b.date))) {
    if (archive.date !== today) add(archive.todos, archive.date);
  }
  add(loadTodos(), today);
  const todos = [...rows.values()].filter((todo) => filter === "done" ? todo.completed : filter === "open" ? !todo.completed : true)
    .sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
  const notes = [...archives.filter((archive) => archive.date !== today), { date: today, dailyNote: loadDailyNote() }]
    .filter(({ date, dailyNote }) => dailyNote.trim() && inRange(date, undefined, start, end))
    .map(({ date, dailyNote }) => ({ date, content: dailyNote }));
  return { ok: true, todos, notes };
}

function createTodo(args: Args) {
  const title = argString(args, "title");
  if (!title) return { ok: false, error: "title is required" };
  const today = loadCurrentTodoDate() || getLocalDateString();
  const date = localDate(argString(args, "date"));
  const rawEnd = argString(args, "endDate");
  const endDate = normalizeEndDate(date, rawEnd);
  const rawReminder = argString(args, "remindAt");
  const remindAt = reminderTime(rawReminder);
  if (rawEnd && !endDate) return { ok: false, error: "invalid end date" };
  if (rawReminder && !remindAt) return { ok: false, error: "invalid reminder time" };
  const startTime = argString(args, "startTime");
  const endTime = argString(args, "endTime");
  const clock = normalizeTodoClock({ startTime, endTime }, !endDate || endDate === date);
  if ((startTime && !clock.startTime) || (endTime && !clock.endTime)) return { ok: false, error: "invalid start or due time" };
  const id = createTodoId();
  if (date > today) {
    const todo: ScheduledTodo = { id, title, date, createdAt: Date.now(), ...(endDate ? { endDate } : {}), ...clock, ...normalizeReminderAt(remindAt) };
    if (!saveScheduledTodos(sortScheduledTodos([...loadScheduledTodos(), todo]))) return { ok: false, error: "could not save the scheduled todo" };
  } else {
    const todo: TodoItem = {
      id, title, completed: false, createdAt: Date.now(),
      startDate: date, ...(endDate ? { endDate } : {}),
      ...((endDate ?? date) < today ? { delayed: true } : {}),
      ...clock,
      ...normalizeReminderAt(remindAt),
    };
    if (!saveTodos([todo, ...loadTodos()])) return { ok: false, error: "could not save the todo" };
  }
  notifyTodosChanged();
  return { ok: true, id, title, date, endDate: endDate ?? null, ...clock, remindAt: remindAt ?? null };
}

function updateTodo(args: Args) {
  const id = argString(args, "id");
  const title = argString(args, "title");
  const completed = typeof args.completed === "boolean" ? args.completed : undefined;
  const newTitle = argString(args, "newTitle");
  const reminderRaw = argString(args, "remindAt");
  const reminder = reminderTime(reminderRaw);
  if (reminderRaw && reminder === undefined) return { ok: false, error: "invalid reminder time" };
  const todos = loadTodos();
  const scheduled = loadScheduledTodos();
  const matching = [...todos, ...scheduled].filter((todo) =>
    (id ? todo.id === id : todo.title === title) && (!("kind" in todo) || todo.kind !== "update"));
  if (matching.length !== 1) return { ok: false, error: matching.length ? "more than one task matches, use an id" : "todo not found" };
  const task = matching[0];
  const changes = { ...(newTitle ? { title: newTitle } : {}), ...(typeof args.remindAt === "string" ? { remindAt: reminder } : {}) };
  if (!("completed" in task) && completed !== undefined) return { ok: false, error: "a scheduled task can be completed after it starts" };
  const saved = "completed" in task
    ? saveTodos(todos.map((todo) => todo.id === task.id ? { ...todo, ...changes, completed: completed ?? todo.completed } : todo))
    : saveScheduledTodos(sortScheduledTodos(scheduled.map((todo) => todo.id === task.id ? { ...todo, ...changes } : todo)));
  if (!saved) return { ok: false, error: "could not update the todo" };
  notifyTodosChanged();
  return { ok: true, id: task.id };
}

function noteFor(date: string) {
  if (date === (loadCurrentTodoDate() || getLocalDateString())) return loadDailyNote();
  return loadTodoArchives().find((archive) => archive.date === date)?.dailyNote ?? "";
}

function saveNote(args: Args) {
  const date = localDate(argString(args, "date"));
  if (typeof args.content !== "string") return { ok: false, error: "content is required" };
  const content = args.content;
  if (date === (loadCurrentTodoDate() || getLocalDateString())) {
    if (!saveDailyNote(content)) return { ok: false, error: "could not save the daily note" };
  } else {
    const archives = loadTodoArchives();
    const existing = archives.find((archive) => archive.date === date);
    const next: TodoArchive = existing
      ? { ...existing, dailyNote: content, savedAt: Date.now() }
      : { date, todos: [], dailyNote: content, savedAt: Date.now(), savedToDisk: false };
    if (!saveTodoArchives([next, ...archives.filter((archive) => archive.date !== date)].sort((a, b) => b.date.localeCompare(a.date)))) {
      return { ok: false, error: "could not save the daily note" };
    }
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
      case "list_todos": return listRange(args);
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
