import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useTodoDrag } from "./useTodoDrag";
import { useTodoReorderMotion } from "./useTodoReorderMotion";
import { Plus } from "lucide-react";
import { useTranslation } from "../../i18n";
import { TodoDatePicker } from "./TodoDatePicker";
import { TodoListItem } from "./TodoListItem";
import type { TodoClock, TodoItem } from "./types";
import { TodoClockFields } from "./TodoClockFields";
import type { TodoDuration, TodoDurations, TodoTimer } from "./timer";
import { useTodoNotebookEditing } from "./useTodoNotebookEditing";
import { useTodoListHeight } from "./useTodoListHeight";
import "./TodoSections.css";

export function TodoNotebookTasks({
  displayedTodos,
  draft,
  draftDate,
  currentDate,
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
  enableTodoReorder,
  scrollStartRows,
  onDraftChange,
  onDraftDateChange,
  onAddTodo,
  onToggleTodo,
  onUpdateTodo,
  onStartTodo,
  onDeleteTodo,
  onReorderTodo,
}: {
  displayedTodos: TodoItem[];
  draft: string;
  draftDate: string | null;
  currentDate: string;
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
  enableTodoReorder: boolean;
  scrollStartRows: number;
  onDraftChange: (value: string) => void;
  onDraftDateChange: (date: string | null) => void;
  onAddTodo: (time?: string, endDate?: string, clock?: TodoClock) => void;
  onToggleTodo: (id: string) => void;
  onUpdateTodo: (id: string, title: string) => void;
  onStartTodo: (id: string, duration?: TodoDuration, remindMinutes?: number) => void;
  onDeleteTodo: (id: string) => void;
  onReorderTodo: (sourceId: string, index: number) => void;
}) {
  const t = useTranslation();
  const [time, setTime] = useState("");
  const [endDate, setEndDate] = useState<string | null>(null);
  const [clock, setClock] = useState<TodoClock>({});
  const [archiveOpen, setArchiveOpen] = useState(false);
  const listRef = useTodoListHeight(displayedTodos, onListHeightChange);
  const openBase = displayedTodos.filter((todo) => !todo.completed);
  const archivedTodos = displayedTodos.filter((todo) => todo.completed);
  const canReorderTodos = enableTodoReorder && archivedTodos.length === 0;
  const listClassName = [
    "todo-list",
    displayedTodos.length > scrollStartRows ? "todo-list--scroll" : "",
  ]
    .filter(Boolean)
    .join(" ");
  const inputPlaceholder = t.notebook.addTaskFor(draftDate && draftDate > currentDate ? draftDate : currentDate);
  const {
    editingTodoId,
    todoTitleDraft,
    setTodoTitleDraft,
    startTodoTitleEdit, commitTodoTitleEdit, cancelTodoTitleEdit,
  } = useTodoNotebookEditing(true, onUpdateTodo);
  const {
    previewOrder, draggedTodoId, startTodoDrag,
  } = useTodoDrag(listRef, openBase, canReorderTodos, editingTodoId, onReorderTodo);
  const orderedOpen = previewOrder
    ? previewOrder.flatMap((id) => openBase.filter((todo) => todo.id === id))
    : openBase;
  const delayedTodos = orderedOpen.filter((todo) => todo.delayed);
  const progressTodos = orderedOpen.filter((todo) => !todo.delayed);
  useTodoReorderMotion(listRef, orderedOpen, draggedTodoId);

  const item = (todo: TodoItem, reorderable = true) => (
    <TodoListItem
      key={todo.id}
      todo={todo}
      isTodayMode
      isActive={(activeTodoIds ? activeTodoIds.includes(todo.id) : todo.id === activeTodoId) && !todo.completed}
      timer={timers?.find((round) => round.todoId === todo.id) ?? (timer?.todoId === todo.id ? timer : null)}
      durations={durations}
      onDurationChange={onDurationChange}
      todoTimerEnabled={todoTimerEnabled}
      timerReminder={timerReminder}
      canReorder={canReorderTodos && reorderable}
      isDragging={draggedTodoId === todo.id}
      isEditing={editingTodoId === todo.id}
      titleDraft={todoTitleDraft}
      onTitleDraftChange={setTodoTitleDraft}
      onCommitEdit={commitTodoTitleEdit}
      onCancelEdit={cancelTodoTitleEdit}
      onStartEdit={startTodoTitleEdit}
      onToggle={onToggleTodo}
      onStart={onStartTodo}
      onDelete={onDeleteTodo}
      onDragStart={startTodoDrag}
    />
  );


  return (
    <>
      <form
        className="todo-form todo-form--dated"
        onSubmit={(event) => {
          event.preventDefault();
          onAddTodo(scheduledReminders ? time : undefined, endDate ?? undefined, clock);
          setTime("");
          setEndDate(null);
          setClock({});
        }}
      >
        <button type="submit" className="todo-form__submit" aria-label={t.notebook.addTodo}>
          <Plus size={16} strokeWidth={2.2} aria-hidden="true" />
        </button>
        <input
          value={draft}
          placeholder={inputPlaceholder}
          aria-label={t.notebook.addTaskHint}
          onChange={(event) => onDraftChange(event.currentTarget.value)}
        />
        <TodoDatePicker value={draftDate} today={currentDate} disabled={false} onChange={onDraftDateChange} />
        <TodoDatePicker value={endDate} today={draftDate ?? currentDate} disabled={false} placeholder={t.notebook.endDate} onChange={setEndDate} />
        {scheduledReminders && <input type="time" className="todo-reminder-time"
          aria-label={t.notebook.reminderTime} title={t.notebook.reminderTime}
          value={time} onChange={(event) => setTime(event.currentTarget.value)} />}
        <TodoClockFields value={clock} onChange={setClock} sameDay={!endDate || endDate <= (draftDate ?? currentDate)} />
      </form>
      {scheduledReminders && reminderTitles.length > 0 && <div className="todo-reminder-banner" role="status">
        {t.notebook.reminderDue(reminderTitles.join(t.localeTag.startsWith("zh") || t.localeTag.startsWith("ja") ? "、" : ", "))}
      </div>}
      <div ref={listRef} className={listClassName}>
        {delayedTodos.length > 0 && (
          <section className="todo-section" aria-label={t.notebook.delayed}>
            <header className="todo-section__head"><h3>{t.notebook.delayed}</h3><span>{delayedTodos.length}</span></header>
            <div role="list">{delayedTodos.map((todo) => item(todo))}</div>
          </section>
        )}
        <section className="todo-section" aria-label={t.notebook.inProgress}>
          <header className="todo-section__head"><h3>{t.notebook.inProgress}</h3><span>{progressTodos.length}</span></header>
          {progressTodos.length === 0 && delayedTodos.length === 0 ? <div className="todo-empty">{t.todo.empty}</div> : (
            <div role="list">{progressTodos.map((todo) => item(todo))}</div>
          )}
        </section>
        {archivedTodos.length > 0 && (
          <section className="todo-section todo-section--archive" aria-label={t.notebook.archive}>
            <button className="todo-section__head todo-section__toggle" type="button" aria-expanded={archiveOpen} onClick={() => setArchiveOpen((open) => !open)}>
              {archiveOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
              <h3>{t.notebook.archive}</h3><span>{archivedTodos.length}</span>
            </button>
            {archiveOpen && <div role="list">{archivedTodos.map((todo) => item(todo, false))}</div>}
          </section>
        )}
      </div>
    </>
  );
}
