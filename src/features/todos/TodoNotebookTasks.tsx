import { useState } from "react";
import { ArrowRight, Check, ChevronDown, ChevronRight } from "lucide-react";
import { useTodoDrag } from "./useTodoDrag";
import { useTodoReorderMotion } from "./useTodoReorderMotion";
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
  adding,
  onFinishAdding,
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
  adding: boolean;
  onFinishAdding: () => void;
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
    ? [...previewOrder.flatMap((id) => openBase.filter((todo) => todo.id === id)),
      ...openBase.filter((todo) => !previewOrder.includes(todo.id))]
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
      {adding && <form
        className="todo-form todo-form--dated"
        onSubmit={(event) => {
          event.preventDefault();
          if (!draft.trim()) return;
          onAddTodo(scheduledReminders ? time : undefined, endDate ?? undefined, clock);
          setTime("");
          setEndDate(null);
          setClock({});
          onFinishAdding();
        }}
      >
        <input
          autoFocus
          className="todo-form__title"
          value={draft}
          placeholder={inputPlaceholder}
          aria-label={t.notebook.addTaskHint}
          onChange={(event) => onDraftChange(event.currentTarget.value)}
        />
        <div className="todo-form__schedule">
          <div className="todo-form__date-range">
            <TodoDatePicker value={draftDate} today={currentDate} disabled={false} label={t.notebook.startDate} onChange={onDraftDateChange} />
            <ArrowRight size={11} aria-hidden="true" />
            <TodoDatePicker value={endDate} today={draftDate ?? currentDate} disabled={false} label={t.notebook.endDate} placeholder={t.notebook.endDate} onChange={setEndDate} />
          </div>
          <TodoClockFields value={clock} onChange={setClock} sameDay={!endDate || endDate <= (draftDate ?? currentDate)} />
          {scheduledReminders && <input type="time" className="todo-reminder-time"
            aria-label={t.notebook.reminderTime}
            value={time} onChange={(event) => setTime(event.currentTarget.value)} />}
        </div>
        <button type="submit" className="todo-form__submit" aria-label={t.notebook.addTodo} disabled={!draft.trim()}>
          <Check size={16} strokeWidth={2.2} aria-hidden="true" />
        </button>
      </form>}
      {scheduledReminders && reminderTitles.length > 0 && <div className="todo-reminder-banner" role="status">
        {t.notebook.reminderDue(reminderTitles.join(t.localeTag.startsWith("zh") || t.localeTag.startsWith("ja") ? "、" : ", "))}
      </div>}
      <div ref={listRef} className={listClassName}>
        <div className="todo-section-columns">
          <section className="todo-section todo-section--delayed" aria-label={t.notebook.delayed}>
            <header className="todo-section__head"><h3>{t.notebook.delayed}</h3><span>{delayedTodos.length}</span></header>
            {delayedTodos.length > 0 && <div role="list">{delayedTodos.map((todo) => item(todo))}</div>}
          </section>
          <section className="todo-section todo-section--progress" aria-label={t.notebook.inProgress}>
            <header className="todo-section__head"><h3>{t.notebook.inProgress}</h3><span>{progressTodos.length}</span></header>
            {progressTodos.length > 0 && <div role="list">{progressTodos.map((todo) => item(todo))}</div>}
          </section>
          {orderedOpen.length === 0 && archivedTodos.length === 0 && <div className="todo-empty">{t.todo.empty}</div>}
        </div>
        {archivedTodos.length > 0 && (
          <section className="todo-section todo-section--archive" aria-label={t.notebook.archive}>
            <button className="todo-section__head todo-section__toggle" type="button" aria-expanded={archiveOpen} onClick={() => setArchiveOpen((open) => !open)}>
              {archiveOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
              <span className="todo-section__label">{t.notebook.archive}</span><span>{archivedTodos.length}</span>
            </button>
            {archiveOpen && <div role="list">{archivedTodos.map((todo) => item(todo, false))}</div>}
          </section>
        )}
      </div>
    </>
  );
}
