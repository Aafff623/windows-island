import { useTranslation } from "../../i18n";
import type { SettingsCategory } from "./categories";

/** A page's name in the sidebar and above the page. */
export function useCategoryTitle() {
  const text: object = useTranslation().settings.categories;
  return (category: SettingsCategory) => {
    const label = (text as Record<string, unknown>)[category];
    return typeof label === "string" ? label : "";
  };
}
