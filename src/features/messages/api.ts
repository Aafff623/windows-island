import { invoke } from "@tauri-apps/api/core";
import type { MessageSource } from "./messagePreview";

// Mirrors MessageSourceStatus in src-tauri/src/message_sources.rs.
export type NativeMessageSourceStatus = { source: MessageSource; running: boolean };
export type DesktopMessageSource = Exclude<MessageSource, "qqMail" | "gmail" | "mail" | "plugin">;

export function getMessageSourceStatus() {
  return invoke<NativeMessageSourceStatus[]>("get_message_source_status");
}

export function detectMessageClient(source: DesktopMessageSource) {
  return invoke<boolean>("detect_message_client", { source });
}
