import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Check, CircleHelp, FilePlus2, FolderInput, FolderOpen, History, Laptop, Monitor, Network, Phone, RefreshCw, Send, Settings2, Trash2, X } from "lucide-react";
import { useTranslation } from "../../i18n";
import { formatBytes } from "../../utils/bytes";
import { FileShelfPanel } from "../file-shelf/FileShelfPanel";
import type { FileShelfController } from "../file-shelf/useFileShelf";
import { useFileTransfer } from "./useFileTransfer";
import { getFileTransferThumbnail } from "./api";
import { LanSettings } from "./LanSettings";
import { TransferHelp } from "./TransferHelp";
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
  const [showHelp, setShowHelp] = useState(false);
  const helpButton = useRef<HTMLButtonElement>(null);
  const transfer = useFileTransfer();
  const receive = transfer.snapshot.receive;

  // An incoming LocalSend request always needs the LAN view, whichever tab was open.
  useEffect(() => {
    if (receive && !receive.accepted) {
      setShowHelp(false);
      setMode("lan");
    }
  }, [receive]);

  const closeHelp = () => {
    setShowHelp(false);
    helpButton.current?.focus();
  };

  return (
    <section className="file-transfer" aria-label={t.title} onKeyDown={(event) => {
      if (showHelp && event.key === "Escape") {
        event.stopPropagation();
        closeHelp();
      }
    }}>
      <header className="file-transfer__header">
        <div className="file-transfer__modes" role="group" aria-label={t.title}>
          <button type="button" aria-pressed={!showHelp && mode === "shelf"} className="file-transfer__mode" onClick={() => { setMode("shelf"); setShowHelp(false); }}><FolderInput size={14} aria-hidden="true" />{t.shelfMode}</button>
          <button type="button" aria-pressed={!showHelp && mode === "lan"} className="file-transfer__mode" onClick={() => { setMode("lan"); setShowHelp(false); }}><Network size={14} aria-hidden="true" />{t.lanMode}</button>
        </div>
        <div className="file-transfer__header-icons">
          {mode === "lan" && !showHelp && <>
            {transfer.snapshot.running && <span className="file-transfer__port" title={`${transfer.snapshot.alias} · ${transfer.snapshot.port}`}>{transfer.snapshot.alias} · {transfer.snapshot.port}</span>}
            <button type="button" className="file-transfer__icon" aria-pressed={showHistory} onClick={() => { setShowHistory((open) => !open); setShowSettings(false); }} aria-label={t.history} title={t.history}>
              <History size={15} />
            </button>
            <button type="button" className="file-transfer__icon" aria-expanded={showSettings} onClick={() => { setShowSettings((open) => !open); setShowHistory(false); }} aria-label={t.settingsLabel} title={t.settingsLabel}>
              <Settings2 size={15} />
            </button>
          </>}
          <button ref={helpButton} type="button" className="file-transfer__icon file-transfer__help-button"
            aria-label={t.lanHelp.title} aria-pressed={showHelp}
            onClick={() => showHelp ? closeHelp() : setShowHelp(true)}>
            <CircleHelp size={17} aria-hidden="true" />
          </button>
        </div>
      </header>
      {showHelp ? <TransferHelp onClose={closeHelp} /> : mode === "shelf" ? (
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
  const { snapshot, busy, error, pickFiles, enqueue, refresh, remove, clear, send, cancel, cancelReceive, answer, reveal, openReceiveDir, copyReceived } = transfer;
  const sending = snapshot.send && (snapshot.send.state === "waiting" || snapshot.send.state === "sending");
  const lastReceive = snapshot.lastTransfer?.direction === "receive" ? snapshot.lastTransfer : null;
  const queueTotal = snapshot.queue.reduce((sum, file) => sum + file.size, 0);
  const shelfFiles = shelf.items.filter((item) => !item.isDir);
  const queueLocked = busy || Boolean(sending);
  const hasQueuedFiles = snapshot.queue.length > 0;

  return (
    <div className="file-transfer__lan">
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

      {!showHistory && !showSettings && lastReceive && !snapshot.receive && (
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

      {showSettings ? <LanSettings transfer={transfer} /> : showHistory ? (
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
            {hasQueuedFiles && (
              <button type="button" className="file-transfer__icon" disabled={queueLocked} onClick={() => void clear()} aria-label={t.clear} title={t.clear}>
                <Trash2 size={14} />
              </button>
            )}
          </header>
          <div className={hasQueuedFiles ? undefined : "file-transfer__empty-state"}>
            <div className="file-transfer__queue-actions">
              <button type="button" className={hasQueuedFiles ? "file-transfer__secondary" : "file-transfer__primary"} disabled={queueLocked} onClick={() => void pickFiles()}>
                <FilePlus2 size={14} aria-hidden="true" />{t.chooseFiles}
              </button>
              <button type="button" className="file-transfer__secondary" disabled={queueLocked || shelfFiles.length === 0} onClick={() => void enqueue(shelfFiles.map((item) => item.path))}>
                <FolderInput size={14} aria-hidden="true" />{t.useShelfFiles}
              </button>
            </div>
            {!hasQueuedFiles && <p className="file-transfer__empty">{t.noQueue}</p>}
          </div>
          {hasQueuedFiles && <>
            <div className="file-transfer__queue-area">
              <ul className="file-transfer__queue-grid">
                {snapshot.queue.map((file) => (
                  <li key={file.id} className="file-transfer__queue-card">
                    <QueueThumbnail file={file} />
                    <span className="file-transfer__queue-name" title={file.path}>{file.name}</span>
                    <span className="file-transfer__queue-size">{formatBytes(file.size)}</span>
                    <button type="button" className="file-transfer__icon" disabled={queueLocked} onClick={() => void remove(file.id)} aria-label={`${t.removeItem}: ${file.name}`} title={t.removeItem}>
                      <X size={12} />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
            <p className="file-transfer__queue-summary">{t.fileCount(snapshot.queue.length)} · {formatBytes(queueTotal)}</p>
          </>}
        </section>

        <section className="file-transfer__device-panel" aria-label={t.nearby}>
          <header className="file-transfer__panel-head">
            <h3>{t.nearby}</h3>
            <span>{snapshot.devices.length > 0 ? snapshot.devices.length : ""}</span>
            <button type="button" className="file-transfer__icon" disabled={busy} onClick={() => void refresh()} aria-label={t.refreshDevices} title={t.refreshDevices}>
              <RefreshCw size={14} className={busy ? "file-transfer__spin" : undefined} />
            </button>
          </header>
          {snapshot.devices.length === 0 ? (
            <div className="file-transfer__empty-state"><p className="file-transfer__empty">{t.noDevices}</p></div>
          ) : (
            <div className="file-transfer__device-area">
              <ul className="file-transfer__devices">
                {snapshot.devices.map((device) => (
                  <li key={device.fingerprint} className="file-transfer__device">
                    <span className="file-transfer__device-icon"><DeviceIcon type={device.deviceType} /></span>
                    <span className="file-transfer__device-text">
                      <strong>{device.alias}</strong>
                      <small>{device.model || device.host} · {device.protocol.toUpperCase()}</small>
                    </span>
                    <button type="button" className="file-transfer__primary" disabled={queueLocked || !device.available || snapshot.queue.length === 0}
                      onClick={() => void send(device.fingerprint)} aria-label={`${t.send} → ${device.alias}`}>
                      <Send size={14} aria-hidden="true" />
                      {t.send}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>
      )}
    </div>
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
        <button type="button" className="file-transfer__icon file-transfer__back" onClick={back} aria-label={t.backToTransfer} title={t.backToTransfer}><ArrowLeft size={15} /></button>
        <h3>{t.history}</h3>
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
