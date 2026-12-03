import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { getLocalDateString } from "../../utils/date";
import { normalizeTodoClock, sortScheduledTodos, splitDueTodos, toTodoItems } from "./schedule";
import { createTodoId, loadScheduledTodos, saveScheduledTodos, SCHEDULED_TODOS_STORAGE_KEY, subscribeTodoStorage } from "./storage";
import type { ScheduledTodo, TodoClock, TodoItem } from "./types";
import { normalizeReminderAt } from "./scheduledReminder";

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

  useEffect(() => subscribeTodoStorage(SCHEDULED_TODOS_STORAGE_KEY, () => setScheduledTodos(loadScheduledTodos())), []);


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
      ...toTodoItems(due, currentTodoDate).filter((todo) => !currentTodos.some((item) => item.id === todo.id)),
      ...currentTodos,
    ]);
  }, [currentTodoDate, scheduledTodos, setTodos]);

  const scheduleTodo = useCallback((title: string, date: string, remindAt?: number, endDate?: string, clock?: TodoClock): ScheduledTodo => {
    const todo = {
      id: createTodoId(), title, date, createdAt: Date.now(),
      ...(endDate && endDate > date ? { endDate } : {}),
      ...normalizeTodoClock(clock, !endDate || endDate === date),
      ...normalizeReminderAt(remindAt),
    };
    setScheduledTodos((current) => sortScheduledTodos([...current, todo]));
    return todo;
  }, []);

  const deleteScheduledTodo = useCallback((id: string) => {
    setScheduledTodos((current) => current.filter((todo) => todo.id !== id));
  }, []);

  /** Drops the reminder from the given scheduled todos after the native scheduler fired it. */
  const clearScheduledReminders = useCallback((due: ReadonlyMap<string, number>) => {
    setScheduledTodos((current) => current.map((todo) =>
      todo.remindAt !== undefined && due.get(todo.id) === todo.remindAt ? { ...todo, remindAt: undefined } : todo));
  }, []);

  return { scheduledTodos, scheduleTodo, deleteScheduledTodo, clearScheduledReminders };
}
