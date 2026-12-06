import { useEffect, useRef, type ReactNode } from "react";
import { Activity, Bot, BrainCircuit, FolderInput, Globe, ListTodo, MessageCircle, MessagesSquare, Network, Palette, Plug, SlidersHorizontal, type LucideIcon } from "lucide-react";
import { useTranslation } from "../../i18n";
import { settingsGroups, type SettingsCategory } from "./categories";
import { useCategoryTitle } from "./useCategoryTitle";
import "./SettingsSidebar.css";

const CATEGORY_ICONS: Record<SettingsCategory, LucideIcon> = {
  general: SlidersHorizontal,
  appearance: Palette,
  network: Network,
  messages: MessageCircle,
  performance: Activity,
  todos: ListTodo,
  translation: Bot,
  llm: BrainCircuit,
  webSearch: Globe,
  transfer: FolderInput,
  agents: MessagesSquare,
  agentConnect: Plug,
};

/** The settings page list: icon and name per page, grouped by a gap rather than headings. */
export function SettingsSidebar({
  category,
  onCategoryChange,
  searchField,
}: {
  category: SettingsCategory;
  onCategoryChange: (category: SettingsCategory) => void;
  /** The search field above the page list, when the host offers settings search. */
  searchField?: ReactNode;
}) {
  const t = useTranslation();
  const text = t.settings.categories;
  const categoryTitle = useCategoryTitle();
  const groups = settingsGroups();
  const listRef = useRef<HTMLDivElement>(null);
  // The list can outgrow a short window or the island; keep the open page in sight.
  useEffect(() => {
    listRef.current?.querySelector(".settings-sidebar__item--active")?.scrollIntoView({ block: "nearest" });
  }, [category]);

  const item = (entry: SettingsCategory) => {
    const Icon = CATEGORY_ICONS[entry];
    const label = categoryTitle(entry);
    const isActive = entry === category;
    return (
      <li key={entry}>
        <button
          className={`settings-sidebar__item${isActive ? " settings-sidebar__item--active" : ""}`}
          type="button"
          aria-current={isActive ? "page" : undefined}
          aria-label={label}
          data-category={entry}
          onClick={() => onCategoryChange(entry)}
        >
          <Icon size={16} strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />
          <span>{label}</span>
        </button>
      </li>
    );
  };

  return (
    <nav className="settings-sidebar" aria-label={text.label}>
      {searchField}
      <div className="settings-sidebar__list" ref={listRef}>
        {groups.map((group) => (
          <section
            className="settings-sidebar__group"
            key={group.label}
            aria-label={text.groups[group.label]}
          >
            <ul>{group.categories.map(item)}</ul>
          </section>
        ))}
      </div>
    </nav>
  );
}
