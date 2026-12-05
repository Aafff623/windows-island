import { invoke } from "@tauri-apps/api/core";
import { listen, type EventCallback } from "@tauri-apps/api/event";

const IPC = "plugin:ente-auth|ente_auth_";
const CLOSED = "ente-auth-closed";

export type AuthEntry = { id: string; name: string; account: string };
export type AuthEntries = { entries: AuthEntry[]; version: string; source: "cache" | "synced" | "stale" };
export type AuthCode = { code: string; validUntil: number };

export const listAuthEntries = (sessionId: string, account: string, online: boolean) =>
  invoke<AuthEntries>(`${IPC}list`, { sessionId, account, online });
export const readAuthCode = (sessionId: string, id: string) => invoke<AuthCode>(`${IPC}read`, { sessionId, id });
export const copyAuthCode = (sessionId: string, id: string) => invoke<void>(`${IPC}copy`, { sessionId, id });
export const closeAuthPanel = (sessionId: string) => invoke<void>(`${IPC}close`, { sessionId });
export const listenAuthClosed = (handler: EventCallback<string>) => listen(CLOSED, handler);
