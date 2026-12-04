import { useLocale, useTranslation } from "../../i18n";
import type { WorkbuddyUsage } from "./api";
import { QuotaRings } from "./QuotaRings";

export function WorkbuddyQuotaRing({ usage, now, state }: { usage: WorkbuddyUsage; now: number; state?: string }) {
  const text = useTranslation().agent.usage;
  const { locale } = useLocale();
  const format = new Intl.NumberFormat(locale, { maximumFractionDigits: 4 });
  const remaining = format.format(usage.remaining);
  const total = format.format(usage.total);
  const left = usage.total > 0 ? Math.min(100, 100 * (usage.remaining / usage.total)) : null;
  const minutes = Math.max(0, Math.floor((now - usage.updatedAt) / 60_000));
  const details = [text.workbuddy.balance(remaining, total), ...(left === null ? [] : [text.workbuddy.percent(Math.round(left))])];
  const updated = text.updated(text.updatedAgo(minutes), text.workbuddy.source);
  return (
      <span className="agent-quota__agent agent-quota__agent--workbuddy" role="group"
        aria-label={[state, text.workbuddy.label, ...details, updated].filter(Boolean).join(" · ")}>
        <QuotaRings outer={left} inner={left} provider="workbuddy" hints={state ? [state, text.workbuddy.credits(remaining)] : [text.workbuddy.credits(remaining)]} />
      </span>
  );
}
