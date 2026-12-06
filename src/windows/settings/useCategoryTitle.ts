import { useTranslation } from "../../i18n";
import type { SettingsCategory } from "./categories";

/** A page's name in the sidebar and above the page. */
export function useCategoryTitle() {
  const translation = useTranslation();
  const text: object = translation.settings.categories;
  return (category: SettingsCategory) => {
    if (category === "performance") return translation.performance.title;
    const label = (text as Record<string, unknown>)[category];
    return typeof label === "string" ? label : "";
  };
}
