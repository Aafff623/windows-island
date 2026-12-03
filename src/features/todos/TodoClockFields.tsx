import { Clock3 } from "lucide-react";
import { useTranslation } from "../../i18n";
import type { TodoClock } from "./types";
import "./TodoClockFields.css";

export function TodoClockFields({ value, onChange, sameDay }: {
  value: TodoClock;
  onChange: (clock: TodoClock) => void;
  sameDay: boolean;
}) {
  const t = useTranslation().notebook;
  return (
    <details className="todo-clock-fields">
      <summary aria-label={t.taskTimes}><Clock3 size={14} aria-hidden="true" /></summary>
      <div>
        <label>{t.startTime}<input type="time" value={value.startTime ?? ""}
          onChange={(event) => onChange({ ...value, startTime: event.currentTarget.value })} /></label>
        <label>{t.endTime}<input type="time" value={value.endTime ?? ""} min={sameDay ? value.startTime : undefined}
          onChange={(event) => onChange({ ...value, endTime: event.currentTarget.value })} /></label>
      </div>
    </details>
  );
}
