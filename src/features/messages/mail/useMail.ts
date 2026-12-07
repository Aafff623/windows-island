import { useTranslation } from "../../../i18n";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { nextQQPreview, type QQPreviewTiming } from "../qqNotificationTiming";
import type { MailEvent, MailMessage, MailSnapshot } from "./api";
import { mailWebUrl } from "./mailDomain";
import { inMailRange } from "./mailTriage";
import { useMailTriage } from "./useMailTriage";
import { useMailAccounts } from "./useMailAccounts";
import { useMailReader } from "./useMailReader";
import { useMarkAllRead } from "./useMarkAllRead";
import { useMailOtp } from "./useMailOtp";
import { useMailPreviewContent } from "./useMailPreviewContent";
import { ALL_MAIL_ACCOUNTS, canRefreshMailbox } from "./mailAccounts";

export const EMPTY_MAIL_SNAPSHOT: MailSnapshot = {
  revision: 0, email: null, configured: false, enabled: false, syncing: false,
  status: "disconnected", unreadCount: null, items: [], lastSyncedAt: null, error: null,
};

type PreviewWindow = { email: string; id: string; receivedAt: number; expiresAt: number };
type MailArrival = { email: string; id: string; receivedAt: number };
const ARRIVAL_TIMEOUT_MS = 30_000;

