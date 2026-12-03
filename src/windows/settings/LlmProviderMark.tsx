import { Cpu } from "lucide-react";
import "./LlmProviderMark.css";

const logos = import.meta.glob<string>("../../assets/llm-providers/*.{svg,png,jpg,webp}", {
  eager: true,
  import: "default",
  query: "?url&no-inline",
});

export function LlmProviderMark({ icon }: { icon?: string }) {
  const source = icon && logos[`../../assets/llm-providers/${icon}`];
  const tile = Boolean(icon && /\.(png|jpg|webp)$/i.test(icon));
  return (
    <span className="llm-provider-mark" data-tile={tile} aria-hidden="true">
      {source ? <img src={source} alt="" loading="lazy" decoding="async" /> : <Cpu size={17} strokeWidth={1.6} />}
    </span>
  );
}
