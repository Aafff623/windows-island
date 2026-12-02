import { useCallback, useEffect, useMemo, useState } from "react";
import { createTodoId, loadCurrentTodoDate, loadDailyNote, saveCurrentTodoDate, saveDailyNote } from "./storage";
import type { TodoItem, TodoPageMode } from "./types";
import type { TodoTimer } from "./timer";
import { useTodoArchives } from "./useTodoArchives";
import { useTodoList } from "./useTodoList";
import { useScheduledTodos } from "./useScheduledTodos";
import { useTodoRollover } from "./useTodoRollover";
import { useTodoSaving } from "./useTodoSaving";
import { normalizeReminderAt, reminderAt } from "./scheduledReminder";
import { useScheduledReminders } from "./useScheduledReminders";
import { TODOS_CHANGED_EVENT } from "./assistantTools";

type TodosOptions = {
  carryOverIncompleteTodos: boolean;
  todoTimerEnabled?: boolean;
  rotateTodos?: boolean;
  /** Called after a todo becomes the active one shown on the collapsed island. */
  onStartTodo: () => void;
  onTimerExpired?: () => void;
  /** Starting a round may ask for a reminder before its end (todoTimerReminder); called when it is due. */
  timerReminder?: boolean;
  onTimerReminder?: (round: TodoTimer) => void;
  scheduledReminders?: boolean;
  onScheduledReminder?: () => void;
  /** Called when a manual save has no directory to write to. */
  onMissingSaveDirectory: () => void;
};

