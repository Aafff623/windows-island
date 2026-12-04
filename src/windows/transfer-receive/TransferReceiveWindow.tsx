import { useEffect, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open } from "@tauri-apps/plugin-dialog";
import { ArrowDownToLine, ArrowUpRight, Check, CircleAlert, Copy, File, FolderOpen, Monitor, Smartphone } from "lucide-react";
import { useTranslation } from "../../i18n";
import { formatBytes } from "../../utils/bytes";
import { useDocumentTheme, useStoredTheme } from "../../features/appearance/useDocumentTheme";
import { useFileTransfer } from "../../features/file-transfer/useFileTransfer";
import { setFileReceiveWindowTheme, type ReceiveFile, type ReceiveRequest, type TransferRecord } from "../../features/file-transfer/api";
import "./TransferReceiveWindow.css";

type Transfer = ReturnType<typeof useFileTransfer>;
type WindowClose = () => Promise<void>;

function ReceiptHeader({ title, sender, model, mobile, state = "incoming" }: {
  title: string;
  sender?: string;
  model?: string | null;
  mobile?: boolean;
  state?: "incoming" | "success" | "stopped";
}) {
  const Icon = state === "success" ? Check : state === "stopped" ? CircleAlert : ArrowDownToLine;
  const Device = mobile ? Smartphone : Monitor;
  return (
    <header className="transfer-receive__header" data-state={state}>
      <span className="transfer-receive__mark"><Icon size={21} aria-hidden="true" /></span>
      <div>
        <h1 id="transfer-receive-title">{title}</h1>
        {sender && <p className="transfer-receive__sender"><Device size={14} aria-hidden="true" />
          <span>{sender}</span>{model && <small>{model}</small>}
        </p>}
      </div>
    </header>
  );
}

