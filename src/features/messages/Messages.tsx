import { useLayoutEffect, useRef, type KeyboardEvent } from "react";
import { useTranslation } from "../../i18n";
import { MailSourcePanel, type MailController } from "./mail/MailPanel";
import { QQNotificationPanel, type QQNotificationsController } from "./qq-notifications/QQNotifications";
import { WeChatReminderPanel, type WeChatRemindersController } from "./wechat/WeChatReminders";
import { MessageSourceIcon } from "./MessageSourceIcon";
import { MessageClientHealth } from "./MessageClientHealth";
import { isMailSource, isOfficeSource, mailBadgeCount, type MessageSource } from "./messagePreview";
import { mailProvider, type MailProvider } from "./mail/mailDomain";
import { LIVE_SOURCES, queueMessageSources, type SourceActivity } from "./sourceQueue";
import { useMessageSourceStatus } from "./useMessageSourceStatus";
import { TelegramMessages } from "./telegram/TelegramMessages";
import type { TelegramNotificationsController } from "./telegram/useTelegramNotifications";
import { OfficeImPanel } from "./office-im/OfficeImPanel";
import { useOfficeImSnapshot } from "./office-im/useOfficeIm";
import { useSourceReorder } from "./useSourceReorder";
import "./MessageToolbar.css";

export type MessageView = MessageSource;

type MessagesProps = {
  qqMail: MailController;
  qqNotifications: QQNotificationsController;
  wechatReminders: WeChatRemindersController;
  telegram?: TelegramNotificationsController;
  source: MessageView;
  /** Sources switched on; only their panels receive live updates, every tab still shows. */
  enabledSources: Partial<Record<MessageSource, boolean>>;
  onSourceChange: (source: MessageView) => void;
  /** Opens the Messages page in Settings, where each source is configured. */
  onOpenSettings?: () => void;
};

export function messagePanelHeight(source: MessageView, readingMail = false) {
  return isMailSource(source) && readingMail ? 450 : 350;
}

