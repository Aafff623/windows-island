import { useCallback, useEffect, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { ArrowUpRight, RefreshCw } from "lucide-react";
import { useTranslation } from "../../i18n";
import { detectMessageClient, type DesktopMessageSource } from "./api";
import { launchQQ } from "./qq-notifications/api";
import { launchWeChat } from "./wechat/api";
import { weChatOpenErrorText } from "./wechat/openError";
import { launchTelegram } from "./telegram/api";
import { openOfficeIm } from "./office-im/api";
import "./MessageSourceHealth.css";

function openClient(source: DesktopMessageSource) {
  switch (source) {
    case "wechat": return launchWeChat();
    case "qq": return launchQQ();
    case "telegram": return launchTelegram();
    default: return openOfficeIm(source);
  }
}

export function MessageClientHealth({ source, running, receiverLabel, receiverReady, refresh, showOpen = true }: {
  source: DesktopMessageSource;
  running: boolean | undefined;
  receiverLabel: string;
  receiverReady: boolean;
  refresh: () => void;
  showOpen?: boolean;
}) {
  const t = useTranslation();
  const text = t.messages.client;
  const [installation, setInstallation] = useState<"checking" | "found" | "missing" | "error">("checking");
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const probe = useCallback(() => {
    setInstallation("checking");
    setError("");
    setAttempt((current) => current + 1);
    refresh();
  }, [refresh]);

  useEffect(() => {
    if (!isTauri()) return;
    let current = true;
    void detectMessageClient(source).then((found) => {
      if (current) setInstallation(found ? "found" : "missing");
    }, () => { if (current) setInstallation("error"); });
    return () => { current = false; };
  }, [source, attempt]);

  if (!isTauri()) return null;
  const available = running === true || installation === "found";
  const label = running ? text.running : installation === "found" ? t.messages.clientNotRunning : text[installation];
  const open = async () => {
    setOpening(true);
    setError("");
    try {
      await openClient(source);
    } catch (failure) {
      const message = String(failure);
      if (message === "message-client:not-found") setInstallation("missing");
      else setError(source === "wechat" ? weChatOpenErrorText(failure, t.wechat.openErrors) : message);
    } finally {
      refresh();
      setOpening(false);
    }
  };
  return (
    <>
      <div className="message-source-health">
        <div className="message-source-health__labels" role="status">
          <span className="message-source-health__badge" data-live={running === true}>{label}</span>
          {running && <span className="message-source-health__receiver" data-live={receiverReady}>{receiverLabel}</span>}
        </div>
        {showOpen && available ? (
          <button className="message-action" type="button" disabled={opening} onClick={() => void open()}>
            <ArrowUpRight size={14} aria-hidden="true" />{opening ? text.opening : t.messages.noticeOpen(t.messages.sourceLabels[source])}
          </button>
        ) : !available && installation !== "checking" && (
          <button className="message-action" type="button" onClick={probe}><RefreshCw size={13} aria-hidden="true" />{text.recheck}</button>
        )}
      </div>
      {error && <p className="qq-panel__error" role="alert">{error}</p>}
    </>
  );
}
