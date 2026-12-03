import { useCallback, useEffect, useState } from "react";
import { createTodoId, DAILY_NOTE_STORAGE_KEY, loadCurrentTodoDate, loadDailyNote, loadTodoArchives, saveCurrentTodoDate, saveDailyNote, subscribeTodoStorage } from "./storage";
import type { TodoClock, TodoItem, TodoPageMode } from "./types";
import { normalizeTodoClock } from "./schedule";
import type { TodoTimer } from "./timer";
import { useTodoArchives } from "./useTodoArchives";
import { useTodoList } from "./useTodoList";
import { useScheduledTodos } from "./useScheduledTodos";
import { useTodoRollover } from "./useTodoRollover";
import { useTodoSaving } from "./useTodoSaving";
import { normalizeReminderAt, reminderAt } from "./scheduledReminder";
import { useScheduledReminders } from "./useScheduledReminders";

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
  const { todos, setTodos, setDraftTodo, activeTodoId, setActiveTodoIds } = list;
  const [dailyNote, setDailyNote] = useState(loadDailyNote);
  const [currentTodoDate, setCurrentTodoDate] =
    useState<string>(loadCurrentTodoDate);
  useEffect(() => subscribeTodoStorage(DAILY_NOTE_STORAGE_KEY, () => setDailyNote(loadDailyNote())), []);
  const [reminderTitles, setReminderTitles] = useState<string[]>([]);
  const notifyScheduled = useCallback((fired: { id: string; title: string }[]) => {
    setReminderTitles(fired.map(({ title }) => title));
    setTodoPageMode("today");
    onScheduledReminder?.();
  }, [onScheduledReminder]);
  const { scheduledTodos, scheduleTodo, deleteScheduledTodo, clearScheduledReminders } =
    useScheduledTodos(currentTodoDate, setTodos);
  const clearReminders = useCallback((due: ReadonlyMap<string, number>) => {
    setTodos((current) => current.map((todo) => todo.remindAt !== undefined && due.get(todo.id) === todo.remindAt
      ? { ...todo, remindAt: undefined } : todo));
    clearScheduledReminders(due);
  }, [clearScheduledReminders, setTodos]);
  useScheduledReminders(todos, scheduledTodos, scheduledReminders, clearReminders, notifyScheduled);
  useEffect(() => {
    if (reminderTitles.length === 0) return;
    const timer = window.setTimeout(() => setReminderTitles([]), 12_000);
    return () => window.clearTimeout(timer);
  }, [reminderTitles]);
  const { archives, upsertArchive, updateArchiveNote } = useTodoArchives();
  const changeCalendarNote = useCallback((date: string, note: string) => {
    if (date === currentTodoDate) setDailyNote(note);
    else updateArchiveNote(date, note);
  }, [currentTodoDate, updateArchiveNote]);
  // Day the next added todo is for; null is the list's own day.
  const [draftDate, setDraftDate] = useState<string | null>(null);
  const draftTodo = list.draftTodo;
  const addListTodo = list.addTodo;

  const addTodo = useCallback((time?: string, endDate?: string, clock?: TodoClock) => {
    const title = draftTodo.trim();
    if (!title) return;
    const startDate = draftDate && draftDate > currentTodoDate ? draftDate : currentTodoDate;
    const alarm = scheduledReminders ? reminderAt(startDate, time) : undefined;
    const span = endDate && endDate > startDate ? endDate : undefined;
    const actualClock = normalizeTodoClock(clock, !span);

    if (startDate > currentTodoDate) {
      scheduleTodo(title, startDate, alarm, span, actualClock);
      setDraftTodo("");
    } else if (span || actualClock.startTime || actualClock.endTime) {
      setTodos((current) => [{
        id: createTodoId(), title, completed: false, startDate, ...(span ? { endDate: span } : {}), ...actualClock,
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
    (title: string, date: string, time?: string, endDate?: string, clock?: TodoClock) => {
      const trimmed = title.trim();
      if (!trimmed || date < currentTodoDate) return;
      const alarm = scheduledReminders ? reminderAt(date, time) : undefined;
      const span = endDate && endDate > date ? endDate : undefined;
      const actualClock = normalizeTodoClock(clock, !span);
      if (date > currentTodoDate) {
        scheduleTodo(trimmed, date, alarm, span, actualClock);
        return;
      }
      setTodos((current) => [{
        id: createTodoId(), title: trimmed, completed: false, createdAt: Date.now(),
        ...(span || actualClock.startTime || actualClock.endTime ? { startDate: date, ...actualClock } : {}),
        ...(span ? { endDate: span } : {}),
        ...normalizeReminderAt(alarm),
      }, ...current]);
    },
    [currentTodoDate, scheduleTodo, scheduledReminders, setTodos],
  );

  const startDay = useCallback(
    (nextDate: string, carriedTodos: TodoItem[]) => {
      setTodos(carriedTodos);
      setDailyNote(loadTodoArchives().find((archive) => archive.date === nextDate)?.dailyNote ?? "");
      setActiveTodoIds((ids) => ids.filter((id) => carriedTodos.some((todo) => todo.id === id)));
      setCurrentTodoDate(nextDate);
      setTodoPageMode("today");
    },
    [setActiveTodoIds, setTodos],
  );

  useTodoRollover({
    currentTodoDate,
    todos,
    dailyNote,
    carryOverIncompleteTodos,
    activeTodoIds: list.activeTodoIds,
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
      onCalendarNoteChange: changeCalendarNote,
    },
  };
}
