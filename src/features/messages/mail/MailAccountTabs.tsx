import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, Ellipsis, Plus } from "lucide-react";
import { useTranslation } from "../../../i18n";
import { getLocalDateString } from "../../../utils/date";
import { mailBadgeCount } from "../messagePreview";
import type { MailSnapshot } from "./api";
import { MAX_MAIL_ACCOUNTS } from "./mailAccounts";
import { maskMailbox } from "./mailDomain";
import "./MailAccountTabs.css";

export function MailAccountTabs({ mailboxes, selected, busy, onSelect, onAdd, unreadCount, controls }: {
  mailboxes: MailSnapshot[];
  selected: MailSnapshot;
  busy: boolean;
  onSelect: (email: string) => void;
  onAdd?: () => void;
  unreadCount: (mailbox: MailSnapshot) => number;
  controls?: ReactNode;
}) {
  const { mail, localeTag } = useTranslation();
  const entries = mailboxes.flatMap((mailbox) => mailbox.email ? [{
    email: mailbox.email, masked: maskMailbox(mailbox.email),
    status: mailbox.status, count: unreadCount(mailbox),
  }] : []);
  const rows = entries.map((entry, index) => ({
    ...entry, label: entries.some((other) => other.email !== entry.email && other.masked === entry.masked)
      ? `${entry.masked} (${index + 1})` : entry.masked,
  }));
  const active = rows.find((row) => row.email === selected.email);
  const ordered = active ? [active, ...rows.filter((row) => row !== active)] : rows;
  const showAdd = Boolean(onAdd && mailboxes.length < MAX_MAIL_ACCOUNTS);
  const lane = useRef<HTMLDivElement>(null);
  const measure = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDetailsElement>(null);
  const [visibleCount, setVisibleCount] = useState(1);
  const sizeKey = JSON.stringify(ordered.map(({ label, count }) => [label, mailBadgeCount(count)]));

  useLayoutEffect(() => {
    const slot = lane.current;
    const probe = measure.current;
    if (!slot || !probe) return;
    const update = () => {
      const gap = Number.parseFloat(getComputedStyle(probe).columnGap) || 0;
      const sizes = Array.from(probe.children, (child) => (child as HTMLElement).offsetWidth + gap);
      const add = showAdd ? sizes.pop() ?? 0 : 0;
      const more = sizes.pop() ?? 0;
      const capacity = slot.clientWidth + gap;
      if (sizes.reduce((total, size) => total + size, add) <= capacity) {
        setVisibleCount(sizes.length);
        return;
      }
      let used = add + more;
      let count = 0;
      for (const size of sizes) {
        if (used + size > capacity) break;
        used += size;
        count += 1;
      }
      setVisibleCount(Math.max(1, count));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(slot);
    observer.observe(probe);
    return () => observer.disconnect();
  }, [showAdd, sizeKey]);

  const hidden = ordered.slice(visibleCount);
  const timestamp = selected.lastSyncedAt === null ? null : new Date(selected.lastSyncedAt);
  const syncedToday = timestamp && getLocalDateString(timestamp) === getLocalDateString();
  const syncTime = timestamp?.toLocaleString(localeTag, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  const contents = ({ status, label, count }: typeof ordered[number]) => <>
    <span className="message-status" data-state={status} aria-hidden="true" />
    <span className="qq-mail-account__email">{label}</span>
    {count > 0 && <span className="message-source-count">{mailBadgeCount(count)}</span>}
  </>;
  const moreIcon = <><Ellipsis size={16} aria-hidden="true" /><ChevronDown size={10} aria-hidden="true" /></>;
  const addIcon = <Plus size={13} aria-hidden="true" />;

  return (
    <div className="qq-mail-accounts">
      <div ref={lane} className="qq-mail-accounts__tabs" role="group" aria-label={mail.accounts}>
        {ordered.slice(0, visibleCount).map((row) => (
          <button key={row.email} type="button" className="qq-mail-account" aria-pressed={row === active}
            aria-description={mail.status[row.status]} title={row.label} onClick={() => onSelect(row.email)}>{contents(row)}</button>
        ))}
        {hidden.length > 0 && (
          <details ref={menu} className="qq-mail-accounts__more" onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
          }} onKeyDown={(event) => {
            if (event.key !== "Escape" || !event.currentTarget.open) return;
            event.stopPropagation();
            event.currentTarget.open = false;
            event.currentTarget.querySelector("summary")?.focus();
          }}>
            <summary className="qq-mail-account qq-mail-account--icon" aria-label={mail.moreAccounts(hidden.length)} title={mail.moreAccounts(hidden.length)}>{moreIcon}</summary>
            <div className="qq-mail-accounts__menu">
              {hidden.map((row) => <button key={row.email} type="button" className="qq-mail-account"
                aria-description={mail.status[row.status]} title={row.label} onClick={() => {
                  if (menu.current) menu.current.open = false;
                  onSelect(row.email);
                  requestAnimationFrame(() => lane.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus());
                }}>{contents(row)}</button>)}
            </div>
          </details>
        )}
        {showAdd && <button type="button" className="qq-mail-account qq-mail-account--icon" aria-label={mail.addInSettings}
          title={mail.addInSettings} disabled={busy} onClick={onAdd}>{addIcon}</button>}
        <div className="qq-mail-accounts__probe" aria-hidden="true">
          <div ref={measure} className="qq-mail-accounts__measure">
            {ordered.map((row) => <span key={row.email} className="qq-mail-account">{contents(row)}</span>)}
            <span className="qq-mail-account qq-mail-account--icon">{moreIcon}</span>
            {showAdd && <span className="qq-mail-account qq-mail-account--icon">{addIcon}</span>}
          </div>
        </div>
      </div>
      <div className="qq-mail-accounts__right">
        <div className="qq-mail-accounts__status" role="status" title={syncTime}>
          <span className="message-source-health__badge" data-live={selected.status === "connected"}
            title={[mail.status[selected.status], syncTime].filter(Boolean).join(" · ")}>{mail.status[selected.status]}</span>
          {selected.syncing ? <span>{mail.syncing}</span> : timestamp &&
            <time dateTime={timestamp.toISOString()}>{syncedToday ? mail.syncedToday : syncTime}</time>}
        </div>
        {controls}
      </div>
    </div>
  );
}
