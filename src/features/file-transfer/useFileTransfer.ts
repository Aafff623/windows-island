import { useCallback, useEffect, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import {
  answerFileTransferReceive, cancelFileTransferSend, clearFileTransferQueue, EMPTY_TRANSFER,
  getFileTransferState, listenFileTransferChanged, refreshFileTransferDevices, removeFileTransferItem,
  sendFileTransfer, setFileTransferSettings, type FileTransferSnapshot,
} from "./api";

/** Shared transfer snapshot and the actions the panel asks for. */
export function useFileTransfer() {
  const [snapshot, setSnapshot] = useState<FileTransferSnapshot>(EMPTY_TRANSFER);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void getFileTransferState().then((next) => { if (!disposed) setSnapshot(next); }).catch(() => undefined);
    void listenFileTransferChanged(({ payload }) => { if (!disposed) setSnapshot(payload); }).then((stop) => {
      if (disposed) stop(); else unlisten = stop;
    }).catch(() => undefined);
    return () => { disposed = true; unlisten?.(); };
  }, []);

  const run = useCallback(async (action: () => Promise<FileTransferSnapshot>) => {
    setBusy(true);
    setError("");
    try { setSnapshot(await action()); }
    catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setBusy(false); }
  }, []);

  return {
    snapshot, busy, error,
    refresh: () => run(refreshFileTransferDevices),
    remove: (id: string) => run(() => removeFileTransferItem(id)),
    clear: () => run(clearFileTransferQueue),
    send: (fingerprint: string) => run(() => sendFileTransfer(fingerprint, snapshot.queue.map((file) => file.id))),
    cancel: async () => { await cancelFileTransferSend().catch(() => undefined); },
    answer: (sessionId: string, accepted: boolean) => run(() => answerFileTransferReceive(sessionId, accepted)),
    saveSettings: (alias: string, port: number, receiveDir: string) => run(() => setFileTransferSettings(alias, port, receiveDir)),
  };
}
