import { invoke } from "@tauri-apps/api/core";
import { listen, type EventCallback } from "@tauri-apps/api/event";

export type TransferDevice = {
  fingerprint: string;
  alias: string;
  model: string | null;
  deviceType: string | null;
  host: string;
  port: number;
  protocol: string;
  available: boolean;
};

export type QueuedFile = { id: string; path: string; name: string; size: number };

export type SendState = {
  deviceAlias: string;
  sentBytes: number;
  totalBytes: number;
  state: "waiting" | "sending" | "done" | "failed" | "cancelled";
  error: string | null;
};

export type ReceiveFile = { id: string; name: string; size: number };
export type ReceiveRequest = {
  sessionId: string;
  senderAlias: string;
  senderModel?: string | null;
  senderDeviceType?: string | null;
  receiveDir?: string;
  files: ReceiveFile[];
  totalBytes: number;
  accepted: boolean;
  receivedBytes: number;
};

export type HistoryFile = { name: string; path: string; size: number };
export type TransferRecord = {
  id: string;
  direction: "send" | "receive";
  peer: string;
  files: HistoryFile[];
  totalBytes: number;
  finishedAt: number;
  outcome: "completed" | "failed" | "cancelled";
};

export type FileTransferSnapshot = {
  revision: number;
  alias: string;
  port: number;
  configuredPort: number;
  receiveDir: string;
  running: boolean;
  error: string | null;
  devices: TransferDevice[];
  queue: QueuedFile[];
  send: SendState | null;
  receive: ReceiveRequest | null;
  history: TransferRecord[];
  lastTransfer: TransferRecord | null;
};

export const FILE_TRANSFER_CHANGED_EVENT = "file-transfer-changed";

export const EMPTY_TRANSFER: FileTransferSnapshot = {
  revision: 0, alias: "", port: 0, configuredPort: 53317, receiveDir: "", running: false, error: null,
  devices: [], queue: [], send: null, receive: null, history: [], lastTransfer: null,
};

export const getFileTransferState = () => invoke<FileTransferSnapshot>("get_file_transfer_state");
export const enqueueFileTransferPaths = (paths: string[]) => invoke<FileTransferSnapshot>("enqueue_file_transfer_paths", { paths });
export const removeFileTransferItem = (id: string) => invoke<FileTransferSnapshot>("remove_file_transfer_item", { id });
export const clearFileTransferQueue = () => invoke<FileTransferSnapshot>("clear_file_transfer_queue");
export const refreshFileTransferDevices = () => invoke<FileTransferSnapshot>("refresh_file_transfer_devices");
export const sendFileTransfer = (fingerprint: string, itemIds: string[]) => invoke<FileTransferSnapshot>("send_file_transfer", { fingerprint, itemIds });
export const cancelFileTransferSend = () => invoke<boolean>("cancel_file_transfer_send");
export const cancelFileTransferReceive = (sessionId: string) =>
  invoke<FileTransferSnapshot>("cancel_file_transfer_receive", { sessionId });
export const answerFileTransferReceive = (sessionId: string, accepted: boolean, fileIds?: string[], receiveDir?: string) =>
  invoke<FileTransferSnapshot>("answer_file_transfer_receive", { sessionId, accepted, fileIds, receiveDir });
export const openFileReceiveWindow = () => invoke<void>("open_file_receive_window");
export const setFileReceiveWindowTheme = (dark: boolean) => invoke<void>("set_file_receive_window_theme", { dark });
export const setFileTransferSettings = (alias: string, port: number, receiveDir: string) =>
  invoke<FileTransferSnapshot>("set_file_transfer_settings", { alias, port, receiveDir });
export const listenFileTransferChanged = (handler: EventCallback<FileTransferSnapshot>) =>
  listen<FileTransferSnapshot>(FILE_TRANSFER_CHANGED_EVENT, handler);

/** A small preview for an image path, or null for non-images; used by the LAN queue cards. */
export const getFileTransferThumbnail = (path: string) =>
  invoke<string | null>("get_file_path_thumbnail", { path });

export const revealFileTransferPath = (path: string) => invoke<void>("reveal_file_transfer_path", { path });
export const openFileTransferReceiveDir = () => invoke<void>("open_file_transfer_receive_dir");
export const copyFileTransferPaths = (paths: string[]) => invoke<void>("copy_file_transfer_paths_to_clipboard", { paths });
