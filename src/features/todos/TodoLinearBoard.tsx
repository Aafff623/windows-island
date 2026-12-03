import { useMemo } from "react";
import { CalendarClock, Check, Play, Square } from "lucide-react";
import { useTranslation } from "../../i18n";
import { todoScheduleLabel } from "./schedule";
import { TodoCountdown } from "./TodoCountdown";
import { isTodoTimerEndingSoon, type TodoTimer } from "./timer";
import type { TodoItem } from "./types";
import "./TodoLinearBoard.css";

/** A compact Linear-style board: In progress, Delayed and Archive columns. */
export function TodoLinearBoard({
  todos,
  activeTodoIds = [],
  timers = [],
  onToggle,
  onStart,
}: {
  todos: TodoItem[];
  activeTodoIds?: string[];
  timers?: TodoTimer[];
  onToggle: (id: string) => void;
  onStart: (id: string) => void;
}) {
  const t = useTranslation();
  const dates = useMemo(() => new Intl.DateTimeFormat(t.localeTag, { month: "short", day: "numeric" }), [t.localeTag]);
  const tasks = todos.filter((todo) => todo.kind !== "update");
  const columns = [
    { id: "progress", label: t.notebook.inProgress, items: tasks.filter((todo) => !todo.completed && !todo.delayed) },
    { id: "delayed", label: t.notebook.delayed, items: tasks.filter((todo) => !todo.completed && todo.delayed) },
    { id: "archive", label: t.notebook.archive, items: tasks.filter((todo) => todo.completed) },
  ];

  return (
    <div className="todo-linear" role="region" aria-label={t.notebook.linearTab} tabIndex={0}>
      {columns.map((column) => (
        <section key={column.id} className={`todo-linear__column todo-linear__column--${column.id}`} aria-label={column.label}>
          <header className="todo-linear__head">
            <span className="todo-linear__dot" aria-hidden="true" />
            <h3>{column.label}</h3>
            <span>{column.items.length}</span>
          </header>
          <div className="todo-linear__cards">
            {column.items.length === 0 ? <p className="todo-linear__empty">{t.todo.empty}</p> : column.items.map((todo) => {
              const active = !todo.completed && activeTodoIds.includes(todo.id);
              const timer = active ? timers.find((round) => round.todoId === todo.id) : undefined;
              const schedule = todoScheduleLabel(todo, dates, t.notebook.dateRange, true);
              return (
                <article key={todo.id} className="todo-linear__card" data-todo-id={todo.id} data-active={active}>
                  <button type="button" className={todo.completed ? "todo-linear__check todo-linear__check--done" : "todo-linear__check"}
                    aria-pressed={todo.completed}
                    aria-label={t.todo.actionOnTask(todo.completed ? t.todo.markIncomplete : t.todo.complete, todo.title)}
                    onClick={() => onToggle(todo.id)}>
                    {todo.completed && <Check size={11} />}
                  </button>
                  <span className="todo-linear__title">{todo.title}</span>
                  {!todo.completed && <button type="button" className="todo-linear__start" aria-pressed={active}
                    aria-label={t.todo.actionOnTask(active ? t.todo.stop : t.todo.start, todo.title)} onClick={() => onStart(todo.id)}>
                    {active ? <Square size={11} /> : <Play size={11} />}
                  </button>}
                  {(schedule || timer) && <div className="todo-linear__meta">
                    {schedule && <span><CalendarClock size={11} aria-hidden="true" />{schedule}</span>}
                    {timer && <TodoCountdown endsAt={timer.endsAt} warning={isTodoTimerEndingSoon(timer)} />}
                  </div>}
                </article>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