/** The island's mail: which mailbox tab is shown, new-mail previews and the reader. */
export function useMail(canPreview: boolean, { previewSeconds = 5, autoCopyOtp = true, previewBody = false, mailEnabled = true } = {}) {
  const t = useTranslation();
  const [selectedEmail, setSelectedEmail] = useState<string | null>(null);
  const [previewWindow, setPreviewWindow] = useState<PreviewWindow | null>(null);
  const [arrivals, setArrivals] = useState<MailArrival[]>([]);
  const previousInboxes = useRef(new Map<string, MailMessage>());
  const previewRef = useRef<PreviewWindow | null>(null);
  const canPreviewRef = useRef(canPreview);
  const previewSecondsRef = useRef(previewSeconds);
  const timingRef = useRef<QQPreviewTiming | null>(null);
  const reportErrorRef = useRef<(message: string) => void>(() => {});

  useLayoutEffect(() => {
    previewSecondsRef.current = previewSeconds;
    timingRef.current = null;
  }, [previewSeconds]);

  const showPreview = useCallback((next: PreviewWindow | null) => {
    previewRef.current = next;
    setPreviewWindow(next);
  }, []);
  const clearPreview = useCallback(() => {
    timingRef.current = null;
    showPreview(null);
  }, [showPreview]);
  const reportError = useCallback((message: string) => reportErrorRef.current(message), []);
  const { copyOtp, copiedOtp, copyArrival } = useMailOtp(autoCopyOtp, reportError);
  const reader = useMailReader(t, clearPreview, reportError);
  const { closeReader, readerAccount, readMail: openInReader } = reader;
  const readerAccountRef = useRef(readerAccount);
  readerAccountRef.current = readerAccount;

  const onSnapshot = useCallback((next: MailSnapshot) => {
    if (previewRef.current?.email === next.email && (!next.enabled || next.status !== "connected")) clearPreview();
    if (readerAccountRef.current === next.email && (!next.configured || next.status === "authRequired")) closeReader();
  }, [clearPreview, closeReader]);
  const onEvent = useCallback((event: MailEvent) => {
    copyArrival(event);
    const { email, enabled, status, items, configured } = event.snapshot;
    if (!email) return;
    const previous = previousInboxes.current.get(email);
    const newest = items.reduce<MailMessage | undefined>((max, item) => !max || item.uid > max.uid ? item : max, undefined);
    if (!configured) previousInboxes.current.delete(email);
    else if (newest && status === "connected") previousInboxes.current.set(email, newest);
    if (!canPreviewRef.current || !event.windowVisible) { clearPreview(); setArrivals((current) => current.length ? [] : current); return; }
    if (event.newestId && enabled && status === "connected") {
      const validity = event.newestId.split(":")[0];
      const ids = items.filter((item) => item.unread && (item.id === event.newestId
        || (previous && previous.id.split(":")[0] === validity && item.id.startsWith(`${validity}:`) && item.uid > previous.uid)));
      if (ids.length) {
        const receivedAt = Date.now();
        setArrivals((current) => [...ids.sort((a, b) => b.uid - a.uid).map(({ id }) => ({ email, id, receivedAt })),
          ...current.filter((arrival) => receivedAt - arrival.receivedAt < ARRIVAL_TIMEOUT_MS
            && (arrival.email !== email || !ids.some((item) => item.id === arrival.id)))].slice(0, 100));
      }
    }
  }, [clearPreview, copyArrival]);
  const accounts = useMailAccounts({ restore: true, onSnapshot, onEvent });
  const { mailboxes, setActionError } = accounts;
  reportErrorRef.current = setActionError;
  const triage = useMailTriage(mailboxes, mailEnabled);
  const { priorityFor } = triage;

  useEffect(() => {
    if (!arrivals.length) return;
    if (!canPreview || !mailEnabled) { setArrivals([]); return; }
    const now = Date.now();
    const eligible = arrivals.filter(({ receivedAt }) => now - receivedAt < ARRIVAL_TIMEOUT_MS);
    const important = eligible.find(({ email, id }) => {
      const mailbox = mailboxes.find((item) => item.email === email && item.enabled && item.status === "connected");
      return mailbox?.items.some((item) => item.id === id && item.unread && priorityFor(email, item) === "important");
    });
    if (important) {
      const { timing, expiresAt } = nextQQPreview(timingRef.current, now, previewSecondsRef.current);
      timingRef.current = timing;
      showPreview(expiresAt === null ? null : { email: important.email, id: important.id, receivedAt: now, expiresAt });
      setArrivals(eligible.filter((arrival) => arrival.email !== important.email || arrival.receivedAt !== important.receivedAt));
      return;
    }
    if (!triage.active || !eligible.length) { setArrivals([]); return; }
    const timer = window.setTimeout(() => setArrivals((current) => current.filter(({ receivedAt }) => Date.now() - receivedAt < ARRIVAL_TIMEOUT_MS)),
      Math.max(1, ARRIVAL_TIMEOUT_MS - (now - eligible[eligible.length - 1].receivedAt)));
    return () => window.clearTimeout(timer);
  }, [arrivals, canPreview, mailEnabled, mailboxes, priorityFor, showPreview, triage.active]);

  useLayoutEffect(() => {
    canPreviewRef.current = canPreview;
    if (!canPreview) clearPreview();
  }, [canPreview, clearPreview]);

  useEffect(() => {
    if (!previewWindow) return;
    const timer = window.setTimeout(() => showPreview(null), Math.max(0, previewWindow.expiresAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [previewWindow, showPreview]);

  const allSelected = selectedEmail === ALL_MAIL_ACCOUNTS && mailboxes.length > 1;
  const allMailboxes = mailboxes.filter((mailbox) => mailbox.email);
  const allItems = allMailboxes.flatMap((mailbox) => mailbox.items.map((item) => ({ ...item, account: mailbox.email ?? undefined })));
  const allStatus: MailSnapshot["status"] = allMailboxes.some((mailbox) => mailbox.status === "connected") ? "connected"
    : allMailboxes.some((mailbox) => mailbox.status === "authRequired") ? "authRequired"
      : allMailboxes.some((mailbox) => mailbox.status === "error") ? "error"
        : allMailboxes.some((mailbox) => mailbox.status === "paused") ? "paused"
          : allMailboxes.some((mailbox) => mailbox.status === "connecting") ? "connecting" : "disconnected";
  const snapshot = allSelected ? {
    revision: 0, email: ALL_MAIL_ACCOUNTS, configured: allMailboxes.some((mailbox) => mailbox.configured),
    enabled: allMailboxes.some((mailbox) => mailbox.enabled), syncing: allMailboxes.some((mailbox) => mailbox.syncing),
    status: allStatus, unreadCount: allMailboxes.reduce((sum, mailbox) => sum + (mailbox.enabled ? mailbox.unreadCount ?? 0 : 0), 0),
    items: allItems, lastSyncedAt: allMailboxes.reduce<number | null>((latest, mailbox) => mailbox.lastSyncedAt === null ? latest : Math.max(latest ?? 0, mailbox.lastSyncedAt), null),
    error: allMailboxes.find((mailbox) => mailbox.error)?.error ?? null,
  } : mailboxes.find((mailbox) => mailbox.email === selectedEmail) ?? mailboxes[0] ?? EMPTY_MAIL_SNAPSHOT;
  const email = snapshot.email;
  const { markingAll, markAllRead } = useMarkAllRead(email, accounts);
  const { setEnabled: setMailboxEnabled, refresh: refreshMailbox } = accounts;

  const setEnabled = useCallback((enabled: boolean) =>
    email && email !== ALL_MAIL_ACCOUNTS ? setMailboxEnabled(email, enabled) : Promise.resolve(false), [email, setMailboxEnabled]);
  const refresh = useCallback(async () => {
    if (email === ALL_MAIL_ACCOUNTS) {
      const results = await Promise.all(mailboxes.filter(canRefreshMailbox).map((mailbox) => refreshMailbox(mailbox.email)));
      return results.length > 0 && results.every(Boolean);
    }
    return email ? refreshMailbox(email) : false;
  }, [email, refreshMailbox, mailboxes]);
  const selectMailbox = useCallback((next: string) => { setSelectedEmail(next); setActionError(null); }, [setActionError]);
  /** Opens a mail in the island; the mailbox defaults to the one shown. */
  const readMail = useCallback((message: MailMessage, account?: string | null) => {
    const target = account ?? message.account ?? (email === ALL_MAIL_ACCOUNTS ? null : email);
    if (!target) return Promise.resolve(false);
    if (!allSelected) setSelectedEmail(target);
    return openInReader(target, message);
  }, [allSelected, email, openInReader]);
  const openMailFor = useCallback(async (target?: string | null) => {
    try {
      await openUrl(mailWebUrl(target ?? email));
      clearPreview();
      return true;
    } catch {
      setActionError(t.mail.openFailed);
      return false;
    }
  }, [clearPreview, email, setActionError, t]);
  const openMail = useCallback(() => openMailFor(readerAccount ?? email), [email, openMailFor, readerAccount]);

  const previewBox = previewWindow ? mailboxes.find((mailbox) => mailbox.email === previewWindow.email) : undefined;
  const preview = canPreview && previewWindow && previewBox?.enabled && previewBox.status === "connected"
    ? previewBox.items.find((item) => item.id === previewWindow.id && item.unread) ?? null : null;
  const previewAccount = preview ? previewWindow?.email ?? null : null;
  const previewContent = useMailPreviewContent(preview, previewAccount, previewBody);
  const now = Date.now();
  const recentUnread = (mailbox: MailSnapshot) => mailbox.enabled
    ? mailbox.items.filter((item) => item.unread && inMailRange(item, "week", now) && priorityFor(mailbox.email, item) !== "promotion").length
    : 0;

  const recentUnreadTotal = mailboxes.reduce((total, mailbox) => total + recentUnread(mailbox), 0);
  return {
    ...accounts, ...reader, snapshot, setEnabled, refresh, selectMailbox, readMail, openMail, openMailFor, markAllRead,
    mailboxSetEnabled: setMailboxEnabled, mailboxRefresh: refreshMailbox,
    copyOtp, copiedOtp,
    triage, recentUnread, recentUnreadTotal,
    allSelected,
    busy: accounts.busy || markingAll,
    /** Reading a mail: the island gives the panel more height. */
    wantsTallPanel: Boolean(reader.selectedMail),
    preview, previewAccount, previewContent: previewContent.text, previewContentError: previewContent.error,
    previewContentLoading: previewContent.loading, retryPreviewContent: previewContent.retry,
    previewReceivedAt: preview ? previewWindow?.receivedAt ?? null : null,
  };
}

export type MailController = ReturnType<typeof useMail>;
