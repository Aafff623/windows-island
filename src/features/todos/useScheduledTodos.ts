import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { getLocalDateString } from "../../utils/date";
import { sortScheduledTodos, splitDueTodos, toTodoItems } from "./schedule";
import { createTodoId, loadScheduledTodos, saveScheduledTodos } from "./storage";
import type { ScheduledTodo, TodoItem } from "./types";
import { normalizeReminderAt } from "./scheduledReminder";
import { TODOS_CHANGED_EVENT } from "./assistantTools";

/**
 * Todos planned for later days. Once the list on screen is today's list, every
 * scheduled todo whose day has come moves to the top of it. A list left over from
 * an earlier day waits for the rollover, so due todos are not archived with it.
 */
export function useScheduledTodos(
  currentTodoDate: string,
  setTodos: Dispatch<SetStateAction<TodoItem[]>>,
) {
  const [scheduledTodos, setScheduledTodos] = useState<ScheduledTodo[]>(loadScheduledTodos);

  useEffect(() => {
    saveScheduledTodos(scheduledTodos);
  }, [scheduledTodos]);

  useEffect(() => {
    const reload = () => setScheduledTodos(loadScheduledTodos());
    window.addEventListener(TODOS_CHANGED_EVENT, reload);
    return () => window.removeEventListener(TODOS_CHANGED_EVENT, reload);
  }, []);


  useEffect(() => {
    if (currentTodoDate !== getLocalDateString()) {
      return;
    }

    const { due, later } = splitDueTodos(scheduledTodos, currentTodoDate);

    if (due.length === 0) {
      return;
    }

    setScheduledTodos(later);
    // Ids are kept, so a repeated run cannot add the same todo twice.
    setTodos((currentTodos) => [
      ...toTodoItems(due).filter((todo) => !currentTodos.some((item) => item.id === todo.id)),
      ...currentTodos,
    ]);
  }, [currentTodoDate, scheduledTodos, setTodos]);

  const scheduleTodo = useCallback((title: string, date: string, remindAt?: number, endDate?: string): ScheduledTodo => {
    const todo = {
      id: createTodoId(), title, date, createdAt: Date.now(),
      ...(endDate && endDate > date ? { endDate } : {}),
      ...normalizeReminderAt(remindAt),
    };
    setScheduledTodos((current) => sortScheduledTodos([...current, todo]));
    return todo;
  }, []);

  const deleteScheduledTodo = useCallback((id: string) => {
    setScheduledTodos((current) => current.filter((todo) => todo.id !== id));
  }, []);

  /** Drops the reminder from the given scheduled todos after the native scheduler fired it. */
  const clearScheduledReminders = useCallback((ids: ReadonlySet<string>) => {
    setScheduledTodos((current) => current.map((todo) =>
      ids.has(todo.id) && todo.remindAt !== undefined ? { ...todo, remindAt: undefined } : todo));
  }, []);

  return { scheduledTodos, scheduleTodo, deleteScheduledTodo, clearScheduledReminders };
}
