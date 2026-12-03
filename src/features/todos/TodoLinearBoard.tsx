import { Check, Clock3, Play, Square } from "lucide-react";
import { useTranslation } from "../../i18n";
import { todoClockLabel } from "./schedule";
import type { TodoItem } from "./types";
import "./TodoLinearBoard.css";

function formatRange(todo: TodoItem, range: (start: string, end: string) => string) {
  if (!todo.startDate) return todoClockLabel(todo);
  if (todo.startTime || todo.endTime) {
    const start = [todo.startDate, todo.startTime].filter(Boolean).join(" ");
    const end = [todo.endDate ?? todo.startDate, todo.endTime].filter(Boolean).join(" ");
    return range(start, end);
  }
  return range(todo.startDate, todo.endDate ?? todo.startDate);
}

/** A compact Linear-style board: In progress, Delayed and Archive columns. */
export function TodoLinearBoard({
  todos,
  activeTodoIds = [],
  onToggle,
  onStart,
}: {
  todos: TodoItem[];
  activeTodoIds?: string[];
  onToggle: (id: string) => void;
  onStart: (id: string) => void;
}) {
  const t = useTranslation();
  const tasks = todos.filter((todo) => todo.kind !== "update");
  const columns = [
    { id: "progress", label: t.notebook.inProgress, items: tasks.filter((todo) => !todo.completed && !todo.delayed) },
    { id: "delayed", label: t.notebook.delayed, items: tasks.filter((todo) => !todo.completed && todo.delayed) },
    { id: "archive", label: t.notebook.archive, items: tasks.filter((todo) => todo.completed) },
  ];

  return (
    <div className="todo-linear" role="list" aria-label={t.notebook.linearTab}>
      {columns.map((column) => (
        <section key={column.id} className={`todo-linear__column todo-linear__column--${column.id}`} aria-label={column.label}>
          <header className="todo-linear__head">
            <span className="todo-linear__dot" aria-hidden="true" />
            <h3>{column.label}</h3>
            <span>{column.items.length}</span>
          </header>
          <div className="todo-linear__cards">
            {column.items.length === 0 ? <p className="todo-linear__empty">—</p> : column.items.map((todo) => (
              <article key={todo.id} className="todo-linear__card" data-todo-id={todo.id}>
                <div className="todo-linear__card-head">
                  <button type="button" className={todo.completed ? "todo-linear__check todo-linear__check--done" : "todo-linear__check"}
                    aria-label={t.todo.actionOnTask(todo.completed ? t.todo.markIncomplete : t.todo.complete, todo.title)}
                    onClick={() => onToggle(todo.id)}>
                    {todo.completed && <Check size={11} />}
                  </button>
                  <span className="todo-linear__title">{todo.title}</span>
                </div>
                <div className="todo-linear__meta">
                  {formatRange(todo, t.notebook.dateRange) && <span><Clock3 size={10} />{formatRange(todo, t.notebook.dateRange)}</span>}
                  {!todo.completed && <button type="button" className="todo-linear__start" aria-pressed={activeTodoIds.includes(todo.id)}
                    aria-label={t.todo.actionOnTask(activeTodoIds.includes(todo.id) ? t.todo.stop : t.todo.start, todo.title)} onClick={() => onStart(todo.id)}>
                    {activeTodoIds.includes(todo.id) ? <Square size={11} /> : <Play size={11} />}
                  </button>}
                </div>
              </article>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
