import { useEffect, useState } from "react";
import { Check, FolderInput, Laptop, LoaderCircle, Monitor, Phone, RefreshCw, Send, Settings2, Trash2, X } from "lucide-react";
import { useTranslation } from "../../i18n";
import { formatBytes } from "../../utils/bytes";
import { FileShelfPanel } from "../file-shelf/FileShelfPanel";
import type { FileShelfController } from "../file-shelf/useFileShelf";
import { useFileTransfer } from "./useFileTransfer";
import { enqueueFileTransferPaths } from "./api";
import "./TransferPanel.css";

function DeviceIcon({ type }: { type: string | null }) {
  if (type === "Mobile") return <Phone size={18} strokeWidth={1.6} />;
  if (type === "Desktop") return <Monitor size={18} strokeWidth={1.6} />;
  return <Laptop size={18} strokeWidth={1.6} />;
}

type TransferMode = "shelf" | "lan";

export function TransferPanel({
  shelf,
  isDropTarget,
  revealOnDoubleClick,
}: {
  shelf: FileShelfController;
  isDropTarget: boolean;
  revealOnDoubleClick: boolean;
}) {
  const t = useTranslation().fileShelf;
  const [mode, setMode] = useState<TransferMode>("shelf");
  const transfer = useFileTransfer();
  const receive = transfer.snapshot.receive;

  // An incoming LocalSend request always needs the LAN view, whichever tab was open.
  useEffect(() => {
    if (receive && !receive.accepted) setMode("lan");
  }, [receive]);

  return (
    <section className="file-transfer" aria-label={t.title}>
      <header className="file-transfer__header">
        <div className="file-transfer__title">
          <FolderInput size={16} strokeWidth={1.6} aria-hidden="true" />
          <strong>{t.title}</strong>
        </div>
        <div className="file-transfer__modes" role="tablist" aria-label={t.title}>
          <button type="button" role="tab" aria-selected={mode === "shelf"} className={mode === "shelf" ? "file-transfer__mode file-transfer__mode--active" : "file-transfer__mode"} onClick={() => setMode("shelf")}>{t.shelfMode}</button>
          <button type="button" role="tab" aria-selected={mode === "lan"} className={mode === "lan" ? "file-transfer__mode file-transfer__mode--active" : "file-transfer__mode"} onClick={() => setMode("lan")}>{t.lanMode}</button>
        </div>
      </header>
      {mode === "shelf" ? (
        <FileShelfPanel shelf={shelf} isDropTarget={isDropTarget} revealOnDoubleClick={revealOnDoubleClick} />
      ) : (
        <LanTransfer transfer={transfer} shelf={shelf} />
      )}
    </section>
  );
}

