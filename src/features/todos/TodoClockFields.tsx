import { useLayoutEffect, useRef, type ReactNode } from "react";
import { CalendarClock, Clock3 } from "lucide-react";
import { holdIslandPicker } from "../../lib/islandPicker";
import { useTranslation } from "../../i18n";
import type { TodoClock } from "./types";
import "./TodoClockFields.css";

export function TodoClockFields({ value, onChange, sameDay, dateFields, hasDateValues = false }: {
  value: TodoClock;
  onChange: (clock: TodoClock) => void;
  sameDay: boolean;
  dateFields?: ReactNode;
  hasDateValues?: boolean;
}) {
  const t = useTranslation().notebook;
  const details = useRef<HTMLDetailsElement>(null);
  const configured = hasDateValues || Boolean(value.startTime || value.endTime);
  const label = dateFields ? `${t.endDate} · ${t.taskTimes}` : t.taskTimes;

  useLayoutEffect(() => {
    const element = details.current;
    if (!element) return;
    let release: (() => void) | undefined;
    const sync = () => {
      if (element.open && !release) release = holdIslandPicker();
      if (!element.open && release) {
        release();
        release = undefined;
      }
    };
    const closeOutside = (event: PointerEvent) => {
      if (!element.contains(event.target as Node)) element.open = false;
    };
    const island = element.closest(".island");
    const observer = new MutationObserver(() => {
      if (!island?.classList.contains("island--expanded")) element.open = false;
    });
    if (island) observer.observe(island, { attributes: true, attributeFilter: ["class"] });
    element.addEventListener("toggle", sync);
    document.addEventListener("pointerdown", closeOutside, true);
    return () => {
      observer.disconnect();
      release?.();
      element.removeEventListener("toggle", sync);
      document.removeEventListener("pointerdown", closeOutside, true);
    };
  }, []);

  return (
    <details ref={details} className="todo-clock-fields" data-configured={configured} onKeyDown={(event) => {
      if (event.key !== "Escape" || !event.currentTarget.open) return;
      event.stopPropagation();
      event.currentTarget.open = false;
      event.currentTarget.querySelector("summary")?.focus();
    }}>
      <summary aria-label={label}>{dateFields ? <CalendarClock size={14} aria-hidden="true" /> : <Clock3 size={14} aria-hidden="true" />}</summary>
      <div>
        {dateFields}
        <label>{t.startTime}<input type="time" value={value.startTime ?? ""}
          onChange={(event) => onChange({ ...value, startTime: event.currentTarget.value })} /></label>
        <label>{t.endTime}<input type="time" value={value.endTime ?? ""} min={sameDay ? value.startTime : undefined}
          onChange={(event) => onChange({ ...value, endTime: event.currentTarget.value })} /></label>
      </div>
    </details>
  );
}
