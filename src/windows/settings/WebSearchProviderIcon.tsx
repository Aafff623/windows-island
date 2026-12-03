import type { SearchProvider } from "../../features/web-search/settings";
import "./WebSearchProviderIcon.css";

const icons = import.meta.glob<string>("../../assets/web-search/*.{svg,ico,png}", {
  eager: true, import: "default", query: "?url&no-inline",
});

export function WebSearchProviderIcon({ provider }: { provider: SearchProvider }) {
  const candidates = provider === "deepseek"
    ? ["deepseek.svg"]
    : `${provider}.ico` in icons
      ? [`${provider}.ico`]
      : ["brave.svg"];
  const file = candidates.find((name) => `../../assets/web-search/${name}` in icons);
  const source = file ? icons[`../../assets/web-search/${file}`] : "";
  return <span className="web-search-provider-icon" data-provider={provider} aria-hidden="true">
    {source ? <img src={source} alt="" decoding="async" /> : provider.slice(0, 1).toUpperCase()}
  </span>;
}
