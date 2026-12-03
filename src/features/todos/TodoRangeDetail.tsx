import { useMemo } from "react";
import { useTranslation } from "../../i18n";
import { dayHeading, rangeTotals, type CalendarRangeDay } from "./calendar";
import type { CalendarTodo } from "./calendar";
import { todoClockLabel } from "./schedule";
import "./TodoRangeDetail.css";

/** A read-only date-range view: each day's tasks and daily note, grouped by date. */
export function TodoRangeDetail({
  start,
  end,
  today,
  days,
  notes,
}: {
  start: string;
  end: string;
  today: string;
  days: CalendarRangeDay[];
  notes?: Map<string, string>;
}) {
  const t = useTranslation();
  const totals = useMemo(() => rangeTotals(days), [days]);
  const formats = useMemo(() => ({
    date: new Intl.DateTimeFormat(t.localeTag, { year: "numeric", month: "short", day: "numeric" }),
    weekday: new Intl.DateTimeFormat(t.localeTag, { weekday: "short" }),
  }), [t.localeTag]);
  const label = (date: string) => {
    const parsed = new Date(`${date}T00:00:00`);
    if (Number.isNaN(parsed.getTime())) return date;
    return `${formats.date.format(parsed)} ${formats.weekday.format(parsed)}`;
  };

  return (
    <section className="todo-range-detail" aria-label={`${label(start)} – ${label(end)}`}>
      <header className="todo-range-detail__header">
        <h3 className="todo-range-detail__title">
          <time dateTime={start}>{label(start)}</time>
          <span aria-hidden="true"> – </span>
          <time dateTime={end}>{label(end)}</time>
        </h3>
        <span className="todo-range-detail__summary">{t.notebook.doneOf(totals.done, totals.total)}</span>
      </header>
      {days.length === 0 ? <p className="todo-range-detail__empty">{t.notebook.noTodosOnDay}</p> : (
        <div className="todo-range-detail__body">
          {days.map((day) => {
            const note = notes?.get(day.date)?.trim();
            return (
              <section key={day.date} className="todo-range-detail__day" aria-label={dayHeading(day.date, today, t.notebook)}>
                <h4 className="todo-range-detail__date">{dayHeading(day.date, today, t.notebook)}</h4>
                <ul className="todo-range-detail__items">
                  {day.items.map((item: CalendarTodo) => (
                    <li key={item.id} className={item.completed ? "todo-range-detail__item todo-range-detail__item--done" : "todo-range-detail__item"}>
                      <span aria-hidden="true">{item.completed ? "✓" : "○"}</span>
                      <span>{[todoClockLabel(item), item.title].filter(Boolean).join(" · ")}</span>
                    </li>
                  ))}
                </ul>
                {note ? <p className="todo-range-detail__note">{note}</p> : null}
              </section>
            );
          })}
        </div>
      )}
    </section>
  );
}
