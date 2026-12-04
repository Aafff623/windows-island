//! Process and installation checks for the desktop message clients.

use std::{
    path::{Path, PathBuf},
    process::Command,
};

use serde::Serialize;
use windows::Win32::System::Registry::{HKEY_CLASSES_ROOT, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};

use crate::win32::{process, registry};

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
    let names: Vec<&str> = CLIENTS
        .iter()
        .flat_map(|(_, executables)| *executables)
        .copied()
        .collect();
    let running = process::running_executables(&names);
    CLIENTS
        .iter()
        .map(|(source, executables)| MessageSourceStatus {
            source,
            running: executables.iter().any(|name| {
                running
                    .iter()
                    .any(|found| found == &name.to_ascii_lowercase())
            }),
        })
        .collect()
}

fn executable_names(source: &str) -> Option<&'static [&'static str]> {
    CLIENTS
        .iter()
        .find(|(id, _)| *id == source)
        .map(|(_, names)| *names)
}

fn executable(path: PathBuf, names: &[&str]) -> Option<PathBuf> {
    (path.is_absolute()
        && path
            .file_name()
            .and_then(|name| name.to_str())
            .is_some_and(|name| {
                names
                    .iter()
                    .any(|expected| name.eq_ignore_ascii_case(expected))
            })
        && path.is_file())
    .then_some(path)
}

pub(crate) fn installed_executable(source: &str) -> Option<PathBuf> {
    let names = executable_names(source)?;
    let folders: &[&str] = match source {
        "wechat" => &[r"Tencent\Weixin", r"Tencent\WeChat"],
        "qq" => &[r"Tencent\QQNT", r"Tencent\QQ", r"Tencent\QQ\Bin", "QQ"],
        "telegram" => &["Telegram Desktop"],
        "dingtalk" => &[r"DingDing\DingTalk", "DingTalk"],
        "feishu" => &["Feishu", r"Programs\Feishu"],
        "wecom" => &[r"Tencent\WeCom", r"Tencent\WXWork"],
        _ => return None,
    };
    for root in [HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE] {
        for name in names {
            let key = format!(r"Software\Microsoft\Windows\CurrentVersion\App Paths\{name}");
            if let Some(path) = registry::read_string(root, &key, "")
                .and_then(|path| executable(PathBuf::from(path.trim().trim_matches('"')), names))
            {
                return Some(path);
            }
        }
    }
    for variable in [
        "LOCALAPPDATA",
        "APPDATA",
        "ProgramFiles",
        "ProgramFiles(x86)",
        "ProgramW6432",
    ] {
        if let Some(root) = std::env::var_os(variable).map(PathBuf::from) {
            for folder in folders {
                let directory = root.join(folder);
                if let Some(path) = names
                    .iter()
                    .find_map(|name| executable(directory.join(name), names))
                {
                    return Some(path);
                }
            }
        }
    }
    for root in [HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE] {
        for base in [
            r"Software\Microsoft\Windows\CurrentVersion\Uninstall",
            r"Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall",
        ] {
            for entry in registry::subkeys(root, base) {
                let key = format!(r"{base}\{entry}");
                if let Some(path) =
                    registry::read_string(root, &key, "DisplayIcon").and_then(|icon| {
                        executable(PathBuf::from(registry::display_icon_path(&icon)), names)
                    })
                {
                    return Some(path);
                }
                if let Some(folder) = registry::read_string(root, &key, "InstallLocation") {
                    let folder = Path::new(folder.trim().trim_matches('"'));
                    if let Some(path) = names
                        .iter()
                        .find_map(|name| executable(folder.join(name), names))
                    {
                        return Some(path);
                    }
                }
            }
        }
    }
    None
}

pub(crate) fn start_client(source: &str) -> Result<(), String> {
    let path = installed_executable(source).ok_or("message-client:not-found")?;
    let mut command = Command::new(&path);
    if let Some(folder) = path.parent() {
        command.current_dir(folder);
    }
    command
        .spawn()
        .map(|_| ())
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn detect_message_client(source: String) -> Result<bool, String> {
    let names = executable_names(&source).ok_or("Unknown desktop message source.")?;
    tauri::async_runtime::spawn_blocking(move || {
        !process::running_executables(names).is_empty()
            || match source.as_str() {
                "wechat" => crate::wechat_reminders::installed_wechat().is_some(),
                "telegram" => {
                    installed_executable(&source).is_some()
                        || registry::read_command(HKEY_CLASSES_ROOT, r"tg\shell\open\command")
                            .is_some_and(|handler| !handler.trim().is_empty())
                }
                _ => installed_executable(&source).is_some(),
            }
    })
    .await
    .map_err(|error| error.to_string())
}

macro_rules! tauri_commands {
    ($next:ident [$($done:tt)*] $($rest:tt)*) => {
        $next!([$($done)*
            crate::message_sources::get_message_source_status,
            crate::message_sources::detect_message_client,
        ] $($rest)*)
    };
}
pub(crate) use tauri_commands;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn requires_a_real_matching_absolute_executable() {
        let path = std::env::current_exe().unwrap();
        let name = path
            .file_name()
            .unwrap()
            .to_str()
            .unwrap()
            .to_ascii_uppercase();
        assert_eq!(executable(path.clone(), &[&name]), Some(path.clone()));
        assert_eq!(executable(path, &["QQ.exe"]), None);
        assert_eq!(executable(PathBuf::from("QQ.exe"), &["QQ.exe"]), None);
        assert_eq!(executable_names("qqMail"), None);
    }
}
