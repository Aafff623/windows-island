//! LocalSend-compatible LAN file transfer: discovery, sending and receiving.
//!
//! The protocol, TLS and device store come from the official `localsend` core. This module
//! only owns the app-level lifecycle, the queue and the Tauri bridge.

mod clipboard_files;
mod identity;
mod receiving;
mod receive_window;
mod sending;
mod service;

use std::{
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
    pub sender_model: Option<String>,
    pub sender_device_type: Option<String>,
    pub receive_dir: String,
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
    /// `completed`, `failed` or `cancelled`.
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
    pub revision: u64,
    pub alias: String,
    pub port: u16,
    pub configured_port: u16,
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
    pub active_alias: String,
    pub devices: Vec<TransferDevice>,
    pub queue: Vec<QueuedFile>,
    pub send: Option<SendState>,
    receive: Option<receiving::ReceiveSession>,
    pub running: bool,
    pub error: Option<String>,
    pub port: u16,
    revision: u64,
    pub history: Vec<TransferRecord>,
    pub last_transfer: Option<TransferRecord>,
    pub history_path: PathBuf,
}

pub(crate) struct Service {
    pub app: AppHandle,
    pub state: Mutex<State>,
    pub discovery: Mutex<Option<Arc<localsend::discovery::DiscoveryHandle>>>,
    pub server: Mutex<Option<Arc<localsend::http::server::ServerHandle>>>,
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
        revision: state.revision,
        alias: state.settings.alias.clone(),
        port: state.port,
        configured_port: state.settings.port,
        receive_dir: state.settings.receive_dir.clone(),
        running: state.running,
        error: state.error.clone(),
        devices: state.devices.clone(),
        queue: state.queue.clone(),
        send: state.send.clone(),
        receive: state.receive.as_ref().map(|session| session.view.clone()),
        history: state.history.iter().take(20).cloned().collect(),
        last_transfer: state.last_transfer.clone().or_else(|| state.history.first().cloned()),
    }
}

pub(crate) fn snapshot(service: &Service) -> Result<FileTransferSnapshot, String> {
    service.state.lock().map(|state| snapshot_of(&state)).map_err(|_| "文件传输状态不可用。".to_string())
}

pub(crate) fn emit_snapshot(service: &Service) {
    let snapshot = {
        let Ok(mut state) = service.state.lock() else { return };
        state.revision += 1;
        snapshot_of(&state)
    };
    if let Err(error) = service.app.emit(FILE_TRANSFER_CHANGED_EVENT, snapshot) {
        eprintln!("failed to emit file transfer snapshot: {error}");
    }
}

#[tauri::command]
pub fn get_file_transfer_state() -> Result<FileTransferSnapshot, String> {
    let service = service()?;
    snapshot(&service)
}

