import { useTranslation } from "../../../i18n";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowUpRight, CheckCheck, Flag, KeyRound, LoaderCircle, MailCheck, Power, RefreshCw, Settings2 } from "lucide-react";
import createDOMPurify from "dompurify";
import { MessageSourceIcon } from "../MessageSourceIcon";
import { MessageSourceActions } from "../MessageSourceActions";
import type { MailMessage, MailSnapshot } from "./api";
import { MailAccountTabs } from "./MailAccountTabs";
import { MailAttachments } from "./MailAttachments";
import { MailOtpCode } from "./MailOtpCode";
import { MailTriageBar } from "./MailTriageBar";
import { groupMail, type MailRange } from "./mailTriage";
import { ALL_MAIL_ACCOUNTS, canRefreshMailbox } from "./mailAccounts";
import { mailProvider, maskMailbox, type MailProvider } from "./mailDomain";
import { MAIL_OTP_ENABLED } from "../../releaseFlags.ts";
import "./MailPanel.css";
import { EMPTY_MAIL_SNAPSHOT, type MailController } from "./useMail";

const mailPurifier = createDOMPurify();
const LOCAL_IMAGE = /^data:image\/(?:png|jpe?g|gif|webp|bmp|avif|x-icon|vnd\.microsoft\.icon);base64,[a-z0-9+/]+={0,2}$/i;
const CSS_LENGTH = /^\s*(\d+(?:\.\d+)?)(px|%)?\s*$/i;
function styleLength(style: string, property: "width" | "height") {
  const match = new RegExp(`(?:^|;)\\s*${property}\\s*:\\s*([^;!]+)`, "i").exec(style);
  const length = match ? CSS_LENGTH.exec(match[1]) : null;
  if (!length) return null;
  return length[2] === "%" ? `${length[1]}%` : String(Math.round(Number(length[1])));
}
// 只有「多行多列、首行是表头」的表才算数据表，图表和布局表不再画满屏灰格子。
function markDataTables(html: string) {
  const template = document.createElement("template");
  template.innerHTML = html;
  for (const table of Array.from(template.content.querySelectorAll("table"))) {
    const rows = Array.from(table.rows);
    if (rows.length < 2 || rows[0].cells.length < 2) continue;
    if (!rows.every((row) => row.cells.length >= 2)) continue;
    if (!Array.from(rows[0].cells).every((cell) => cell.tagName === "TH")) continue;
    table.setAttribute("data-mail-table", "data");
  }
  return template.innerHTML;
}

export function sanitizeMailHtml(content: string) {
  const inert = document.createElement("template");
  const body = inert.content.appendChild(document.createElement("div"));
  body.innerHTML = content;
  for (const image of body.querySelectorAll("img")) {
    if (!LOCAL_IMAGE.test(image.getAttribute("src") ?? "")) {
      image.remove();
      continue;
    }
    const style = image.getAttribute("style") ?? "";
    for (const property of ["width", "height"] as const) {
      const length = styleLength(style, property);
      if (length !== null) image.setAttribute(property, length);
    }
  }
  mailPurifier.sanitize(body, {
    IN_PLACE: true,
    ALLOWED_TAGS: ["p", "br", "div", "span", "h1", "h2", "h3", "h4", "strong", "b", "em", "i", "u", "s", "blockquote", "pre", "code", "ul", "ol", "li", "table", "thead", "tbody", "tfoot", "tr", "th", "td", "a", "hr", "img"],
    ALLOWED_ATTR: ["href", "title", "colspan", "rowspan", "src", "alt", "width", "height"],
    FORBID_TAGS: ["template"],
    ALLOWED_URI_REGEXP: /^(?:https?:|data:image\/)/i,
    // 自定义地址白名单会套用到所有非"地址安全"的属性上：不登记的话 width="24"、colspan="2" 这些数字
    // 都过不了白名单被删掉，图片只能按原图尺寸铺开。
    ADD_URI_SAFE_ATTR: ["width", "height", "colspan", "rowspan"],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
  });
  return markDataTables(body.innerHTML);
}

export { useMail } from "./useMail";
export type { MailController };