function FileList({ files, count, size, selection }: {
  files: ReceiveFile[];
  count: number;
  size: number;
  selection?: { excluded: ReadonlySet<string>; disabled: boolean; toggle: (id: string, checked: boolean) => void };
}) {
  const t = useTranslation().fileShelf;
  const visibleCount = selection && count !== files.length ? t.selectedCount(count) : t.fileCount(count);
  return (
    <section className="transfer-receive__inventory" aria-label={t.fileCount(files.length)}>
      <div className="transfer-receive__summary">
        <strong aria-live={selection ? "polite" : undefined}>{visibleCount}</strong>
        {(files.length > 1 || count === 0) && <span>{formatBytes(size)}</span>}
      </div>
      <ul className="transfer-receive__files" tabIndex={files.length > 4 ? 0 : undefined}>
        {files.map((file) => (
          <li key={file.id}>
            {selection ? (
              <label className="transfer-receive__file" data-included={!selection.excluded.has(file.id)}>
                <input type="checkbox" checked={!selection.excluded.has(file.id)} disabled={selection.disabled}
                  aria-label={file.name} onChange={(event) => selection.toggle(file.id, event.currentTarget.checked)} />
                <File size={15} aria-hidden="true" /><span>{file.name}</span><small>{formatBytes(file.size)}</small>
              </label>
            ) : (
              <div className="transfer-receive__file">
                <File size={15} aria-hidden="true" /><span>{file.name}</span><small>{formatBytes(file.size)}</small>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function ReceiveFolder({ directory, onChange, busy }: { directory: string; onChange?: () => void; busy?: boolean }) {
  const t = useTranslation().fileShelf;
  return (
    <div className="transfer-receive__location">
      <FolderOpen size={17} aria-hidden="true" />
      <div><strong>{t.receiveDir}</strong><p title={directory}>{directory}</p></div>
      {onChange && <button className="transfer-receive__quiet" type="button" aria-label={t.changeReceiveDir}
        disabled={busy} onClick={onChange}>{t.changeReceiveDir}</button>}
    </div>
  );
}

function IncomingFiles({ request, transfer, close }: { request: ReceiveRequest; transfer: Transfer; close: WindowClose }) {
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
    <ReceiptHeader title={request.accepted ? t.receiving : t.incoming} sender={request.senderAlias}
      model={request.senderModel} mobile={request.senderDeviceType === "Mobile"} />
    <FileList files={request.files} count={selected.length} size={total} selection={request.accepted ? undefined : {
      excluded, disabled: busy, toggle: (id, checked) => setExcluded((current) => {
        const next = new Set(current);
        if (checked) next.delete(id);
        else next.add(id);
        return next;
      }),
    }} />
    {request.accepted && <div className="transfer-receive__progress" role="status">
      <strong>{t.receivedOf(formatBytes(request.receivedBytes), formatBytes(request.totalBytes))}</strong>
      <progress aria-label={t.receiving} value={request.receivedBytes} max={request.totalBytes || 1} />
    </div>}
    {(directoryError || transfer.error) && <p className="transfer-receive__error" role="alert">{directoryError || transfer.error}</p>}
    <footer className="transfer-receive__footer">
      <ReceiveFolder directory={directory} busy={busy} onChange={request.accepted ? undefined : () => void pickDirectory()} />
      <div className="transfer-receive__actions">
        {request.accepted ? <button className="transfer-receive__quiet" type="button" disabled={busy}
          onClick={() => void transfer.cancelReceive(request.sessionId)}>{t.cancelReceive}</button> : <>
          <button className="transfer-receive__quiet" type="button" disabled={busy}
            onClick={() => void transfer.answer(request.sessionId, false).then((ok) => { if (ok) return close(); })}>{t.decline}</button>
          <button className="transfer-receive__primary" type="button" disabled={busy || selected.length === 0}
            onClick={() => void transfer.answer(request.sessionId, true, selected.map(({ id }) => id), destination)}>
            <ArrowDownToLine size={16} aria-hidden="true" />{t.accept}
          </button>
        </>}
      </div>
    </footer>
  </>;
}

function ReceiveResult({ result, transfer, close, model, mobile }: {
  result: TransferRecord; transfer: Transfer; close: WindowClose; model?: string | null; mobile?: boolean;
}) {
  const t = useTranslation();
  const text = t.fileShelf;
  const [copied, setCopied] = useState(false);
  const [openError, setOpenError] = useState("");
  const firstFile = result.files[0];
  const completed = result.outcome === "completed";
  const outcome = completed ? text.receivedDone : result.outcome === "failed" ? text.failed : text.cancelled;
  const directory = firstFile?.path.replace(/[^\\/]+$/, "");
  return <>
    <ReceiptHeader title={outcome} sender={result.peer} model={model} mobile={mobile} state={completed ? "success" : "stopped"} />
    {firstFile && <FileList files={result.files.map((file) => ({ ...file, id: file.path }))}
      count={result.files.length} size={result.totalBytes} />}
    {(openError || transfer.error) && <p className="transfer-receive__error" role="alert">{openError || transfer.error}</p>}
    <footer className="transfer-receive__footer">
      {directory && <ReceiveFolder directory={directory} />}
      <div className="transfer-receive__actions">
        {firstFile && <button className="transfer-receive__quiet" type="button" disabled={transfer.busy}
          onClick={() => { setCopied(false); void transfer.copyReceived(result.files.map(({ path }) => path)).then(setCopied); }}>
          {copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
          <span aria-live="polite">{copied ? text.copied : text.copyFiles}</span>
        </button>}
        <button className={firstFile ? "transfer-receive__quiet" : "transfer-receive__primary"} type="button"
          onClick={() => void close()}>{t.common.close}</button>
        {firstFile && <button className="transfer-receive__primary" type="button" onClick={() => {
          setOpenError("");
          void transfer.reveal(firstFile.path).catch((reason: unknown) => setOpenError(String(reason)));
        }}><ArrowUpRight size={16} aria-hidden="true" />{text.revealInFolder}</button>}
      </div>
    </footer>
  </>;
}

export function TransferReceiveWindow() {
  const t = useTranslation();
  const text = t.fileShelf;
  const scheme = useDocumentTheme(useStoredTheme());
  const transfer = useFileTransfer();
  const { receive, history, revision } = transfer.snapshot;
  const [lastRequest, setLastRequest] = useState<{ id: string; accepted: boolean; model?: string | null; mobile: boolean }>();
  const [windowError, setWindowError] = useState("");
  const id = receive?.sessionId;
  const accepted = receive?.accepted ?? false;
  const model = receive?.senderModel;
  const mobile = receive?.senderDeviceType === "Mobile";
  useEffect(() => { if (id) setLastRequest({ id, accepted, model, mobile }); }, [id, accepted, model, mobile]);
  useEffect(() => {
    if (isTauri()) void setFileReceiveWindowTheme(scheme === "dark").catch((error: unknown) => {
      console.error("Could not apply the incoming transfer window theme", error);
    });
  }, [scheme]);
  const result = lastRequest && history.find(({ id, direction }) => id === lastRequest.id && direction === "receive");
  const settling = lastRequest?.accepted && !result;
  const close = () => getCurrentWindow().close().catch((reason: unknown) => setWindowError(String(reason)));
  return (
    <main className="transfer-receive" aria-labelledby="transfer-receive-title">
      <div className="transfer-receive__body">
        {receive ? <IncomingFiles key={receive.sessionId} request={receive} transfer={transfer} close={close} />
          : result ? <ReceiveResult key={result.id} result={result} transfer={transfer} close={close}
            model={lastRequest?.model} mobile={lastRequest?.mobile} /> : <>
            <ReceiptHeader title={settling ? text.receiving : revision > 0 ? text.cancelled : text.serviceStarting}
              state={revision > 0 && !settling ? "stopped" : "incoming"} />
            {transfer.error && <p className="transfer-receive__error" role="alert">{transfer.error}</p>}
            <footer className="transfer-receive__footer"><div className="transfer-receive__actions">
              <button className="transfer-receive__quiet" type="button" onClick={() => void close()}>{t.common.close}</button>
            </div></footer>
          </>}
        {windowError && <p className="transfer-receive__error" role="alert">{windowError}</p>}
      </div>
    </main>
  );
}
