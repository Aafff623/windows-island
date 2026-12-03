import { useEffect, useState } from "react";
import { Check, FolderInput, FolderOpen, History, Laptop, LoaderCircle, Monitor, Phone, RefreshCw, Send, Settings2, Trash2, X } from "lucide-react";
import { useTranslation } from "../../i18n";
import { formatBytes } from "../../utils/bytes";
import { FileShelfPanel } from "../file-shelf/FileShelfPanel";
import type { FileShelfController } from "../file-shelf/useFileShelf";
import { useFileTransfer } from "./useFileTransfer";
import { enqueueFileTransferPaths, getFileTransferThumbnail } from "./api";
import "./TransferPanel.css";
import "./TransferLanPanel.css";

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
  const [showHistory, setShowHistory] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const transfer = useFileTransfer();
  const receive = transfer.snapshot.receive;

  // An incoming LocalSend request always needs the LAN view, whichever tab was open.
  useEffect(() => {
    if (receive && !receive.accepted) setMode("lan");
  }, [receive]);

  return (
    <section className="file-transfer" aria-label={t.title}>
      <header className="file-transfer__header">
        {mode === "lan" && (
          <div className="file-transfer__header-icons">
            <button type="button" className="file-transfer__icon" aria-pressed={showHistory} onClick={() => setShowHistory((open) => !open)} aria-label={t.history} title={t.history}>
              <History size={15} />
            </button>
            <button type="button" className="file-transfer__icon" aria-pressed={showSettings} onClick={() => setShowSettings((open) => !open)} aria-label={t.saveSettings} title={t.saveSettings}>
              <Settings2 size={15} />
            </button>
          </div>
        )}
        <div className="file-transfer__title">
          <FolderInput size={16} strokeWidth={1.6} aria-hidden="true" />
          <strong>{t.title}</strong>
          {mode === "lan" && <span className="file-transfer__port">{transfer.snapshot.running ? `${transfer.snapshot.alias} · ${transfer.snapshot.port}` : ""}</span>}
        </div>
        <div className="file-transfer__modes" role="tablist" aria-label={t.title}>
          <button type="button" role="tab" aria-selected={mode === "shelf"} className={mode === "shelf" ? "file-transfer__mode file-transfer__mode--active" : "file-transfer__mode"} onClick={() => setMode("shelf")}>{t.shelfMode}</button>
          <button type="button" role="tab" aria-selected={mode === "lan"} className={mode === "lan" ? "file-transfer__mode file-transfer__mode--active" : "file-transfer__mode"} onClick={() => setMode("lan")}>{t.lanMode}</button>
        </div>
      </header>
      {mode === "shelf" ? (
        <FileShelfPanel shelf={shelf} isDropTarget={isDropTarget} revealOnDoubleClick={revealOnDoubleClick} />
      ) : (
        <LanTransfer
          transfer={transfer}
          shelf={shelf}
          showHistory={showHistory}
          showSettings={showSettings}
          onShowHistory={setShowHistory}
        />
      )}
    </section>
  );
}

function QueueThumbnail({ file }: { file: { path: string; name: string } }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!/\.(png|jpe?g|gif|webp|bmp)$/i.test(file.name)) return;
    let cancelled = false;
    void getFileTransferThumbnail(file.path)
      .then((next) => { if (!cancelled && next) setUrl(next); })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [file.name, file.path]);
  const extension = file.name.includes(".") ? file.name.split(".").pop()!.slice(0, 4).toUpperCase() : "FILE";
  return (
    <span className="file-transfer__thumb" aria-hidden="true">
      {url ? <img src={url} alt="" draggable={false} /> : <span className="file-transfer__ext">{extension}</span>}
    </span>
  );
}