function LanTransfer({ transfer, shelf }: { transfer: ReturnType<typeof useFileTransfer>; shelf: FileShelfController }) {
  const t = useTranslation().fileShelf;
  const { snapshot, busy, error, refresh, remove, clear, send, cancel, answer, saveSettings } = transfer;
  const [showSettings, setShowSettings] = useState(false);
  const [alias, setAlias] = useState(snapshot.alias);
  const [port, setPort] = useState(String(snapshot.port || 53317));
  const [receiveDir, setReceiveDir] = useState(snapshot.receiveDir);
  const sending = snapshot.send && (snapshot.send.state === "waiting" || snapshot.send.state === "sending");
  const queueTotal = snapshot.queue.reduce((sum, file) => sum + file.size, 0);

  return (
    <div className="file-transfer__lan">
      <div className="file-transfer__lan-head">
        <span className="file-transfer__port">{snapshot.running ? `${snapshot.alias} · ${snapshot.port}` : t.serviceStarting}</span>
        <div className="file-transfer__actions">
          {snapshot.queue.length > 0 && (
            <button type="button" className="file-transfer__icon" disabled={busy || Boolean(sending)} onClick={() => void clear()} aria-label={t.clear} title={t.clear}>
              <Trash2 size={15} />
            </button>
          )}
          <button type="button" className="file-transfer__icon" disabled={busy} onClick={() => void refresh()} aria-label={t.refreshDevices} title={t.refreshDevices}>
            <RefreshCw size={15} className={busy ? "file-transfer__spin" : undefined} />
          </button>
          <button type="button" className="file-transfer__icon" aria-pressed={showSettings} onClick={() => {
            setShowSettings((open) => !open);
            setAlias(snapshot.alias);
            setPort(String(snapshot.port || 53317));
            setReceiveDir(snapshot.receiveDir);
          }} aria-label={t.saveSettings} title={t.saveSettings}>
            <Settings2 size={15} />
          </button>
        </div>
      </div>

      {showSettings && (
        <form className="file-transfer__settings" onSubmit={(event) => {
          event.preventDefault();
          void saveSettings(alias.trim(), Number(port) || 0, receiveDir.trim());
        }}>
          <label><span>{t.deviceName}</span><input value={alias} onChange={(event) => setAlias(event.currentTarget.value)} /></label>
          <label><span>{t.portLabel}</span><input inputMode="numeric" value={port} onChange={(event) => setPort(event.currentTarget.value)} /></label>
          <label><span>{t.receiveDir}</span><input value={receiveDir} onChange={(event) => setReceiveDir(event.currentTarget.value)} /></label>
          <button type="submit" className="file-transfer__primary" disabled={busy}>{t.saveSettings}</button>
        </form>
      )}

      {snapshot.error && <p className="file-transfer__error" role="alert">{snapshot.error}</p>}
      {error && <p className="file-transfer__error" role="alert">{error}</p>}

      <section className="file-transfer__section" aria-label={t.queuedFiles}>
        <div className="file-transfer__section-head">
          <h3>{t.queuedFiles}</h3>
          {snapshot.queue.length > 0 && <span>{t.fileCount(snapshot.queue.length)} · {formatBytes(queueTotal)}</span>}
        </div>
        {snapshot.queue.length === 0 && shelf.items.some((item) => !item.isDir) && (
          <button type="button" className="file-transfer__link" disabled={busy}
            onClick={() => void enqueueFileTransferPaths(shelf.items.filter((item) => !item.isDir).map((item) => item.path)).then(() => refresh())}>
            {t.useShelfFiles}
          </button>
        )}
        {snapshot.queue.length === 0 ? <p className="file-transfer__empty">{t.noQueue}</p> : (
          <ul className="file-transfer__files">
            {snapshot.queue.map((file) => (
              <li key={file.id} className="file-transfer__file">
                <span className="file-transfer__name" title={file.path}>{file.name}</span>
                <span className="file-transfer__size">{formatBytes(file.size)}</span>
                <button type="button" className="file-transfer__icon" disabled={Boolean(sending)} onClick={() => void remove(file.id)} aria-label={t.removeItem} title={t.removeItem}>
                  <X size={13} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {snapshot.send && (
        <section className="file-transfer__progress" aria-live="polite">
          <div className="file-transfer__progress-head">
            <strong>{snapshot.send.deviceAlias}</strong>
            <span>{snapshot.send.state === "waiting" ? t.waiting
              : snapshot.send.state === "sending" ? `${t.sending} ${formatBytes(snapshot.send.sentBytes)} / ${formatBytes(snapshot.send.totalBytes)}`
              : snapshot.send.state === "done" ? t.done
              : snapshot.send.state === "cancelled" ? t.cancelled
              : `${t.failed}${snapshot.send.error ? ` · ${snapshot.send.error}` : ""}`}</span>
          </div>
          <div className="file-transfer__bar"><span style={{ width: `${snapshot.send.totalBytes > 0 ? Math.min(100, snapshot.send.sentBytes / snapshot.send.totalBytes * 100) : 0}%` }} /></div>
          {sending && <button type="button" className="file-transfer__link" onClick={() => void cancel()}>{t.cancelSend}</button>}
        </section>
      )}

      {snapshot.receive && (
        <section className="file-transfer__receive" aria-live="polite">
          <div className="file-transfer__receive-head">
            <strong>{t.incoming} · {snapshot.receive.senderAlias}</strong>
            <span>{t.fileCount(snapshot.receive.files.length)} · {formatBytes(snapshot.receive.totalBytes)}</span>
          </div>
          <ul className="file-transfer__files">
            {snapshot.receive.files.map((file) => (
              <li key={file.id} className="file-transfer__file"><span className="file-transfer__name">{file.name}</span><span className="file-transfer__size">{formatBytes(file.size)}</span></li>
            ))}
          </ul>
          {snapshot.receive.accepted ? (
            <div className="file-transfer__progress">
              <div className="file-transfer__progress-head"><span>{t.sending}</span><span>{t.receivedOf(formatBytes(snapshot.receive.receivedBytes), formatBytes(snapshot.receive.totalBytes))}</span></div>
              <div className="file-transfer__bar"><span style={{ width: `${snapshot.receive.totalBytes > 0 ? Math.min(100, snapshot.receive.receivedBytes / snapshot.receive.totalBytes * 100) : 0}%` }} /></div>
            </div>
          ) : (
            <div className="file-transfer__answer">
              <button type="button" className="file-transfer__secondary" disabled={busy} onClick={() => void answer(snapshot.receive!.sessionId, false)}>{t.decline}</button>
              <button type="button" className="file-transfer__primary" disabled={busy} onClick={() => void answer(snapshot.receive!.sessionId, true)}><Check size={14} />{t.accept}</button>
            </div>
          )}
        </section>
      )}

      <section className="file-transfer__section" aria-label={t.nearby}>
        <div className="file-transfer__section-head">
          <h3>{t.nearby}</h3>
          <span>{snapshot.devices.length > 0 ? snapshot.devices.length : ""}</span>
        </div>
        {snapshot.devices.length === 0 ? <p className="file-transfer__empty">{t.noDevices}</p> : (
          <ul className="file-transfer__devices">
            {snapshot.devices.map((device) => (
              <li key={device.fingerprint} className="file-transfer__device">
                <span className="file-transfer__device-icon"><DeviceIcon type={device.deviceType} /></span>
                <span className="file-transfer__device-text">
                  <strong>{device.alias}</strong>
                  <small>{device.model || device.host} · {device.protocol.toUpperCase()}</small>
                </span>
                <button type="button" className="file-transfer__primary" disabled={busy || Boolean(sending) || snapshot.queue.length === 0}
                  onClick={() => void send(device.fingerprint)} aria-label={`${t.send} → ${device.alias}`}>
                  {busy && sending ? <LoaderCircle size={14} className="file-transfer__spin" /> : <Send size={14} />}
                  {t.send}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