export function MessagesPanel({ qqMail, qqNotifications, wechatReminders, telegram, source: requestedSource, onSourceChange, onOpenSettings }: MessagesProps) {
  const t = useTranslation();
  const source = requestedSource === "plugin" ? "wechat" : requestedSource;
  const { snapshot: qq } = qqNotifications;
  const telegramCount = telegram?.snapshot.items.length ?? 0;
  const office = useOfficeImSnapshot();
  const { running, refresh } = useMessageSourceStatus();
  const { order: baseOrder, handlers, consumeDragClick } = useSourceReorder(LIVE_SOURCES);
  const navigationRef = useRef<HTMLDivElement>(null);
  const restoreSourceFocus = useRef(false);
  const mailUnread = (provider: MailProvider) => qqMail.mailboxes
    .filter((mailbox) => mailbox.email && mailProvider(mailbox.email) === provider)
    .reduce((total, mailbox) => total + qqMail.recentUnread(mailbox), 0);
  const counts = { qq: qq.items.length, qqMail: mailUnread("qqMail"), gmail: mailUnread("gmail"), mail: mailUnread("mail"), telegram: telegramCount };
  const activity: Partial<Record<MessageSource, SourceActivity>> = {};
  const receiver: Partial<Record<MessageSource, { ready: boolean; label: string }>> = {};
  for (const candidate of LIVE_SOURCES) {
    const mailboxes = isMailSource(candidate) ? qqMail.mailboxes.filter((mailbox) => mailbox.email && mailProvider(mailbox.email) === candidate) : [];
    const pending = candidate === "wechat" ? wechatReminders.snapshot.pending
      : isOfficeSource(candidate) ? office[candidate].pending
      : isMailSource(candidate) ? counts[candidate] > 0
      : candidate !== "plugin" && counts[candidate] > 0;
    const online = isMailSource(candidate)
      ? mailboxes.some((mailbox) => mailbox.enabled && mailbox.status === "connected")
      : running[candidate] === true;
    activity[candidate] = { running: online, pending };
    if (isMailSource(candidate)) {
      const status = !mailboxes.length ? "disconnected"
        : mailboxes.some((mailbox) => mailbox.status === "connected") ? "connected"
        : mailboxes.find((mailbox) => mailbox.status === "authRequired")?.status
          ?? mailboxes.find((mailbox) => mailbox.status === "error")?.status
          ?? mailboxes[0].status;
      receiver[candidate] = { ready: online, label: t.mail.status[status] };
      continue;
    }
    const state = candidate === "wechat" ? wechatReminders.snapshot
      : isOfficeSource(candidate) ? office[candidate]
      : candidate === "telegram" ? telegram?.snapshot
      : qq;
    const ready = online && state?.status === "listening" && !state.error;
    const label = state?.error ? t.qq.status.error
      : state?.status === "listening" ? t.messages.client.receiving
      : t.qq.status[state?.status ?? "disabled"];
    receiver[candidate] = { ready, label };
  }
  const queue = queueMessageSources(baseOrder, activity);
  const labels = {
    ...t.messages.sourceLabels,
    qq: t.messages.qqNotifications,
    wechat: t.messages.wechatReminders,
    qqMail: t.messages.qqMail,
    gmail: t.messages.sourceLabels.gmail,
    mail: t.messages.sourceLabels.mail,
    dingtalk: t.messages.office.reminders(t.messages.sourceLabels.dingtalk),
    feishu: t.messages.office.reminders(t.messages.sourceLabels.feishu),
    wecom: t.messages.office.reminders(t.messages.sourceLabels.wecom),
  };

  useLayoutEffect(() => {
    if (!restoreSourceFocus.current) return;
    restoreSourceFocus.current = false;
    navigationRef.current?.querySelector<HTMLButtonElement>("[aria-pressed=true]")?.focus();
  }, [source]);

  const navigate = (next: MessageView) => {
    if (next !== source) restoreSourceFocus.current = navigationRef.current?.contains(document.activeElement) === true;
    onSourceChange(next);
    refresh();
  };
  const onNavigationKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const activeIndex = queue.findIndex((entry) => entry.source === source);
    if (activeIndex < 0) return;
    const lastIndex = queue.length - 1;
    let nextIndex = activeIndex;
    if (event.key === "ArrowRight") nextIndex = activeIndex === lastIndex ? 0 : activeIndex + 1;
    else if (event.key === "ArrowLeft") nextIndex = activeIndex === 0 ? lastIndex : activeIndex - 1;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = lastIndex;
    else return;
    event.preventDefault();
    if (nextIndex !== activeIndex) navigate(queue[nextIndex].source);
  };

  const navigation = (
    <div ref={navigationRef} className="message-sources" role="toolbar" aria-label={t.messages.sources}
      aria-description={t.messages.reorderHint} onKeyDown={onNavigationKey}>
      {queue.map(({ source: candidate, activity: { running: online, pending } }) => {
        const current = source === candidate;
        const count = candidate === "qq" || isMailSource(candidate) || candidate === "telegram" ? counts[candidate] : 0;
        const offline = isMailSource(candidate) ? !online : running[candidate] === false;
        const health = receiver[candidate];
        const status = isMailSource(candidate) ? health?.label : online
          ? [t.messages.client.running, health?.label].filter(Boolean).join(" · ")
          : offline ? t.messages.clientNotRunning : undefined;
        const reminder = count > 0 ? `${t.messages.newReminder} (${count.toLocaleString(t.localeTag)})` : pending ? t.messages.newReminder : undefined;
        const description = [status, reminder].filter(Boolean).join(" · ");
        return (
          <button key={candidate} type="button" className="message-source"
            data-message-source={candidate} data-running={online} data-offline={offline} data-receiving={health?.ready === true}
            aria-label={labels[candidate]} aria-description={description || undefined} aria-pressed={current}
            tabIndex={current ? 0 : -1} onClick={() => { if (!consumeDragClick()) navigate(candidate); }} {...handlers(candidate)}>
            <span className="message-source-mark">
              <MessageSourceIcon source={candidate} size={17} />
              {health?.ready && <span className="message-source-connected" aria-hidden="true" />}
              {pending && <span aria-hidden="true" className={count > 0 ? "message-source-count" : "message-source-dot"}>
                {count > 0 ? mailBadgeCount(count) : null}
              </span>}
            </span>
            <span className="message-source-label">{t.messages.sourceLabels[candidate]}</span>
          </button>
        );
      })}
    </div>
  );

  if (isMailSource(source)) return <MailSourcePanel source={source} controller={qqMail} navigation={navigation} onOpenSettings={onOpenSettings} />;
  const current = receiver[source];
  const sourceHasContent = source === "wechat" ? wechatReminders.snapshot.messages.length > 0 || wechatReminders.snapshot.pending
    : isOfficeSource(source) ? office[source].pending
    : source === "telegram" ? telegramCount > 0 : qq.items.length > 0;
  const sourceHealth = current && <MessageClientHealth key={source} source={source} refresh={refresh}
    running={running[source]} receiverLabel={current.label} receiverReady={current.ready} showOpen={sourceHasContent} />;
  if (isOfficeSource(source)) return <OfficeImPanel source={source} navigation={navigation} sourceHealth={sourceHealth} onOpenSettings={onOpenSettings} />;
  if (source === "wechat") return <WeChatReminderPanel controller={wechatReminders} navigation={navigation} sourceHealth={sourceHealth} onOpenSettings={onOpenSettings} />;
  if (source === "telegram" && telegram) return <TelegramMessages controller={telegram} navigation={navigation} sourceHealth={sourceHealth} onOpenSettings={onOpenSettings} />;
  return <QQNotificationPanel controller={qqNotifications} navigation={navigation} sourceHealth={sourceHealth} onOpenSettings={onOpenSettings} />;
}

