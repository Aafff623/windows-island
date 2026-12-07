import { ArrowUpRight, Settings2 } from "lucide-react";
import { useTranslation } from "../../i18n";
import "./MessageSourceActions.css";

export function MessageSourceActions({ onOpen, onConfigure, opening = false, disabled = false }: {
  onOpen: () => void;
  onConfigure?: () => void;
  opening?: boolean;
  disabled?: boolean;
}) {
  const t = useTranslation();
  return <div className="message-source-actions">
    <button className="message-action" type="button" disabled={disabled || opening} onClick={onOpen}>
      <ArrowUpRight size={14} aria-hidden="true" />{opening ? t.messages.client.opening : t.messages.open}
    </button>
    {onConfigure && <button className="message-action" type="button" disabled={disabled} onClick={onConfigure}>
      <Settings2 size={14} aria-hidden="true" />{t.messages.configure}
    </button>}
  </div>;
}
