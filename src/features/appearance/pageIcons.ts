import { Activity, Battery, Bot, Clipboard, FolderInput, History, ListChecks, Music2, Timer, type LucideIcon } from "lucide-react";
import type { PageDot } from "./types";

export const PAGE_ICONS: Record<PageDot, LucideIcon> = {
  todo: ListChecks,
  music: Music2,
  clipboard: Clipboard,
  shelf: FolderInput,
  translation: Bot,
  battery: Battery,
  offWorkCountdown: Timer,
  history: History,
  performance: Activity,
};