/** The todo notebook: today's list and daily note, archives, markdown saving and the daily rollover. */
export function useTodos({
  carryOverIncompleteTodos,
  todoTimerEnabled = false,
  rotateTodos = false,
  onStartTodo,
  onTimerExpired,
  timerReminder = false,
  onTimerReminder,
  scheduledReminders = false,
  onScheduledReminder,
  onMissingSaveDirectory,
}: TodosOptions) {
  const [todoPageMode, setTodoPageMode] = useState<TodoPageMode>("today");
  const handleTimerExpired = useCallback(() => {
    setTodoPageMode("today");
    onTimerExpired?.();
  }, [onTimerExpired]);
  const list = useTodoList(onStartTodo, handleTimerExpired, todoTimerEnabled, rotateTodos, onTimerReminder, timerReminder);
  const timerTodoIds = useMemo(() => list.timers.map((timer) => timer.todoId), [list.timers]);
  const { todos, setTodos, setDraftTodo, activeTodoId, setActiveTodoIds } = list;
  const [dailyNote, setDailyNote] = useState(loadDailyNote);
  const [currentTodoDate, setCurrentTodoDate] =
    useState<string>(loadCurrentTodoDate);
  useEffect(() => {
    const reload = () => setDailyNote(loadDailyNote());
    window.addEventListener(TODOS_CHANGED_EVENT, reload);
    return () => window.removeEventListener(TODOS_CHANGED_EVENT, reload);
  }, []);
  const [reminderTitles, setReminderTitles] = useState<string[]>([]);
  const notifyScheduled = useCallback((fired: { id: string; title: string }[]) => {
    setReminderTitles(fired.map(({ title }) => title));
    setTodoPageMode("today");
    onScheduledReminder?.();
  }, [onScheduledReminder]);
  const { scheduledTodos, scheduleTodo, deleteScheduledTodo, clearScheduledReminders } =
    useScheduledTodos(currentTodoDate, setTodos);
  const clearReminders = useCallback((ids: ReadonlySet<string>) => {
    setTodos((current) => current.map((todo) => ids.has(todo.id) && todo.remindAt !== undefined
      ? { ...todo, remindAt: undefined } : todo));
    clearScheduledReminders(ids);
  }, [clearScheduledReminders, setTodos]);
  useScheduledReminders(todos, scheduledTodos, scheduledReminders, clearReminders, notifyScheduled);
  useEffect(() => {
    if (reminderTitles.length === 0) return;
    const timer = window.setTimeout(() => setReminderTitles([]), 12_000);
    return () => window.clearTimeout(timer);
  }, [reminderTitles]);
  const { archives, upsertArchive } = useTodoArchives();
  // Day the next added todo is for; null is the list's own day.
  const [draftDate, setDraftDate] = useState<string | null>(null);
  const draftTodo = list.draftTodo;
  const addListTodo = list.addTodo;

  const addTodo = useCallback((time?: string, endDate?: string) => {
    const title = draftTodo.trim();
    if (!title) return;
    const startDate = draftDate && draftDate > currentTodoDate ? draftDate : currentTodoDate;
    const alarm = scheduledReminders ? reminderAt(startDate, time) : undefined;
    const span = endDate && endDate > startDate ? endDate : undefined;

    if (startDate > currentTodoDate) {
      scheduleTodo(title, startDate, alarm, span);
      setDraftTodo("");
    } else if (span) {
      setTodos((current) => [{
        id: createTodoId(), title, completed: false, startDate, endDate: span,
        createdAt: Date.now(), ...normalizeReminderAt(alarm),
      }, ...current]);
      setDraftTodo("");
    } else {
      addListTodo(alarm);
    }
    setDraftDate(null);
  }, [addListTodo, currentTodoDate, draftDate, draftTodo, scheduleTodo, scheduledReminders, setDraftTodo, setTodos]);
  const importMarkdown = useCallback((document: { todos: TodoItem[]; dailyNote: string }) => {
    setTodos(document.todos);
    setDailyNote(document.dailyNote);
  }, [setTodos]);
  const { saveDirectory, saveState, saveTodosToDisk, saveTodayTodos, fileSyncEnabled } =
    useTodoSaving({
      currentTodoDate,
      todos,
      dailyNote,
      upsertArchive,
      onMissingSaveDirectory,
      onImport: importMarkdown,
    });

  const showToday = useCallback(() => {
    setTodoPageMode("today");
    setDraftTodo("");
  }, [setDraftTodo]);

  const showDaily = useCallback(() => {
    setTodoPageMode("daily");
    setDraftTodo("");
  }, [setDraftTodo]);

  const showUpcoming = useCallback(() => setTodoPageMode("upcoming"), []);
  const showCalendar = useCallback(() => setTodoPageMode("calendar"), []);
  const showLinear = useCallback(() => setTodoPageMode("linear"), []);

  // From the calendar: today's list gets it at the top, a later day schedules it.
  const addTodoForDay = useCallback(
    (title: string, date: string, time?: string, endDate?: string) => {
      const trimmed = title.trim();
      if (!trimmed || date < currentTodoDate) return;
      const alarm = scheduledReminders ? reminderAt(date, time) : undefined;
      const span = endDate && endDate > date ? endDate : undefined;
      if (date > currentTodoDate) {
        scheduleTodo(trimmed, date, alarm, span);
        return;
      }
      setTodos((current) => [{
        id: createTodoId(), title: trimmed, completed: false, createdAt: Date.now(),
        ...(span ? { startDate: date, endDate: span } : {}),
        ...normalizeReminderAt(alarm),
      }, ...current]);
    },
    [currentTodoDate, scheduleTodo, scheduledReminders, setTodos],
  );

  const startDay = useCallback(
    (nextDate: string, carriedTodos: TodoItem[]) => {
      setTodos(carriedTodos);
      setDailyNote("");
      setActiveTodoIds((ids) => ids.filter((id) => list.timers.some((timer) => timer.todoId === id) && carriedTodos.some((todo) => todo.id === id)));
      setCurrentTodoDate(nextDate);
      setTodoPageMode("today");
    },
    [list.timers, setActiveTodoIds, setTodos],
  );

  useTodoRollover({
    currentTodoDate,
    todos,
    dailyNote,
    carryOverIncompleteTodos,
    timerTodoIds,
    saveDirectory,
    saveTodosToDisk,
    fileSyncEnabled,
    upsertArchive,
    onStartDay: startDay,
  });

  useEffect(() => {
    saveDailyNote(dailyNote);
  }, [dailyNote]);

  useEffect(() => {
    saveCurrentTodoDate(currentTodoDate);
  }, [currentTodoDate]);

  return {
    todos,
    activeTodoId,
    activeTodoIds: list.activeTodoIds,
    timer: list.timer,
    timers: list.timers,
    todoPageMode,
    notebookProps: {
      todos,
      dailyNote,
      draft: list.draftTodo,
      activeTodoId,
      activeTodoIds: list.activeTodoIds,
      timer: list.timer,
      timers: list.timers,
      durations: list.durations,
      onDurationChange: list.chooseDuration,
      todoTimerEnabled,
      timerReminder,
      scheduledReminders,
      reminderTitles,
      currentDate: currentTodoDate,
      pageMode: todoPageMode,
      archives,
      saveState,
      draftDate,
      scheduledTodos,
      onDraftChange: setDraftTodo,
      onDraftDateChange: setDraftDate,
      onAddTodo: addTodo,
      onShowUpcoming: showUpcoming,
      onShowCalendar: showCalendar,
      onShowLinear: showLinear,
      onAddTodoForDay: addTodoForDay,
      onDeleteScheduledTodo: deleteScheduledTodo,
      onToggleTodo: list.toggleTodo,
      onUpdateTodo: list.updateTodoTitle,
      onStartTodo: list.startTodo,
      onDeleteTodo: list.deleteTodo,
      onReorderTodo: list.moveTodoToIndex,
      onSaveToday: saveTodayTodos,
      onShowDaily: showDaily,
      onShowToday: showToday,
      onDailyNoteChange: setDailyNote,
    },
  };
}
