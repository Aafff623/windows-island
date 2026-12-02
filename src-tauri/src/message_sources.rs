//! One snapshot of which message clients are running, for the Messages page's queue.
//!
//! Running means the local desktop program exists, not that its remote account is online.
//! Mail is left out on purpose: the mail controller already knows whether IMAP is connected.

use serde::Serialize;

use crate::win32;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MessageSourceStatus {
    pub source: &'static str,
    pub running: bool,
}

const CLIENTS: &[(&str, &[&str])] = &[
    ("wechat", &["WeChat.exe", "Weixin.exe"]),
    ("qq", &["QQ.exe"]),
    ("telegram", &["Telegram.exe"]),
    ("dingtalk", &["DingTalk.exe"]),
    ("feishu", &["Feishu.exe"]),
    ("wecom", &["WXWork.exe"]),
];

/// Which of the six desktop clients are running now. One process snapshot per call;
/// cheap enough for the island to poll every few seconds.
#[tauri::command]
pub fn get_message_source_status() -> Vec<MessageSourceStatus> {
    let names: Vec<&str> = CLIENTS.iter().flat_map(|(_, executables)| *executables).copied().collect();
    let running = win32::process::running_executables(&names);
    CLIENTS
        .iter()
        .map(|(source, executables)| MessageSourceStatus {
            source,
            running: executables.iter().any(|name| running.iter().any(|found| found == &name.to_ascii_lowercase())),
        })
        .collect()
}

macro_rules! tauri_commands {
    ($next:ident [$($done:tt)*] $($rest:tt)*) => {
        $next!([$($done)*
            crate::message_sources::get_message_source_status,
        ] $($rest)*)
    };
}
pub(crate) use tauri_commands;