#[tauri::command]
pub async fn enqueue_file_transfer_paths(paths: Vec<String>) -> Result<FileTransferSnapshot, String> {
    let service = service()?;
    let items = tauri::async_runtime::spawn_blocking(move || {
        paths.into_iter().map(|raw| {
            let path = PathBuf::from(&raw);
            let metadata = std::fs::metadata(&path).map_err(|error| format!("无法读取文件 {raw}：{error}"))?;
            if !metadata.is_file() {
                return Err(format!("暂不支持文件夹：{raw}"));
            }
            let name = path.file_name().and_then(|name| name.to_str()).unwrap_or("file").to_string();
            Ok(QueuedFile { id: uuid::Uuid::new_v4().to_string(), path: raw, name, size: metadata.len() })
        }).collect::<Result<Vec<_>, String>>()
    }).await.map_err(|error| error.to_string())??;
    let mut state = service.state.lock().map_err(|_| "文件传输状态不可用。".to_string())?;
    for item in items {
        if !state.queue.iter().any(|queued| queued.path == item.path) {
            state.queue.push(item);
        }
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
pub async fn answer_file_transfer_receive(session_id: String, accepted: bool, file_ids: Option<Vec<String>>, receive_dir: Option<String>) -> Result<FileTransferSnapshot, String> {
    let service = service()?;
    tauri::async_runtime::spawn_blocking(move || answer_receive(&service, &session_id, accepted, file_ids.as_deref(), receive_dir.as_deref()))
        .await.map_err(|error| error.to_string())?
}

fn answer_receive(service: &Service, session_id: &str, accepted: bool, file_ids: Option<&[String]>, receive_dir: Option<&str>) -> Result<FileTransferSnapshot, String> {
    let destination = if accepted {
        receive_dir.map(|directory| {
            let path = PathBuf::from(directory);
            if !path.is_absolute() || !path.is_dir() {
                return Err("请选择一个有效的接收目录。".to_string());
            }
            Ok(path)
        }).transpose()?
    } else { None };
    let mut state = service.state.lock().map_err(|_| "接收请求状态不可用。".to_string())?;
    let session = state.receive.as_mut().filter(|session| session.view.session_id == session_id)
        .ok_or_else(|| "这条接收请求已经失效。".to_string())?;
    let files = if accepted { Some(receiving::selected_files(&session.view.files, file_ids)?) } else { None };
    let sender = session.decision.take().ok_or_else(|| "这条接收请求已经处理。".to_string())?;
    use localsend::http::server::v2::PrepareUploadDecisionV2;
    let decision = match &files {
        Some(files) => PrepareUploadDecisionV2::Accept(files.iter().map(|file| file.id.clone()).collect()),
        None => PrepareUploadDecisionV2::Decline,
    };
    let sent = sender.send(decision).is_ok();
    if let Some(files) = files.filter(|_| sent) {
        receiving::mark_accepted(session, files, destination);
    } else {
        state.receive = None;
    }
    drop(state);
    if accepted && sent { receive_window::receiving_started(service); }
    emit_snapshot(service);
    if !sent { return Err("发送方已经断开。".to_string()); }
    snapshot(service)
}

#[tauri::command]
pub async fn cancel_file_transfer_receive(session_id: String) -> Result<FileTransferSnapshot, String> {
    let service = service()?;
    if !receiving::cancel_receive(&service, &session_id).await {
        return Err("这条接收请求已经结束。".to_string());
    }
    snapshot(&service)
}

#[tauri::command]
pub async fn open_file_receive_window() -> Result<(), String> {
    receive_window::open(&service()?, None).await
}

#[tauri::command]
pub fn set_file_receive_window_theme(window: tauri::WebviewWindow, dark: bool) -> Result<(), String> {
    receive_window::set_theme(&window, dark)
}

#[tauri::command]
pub async fn set_file_transfer_settings(alias: String, port: u16, receive_dir: String) -> Result<FileTransferSnapshot, String> {
    let service = service()?;
    let alias = alias.trim();
    if alias.is_empty() { return Err("设备名称不能为空。".to_string()); }
    if port < 1024 && port != 0 { return Err("端口需要大于 1023，或使用 0 自动分配。".to_string()); }
    let dir = receive_dir.trim();
    if dir.is_empty() { return Err("接收目录不能为空。".to_string()); }
    let settings = TransferSettings { alias: alias.chars().take(40).collect(), port, receive_dir: dir.to_owned() };
    let for_write = Arc::clone(&service);
    tauri::async_runtime::spawn_blocking(move || {
        let mut state = for_write.state.lock().map_err(|_| "文件传输状态不可用。".to_string())?;
        identity::save_settings(&state.settings_path, &settings)?;
        state.settings = settings;
        Ok::<(), String>(())
    }).await.map_err(|error| error.to_string())??;
    emit_snapshot(&service);
    snapshot(&service)
}


/// Serializes updates so an older snapshot cannot overwrite newer history.
pub(crate) fn record_transfer(service: &Service, record: TransferRecord) {
    {
        let Ok(mut state) = service.state.lock() else { return };
        state.history.insert(0, record.clone());
        state.history.truncate(50);
        state.last_transfer = Some(record);
        let result = serde_json::to_vec_pretty(&HistoryFileData { history: state.history.clone() })
            .map_err(|error| error.to_string())
            .and_then(|bytes| identity::write_json(&state.history_path, &bytes).map_err(|error| error.to_string()));
        if let Err(error) = result {
            state.error = Some(format!("无法保存文件传输历史：{error}"));
        }
    }
    emit_snapshot(service);
}

fn now_ms() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).ok()
        .and_then(|duration| i64::try_from(duration.as_millis()).ok()).unwrap_or(0)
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
pub async fn reveal_file_transfer_path(path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        tauri_plugin_opener::reveal_item_in_dir(&path).map_err(|error| format!("无法打开所在文件夹：{error}"))
    }).await.map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn open_file_transfer_receive_dir() -> Result<(), String> {
    let service = service()?;
    let dir = service.state.lock().map_err(|_| "文件传输状态不可用。".to_string())?.settings.receive_dir.clone();
    tauri::async_runtime::spawn_blocking(move || {
        std::fs::create_dir_all(&dir).map_err(|error| format!("无法创建接收目录：{error}"))?;
        tauri_plugin_opener::open_path(dir, None::<&str>).map_err(|error| format!("无法打开接收目录：{error}"))
    }).await.map_err(|error| error.to_string())?
}

#[tauri::command]
pub fn copy_file_transfer_paths_to_clipboard(paths: Vec<String>) -> Result<(), String> {
    copy_paths_to_clipboard(&paths)
}

pub fn init(app: &AppHandle, announce_on_lan: bool) {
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
            active_alias: settings.alias.clone(), settings, identity, settings_path,
            devices: Vec::new(), queue: Vec::new(), send: None, receive: None,
            running: false, error: None, port, revision: 0, history, last_transfer: None, history_path,
        }),
        discovery: Mutex::new(None),
        server: Mutex::new(None),
        cancel: Mutex::new(None),
        server_stop: Mutex::new(None),
        discovery_stop: Mutex::new(None),
    });
    if SERVICE.set(service.clone()).is_err() { return; }
    if announce_on_lan {
        tauri::async_runtime::spawn(service::start(service));
    }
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
            crate::file_transfer::cancel_file_transfer_receive,
            crate::file_transfer::answer_file_transfer_receive,
            crate::file_transfer::open_file_receive_window,
            crate::file_transfer::set_file_receive_window_theme,
            crate::file_transfer::set_file_transfer_settings,
            crate::file_transfer::reveal_file_transfer_path,
            crate::file_transfer::open_file_transfer_receive_dir,
            crate::file_transfer::copy_file_transfer_paths_to_clipboard,
        ] $($rest)*)
    };
}
pub(crate) use tauri_commands;
