import { useState } from "react";
import { ArrowLeft, ArrowUpRight, Boxes, Cloud, Search, Server, SlidersHorizontal } from "lucide-react";
import { LOCAL_PROVIDER_IDS, PROVIDER_PRESETS, type ProviderPreset } from "../../features/ai/providers";
import { useTranslation } from "../../i18n";
import "./LlmProviderCatalog.css";

const categories = ["all", "vendors", "gateways", "local"] as const;
const gateways = new Set(["openrouter", "siliconflow"]);

function categoryOf(preset: ProviderPreset) {
  if (LOCAL_PROVIDER_IDS.has(preset.id)) return "local";
  return gateways.has(preset.id) ? "gateways" : "vendors";
}

export function LlmProviderCatalog({ onPick, onBack }: {
  onPick: (preset: ProviderPreset) => void;
  onBack: () => void;
}) {
  const t = useTranslation().translator;
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<(typeof categories)[number]>("all");
  const labels = { all: t.catalogAll, vendors: t.catalogVendors, gateways: t.catalogGateways, local: t.catalogLocal };
  const needle = query.trim().toLowerCase();
  const custom = PROVIDER_PRESETS.find((preset) => preset.id === "custom");
  const results = PROVIDER_PRESETS.filter((preset) => preset.id !== "custom"
    && `${preset.name} ${preset.id} ${preset.baseUrl}`.toLowerCase().includes(needle));
  const shown = results.filter((preset) => category === "all" || categoryOf(preset) === category);
  const showCustom = category === "all" && (!needle || `${t.providers.custom} custom`.toLowerCase().includes(needle));

  return (
    <section className="llm-catalog" aria-label={t.addProvider}>
      <header className="llm-catalog__heading">
        <button className="llm-catalog__back" type="button" aria-label={t.cancel} onClick={onBack}><ArrowLeft size={18} /></button>
        <h2>{t.addProvider}</h2>
      </header>
      <label className="llm-catalog__search">
        <Search size={17} aria-hidden="true" />
        <input type="search" autoFocus value={query} onChange={(event) => setQuery(event.currentTarget.value)}
          aria-label={t.catalogSearch} placeholder={t.catalogSearch} />
      </label>
      <div className="llm-catalog__filters" role="group" aria-label={t.preset}>
        {categories.map((item) => (
          <button type="button" key={item} aria-pressed={item === category} onClick={() => setCategory(item)}>
            {labels[item]} <small>{item === "all" ? results.length : results.filter((preset) => categoryOf(preset) === item).length}</small>
          </button>
        ))}
      </div>
      {showCustom && custom && (
        <button type="button" className="llm-catalog__custom" onClick={() => onPick(custom)}>
          <span className="llm-catalog__mark"><SlidersHorizontal size={18} aria-hidden="true" /></span>
          <span><strong>{t.providers.custom}</strong><small>{t.catalogCustomHint}</small></span>
          <ArrowUpRight size={16} aria-hidden="true" />
        </button>
      )}
      {shown.length > 0 ? <div className="llm-catalog__grid">
        {shown.map((preset) => {
          const group = categoryOf(preset);
          const Icon = group === "local" ? Server : group === "gateways" ? Boxes : Cloud;
          return (
            <button type="button" className="llm-catalog__card" key={preset.id} onClick={() => onPick(preset)}>
              <span className="llm-catalog__mark" data-group={group}><Icon size={18} aria-hidden="true" /></span>
              <span><strong>{preset.name}</strong><small>{new URL(preset.baseUrl).host}</small></span>
            </button>
          );
        })}
      </div> : !showCustom && <p className="llm-catalog__empty" role="status">{t.catalogEmpty}</p>}
    </section>
  );
}
