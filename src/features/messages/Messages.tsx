import { Fragment } from "react";
import { useTranslation } from "../../i18n";
import { MailPanel, type MailController } from "./mail/MailPanel";
import { QQNotificationPanel, type QQNotificationsController } from "./qq-notifications/QQNotifications";
import { WeChatReminderPanel, type WeChatRemindersController } from "./wechat/WeChatReminders";
import { MessageSourceIcon } from "./MessageSourceIcon";
import { isOfficeSource, mailBadgeCount, type MessageSource } from "./messagePreview";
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
  /** Opens the settings window on the mail page, where mailboxes are added. */
  onOpenMailSettings?: () => void;
};

export function messagePanelHeight(source: MessageView, readingMail = false) {
  return source === "qqMail" && readingMail ? 450 : 350;
}

export function MessagesPanel({ qqMail, qqNotifications, wechatReminders, telegram, source: requestedSource, enabledSources, onSourceChange, onOpenMailSettings }: MessagesProps) {
  const t = useTranslation();
  const source = requestedSource === "plugin" ? "wechat" : requestedSource;
  const { snapshot: qq } = qqNotifications;
  const telegramCount = telegram?.snapshot.items.length ?? 0;
  const office = useOfficeImSnapshot();
  const running = useMessageSourceStatus();
  const visible = [...LIVE_SOURCES];
  const { order: baseOrder, handlers, consumeDragClick } = useSourceReorder(visible);
  const activity: Partial<Record<MessageSource, SourceActivity>> = {};
  for (const candidate of LIVE_SOURCES) {
    const pending = candidate === "wechat" ? wechatReminders.snapshot.pending
      : candidate === "qq" ? qq.items.length > 0
      : candidate === "qqMail" ? qqMail.unreadTotal > 0
      : candidate === "telegram" ? telegramCount > 0
      : isOfficeSource(candidate) ? office[candidate].pending
      : false;
    const online = candidate === "qqMail"
      ? qqMail.mailboxes.some((mailbox) => mailbox.enabled && mailbox.status === "connected")
      : running[candidate] ?? enabledSources[candidate] === true;
    activity[candidate] = { running: online, pending };
  }
  const order = queueMessageSources(baseOrder, activity).map((entry) => entry.source);
  const navigate = (next: MessageView) => { if (!consumeDragClick()) onSourceChange(next); };
  const tab = (candidate: MessageSource) => {
    const common = { type: "button" as const, "data-message-source": candidate, "data-running": activity[candidate]?.running === true, "aria-pressed": source === candidate, onClick: () => navigate(candidate), ...handlers(candidate), className: activity[candidate]?.running === false ? "message-source--offline" : undefined };
    if (candidate === "wechat") return <button {...common} aria-label={t.messages.wechatReminders}><MessageSourceIcon source="wechat" /><span className="message-source-label">{t.messages.wechat}</span>{wechatReminders.snapshot.pending && <span className="message-source-dot" aria-label={t.messages.newReminder} />}</button>;
    if (candidate === "qq") return <button {...common} aria-label={t.messages.qqNotifications}><MessageSourceIcon source="qq" /><span className="message-source-label">QQ</span>{qq.items.length > 0 && <span className="message-source-count">{mailBadgeCount(qq.items.length)}</span>}</button>;
    if (candidate === "qqMail") return <button {...common} aria-label={t.messages.qqMail}><MessageSourceIcon source="qqMail" /><span className="message-source-label">{t.messages.mail}</span>{qqMail.unreadTotal > 0 && <span className="message-source-count">{mailBadgeCount(qqMail.unreadTotal)}</span>}</button>;
    if (candidate === "telegram") return <button {...common}><MessageSourceIcon source="telegram" /><span className="message-source-label">{t.messages.sourceLabels.telegram}</span>{telegramCount > 0 && <span className="message-source-count">{mailBadgeCount(telegramCount)}</span>}</button>;
    if (isOfficeSource(candidate)) return <button {...common} aria-label={t.messages.office.reminders(t.messages.sourceLabels[candidate])}><MessageSourceIcon source={candidate} /><span className="message-source-label">{t.messages.sourceLabels[candidate]}</span>{office[candidate].pending && <span className="message-source-dot" aria-label={t.messages.newReminder} />}</button>;
    return null;
  };
  const navigation = (
    <div className="message-sources" role="group" aria-label={t.messages.sources} title={t.messages.reorderHint}>
      {order.filter((candidate) => visible.includes(candidate)).map((candidate) => <Fragment key={candidate}>{tab(candidate)}</Fragment>)}
    </div>
  );

  if (source === "qqMail") return <MailPanel controller={qqMail} navigation={navigation} onOpenSettings={onOpenMailSettings} />;
  if (isOfficeSource(source)) return <OfficeImPanel source={source} navigation={navigation} />;
  if (source === "wechat") return <WeChatReminderPanel controller={wechatReminders} navigation={navigation} />;
  if (source === "telegram" && telegram) return <TelegramMessages controller={telegram} navigation={navigation} />;
  return <QQNotificationPanel controller={qqNotifications} navigation={navigation} />;
}

