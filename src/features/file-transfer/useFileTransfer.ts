import { useCallback, useEffect, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { holdIslandPicker } from "../../lib/islandPicker";
import {
  answerFileTransferReceive, cancelFileTransferReceive, cancelFileTransferSend, clearFileTransferQueue, copyFileTransferPaths, EMPTY_TRANSFER,
  enqueueFileTransferPaths, getFileTransferState, listenFileTransferChanged, refreshFileTransferDevices, removeFileTransferItem,
  openFileReceiveWindow, openFileTransferReceiveDir, revealFileTransferPath, sendFileTransfer, setFileTransferSettings, type FileTransferSnapshot,
} from "./api";

/** Shared transfer snapshot and the actions the panel asks for. */
export function useFileTransfer() {
  const [snapshot, setSnapshot] = useState<FileTransferSnapshot>(EMPTY_TRANSFER);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const accept = useCallback((next: FileTransferSnapshot | null | undefined) => {
    if (!next || !Array.isArray(next.devices) || !Array.isArray(next.queue)) return;
    setSnapshot((current) => next.revision >= current.revision ? next : current);
  }, []);

  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    const whileMounted = (next: FileTransferSnapshot | null | undefined) => {
      if (!disposed) accept(next);
    };
    void listenFileTransferChanged(({ payload }) => whileMounted(payload)).then((stop) => {
      if (disposed) { stop(); return undefined; }
      unlisten = stop;
      return getFileTransferState().then(whileMounted);
    }).catch((reason: unknown) => { if (!disposed) setError(String(reason)); });
    return () => { disposed = true; unlisten?.(); };
  }, [accept]);

  const run = useCallback(async (action: () => Promise<FileTransferSnapshot | null>) => {
    setBusy(true);
    setError("");
    try {
      accept(await action());
      return true;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
      return false;
    }
    finally { setBusy(false); }
  }, [accept]);

  return {
    snapshot, busy, error,
    pickFiles: () => run(async () => {
      const release = holdIslandPicker();
      try {
        const paths = await open({ multiple: true, directory: false });
        return paths?.length ? await enqueueFileTransferPaths(paths) : null;
      } finally {
        release();
      }
    }),
    enqueue: (paths: string[]) => run(() => enqueueFileTransferPaths(paths)),
    refresh: () => run(refreshFileTransferDevices),
    remove: (id: string) => run(() => removeFileTransferItem(id)),
    clear: () => run(clearFileTransferQueue),
    send: (fingerprint: string) => run(() => sendFileTransfer(fingerprint, snapshot.queue.map((file) => file.id))),
    cancel: () => run(async () => { await cancelFileTransferSend(); return getFileTransferState(); }),
    cancelReceive: (sessionId: string) => run(() => cancelFileTransferReceive(sessionId)),
    answer: (sessionId: string, accepted: boolean, fileIds?: string[], receiveDir?: string) =>
      run(() => answerFileTransferReceive(sessionId, accepted, fileIds, receiveDir)),
    saveSettings: (alias: string, port: number, receiveDir: string) => run(() => setFileTransferSettings(alias, port, receiveDir)),
    reveal: (path: string) => revealFileTransferPath(path),
    openReceiveDir: () => openFileTransferReceiveDir(),
    openReceive: () => run(async () => { await openFileReceiveWindow(); return null; }),
    copyReceived: (paths: string[]) => run(async () => { await copyFileTransferPaths(paths); return getFileTransferState(); }),
  };
}
