import { useCallback, useEffect, useRef } from "react";
import { getLocalDateString } from "../../utils/date";
import { getTodoSignature } from "./markdown";
import { clearLastSavedSignature, loadLastSavedSignature, saveLastSavedSignature } from "./storage";
import { rollOverTodos } from "./schedule";
import type { TodoItem } from "./types";

type TodoRolloverOptions = {
  currentTodoDate: string;
  todos: TodoItem[];
  dailyNote: string;
  carryOverIncompleteTodos: boolean;
  /** Running tasks stay available across midnight until handled. */
  activeTodoIds: string[];
  saveDirectory: string;
  fileSyncEnabled?: boolean;
  saveTodosToDisk: (date: string, todoList: TodoItem[], nextDailyNote: string) => Promise<unknown>;
  upsertArchive: (date: string, todoList: TodoItem[], nextDailyNote: string, savedToDisk: boolean) => void;
  /** Resets the day's state to the new date with the carried-over todos. */
  onStartDay: (nextDate: string, carriedTodos: TodoItem[]) => void;
};

/**
 * Starts a new day when the local date changes (checked on load and every
 * 30s): archives unsaved work, then carries incomplete todos over if enabled.
 */
export function useTodoRollover({
  currentTodoDate,
  todos,
  dailyNote,
  carryOverIncompleteTodos,
  activeTodoIds,
  saveDirectory,
  fileSyncEnabled = false,
  saveTodosToDisk,
  upsertArchive,
  onStartDay,
}: TodoRolloverOptions) {
  const rolling = useRef(false);
  const latest = useRef({ currentTodoDate, todos, dailyNote, activeTodoIds });
  useEffect(() => {
    latest.current = { currentTodoDate, todos, dailyNote, activeTodoIds };
  }, [activeTodoIds, currentTodoDate, dailyNote, todos]);

  const rolloverToToday = useCallback(
    async (nextDate: string) => {
      if (rolling.current) return;
      rolling.current = true;
      try {
        const signature = getTodoSignature(currentTodoDate, todos, dailyNote);
        const lastSavedSignature = loadLastSavedSignature();
        if (fileSyncEnabled || ((todos.length > 0 || dailyNote.trim()) && signature !== lastSavedSignature)) {
          if (saveDirectory.trim()) {
            try {
              const result = await saveTodosToDisk(currentTodoDate, todos, dailyNote);
              if (result && typeof result === "object" && "blocked" in result && result.blocked) {
                upsertArchive(currentTodoDate, todos, dailyNote, false);
              } else if (result && typeof result === "object" && "deferred" in result && result.deferred) return;
            } catch (error) {
              console.error("Failed to auto-save todo markdown", error);
              upsertArchive(currentTodoDate, todos, dailyNote, false);
            }
          } else {
            upsertArchive(currentTodoDate, todos, dailyNote, false);
          }
        }

        // An edit can land while the Markdown archive is being written.
        if (latest.current.currentTodoDate !== currentTodoDate || latest.current.todos !== todos || latest.current.dailyNote !== dailyNote) return;
        const carriedTodos = rollOverTodos(todos, nextDate, carryOverIncompleteTodos, latest.current.activeTodoIds);
        onStartDay(nextDate, carriedTodos);
        if (carriedTodos.length > 0) {
          clearLastSavedSignature();
        } else {
          saveLastSavedSignature(getTodoSignature(nextDate, [], ""));
        }
      } finally {
        rolling.current = false;
      }
    },
    [
      carryOverIncompleteTodos,
      currentTodoDate,
      dailyNote,
      onStartDay,
      saveDirectory,
      fileSyncEnabled,
      saveTodosToDisk,
      todos,
      upsertArchive,
    ],
  );

  useEffect(() => {
    const checkForNewDay = () => {
      const today = getLocalDateString();

      if (currentTodoDate !== today) {
        void rolloverToToday(today);
      }
    };

    checkForNewDay();
    const interval = window.setInterval(checkForNewDay, 30_000);
    return () => window.clearInterval(interval);
  }, [currentTodoDate, rolloverToToday]);
}
