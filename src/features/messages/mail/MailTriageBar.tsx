import { Sparkles } from "lucide-react";
import { useTranslation } from "../../../i18n";
import { SelectControl } from "../../../components/controls/SelectControl";
import { MAIL_RANGES, type MailRange } from "./mailTriage";
import type { MailController } from "./useMail";

export function MailTriageBar({ range, onRange, triage }: {
  range: MailRange;
  onRange: (range: MailRange) => void;
  triage: MailController["triage"];
}) {
  const t = useTranslation().mail.triage;
  return (
    <div className="qq-mail-filters">
      <div className="qq-mail-filters__ranges">
        <SelectControl value={range} onChange={onRange} ariaLabel={t.range}
          options={MAIL_RANGES.map((value) => ({ value, label: t.ranges[value] }))} />
      </div>
      <details className="qq-mail-filters__triage">
        <summary data-active={triage.active} aria-label={t.assistant} title={t.assistant}>
          <Sparkles size={13} aria-hidden="true" /><span>{t.assistant}</span>
        </summary>
        <div className="qq-mail-filters__popover">
          {triage.providerLabel ? (
            <>
              <strong>{triage.providerLabel}</strong>
              <p>{t.consent}</p>
              <button className="message-action" type="button" role="switch" aria-checked={triage.active} onClick={triage.toggle}>
                {triage.active ? t.disable : t.enable}
              </button>
            </>
          ) : <p>{t.needsProvider}</p>}
          {triage.pending && <p role="status">{t.pending}</p>}
          {triage.failed && <p role="status">{t.failed}</p>}
        </div>
      </details>
    </div>
  );
}
