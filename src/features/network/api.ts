import { invoke } from "@tauri-apps/api/core";

export type NetworkMode = "auto" | "custom" | "direct";
export type ProxyProtocol = "http" | "https" | "socks5";

export type NetworkSettings = {
  mode: NetworkMode;
  protocol: ProxyProtocol;
  host: string;
  port: number;
  username: string;
};

export type PublicProxy = {
  protocol: ProxyProtocol;
  host: string;
  port: number;
  username: string;
};

export type NetworkStatus = {
  settings: NetworkSettings;
  source: "environment" | "system" | "custom" | "direct";
  proxy: PublicProxy | null;
  bypass: string[];
  hasPassword: boolean;
  warnings: string[];
};

export type NetworkTestTarget = "update" | "llm" | "search" | "gmail";

export type NetworkTestResult = {
  target: NetworkTestTarget;
  ok: boolean;
  code: string;
  status: number | null;
};

export const networkGetStatus = () => invoke<NetworkStatus>("network_get_status");
export const networkSaveSettings = (settings: NetworkSettings) =>
  invoke<NetworkStatus>("network_save_settings", { settings });
export const networkSetPassword = (password: string) =>
  invoke<NetworkStatus>("network_set_password", { password });
export const networkClearPassword = () => invoke<NetworkStatus>("network_clear_password");
export const networkTest = (request: {
  target: NetworkTestTarget;
  llmBaseUrl?: string;
  searchProvider?: string;
}) => invoke<NetworkTestResult>("network_test", { request });
