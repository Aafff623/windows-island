import { useEffect, useMemo, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { listenTodoReminderFired, syncTodoReminders } from "./api";
import { reminderMirror } from "./scheduledReminder";
import type { ScheduledTodo, TodoItem } from "./types";

export type FiredTodo = { id: string; title: string; dueAt: number };

let nativeRevision = Date.now();
const MAX_NATIVE_REMINDERS = 256;

/** Mirror pending reminders after native subscription and use the same plan in the browser. */
export function useScheduledReminders(
  todos: TodoItem[],
  scheduledTodos: ScheduledTodo[],
  enabled: boolean,
  clearReminders: (due: ReadonlyMap<string, number>) => void,
  notify: (fired: FiredTodo[]) => void,
) {
  const [nativeReady, setNativeReady] = useState(false);
  const fired = useRef(new Set<string>());
  const plan = useMemo(() => enabled ? reminderMirror(todos, scheduledTodos) : [], [enabled, scheduledTodos, todos]);
  const latest = useRef({ plan, clearReminders, notify });
  useEffect(() => {
    latest.current = { plan, clearReminders, notify };
  }, [plan, clearReminders, notify]);

  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void listenTodoReminderFired(({ payload }) => {
      if (disposed) return;
      const { plan, clearReminders, notify } = latest.current;
      const item = plan.find(({ id, dueAt }) => id === payload.id && dueAt === payload.dueAt);
      if (!item) return;
      clearReminders(new Map([[item.id, item.dueAt]]));
      notify([item]);
    }).then((stop) => {
      if (disposed) stop();
      else { unlisten = stop; setNativeReady(true); }
    }).catch((error: unknown) => console.error("Failed to listen for todo reminders", error));
    return () => { disposed = true; unlisten?.(); };
  }, []);

  useEffect(() => {
    if (!nativeReady) return;
    void syncTodoReminders(++nativeRevision, enabled, plan.slice(0, MAX_NATIVE_REMINDERS))
      .catch((error: unknown) => console.error("Failed to sync todo reminders", error));
  }, [enabled, nativeReady, plan]);

  useEffect(() => {
    if (isTauri()) return;
    const key = ({ id, dueAt }: FiredTodo) => `${id}:${dueAt}`;
    const live = new Set(plan.map(key));
    for (const id of fired.current) if (!live.has(id)) fired.current.delete(id);
    if (plan.length === 0) return;
    let timer: number | undefined;
    const check = () => {
      window.clearTimeout(timer);
      const now = Date.now();
      const due = plan.filter((item) => item.dueAt <= now && !fired.current.has(key(item)));
      if (due.length > 0) {
        for (const item of due) fired.current.add(key(item));
        latest.current.clearReminders(new Map(due.map(({ id, dueAt }) => [id, dueAt])));
        latest.current.notify(due);
      }
      const next = plan.find(({ dueAt }) => dueAt > now);
      if (next) timer = window.setTimeout(check, Math.min(60_000, next.dueAt - now));
    };
    check();
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [plan]);
}
