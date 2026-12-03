export type TodoPageMode = "today" | "daily" | "upcoming" | "calendar" | "linear";

/** Optional wall-clock times on the task's local start and end dates. */
export type TodoClock = { startTime?: string; endTime?: string };

export type TodoItem = TodoClock & {
  id: string;
  title: string;
  completed: boolean;
  remindAt?: number;
  createdAt: number;
  /** Local start date of a task carried across days; absent on ordinary same-day todos. */
  startDate?: string;
  /** Inclusive local end date for a task that spans several days. */
  endDate?: string;
  /** Carried over from an earlier day unfinished; shown as delayed. */
  delayed?: boolean;
  /** The update reminder, derived from the updater state and never stored. */
  kind?: "update";
};

/** A todo planned for a later day; it joins that day's list when the day arrives. */
export type ScheduledTodo = TodoClock & {
  id: string;
  title: string;
  /** Local start date, YYYY-MM-DD. */
  date: string;
  /** Optional inclusive end date for a task spanning several days. */
  endDate?: string;
  createdAt: number;
  remindAt?: number;
};

export type TodoArchive = {
  date: string;
  todos: TodoItem[];
  dailyNote: string;
  savedAt: number;
  savedToDisk: boolean;
  filePath?: string;
};

export type SaveState = "idle" | "saving" | "saved" | "needs-path" | "error";
export type SavePathState = "idle" | "saved";
