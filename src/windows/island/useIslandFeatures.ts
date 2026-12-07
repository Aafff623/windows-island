import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { IslandSettings } from "../../features/appearance/types";
import type { MessageView } from "../../features/messages/Messages";
import type { MailController } from "../../features/messages/mail/MailPanel";
import { useOfficeSources } from "../../features/messages/office-im/useOfficeIm";
import { getCaptureConfig, listenCaptureChanged } from "../../features/notification-capture/api";
import { islandPageFor, resolveIslandPage, resolveMessageSource, type IslandFeatures } from "./features";
import type { IslandPage } from "./types";
import type { IslandModeReason } from "./diagnosticMode";

type IslandFeatureOptions = {
  settings: IslandSettings;
  qqEnabled: boolean;
  wechatEnabled: boolean;
  telegramEnabled: boolean;
  qqMail: MailController;
  page: IslandPage;
  /** The Battery plugin is installed and this computer has a battery. */
  hasBattery: boolean;
  messageSource: MessageView;
  setPage: (page: IslandPage) => void;
  setMessageSource: (source: MessageView) => void;
  openIslandPage: (page: IslandPage, reason?: IslandModeReason) => void;
};

/**
 * The core modules switched on, and the island kept consistent with them: an
 * open page or message source that gets switched off moves to one still on.
 */
export function useIslandFeatures({
  settings,
  qqEnabled,
  wechatEnabled,
  telegramEnabled,
  qqMail,
  page,
  hasBattery,
  messageSource,
  setPage,
  setMessageSource,
  openIslandPage,
}: IslandFeatureOptions) {
  const office = useOfficeSources();
  const [captureEnabled, setCaptureEnabled] = useState(false);
  useEffect(() => {
    let off: (() => void) | undefined;
    const load = () => { void getCaptureConfig().then((c) => setCaptureEnabled(c.enabled)).catch(() => {}); };
    load();
    let cancelled = false;
    void listenCaptureChanged(load).then((unlisten) => {
      if (cancelled) unlisten();
      else off = unlisten;
    }).catch(() => {});
    return () => { cancelled = true; off?.(); };
  }, []);

  const features = useMemo<IslandFeatures>(() => ({
    history: captureEnabled,
    dingtalk: office.dingtalk,
    feishu: office.feishu,
    wecom: office.wecom,
    todo: settings.todoEnabled,
    shelf: settings.shelfEnabled,
    qq: qqEnabled,
    wechat: wechatEnabled,
    telegram: telegramEnabled,
    qqMail: settings.mailEnabled,
    gmail: settings.mailEnabled,
    mail: settings.mailEnabled,
    agents: settings.agentStatusEnabled,
    translation: settings.translationEnabled && settings.translationTarget === "island",
    performance: settings.performanceEnabled,
    battery: hasBattery,
  }), [qqEnabled, settings.agentStatusEnabled, settings.mailEnabled, settings.shelfEnabled, settings.todoEnabled, settings.translationEnabled, settings.translationTarget, settings.performanceEnabled, wechatEnabled, hasBattery, telegramEnabled, office.dingtalk, office.feishu, office.wecom, captureEnabled]);

  useEffect(() => {
    const next = islandPageFor(page, features, settings.clipboardDetached);
    if (next && next !== page) setPage(next);
    else if (!next && page === "battery") setPage("settings");
  }, [features, page, setPage, settings.clipboardDetached]);

  useEffect(() => {
    const next = resolveMessageSource(messageSource, features);
    if (next !== messageSource) setMessageSource(next);
  }, [features, messageSource, setMessageSource]);

  // Switching mail off pauses every mailbox; switching it back on resumes them.
  // While mail is on, the panel's own receive switch is left to the user.
  const mailConfigured = qqMail.anyConfigured;
  const mailReceiving = qqMail.anyReceiving;
  const setMailReceiving = qqMail.setAllEnabled;
  const mailSwitch = settings.mailEnabled;
  const lastMailSwitchRef = useRef(mailSwitch);
  useEffect(() => {
    if (!mailConfigured) return;
    if (!mailSwitch && mailReceiving) {
      void setMailReceiving(false);
    } else if (mailSwitch && !lastMailSwitchRef.current && !mailReceiving) {
      void setMailReceiving(true);
    }
    lastMailSwitchRef.current = mailSwitch;
  }, [mailConfigured, mailReceiving, mailSwitch, setMailReceiving]);

  const openEnabledPage = useCallback((target: IslandPage, reason: IslandModeReason = "click") => {
    const next = resolveIslandPage(target, features);
    if (next) openIslandPage(next, reason);
  }, [features, openIslandPage]);

  return { features, openEnabledPage };
}
