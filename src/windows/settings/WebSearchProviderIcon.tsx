import type { SearchProvider } from "../../features/web-search/settings";
import brave from "../../assets/web-search/brave.svg?url";
import deepseek from "../../assets/web-search/deepseek.svg?url";
import tavily from "../../assets/web-search/tavily.ico?url";
import firecrawl from "../../assets/web-search/firecrawl.ico?url";
import "./WebSearchProviderIcon.css";

const icons: Record<SearchProvider, string> = { brave, deepseek, tavily, firecrawl };

export function WebSearchProviderIcon({ provider }: { provider: SearchProvider }) {
  return <span className="web-search-provider-icon" data-provider={provider} aria-hidden="true">
    <img src={icons[provider]} alt="" decoding="async" />
  </span>;
}
