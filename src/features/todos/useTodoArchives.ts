import { useCallback, useEffect, useState } from "react";
import { loadTodoArchives, saveTodoArchives, subscribeTodoStorage, TODO_ARCHIVE_STORAGE_KEY } from "./storage";
import type { TodoArchive, TodoItem } from "./types";

/** Archived days, newest first; one entry per date. */
export function useTodoArchives() {
  const [archives, setArchives] = useState<TodoArchive[]>(loadTodoArchives);

  const upsertArchive = useCallback(
    (
      date: string,
      todoList: TodoItem[],
      nextDailyNote: string,
      savedToDisk: boolean,
      filePath?: string,
    ) => {
      const archive: TodoArchive = {
        date,
        todos: todoList,
        dailyNote: nextDailyNote,
        savedAt: Date.now(),
        savedToDisk,
        filePath,
      };

      setArchives((currentArchives) =>
        [archive, ...currentArchives.filter((item) => item.date !== date)].sort(
          (a, b) => b.date.localeCompare(a.date),
        ),
      );
    },
    [],
  );

  useEffect(() => {
    saveTodoArchives(archives);
  }, [archives]);

  useEffect(() => subscribeTodoStorage(TODO_ARCHIVE_STORAGE_KEY, () => setArchives(loadTodoArchives())), []);

  const updateArchiveNote = useCallback((date: string, dailyNote: string) => {
    setArchives((current) => {
      const existing = current.find((archive) => archive.date === date);
      const archive = { ...existing, date, todos: existing?.todos ?? [], dailyNote, savedAt: Date.now(), savedToDisk: false };
      return [archive, ...current.filter((item) => item.date !== date)].sort((a, b) => b.date.localeCompare(a.date));
    });
  }, []);

  return { archives, upsertArchive, updateArchiveNote };
}
