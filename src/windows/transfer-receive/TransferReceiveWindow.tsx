import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open } from "@tauri-apps/plugin-dialog";
import { ArrowDownToLine, Check, File, FolderOpen, Monitor } from "lucide-react";
import { useTranslation } from "../../i18n";
import { formatBytes } from "../../utils/bytes";
import { useDocumentTheme, useStoredTheme } from "../../features/appearance/useDocumentTheme";
import { useFileTransfer } from "../../features/file-transfer/useFileTransfer";
import type { ReceiveRequest } from "../../features/file-transfer/api";
import "./TransferReceiveWindow.css";

function IncomingFiles({ request, transfer, close }: {
  request: ReceiveRequest;
  transfer: ReturnType<typeof useFileTransfer>;
  close: () => Promise<void>;
}) {
  const t = useTranslation().fileShelf;
  const [excluded, setExcluded] = useState<Set<string>>(() => new Set());
  const [destination, setDestination] = useState<string>();
  const [choosing, setChoosing] = useState(false);
  const [directoryError, setDirectoryError] = useState("");
  const directory = destination ?? request.receiveDir ?? transfer.snapshot.receiveDir;
  const selected = request.files.filter((file) => !excluded.has(file.id));
  const total = selected.reduce((bytes, file) => bytes + file.size, 0);
  const busy = transfer.busy || choosing;
  const pickDirectory = async () => {
    setChoosing(true);
    setDirectoryError("");
    try {
      const value = await open({ directory: true, multiple: false, defaultPath: directory || undefined });
      if (value) setDestination(value);
    } catch (reason) {
      setDirectoryError(String(reason));
    } finally {
      setChoosing(false);
    }
  };
  return <>
    <div className="transfer-receive__sender">
      <span className="transfer-receive__sender-icon"><Monitor size={28} aria-hidden="true" /></span>
      <div><h2>{request.senderAlias}</h2>{request.senderModel && <p>{request.senderModel}</p>}</div>
    </div>
    <div className="transfer-receive__summary"><strong>{t.fileCount(selected.length)}</strong><span>{formatBytes(total)}</span></div>
    <ul className="transfer-receive__files">
      {request.files.map((file) => (
        <li key={file.id}>
          <label>
            {!request.accepted && <input type="checkbox" checked={!excluded.has(file.id)} disabled={busy} onChange={(event) => {
              const checked = event.currentTarget.checked;
              setExcluded((current) => {
                const next = new Set(current);
                if (checked) next.delete(file.id);
                else next.add(file.id);
                return next;
              });
            }} />}
            <File size={15} aria-hidden="true" /><span>{file.name}</span><small>{formatBytes(file.size)}</small>
          </label>
        </li>
      ))}
    </ul>
    <div className="transfer-receive__directory">
      <span title={directory}>{directory}</span>
      {!request.accepted && <button className="transfer-receive__secondary" type="button" onClick={() => void pickDirectory()} disabled={busy}>
        <FolderOpen size={15} aria-hidden="true" />{t.receiveDir}
      </button>}
    </div>
    {(directoryError || transfer.error) && <p className="transfer-receive__error" role="alert">{directoryError || transfer.error}</p>}
    {request.accepted ? <>
      <div className="transfer-receive__progress" role="status">
        <div><strong>{t.receiving}</strong><span>{t.receivedOf(formatBytes(request.receivedBytes), formatBytes(request.totalBytes))}</span></div>
        <progress aria-label={t.receiving} value={request.receivedBytes} max={request.totalBytes || 1} />
      </div>
      <footer><button className="transfer-receive__secondary" type="button" disabled={busy}
        onClick={() => void transfer.cancelReceive(request.sessionId)}>{t.cancelReceive}</button></footer>
    </> : <footer>
      <button className="transfer-receive__secondary" type="button" disabled={busy}
        onClick={() => void transfer.answer(request.sessionId, false).then((ok) => { if (ok) return close(); })}>{t.decline}</button>
      <button className="transfer-receive__primary" type="button" disabled={busy || selected.length === 0}
        onClick={() => void transfer.answer(request.sessionId, true, selected.map(({ id }) => id), destination)}>
        <Check size={16} aria-hidden="true" />{t.accept}
      </button>
    </footer>}
  </>;
}

export function TransferReceiveWindow() {
  const t = useTranslation();
  const text = t.fileShelf;
  useDocumentTheme(useStoredTheme());
  const transfer = useFileTransfer();
  const { receive, history, revision } = transfer.snapshot;
  const [lastSessionId, setLastSessionId] = useState<string>();
  const [windowError, setWindowError] = useState("");
  const currentId = receive?.sessionId;
  useEffect(() => {
    if (currentId) setLastSessionId(currentId);
  }, [currentId]);
  const result = lastSessionId ? history.find(({ id, direction }) => id === lastSessionId && direction === "receive") : undefined;
  const firstFile = result?.files[0];
  const close = () => getCurrentWindow().close().catch((reason: unknown) => setWindowError(String(reason)));
  return (
    <main className="transfer-receive" aria-label={text.incoming}>
      <header><ArrowDownToLine size={22} aria-hidden="true" /><h1>{text.incoming}</h1></header>
      {receive ? <IncomingFiles key={receive.sessionId} request={receive} transfer={transfer} close={close} /> : (
        <>
          <div className="transfer-receive__result" role="status">
            <h2>{result?.outcome === "completed" ? text.receivedDone
              : result?.outcome === "failed" ? text.failed : revision > 0 ? text.cancelled : text.serviceStarting}</h2>
            {result && <p>{result.peer} · {text.fileCount(result.files.length)} · {formatBytes(result.totalBytes)}</p>}
            {firstFile && <p>{firstFile.path}</p>}
          </div>
          {transfer.error && <p className="transfer-receive__error" role="alert">{transfer.error}</p>}
          <footer>
            {firstFile && <button className="transfer-receive__secondary" type="button"
              onClick={() => void transfer.reveal(firstFile.path).catch((reason: unknown) => setWindowError(String(reason)))}>
              <FolderOpen size={15} aria-hidden="true" />{text.revealInFolder}
            </button>}
            <button className="transfer-receive__primary" type="button" onClick={() => void close()}>{t.common.close}</button>
          </footer>
        </>
      )}
      {windowError && <p className="transfer-receive__error" role="alert">{windowError}</p>}
    </main>
  );
}
