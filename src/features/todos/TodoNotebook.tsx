import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "../../i18n";
import { collectCalendarTodos } from "./calendar";
import { TodoCalendar } from "./TodoCalendar";
import { ScheduledTodoList } from "./ScheduledTodoList";
import { TodoNotebookTasks } from "./TodoNotebookTasks";
import { TodoLinearBoard } from "./TodoLinearBoard";
import { MarkdownNoteEditor } from "./MarkdownNoteEditor";
import { allTemplates, loadCustomTemplates, NOTE_TEMPLATES_KEY, renderTemplate } from "./noteTemplates";
import { openMarkdownNote } from "./api";
import { TodoNotebookTopline } from "./TodoNotebookTopline";
import type { ScheduledTodo, TodoArchive, TodoClock, TodoItem, TodoPageMode } from "./types";
import type { TodoDuration, TodoDurations, TodoTimer } from "./timer";
import { withoutUpdateTodo } from "./updateTodo";
import "./TodoNotebook.css";

export function TodoNotebook({
  todos,
  dailyNote,
  draft,
  activeTodoId,
  activeTodoIds,
  timer,
  timers,
  durations,
  onDurationChange,
  todoTimerEnabled = false,
  timerReminder = false,
  scheduledReminders = false,
  reminderTitles = [],
  onListHeightChange,
  currentDate,
  pageMode,
  archives,
  enableTodoReorder,
  scrollStartRows,
  draftDate,
  scheduledTodos,
  onDraftChange,
  onDraftDateChange,
  onAddTodo,
  onShowUpcoming,
  onShowCalendar,
  onShowLinear,
  onAddTodoForDay,
  onDeleteScheduledTodo,
  onToggleTodo,
  onUpdateTodo,
  onStartTodo,
  onDeleteTodo,
  onReorderTodo,
  onShowDaily,
  onShowToday,
  onDailyNoteChange,
  onCalendarNoteChange,
}: {
  todos: TodoItem[];
  dailyNote: string;
  draft: string;
  activeTodoId: string | null;
  activeTodoIds?: string[];
  timer?: TodoTimer | null;
  timers?: TodoTimer[];
  durations?: TodoDurations;
  onDurationChange?: (id: string, minutes: number) => void;
  todoTimerEnabled?: boolean;
  /** The setter also asks how long before the end to remind (todoTimerReminder). */
  timerReminder?: boolean;
  scheduledReminders?: boolean;
  reminderTitles?: string[];
  onListHeightChange?: (height: number) => void;
  currentDate: string;
  pageMode: TodoPageMode;
  archives: TodoArchive[];
  enableTodoReorder: boolean;
  /** Rows shown before the list scrolls; the island grows to fit this many. */
  scrollStartRows: number;
  /** Day the next todo is for, or null for the list's own day. */
  draftDate: string | null;
  scheduledTodos: ScheduledTodo[];
  onDraftChange: (value: string) => void;
  onDraftDateChange: (date: string | null) => void;
  onAddTodo: (time?: string, endDate?: string, clock?: TodoClock) => void;
  onShowUpcoming: () => void;
  onShowCalendar: () => void;
  onShowLinear: () => void;
  /** Adds to today's list, or schedules for a later day. */
  onAddTodoForDay: (title: string, date: string, time?: string, endDate?: string, clock?: TodoClock) => void;
  onDeleteScheduledTodo: (id: string) => void;
  onToggleTodo: (id: string) => void;
  onUpdateTodo: (id: string, title: string) => void;
  onStartTodo: (id: string, duration?: TodoDuration, remindMinutes?: number) => void;
  onDeleteTodo: (id: string) => void;
  onReorderTodo: (sourceId: string, index: number) => void;
  onShowDaily: () => void;
  onShowToday: () => void;
  onDailyNoteChange: (value: string) => void;
  onCalendarNoteChange?: (date: string, note: string) => void;
}) {
  const t = useTranslation();
  const [noteExpanded, setNoteExpanded] = useState(false);
  const [noteError, setNoteError] = useState("");
  const [adding, setAdding] = useState(false);
  const [templates, setTemplates] = useState(() => allTemplates(loadCustomTemplates()));
  useEffect(() => {
    const refresh = (event: StorageEvent) => {
      if (event.key === NOTE_TEMPLATES_KEY || event.key === null) setTemplates(allTemplates(loadCustomTemplates()));
    };
    window.addEventListener("storage", refresh);
    return () => window.removeEventListener("storage", refresh);
  }, []);
  const calendarTodos = useMemo(
    () => pageMode === "calendar" ? collectCalendarTodos({ archives, todos, currentDate, scheduledTodos }) : null,
    [archives, currentDate, pageMode, scheduledTodos, todos],
  );
  const dayNotes = useMemo(() => {
    const notes = new Map(archives.map((archive) => [archive.date, archive.dailyNote]));
    notes.set(currentDate, dailyNote);
    return notes;
  }, [archives, currentDate, dailyNote]);
  const tasks = withoutUpdateTodo(todos);
  const completed = tasks.filter((todo) => todo.completed).length;

  return (
    <section className={`todo-notebook todo-notebook--${pageMode}`} aria-label={t.notebook.sectionLabel}>
      <TodoNotebookTopline
        pageMode={pageMode}
        scheduledCount={scheduledTodos.length}
        completed={completed}
        total={tasks.length}
        adding={adding}
        onToggleAdd={() => setAdding((open) => !open)}
        onSelectView={(view) => ({ today: onShowToday, daily: onShowDaily, calendar: onShowCalendar, linear: onShowLinear })[view]()}
        onShowToday={onShowToday}
        onShowUpcoming={onShowUpcoming}
      />

      {pageMode === "today" && (
        <TodoNotebookTasks
          adding={adding}
          onFinishAdding={() => setAdding(false)}
          displayedTodos={todos}
          draft={draft}
          draftDate={draftDate}
          currentDate={currentDate}
          activeTodoId={activeTodoId}
          activeTodoIds={activeTodoIds}
          timer={timer}
          timers={timers}
          durations={durations}
          onDurationChange={onDurationChange}
          todoTimerEnabled={todoTimerEnabled}
          timerReminder={timerReminder}
          scheduledReminders={scheduledReminders}
          reminderTitles={reminderTitles}
          onListHeightChange={onListHeightChange}
          enableTodoReorder={enableTodoReorder}
          scrollStartRows={scrollStartRows}
          onDraftChange={onDraftChange}
          onDraftDateChange={onDraftDateChange}
          onAddTodo={onAddTodo}
          onToggleTodo={onToggleTodo}
          onUpdateTodo={onUpdateTodo}
          onStartTodo={onStartTodo}
          onDeleteTodo={onDeleteTodo}
          onReorderTodo={onReorderTodo}
        />
      )}

      {pageMode === "daily" ? (
        <MarkdownNoteEditor
          value={dailyNote}
          onChange={onDailyNoteChange}
          expanded={noteExpanded}
          onExpand={() => setNoteExpanded(true)}
          onCollapse={() => setNoteExpanded(false)}
          onExternal={() => {
            setNoteError("");
            void openMarkdownNote(dailyNote, `${currentDate}-note`).catch((error: unknown) => setNoteError(String(error)));
          }}
          externalError={noteError}
          templateControl={(
            <select className="md-note__template" aria-label={t.notebook.mdTemplate} value="" onChange={(event) => {
              const template = templates.find((item) => item.id === event.currentTarget.value);
              if (!template) return;
              if (dailyNote.trim() && !window.confirm(t.notebook.templateOverwrite)) return;
              onDailyNoteChange(renderTemplate(template, currentDate));
            }}>
              <option value="" disabled>{t.notebook.mdTemplate}</option>
              {templates.map((template) => <option key={template.id} value={template.id}>{template.builtin
                ? template.id === "daily" ? t.notebook.templateDaily : template.id === "meeting" ? t.notebook.templateMeeting : t.notebook.templateReview
                : template.name}</option>)}
            </select>
          )}
        />
      ) : pageMode === "upcoming" ? (
        <ScheduledTodoList todos={scheduledTodos} onDelete={onDeleteScheduledTodo} showReminders={scheduledReminders} />
      ) : pageMode === "linear" ? (
        <TodoLinearBoard
          todos={todos}
          activeTodoIds={activeTodoIds ?? (activeTodoId ? [activeTodoId] : [])}
          timers={todoTimerEnabled ? timers ?? (timer ? [timer] : []) : []}
          onToggle={onToggleTodo}
          onStart={onStartTodo}
        />
      ) : calendarTodos ? (
        <TodoCalendar
          today={currentDate}
          dayTodos={calendarTodos}
          notes={dayNotes}
          onNoteChange={onCalendarNoteChange}
          scheduledReminders={scheduledReminders}
          onAddTodoForDay={onAddTodoForDay}
          onDeleteScheduled={onDeleteScheduledTodo}
        />
      ) : null}
    </section>
  );
}
