//! LocalSend-compatible LAN file transfer: discovery, sending and receiving.
//!
//! The protocol, TLS and device store come from the official `localsend` core. This module
//! only owns the app-level lifecycle, the queue and the Tauri bridge.

mod identity;
mod receiving;
mod sending;
mod service;

use std::{
    collections::HashMap,
    path::PathBuf,
    sync::{Arc, Mutex, OnceLock},
};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};
use tokio::sync::oneshot;
use tokio_util::sync::CancellationToken;

use identity::{Identity, TransferSettings};

pub const FILE_TRANSFER_CHANGED_EVENT: &str = "file-transfer-changed";

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TransferDevice {
    pub fingerprint: String,
    pub alias: String,
    pub model: Option<String>,
    pub device_type: Option<String>,
    pub host: String,
    pub port: u16,
    pub protocol: String,
    pub available: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QueuedFile {
    pub id: String,
    pub path: String,
    pub name: String,
    pub size: u64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SendState {
    pub device_alias: String,
    pub sent_bytes: u64,
    pub total_bytes: u64,
    pub state: String,
    pub error: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReceiveFileView {
    pub id: String,
    pub name: String,
    pub size: u64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReceiveRequestView {
    pub session_id: String,
    pub sender_alias: String,
    pub files: Vec<ReceiveFileView>,
    pub total_bytes: u64,
    pub accepted: bool,
    pub received_bytes: u64,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryFile {
    pub name: String,
    pub path: String,
    pub size: u64,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TransferRecord {
    pub id: String,
    /// `send` or `receive`.
    pub direction: String,
    pub peer: String,
    pub files: Vec<HistoryFile>,
    pub total_bytes: u64,
    pub finished_at: i64,
    /// `completed` or `failed`.
    pub outcome: String,
}

#[derive(Clone, Debug, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct HistoryFileData {
    history: Vec<TransferRecord>,
}

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileTransferSnapshot {
    pub alias: String,
    pub port: u16,
    pub receive_dir: String,
    pub running: bool,
    pub error: Option<String>,
    pub devices: Vec<TransferDevice>,
    pub queue: Vec<QueuedFile>,
    pub send: Option<SendState>,
    pub receive: Option<ReceiveRequestView>,
    pub history: Vec<TransferRecord>,
    pub last_transfer: Option<TransferRecord>,
}

pub(crate) struct State {
    pub settings: TransferSettings,
    pub identity: Identity,
    pub settings_path: PathBuf,
    pub devices: Vec<TransferDevice>,
    pub queue: Vec<QueuedFile>,
    pub send: Option<SendState>,
    pub receive: Option<ReceiveRequestView>,
    pub receive_saved: Vec<HistoryFile>,
    pub receive_pending: usize,
    pub receive_ended: bool,
    pub receive_finalized: bool,
    pub running: bool,
    pub error: Option<String>,
    pub port: u16,
    pub history: Vec<TransferRecord>,
    pub last_transfer: Option<TransferRecord>,
    pub history_path: PathBuf,
}

pub(crate) struct Service {
    pub app: AppHandle,
    pub state: Mutex<State>,
    pub discovery: Mutex<Option<Arc<localsend::discovery::DiscoveryHandle>>>,
    pub server: Mutex<Option<Arc<localsend::http::server::ServerHandle>>>,
    pub pending: Mutex<HashMap<String, oneshot::Sender<localsend::http::server::v2::PrepareUploadDecisionV2>>>,
    pub cancel: Mutex<Option<CancellationToken>>,
    pub server_stop: Mutex<Option<oneshot::Sender<()>>>,
    pub discovery_stop: Mutex<Option<oneshot::Sender<()>>>,
}

static SERVICE: OnceLock<Arc<Service>> = OnceLock::new();

pub(crate) fn service() -> Result<Arc<Service>, String> {
    SERVICE.get().cloned().ok_or_else(|| "文件传输服务尚未启动。".to_string())
}

fn snapshot_of(state: &State) -> FileTransferSnapshot {
    FileTransferSnapshot {
        alias: state.settings.alias.clone(),
        port: state.port,
        receive_dir: state.settings.receive_dir.clone(),
        running: state.running,
        error: state.error.clone(),
        devices: state.devices.clone(),
        queue: state.queue.clone(),
        send: state.send.clone(),
        receive: state.receive.clone(),
        history: state.history.iter().take(20).cloned().collect(),
        last_transfer: state.last_transfer.clone().or_else(|| state.history.first().cloned()),
    }
}

pub(crate) fn snapshot(service: &Service) -> Result<FileTransferSnapshot, String> {
    service.state.lock().map(|state| snapshot_of(&state)).map_err(|_| "文件传输状态不可用。".to_string())
}

pub(crate) fn emit_snapshot(service: &Service) {
    if let Ok(snapshot) = snapshot(service) {
        if let Err(error) = service.app.emit(FILE_TRANSFER_CHANGED_EVENT, snapshot) {
            eprintln!("failed to emit file transfer snapshot: {error}");
        }
    }
}

#[tauri::command]
pub fn get_file_transfer_state() -> Result<FileTransferSnapshot, String> {
    let service = service()?;
    snapshot(&service)
}

#[tauri::command]
pub fn enqueue_file_transfer_paths(paths: Vec<String>) -> Result<FileTransferSnapshot, String> {
    let service = service()?;
    let mut state = service.state.lock().map_err(|_| "文件传输状态不可用。".to_string())?;
    for raw in paths {
        let path = PathBuf::from(&raw);
        let metadata = std::fs::metadata(&path).map_err(|error| format!("无法读取文件 {raw}：{error}"))?;
        if !metadata.is_file() {
            return Err(format!("暂不支持文件夹：{raw}"));
        }
        if state.queue.iter().any(|item| item.path == raw) {
            continue;
        }
        let name = path.file_name().and_then(|name| name.to_str()).unwrap_or("file").to_string();
        state.queue.push(QueuedFile { id: uuid::Uuid::new_v4().to_string(), path: raw, name, size: metadata.len() });
    }
    drop(state);
    emit_snapshot(&service);
    snapshot(&service)
}

#[tauri::command]
pub fn remove_file_transfer_item(id: String) -> Result<FileTransferSnapshot, String> {
    let service = service()?;
    if let Ok(mut state) = service.state.lock() {
        state.queue.retain(|item| item.id != id);
    }
    emit_snapshot(&service);
    snapshot(&service)
}

#[tauri::command]
pub fn clear_file_transfer_queue() -> Result<FileTransferSnapshot, String> {
    let service = service()?;
    if let Ok(mut state) = service.state.lock() {
        state.queue.clear();
    }
    emit_snapshot(&service);
    snapshot(&service)
}

#[tauri::command]
pub async fn refresh_file_transfer_devices() -> Result<FileTransferSnapshot, String> {
    let service = service()?;
    let discovery = service.discovery.lock().ok().and_then(|guard| guard.clone());
    if let Some(discovery) = discovery {
        discovery.announce().await;
    }
    service::update_devices(&service);
    emit_snapshot(&service);
    snapshot(&service)
}

#[tauri::command]
pub async fn send_file_transfer(fingerprint: String, item_ids: Vec<String>) -> Result<FileTransferSnapshot, String> {
    sending::start(service()?, fingerprint, item_ids).await
}

#[tauri::command]
pub fn cancel_file_transfer_send() -> Result<bool, String> {
    let service = service()?;
    let token = service.cancel.lock().ok().and_then(|guard| guard.clone());
    match token {
        Some(token) => { token.cancel(); Ok(true) }
        None => Ok(false),
    }
}

#[tauri::command]
pub fn answer_file_transfer_receive(session_id: String, accepted: bool) -> Result<FileTransferSnapshot, String> {
    let service = service()?;
    let sender = service.pending.lock().map_err(|_| "接收请求状态不可用。".to_string())?.remove(&session_id);
    let Some(sender) = sender else { return Err("这条接收请求已经失效。".to_string()); };
    let decision = if accepted {
        let ids = service.state.lock().map(|state| state.receive.as_ref()
            .filter(|request| request.session_id == session_id)
            .map(|request| request.files.iter().map(|file| file.id.clone()).collect())
            .unwrap_or_default()).unwrap_or_default();
        localsend::http::server::v2::PrepareUploadDecisionV2::Accept(ids)
    } else {
        localsend::http::server::v2::PrepareUploadDecisionV2::Decline
    };
    sender.send(decision).map_err(|_| "接收方已经断开。".to_string())?;
    if let Ok(mut state) = service.state.lock() {
        if accepted {
            if let Some(request) = state.receive.as_mut() {
                request.accepted = true;
            }
        } else {
            state.receive = None;
        }
    }
    emit_snapshot(&service);
    snapshot(&service)
}

#[tauri::command]
pub fn set_file_transfer_settings(alias: String, port: u16, receive_dir: String) -> Result<FileTransferSnapshot, String> {
    let service = service()?;
    let mut state = service.state.lock().map_err(|_| "文件传输状态不可用。".to_string())?;
    let alias = alias.trim();
    if alias.is_empty() { return Err("设备名称不能为空。".to_string()); }
    if port < 1024 && port != 0 { return Err("端口需要大于 1023，或使用 0 自动分配。".to_string()); }
    let dir = receive_dir.trim();
    if dir.is_empty() { return Err("接收目录不能为空。".to_string()); }
    state.settings.alias = alias.chars().take(40).collect();
    state.settings.port = port;
    state.settings.receive_dir = dir.to_string();
    identity::save_settings(&state.settings_path, &state.settings)?;
    drop(state);
    emit_snapshot(&service);
    snapshot(&service)
}


/// Appends a completed transfer to the persisted history and refreshes the UI.
pub(crate) fn record_transfer(service: &Service, record: TransferRecord) {
    let (history_path, history) = {
        let Ok(mut state) = service.state.lock() else { return };
        state.history.insert(0, record.clone());
        state.history.truncate(50);
        state.last_transfer = Some(record);
        (state.history_path.clone(), state.history.clone())
    };
    if let Ok(text) = serde_json::to_string_pretty(&HistoryFileData { history }) {
        let _ = std::fs::write(history_path, text);
    }
    emit_snapshot(service);
}

pub(crate) fn copy_paths_to_clipboard(paths: &[String]) -> Result<(), String> {
    let paths: Vec<PathBuf> = paths.iter().map(PathBuf::from).filter(|path| path.exists()).collect();
    if paths.is_empty() { return Err("没有可复制的文件。".to_string()); }
    let path_strings: Vec<String> = paths.iter().map(|path| path.to_string_lossy().to_string()).collect();
    let _clipboard = clipboard_win::Clipboard::new_attempts(10)
        .map_err(|error| format!("无法打开剪贴板：{error}"))?;
    clipboard_win::raw::set_file_list_with(&path_strings, clipboard_win::options::DoClear)
        .map_err(|error| format!("无法把文件放到剪贴板：{error}"))
}

#[tauri::command]
pub fn reveal_file_transfer_path(path: String) -> Result<(), String> {
    tauri_plugin_opener::reveal_item_in_dir(&path).map_err(|error| format!("无法打开所在文件夹：{error}"))
}

#[tauri::command]
pub fn open_file_transfer_receive_dir() -> Result<(), String> {
    let service = service()?;
    let dir = service.state.lock().map_err(|_| "文件传输状态不可用。".to_string())?.settings.receive_dir.clone();
    tauri_plugin_opener::open_path(dir, None::<&str>).map_err(|error| format!("无法打开接收目录：{error}"))
}

#[tauri::command]
pub fn copy_file_transfer_paths_to_clipboard(paths: Vec<String>) -> Result<(), String> {
    copy_paths_to_clipboard(&paths)
}

pub fn init(app: &AppHandle) {
    if SERVICE.get().is_some() { return; }
    let data_dir = match app.path().app_data_dir() {
        Ok(dir) => dir.join("file-transfer"),
        Err(error) => { eprintln!("failed to resolve file transfer data dir: {error}"); return; }
    };
    if let Err(error) = std::fs::create_dir_all(&data_dir) {
        eprintln!("failed to create file transfer dir: {error}");
        return;
    }
    let settings_path = data_dir.join("settings.json");
    let default_receive = app.path().download_dir().map(|dir| dir.join("AI Native Island"))
        .unwrap_or_else(|_| data_dir.join("received"));
    let settings = identity::load_settings(&settings_path, default_receive);
    if let Err(error) = std::fs::create_dir_all(&settings.receive_dir) {
        eprintln!("failed to create receive dir: {error}");
    }
    let identity = match identity::load_or_generate(&data_dir) {
        Ok(identity) => identity,
        Err(error) => { eprintln!("failed to load file transfer identity: {error}"); return; }
    };
    let history_path = data_dir.join("history.json");
    let history = std::fs::read_to_string(&history_path).ok()
        .and_then(|text| serde_json::from_str::<HistoryFileData>(&text).ok())
        .map(|data| data.history)
        .unwrap_or_default();
    let port = settings.port;
    let service = Arc::new(Service {
        app: app.clone(),
        state: Mutex::new(State {
            settings, identity, settings_path,
            devices: Vec::new(), queue: Vec::new(), send: None, receive: None,
            receive_saved: Vec::new(), receive_pending: 0, receive_ended: false, receive_finalized: false,
            running: false, error: None, port, history, last_transfer: None, history_path,
        }),
        discovery: Mutex::new(None),
        server: Mutex::new(None),
        pending: Mutex::new(HashMap::new()),
        cancel: Mutex::new(None),
        server_stop: Mutex::new(None),
        discovery_stop: Mutex::new(None),
    });
    if SERVICE.set(service.clone()).is_err() { return; }
    tauri::async_runtime::spawn(service::start(service));
}

pub fn shutdown() {
    let Some(service) = SERVICE.get() else { return };
    if let Ok(Some(token)) = service.cancel.lock().map(|guard| guard.clone()) { token.cancel(); }
    if let Ok(mut stop) = service.server_stop.lock() { if let Some(stop) = stop.take() { let _ = stop.send(()); } }
    if let Ok(mut stop) = service.discovery_stop.lock() { if let Some(stop) = stop.take() { let _ = stop.send(()); } }
    if let Ok(mut server) = service.server.lock() { server.take(); }
    if let Ok(mut discovery) = service.discovery.lock() { discovery.take(); }
}

macro_rules! tauri_commands {
    ($next:ident [$($done:tt)*] $($rest:tt)*) => {
        $next!([$($done)*
            crate::file_transfer::get_file_transfer_state,
            crate::file_transfer::enqueue_file_transfer_paths,
            crate::file_transfer::remove_file_transfer_item,
            crate::file_transfer::clear_file_transfer_queue,
            crate::file_transfer::refresh_file_transfer_devices,
            crate::file_transfer::send_file_transfer,
            crate::file_transfer::cancel_file_transfer_send,
            crate::file_transfer::answer_file_transfer_receive,
            crate::file_transfer::set_file_transfer_settings,
            crate::file_transfer::reveal_file_transfer_path,
            crate::file_transfer::open_file_transfer_receive_dir,
            crate::file_transfer::copy_file_transfer_paths_to_clipboard,
        ] $($rest)*)
    };
}
pub(crate) use tauri_commands;
