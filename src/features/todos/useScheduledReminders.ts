import { useEffect, useRef } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { listenTodoReminderFired, syncTodoReminders } from "./api";
import { pendingReminders, reminderMirror } from "./scheduledReminder";
import type { ScheduledTodo, TodoItem } from "./types";

export type FiredTodo = { id: string; title: string };

/**
 * Mirrors unfinished reminders into the native scheduler (which survives hidden WebViews
 * and sleep), and falls back to a WebView timer in browser-only builds.
 */
export function useScheduledReminders(
  todos: TodoItem[],
  scheduledTodos: ScheduledTodo[],
  enabled: boolean,
  clearReminders: (ids: ReadonlySet<string>) => void,
  notify: (fired: FiredTodo[]) => void,
) {
  const revision = useRef(0);
  const fired = useRef(new Set<string>());
  const callbacks = useRef({ clearReminders, notify });
  useEffect(() => {
    callbacks.current = { clearReminders, notify };
  }, [clearReminders, notify]);

  // Native path: replace the whole plan whenever either list changes.
  useEffect(() => {
    if (!isTauri()) return;
    const items = enabled ? reminderMirror(todos, scheduledTodos) : [];
    revision.current += 1;
    void syncTodoReminders(revision.current, enabled, items)
      .catch((error: unknown) => console.error("Failed to sync todo reminders", error));
  }, [enabled, scheduledTodos, todos]);

  // Native path: the scheduler emits once per (id, dueAt).
  useEffect(() => {
    if (!enabled || !isTauri()) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void listenTodoReminderFired(({ payload }) => {
      if (disposed) return;
      callbacks.current.clearReminders(new Set([payload.id]));
      callbacks.current.notify([{ id: payload.id, title: payload.title }]);
    }).then((stop) => {
      if (disposed) stop(); else unlisten = stop;
    }).catch((error: unknown) => console.error("Failed to listen for todo reminders", error));
    return () => { disposed = true; unlisten?.(); };
  }, [enabled]);

  // Browser-only fallback (regression pages, web demo): the old timer, now covering both lists.
  useEffect(() => {
    if (isTauri()) return;
    for (const id of fired.current) {
      if (!todos.some((todo) => todo.id === id && todo.remindAt !== undefined)) fired.current.delete(id);
    }
    const pending = pendingReminders(todos, fired.current)
      .concat(scheduledTodos.flatMap((todo) => todo.remindAt !== undefined && !fired.current.has(todo.id)
        ? [{ id: todo.id, title: todo.title, at: todo.remindAt }]
        : []))
      .sort((a, b) => a.at - b.at);
    if (!enabled || pending.length === 0) return;
    let timer: number | undefined;
    const check = () => {
      window.clearTimeout(timer);
      const now = Date.now();
      const due = pending.filter((todo) => todo.at <= now);
      if (due.length > 0) {
        const ids = new Set(due.map(({ id }) => id));
        ids.forEach((id) => fired.current.add(id));
        callbacks.current.clearReminders(ids);
        callbacks.current.notify(due.map(({ id, title }) => ({ id, title })));
      }
      const next = pending.reduce((earliest, { at }) => at > now ? Math.min(earliest, at) : earliest, Infinity);
      if (Number.isFinite(next)) timer = window.setTimeout(check, Math.min(60_000, next - now));
    };
    check();
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [enabled, scheduledTodos, todos]);
}