function LanTransfer({
  transfer,
  shelf,
  showHistory,
  showSettings,
  onShowHistory,
}: {
  transfer: ReturnType<typeof useFileTransfer>;
  shelf: FileShelfController;
  showHistory: boolean;
  showSettings: boolean;
  onShowHistory: (show: boolean) => void;
}) {
  const t = useTranslation().fileShelf;
  const { snapshot, busy, error, refresh, remove, clear, send, cancel, cancelReceive, answer, reveal, openReceiveDir, copyReceived } = transfer;
  const sending = snapshot.send && (snapshot.send.state === "waiting" || snapshot.send.state === "sending");
  const lastReceive = snapshot.lastTransfer?.direction === "receive" ? snapshot.lastTransfer : null;
  const queueTotal = snapshot.queue.reduce((sum, file) => sum + file.size, 0);
  const shelfFiles = shelf.items.filter((item) => !item.isDir);
  const importShelf = () => void enqueueFileTransferPaths(shelfFiles.map((item) => item.path)).then(() => refresh());

  return (
    <div className="file-transfer__lan">
      {showSettings && <LanSettings transfer={transfer} />}

      {snapshot.error && <p className="file-transfer__error" role="alert">{snapshot.error}</p>}
      {error && <p className="file-transfer__error" role="alert">{error}</p>}

      {snapshot.send && (
        <section className="file-transfer__progress file-transfer__progress--wide" aria-live="polite">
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
        <section className="file-transfer__receive file-transfer__receive--wide" aria-live="polite">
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
              <button type="button" className="file-transfer__link" disabled={busy} onClick={() => void cancelReceive(snapshot.receive!.sessionId)}>{t.cancelReceive}</button>
            </div>
          ) : (
            <div className="file-transfer__answer">
              <button type="button" className="file-transfer__secondary" disabled={busy} onClick={() => void answer(snapshot.receive!.sessionId, false)}>{t.decline}</button>
              <button type="button" className="file-transfer__primary" disabled={busy} onClick={() => void answer(snapshot.receive!.sessionId, true)}><Check size={14} />{t.accept}</button>
            </div>
          )}
        </section>
      )}

      {!showHistory && lastReceive && !snapshot.receive && (
        <section className="file-transfer__success" aria-live="polite">
          <div className="file-transfer__success-head">
            <strong>{lastReceive.outcome === "completed" ? t.receivedDone : lastReceive.outcome === "cancelled" ? t.cancelled : t.failed} · {lastReceive.peer}</strong>
            <span>{t.fileCount(lastReceive.files.length)} · {formatBytes(lastReceive.totalBytes)}</span>
          </div>
          {lastReceive.files[0] && <p className="file-transfer__success-path">{lastReceive.files[0].path}</p>}
          <div className="file-transfer__success-actions">
            {lastReceive.files.length > 0 && (
              <>
                <button type="button" className="file-transfer__secondary" onClick={() => void openReceiveDir()}><FolderOpen size={13} />{t.openReceiveDir}</button>
                <button type="button" className="file-transfer__secondary" onClick={() => void copyReceived(lastReceive.files.map((file) => file.path))}>{t.copySelected}</button>
              </>
            )}
            <button type="button" className="file-transfer__link" onClick={() => onShowHistory(true)}>{t.history}</button>
          </div>
        </section>
      )}

      {showHistory ? (
        <TransferHistory
          history={snapshot.history}
          reveal={reveal}
          openReceiveDir={openReceiveDir}
          back={() => onShowHistory(false)}
        />
      ) : (
      <div className="file-transfer__columns">
        <section className="file-transfer__queue-panel" aria-label={t.queuedFiles}>
          <header className="file-transfer__panel-head">
            <h3>{t.queuedFiles}</h3>
            <span>{snapshot.queue.length > 0 ? `${t.fileCount(snapshot.queue.length)} · ${formatBytes(queueTotal)}` : ""}</span>
            {snapshot.queue.length > 0 && (
              <button type="button" className="file-transfer__icon" disabled={busy || Boolean(sending)} onClick={() => void clear()} aria-label={t.clear} title={t.clear}>
                <Trash2 size={14} />
              </button>
            )}
          </header>
          <div className={snapshot.queue.length > 2 ? "file-transfer__queue-area file-transfer__queue-area--scroll" : "file-transfer__queue-area"}>
            {snapshot.queue.length === 0 ? (
              <div className="file-transfer__queue-empty">
                <p>{t.noQueue}</p>
                {shelfFiles.length > 0 && (
                  <button type="button" className="file-transfer__secondary" disabled={busy} onClick={importShelf}>{t.useShelfFiles}</button>
                )}
              </div>
            ) : (
              <>
                {shelfFiles.length > 0 && (
                  <button type="button" className="file-transfer__link file-transfer__import" disabled={busy} onClick={importShelf}>{t.useShelfFiles}</button>
                )}
                <ul className="file-transfer__queue-grid">
                  {snapshot.queue.map((file) => (
                    <li key={file.id} className="file-transfer__queue-card">
                      <QueueThumbnail file={file} />
                      <span className="file-transfer__queue-name" title={file.path}>{file.name}</span>
                      <span className="file-transfer__queue-size">{formatBytes(file.size)}</span>
                      <button type="button" className="file-transfer__queue-remove" disabled={Boolean(sending)} onClick={() => void remove(file.id)} aria-label={t.removeItem} title={t.removeItem}>
                        <X size={12} />
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </section>

        <section className="file-transfer__device-panel" aria-label={t.nearby}>
          <header className="file-transfer__panel-head">
            <h3>{t.nearby}</h3>
            <span>{snapshot.devices.length > 0 ? snapshot.devices.length : ""}</span>
            <button type="button" className="file-transfer__icon" disabled={busy} onClick={() => void refresh()} aria-label={t.refreshDevices} title={t.refreshDevices}>
              <RefreshCw size={14} className={busy ? "file-transfer__spin" : undefined} />
            </button>
          </header>
          <div className="file-transfer__device-area">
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
          </div>
        </section>
      </div>
      )}
    </div>
  );
}

function LanSettings({ transfer }: { transfer: ReturnType<typeof useFileTransfer> }) {
  const t = useTranslation().fileShelf;
  const { snapshot, busy, saveSettings } = transfer;
  const [alias, setAlias] = useState(snapshot.alias);
  const [port, setPort] = useState(String(snapshot.configuredPort));
  const [receiveDir, setReceiveDir] = useState(snapshot.receiveDir);
  return (
    <form className="file-transfer__settings" onSubmit={(event) => {
      event.preventDefault();
      void saveSettings(alias.trim(), Number(port), receiveDir.trim());
    }}>
      <label><span>{t.deviceName}</span><input value={alias} onChange={(event) => setAlias(event.currentTarget.value)} /></label>
      <label><span>{t.portLabel}</span><input type="number" min={0} max={65535} required value={port} onChange={(event) => setPort(event.currentTarget.value)} /></label>
      <label><span>{t.receiveDir}</span><input value={receiveDir} onChange={(event) => setReceiveDir(event.currentTarget.value)} /></label>
      <button type="submit" className="file-transfer__primary" disabled={busy}>{t.saveSettings}</button>
      <small>{t.networkRestart}</small>
    </form>
  );
}

function TransferHistory({
  history,
  reveal,
  openReceiveDir,
  back,
}: {
  history: ReturnType<typeof useFileTransfer>["snapshot"]["history"];
  reveal: (path: string) => Promise<void>;
  openReceiveDir: () => Promise<void>;
  back: () => void;
}) {
  const t = useTranslation().fileShelf;
  return (
    <section className="file-transfer__history" aria-label={t.history}>
      <header className="file-transfer__panel-head">
        <h3>{t.history}</h3>
        <button type="button" className="file-transfer__link" onClick={back}>{t.backToTransfer}</button>
        <button type="button" className="file-transfer__icon" onClick={() => void openReceiveDir()} aria-label={t.openReceiveDir} title={t.openReceiveDir}>
          <FolderOpen size={14} />
        </button>
      </header>
      {history.length === 0 ? <p className="file-transfer__empty">{t.historyEmpty}</p> : (
        <ul className="file-transfer__history-list">
          {history.map((record) => (
            <li key={record.id} className="file-transfer__history-item">
              <div className="file-transfer__history-head">
                <strong>{record.direction === "receive" ? t.receivedFrom : t.sentTo} {record.peer}</strong>
                <time dateTime={new Date(record.finishedAt).toISOString()}>{new Date(record.finishedAt).toLocaleString()}</time>
              </div>
              <div className="file-transfer__history-files">
                {record.files.map((file) => (
                  <button key={file.path} type="button" title={file.path} onClick={() => void reveal(file.path)}>
                    <FolderOpen size={12} />{file.name}
                  </button>
                ))}
              </div>
              <span className="file-transfer__history-meta">{record.outcome === "completed" ? t.done : record.outcome === "cancelled" ? t.cancelled : t.failed} · {t.fileCount(record.files.length)} · {formatBytes(record.totalBytes)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