function formatMailTime(time: number, locale: string) {
  return new Date(time).toLocaleString(locale, { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function MailSourcePanel({ source, controller, navigation, onOpenSettings }: {
  source: MailProvider;
  controller: MailController;
  navigation: ReactNode;
  onOpenSettings?: () => void;
}) {
  const mailboxes = useMemo(() => controller.mailboxes.filter((mailbox) => mailbox.email && mailProvider(mailbox.email) === source), [controller.mailboxes, source]);
  const allSelected = controller.snapshot.email === ALL_MAIL_ACCOUNTS && mailboxes.length > 1;
  const allSnapshot = useMemo<MailSnapshot>(() => ({
    revision: 0,
    email: ALL_MAIL_ACCOUNTS,
    configured: mailboxes.some((mailbox) => mailbox.configured),
    enabled: mailboxes.some((mailbox) => mailbox.enabled),
    syncing: mailboxes.some((mailbox) => mailbox.syncing),
    status: mailboxes.some((mailbox) => mailbox.status === "connected") ? "connected"
      : mailboxes.find((mailbox) => mailbox.status === "authRequired")?.status
        ?? mailboxes.find((mailbox) => mailbox.status === "error")?.status
        ?? mailboxes[0]?.status ?? "disconnected",
    unreadCount: mailboxes.reduce((total, mailbox) => total + (mailbox.enabled ? mailbox.unreadCount ?? 0 : 0), 0),
    items: mailboxes.flatMap((mailbox) => mailbox.items.map((item) => ({ ...item, account: mailbox.email ?? undefined }))),
    lastSyncedAt: mailboxes.reduce<number | null>((latest, mailbox) => mailbox.lastSyncedAt === null ? latest : Math.max(latest ?? 0, mailbox.lastSyncedAt), null),
    error: mailboxes.find((mailbox) => mailbox.error)?.error ?? null,
  }), [mailboxes]);
  const selected = allSelected ? allSnapshot : mailboxes.find((mailbox) => mailbox.email === controller.snapshot.email) ?? mailboxes[0] ?? EMPTY_MAIL_SNAPSHOT;
  const { selectMailbox, snapshot: controllerSnapshot } = controller;
  useEffect(() => {
    if (!allSelected && selected.email && controllerSnapshot.email !== selected.email) selectMailbox(selected.email);
  }, [allSelected, controllerSnapshot.email, selectMailbox, selected.email]);
  const providerController = useMemo(() => ({
    ...controller,
    mailboxes,
    snapshot: selected,
    allSelected,
    recentUnreadTotal: mailboxes.reduce((total, mailbox) => total + controller.recentUnread(mailbox), 0),
    setEnabled: (enabled: boolean) => selected.email ? controller.mailboxSetEnabled(selected.email, enabled) : Promise.resolve(false),
    refresh: () => allSelected
      ? Promise.all(mailboxes.filter(canRefreshMailbox).map((mailbox) => controller.mailboxRefresh(mailbox.email)))
        .then((results) => results.length > 0 && results.every(Boolean))
      : selected.email ? controller.mailboxRefresh(selected.email) : Promise.resolve(false),
    openMail: () => controller.openMailFor(selected.email),
    readMail: (message: MailMessage, account?: string | null) => controller.readMail(message, account ?? selected.email),
  }), [allSelected, controller, mailboxes, selected]);
  return <MailPanel source={source} controller={providerController} navigation={navigation} onOpenSettings={onOpenSettings} />;
}

export function MailPanel({ source = "qqMail", controller, navigation, onRead, onBack, onOpenSettings }: {
  source?: MailProvider;
  controller: MailController;
  navigation: ReactNode;
  /** Opens the mail settings page, where mailboxes are added and re-authorized. */
  onOpenSettings?: () => void;
  onRead?: (message: MailMessage) => void;
  onBack?: () => void;
}) {
  const { snapshot, mailboxes, busy, actionError, setEnabled, refresh, openMail, selectMailbox, markAllRead } = controller;
  const allSelected = snapshot.email === ALL_MAIL_ACCOUNTS;
  const t = useTranslation();
  const [range, setRange] = useState<MailRange>("week");
  const [showPromotions, setShowPromotions] = useState(false);
  const error = actionError || snapshot.error;
  const listRef = useRef<HTMLDivElement>(null);
  const listScroll = useRef(0);
  const returnFocus = useRef<string | null>(null);
  const mailButtons = useRef(new Map<string, HTMLButtonElement>());
  const { selectedMail, content, reading, readError, readMail, closeReader, openLink, readerAccount, markRead } = controller;
  // The open mail as listed now, so the button goes once it is marked read here or elsewhere.
  const readerStillUnread = Boolean(selectedMail && mailboxes.find((mailbox) => mailbox.email === readerAccount)?.items.find((item) => item.id === selectedMail.id)?.unread);
  const html = useMemo(() => content?.contentType === "text/html" ? sanitizeMailHtml(content.content) : "", [content]);
  // React rewrites innerHTML when this prop object changes, even if the string is unchanged.
  // A global pointerup updates the island; keep the selected text nodes alive through it.
  const bodyHtml = useMemo(() => ({ __html: html }), [html]);
  const selectedMailId = selectedMail?.id;
  const readerRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const groups = groupMail(snapshot.items, range, Date.now(), (item) => controller.triage.priorityFor(item.account ?? snapshot.email, item));
  const { promotion, ...datedGroups } = groups;
  const groupKeys = ["important", "today", "yesterday", "week", "older", "undated"] as const;
  const visibleItems = [...Object.values(datedGroups).flat(), ...(showPromotions ? promotion : [])];
  const displayItem = (item: MailMessage, account?: string | null) => {
    const owner = account ?? item.account ?? snapshot.email;
    const messageKey = `${owner ?? ""}:${item.id}`;
    const important = controller.triage.priorityFor(owner, item) === "important";
    return (
      <article className={`qq-panel__item qq-mail-item${item.unread ? " qq-mail-item--unread" : ""}${important ? " qq-mail-item--important" : ""}`} key={messageKey} role="listitem">
        <button type="button" data-mail-id={item.id} ref={(button) => {
          if (button) mailButtons.current.set(messageKey, button);
          else mailButtons.current.delete(messageKey);
        }} onClick={() => { if (onRead) onRead(item); else void readMail(item, owner); }} aria-label={t.mail.readMessage(item.subject, item.unread)}>
          <div className="qq-panel__item-heading"><strong>{item.unread && <span className="qq-mail-unread-dot" aria-hidden="true" />}{important && <Flag size={12} aria-label={t.mail.triage.groups.important} />}<span>{item.sender}</span></strong>{allSelected && owner && <span className="qq-mail-item__account">{maskMailbox(owner)}</span>}{item.receivedAt !== null && <time dateTime={new Date(item.receivedAt).toISOString()}>{formatMailTime(item.receivedAt, t.localeTag)}</time>}</div>
          <p>{item.subject}</p>
        </button>
        {MAIL_OTP_ENABLED && item.otpCode && <div className="qq-mail-item__otp"><MailOtpCode code={item.otpCode}
          copied={controller.copiedOtp === item.otpCode} onCopy={controller.copyOtp} /></div>}
      </article>
    );
  };

  // 远程图可能失效或被 CDN 拒绝，出错时就地隐藏，避免正文里出现裂图占位
  useEffect(() => {
    const node = bodyRef.current;
    if (!node) return;
    const hideBrokenImage = (event: Event) => {
      if (event.target instanceof HTMLImageElement) event.target.style.display = "none";
    };
    node.addEventListener("error", hideBrokenImage, true);
    return () => node.removeEventListener("error", hideBrokenImage, true);
  }, [html]);
  useLayoutEffect(() => {
    if (!selectedMailId && listRef.current) {
      listRef.current.scrollTop = listScroll.current;
      if (returnFocus.current) {
        mailButtons.current.get(returnFocus.current)?.focus({ preventScroll: true });
        returnFocus.current = null;
      }
    }
    if (selectedMailId && readerRef.current) { returnFocus.current = `${readerAccount ?? ""}:${selectedMailId}`; readerRef.current.scrollTop = 0; readerRef.current.focus(); }
  }, [selectedMailId, readerAccount]);


  if (selectedMail) return (
    <section className="qq-panel qq-mail-panel" aria-label={t.mail.reader}>
      <header className="qq-panel__header">
        <button className="message-action qq-mail-back" type="button" onClick={onBack ?? closeReader}><ArrowLeft size={15} strokeWidth={1.8} />{t.mail.back}</button>
        <div className="qq-panel__toolbar qq-mail-reader__actions">
        {readerStillUnread ? <button className="message-action" type="button" disabled={busy} onClick={() => { if (readerAccount && selectedMail) void markRead(readerAccount, selectedMail.id); }}><MailCheck size={14} strokeWidth={1.8} />{t.mail.markRead}</button> : null}
        <button className="message-action" type="button" onClick={() => void openMail()}>{t.mail.openWeb}<ArrowUpRight size={14} strokeWidth={1.8} /></button>
        </div>
      </header>
      {actionError && <p className="qq-panel__error" role="alert">{actionError}</p>}
      <div className="qq-mail-reader" ref={readerRef} tabIndex={-1} aria-label={t.mail.body} aria-busy={reading}>
        <h2 className="qq-mail-reader__subject">{selectedMail.subject}</h2>
        <div className="qq-mail-reader__meta"><span>{selectedMail.sender}</span>{selectedMail.receivedAt !== null && <time dateTime={new Date(selectedMail.receivedAt).toISOString()}>{formatMailTime(selectedMail.receivedAt, t.localeTag)}</time>}</div>
        {MAIL_OTP_ENABLED && selectedMail.otpCode && <MailOtpCode code={selectedMail.otpCode} copied={controller.copiedOtp === selectedMail.otpCode} onCopy={controller.copyOtp} />}
        {reading ? <div className="qq-mail-reader__state" role="status"><LoaderCircle size={19} className="qq-mail-spinning" />{t.mail.loading}</div>
          : readError ? <div className="qq-mail-reader__state"><p className="qq-panel__error" role="alert">{readError}</p><button className="message-action" type="button" onClick={() => void readMail(selectedMail)}><RefreshCw size={14} />{t.common.retry}</button></div>
          : content?.contentType === "text/html" ? <div className="qq-mail-body" ref={bodyRef} onClick={(event) => {
              const link = event.target instanceof Element ? event.target.closest("a") : null;
              if (!link) return;
              event.preventDefault();
              if (window.getSelection()?.toString()) return;
              if (link.getAttribute("href")) void openLink(link.getAttribute("href")!);
            }}>{html ? <div dangerouslySetInnerHTML={bodyHtml} /> : <p>{t.mail.emptyHtml}</p>}</div>
          : <div className="qq-mail-body qq-mail-body--text">{content?.content || t.mail.emptyText}</div>}
      </div>
      {content && readerAccount ? <MailAttachments key={content.id} account={readerAccount} messageId={content.id} attachments={content.attachments ?? []} /> : null}
      <p className="qq-mail-reader__notice">{t.mail.notice}</p>
    </section>
  );

  return (
    <section className="qq-panel qq-mail-panel" aria-label={t.messages.sourceLabels[source]}>
      <header className="qq-panel__header">
        {navigation}
        <div className="qq-panel__toolbar">
          {!allSelected && <button className="icon-button" type="button" aria-label={t.mail.triage.markVisibleRead} title={t.mail.triage.markVisibleRead}
            disabled={busy || !visibleItems.some((item) => item.unread)} onClick={() => void markAllRead(visibleItems)}><CheckCheck size={16} strokeWidth={1.5} absoluteStrokeWidth /></button>}
          {!allSelected && snapshot.configured && <button className="icon-button message-receiver-toggle" type="button" role="switch" aria-checked={snapshot.enabled} aria-label={t.mail.receive} disabled={busy || snapshot.status === "authRequired"} onClick={() => void setEnabled(!snapshot.enabled)}><Power size={15} strokeWidth={1.8} /></button>}
          {!allSelected && <button className="icon-button" type="button" aria-label={t.mail.openLabel} onClick={() => void openMail()}><ArrowUpRight size={16} strokeWidth={1.8} /></button>}
          {snapshot.configured && <button className="icon-button" type="button" aria-label={t.mail.refreshLabel} disabled={busy || snapshot.syncing || !(allSelected ? mailboxes.some(canRefreshMailbox) : canRefreshMailbox(snapshot))} onClick={() => void refresh()}><RefreshCw size={16} strokeWidth={1.8} className={snapshot.syncing ? "qq-mail-spinning" : undefined} /></button>}
        </div>
      </header>
      {mailboxes.length > 0 && <MailAccountTabs mailboxes={mailboxes} selected={snapshot} busy={busy} allSelected={allSelected} allUnread={controller.recentUnreadTotal} unreadCount={controller.recentUnread}
        onSelect={(email) => { setShowPromotions(false); selectMailbox(email); }} onSelectAll={() => { setShowPromotions(false); selectMailbox(ALL_MAIL_ACCOUNTS); }} onAdd={onOpenSettings}
        controls={snapshot.status !== "authRequired" && <MailTriageBar range={range} triage={controller.triage} onRange={(value) => {
          setRange(value);
          setShowPromotions(false);
          if (listRef.current) listRef.current.scrollTop = 0;
        }} />} />}
      {error && <p className="qq-panel__error" role="alert">{error}</p>}
      {mailboxes.length === 0 ? (
        <div className="qq-panel__empty qq-mail-setup" role="status">
          <span className="message-empty-icon">{busy ? <LoaderCircle size={26} strokeWidth={1.5} className="qq-mail-spinning" /> : <MessageSourceIcon source={source} size={28} />}</span>
          <span>{busy ? t.common.connecting : t.mail.noMailbox}</span>
          {!busy && onOpenSettings && <button className="message-action" type="button" onClick={onOpenSettings}><Settings2 size={14} strokeWidth={1.8} />{t.mail.addInSettings}</button>}
        </div>
      ) : snapshot.status === "authRequired" ? (
        <div className="qq-panel__empty qq-mail-setup" role="status">
          <span className="message-empty-icon"><KeyRound size={26} strokeWidth={1.5} /></span>
          <span>{t.mail.status.authRequired}</span>
          {onOpenSettings && <button className="message-action" type="button" onClick={onOpenSettings}><Settings2 size={14} strokeWidth={1.8} />{t.mail.reauthorizeInSettings}</button>}
        </div>
      ) : (
          <div className="qq-panel__list qq-mail-list" ref={listRef} onScroll={(event) => { listScroll.current = event.currentTarget.scrollTop; }}
            aria-label={t.mail.inbox} aria-busy={snapshot.syncing}>
            {visibleItems.length === 0 && promotion.length === 0 && <div className="qq-panel__empty" role="status">
              <span className="message-empty-icon">{snapshot.syncing ? <LoaderCircle size={26} strokeWidth={1.5} className="qq-mail-spinning" /> : <MessageSourceIcon source={source} size={28} />}</span>
              <span>{snapshot.syncing ? t.mail.syncing : t.mail.empty}</span>
              {!snapshot.syncing && <MessageSourceActions onOpen={() => void openMail()} onConfigure={onOpenSettings} />}
            </div>}
            {groupKeys.map((group) => datedGroups[group].length > 0 && <section className="qq-mail-group" key={group}>
              <h3>{t.mail.triage.groups[group]}</h3>
              <div role="list" aria-label={t.mail.triage.groups[group]}>{datedGroups[group].map((item) => displayItem(item, item.account ?? snapshot.email))}</div>
            </section>)}
            {promotion.length > 0 && <section className="qq-mail-group qq-mail-group--promotion">
              <button className="message-action" type="button" aria-expanded={showPromotions} onClick={() => setShowPromotions(!showPromotions)}>
                {t.mail.triage.promotions(promotion.length)}
              </button>
              {showPromotions && <div role="list" aria-label={t.mail.triage.groups.promotion}>{promotion.map((item) => displayItem(item, item.account ?? snapshot.email))}</div>}
            </section>}
          </div>
      )}
    </section>
  );
}
