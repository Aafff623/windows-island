//! Outgoing sessions: prepare-upload, streamed file uploads, progress and cancellation.

use std::{collections::HashMap, path::PathBuf, sync::{atomic::{AtomicBool, AtomicU64, Ordering}, Arc}, time::Duration};

use futures_util::StreamExt;
use localsend::{
    http::{client::v2::LsHttpClientV2, dto_v2::{PrepareUploadRequestDtoV2, RegisterDtoV2}},
    model::{discovery::{ProtocolType, PROTOCOL_VERSION_V2}, transfer::{FileContent, FileDto}},
    reqwest::Body,
};
use tokio_util::sync::CancellationToken;

use super::{emit_snapshot, identity::Identity, record_transfer, HistoryFile, QueuedFile, SendState, Service, TransferRecord};

pub(super) async fn start(service: Arc<Service>, fingerprint: String, item_ids: Vec<String>) -> Result<super::FileTransferSnapshot, String> {
    let discovery = service.discovery.lock().ok().and_then(|guard| guard.clone())
        .ok_or_else(|| "设备发现尚未启动。".to_string())?;
    let device = discovery.devices().into_iter()
        .find(|device| device.confirmed && device.device.fingerprint == fingerprint)
        .ok_or_else(|| "找不到这台设备，请刷新后再试。".to_string())?;
    let (items, identity, alias, port) = {
        let state = service.state.lock().map_err(|_| "文件传输状态不可用。".to_string())?;
        let wanted: std::collections::HashSet<&String> = item_ids.iter().collect();
        let items: Vec<QueuedFile> = state.queue.iter().filter(|item| wanted.contains(&item.id)).cloned().collect();
        if items.is_empty() { return Err("请先选择要发送的文件。".to_string()); }
        (items, state.identity.clone(), state.settings.alias.clone(), state.port)
    };
    let peer = device.device.alias.clone();
    if let Ok(mut state) = service.state.lock() {
        state.send = Some(SendState { device_alias: peer.clone(), sent_bytes: 0, total_bytes: items.iter().map(|item| item.size).sum(), state: "waiting".to_string(), error: None });
        state.error = None;
    }
    emit_snapshot(&service);
    let cancel = CancellationToken::new();
    if let Ok(mut slot) = service.cancel.lock() { *slot = Some(cancel.clone()); }
    let task_service = Arc::clone(&service);
    tauri::async_runtime::spawn(async move {
        let result = run(&task_service, device, items.clone(), identity, alias, port, cancel.clone()).await;
        if let Ok(mut state) = task_service.state.lock() {
            if let Some(send) = state.send.as_mut() {
                if cancel.is_cancelled() {
                    send.state = "cancelled".to_string();
                } else if let Err(error) = &result {
                    send.state = "failed".to_string();
                    send.error = Some(error.clone());
                } else {
                    send.state = "done".to_string();
                    send.sent_bytes = send.total_bytes;
                }
            }
            if result.is_ok() {
                let sent: std::collections::HashSet<&str> = items.iter().map(|item| item.id.as_str()).collect();
                state.queue.retain(|item| !sent.contains(item.id.as_str()));
            }
        }
        if result.is_ok() {
            record_transfer(&task_service, TransferRecord {
                id: uuid::Uuid::new_v4().to_string(), direction: "send".to_string(), peer,
                files: items.iter().map(|item| HistoryFile { name: item.name.clone(), path: item.path.clone(), size: item.size }).collect(),
                total_bytes: items.iter().map(|item| item.size).sum(), finished_at: now_ms(), outcome: "completed".to_string(),
            });
        }
        if let Ok(mut slot) = task_service.cancel.lock() { *slot = None; }
        emit_snapshot(&task_service);
    });
    super::snapshot(&service)
}

async fn run(
    service: &Arc<Service>,
    device: localsend::discovery::StatefulDevice,
    items: Vec<QueuedFile>,
    identity: Identity,
    alias: String,
    own_port: u16,
    cancel: CancellationToken,
) -> Result<(), String> {
    let http = device.get_best_channel().and_then(|channel| channel.http())
        .ok_or_else(|| "设备没有可连接的地址。".to_string())?;
    let protocol = http.protocol;
    let expected = if protocol == ProtocolType::Https { Some(device.device.fingerprint.clone()) } else { None };
    let client = LsHttpClientV2::try_new(&identity.key_pem, &identity.cert_pem, expected, None)
        .map_err(|error| format!("无法建立安全连接：{error}"))?;
    let mut files = HashMap::new();
    let mut sources = HashMap::new();
    for item in &items {
        let file = FileDto {
            id: item.id.clone(),
            file_name: item.name.clone(),
            size: item.size,
            file_type: mime_guess::from_path(&item.path).first_or_octet_stream().essence_str().to_string(),
            sha256: None,
            preview: None,
            metadata: None,
        };
        files.insert(item.id.clone(), file);
        sources.insert(item.id.clone(), PathBuf::from(&item.path));
    }
    let prepared = client.prepare_upload(
        protocol, &http.host, http.port, None,
        PrepareUploadRequestDtoV2 {
            info: RegisterDtoV2 {
                alias, version: PROTOCOL_VERSION_V2.to_string(), device_model: Some("AI Native Island".to_string()),
                device_type: Some(localsend::model::discovery::DeviceType::Desktop),
                fingerprint: identity.fingerprint.clone(), port: own_port, protocol, download: false,
            },
            files,
        }, None, cancel.clone(),
    ).await.map_err(|error| describe_prepare(&error))?;
    let Some(response) = prepared.response else {
        return Ok(());
    };
    let total: u64 = items.iter().map(|item| item.size).sum();
    let progress = Arc::new(AtomicU64::new(0));
    let done = Arc::new(AtomicBool::new(false));
    let watcher = spawn_watcher(service, total, progress.clone(), done.clone());
    for item in &items {
        let Some(token) = response.files.get(&item.id) else { continue };
        let Some(path) = sources.get(&item.id) else { continue };
        let progress = Arc::clone(&progress);
        let stream = FileContent::Path(path.clone()).into_stream().map(move |chunk| {
            let chunk = chunk?;
            progress.fetch_add(chunk.len() as u64, Ordering::Relaxed);
            Ok::<_, std::io::Error>(chunk)
        });
        client.upload(protocol, &http.host, http.port, None, &response.session_id, &item.id, token, Body::wrap_stream(stream), cancel.clone())
            .await.map_err(|error| format!("上传 {} 失败：{error}", item.name))?;
    }
    done.store(true, Ordering::Release);
    let _ = watcher.await;
    Ok(())
}

fn spawn_watcher(service: &Arc<Service>, total: u64, progress: Arc<AtomicU64>, done: Arc<AtomicBool>) -> tokio::task::JoinHandle<()> {
    let service = Arc::clone(service);
    tokio::spawn(async move {
        let mut ticker = tokio::time::interval(Duration::from_millis(160));
        loop {
            ticker.tick().await;
            let sent = progress.load(Ordering::Relaxed).min(total);
            if let Ok(mut state) = service.state.lock() {
                if let Some(send) = state.send.as_mut() {
                    send.sent_bytes = sent;
                    send.state = "sending".to_string();
                }
            }
            emit_snapshot(&service);
            if done.load(Ordering::Acquire) { break; }
        }
    })
}

fn describe_prepare(error: &localsend::http::client::ClientError) -> String {
    let text = error.to_string();
    if text.contains("403") { "对方拒绝了这次传输。".to_string() }
    else if text.contains("409") { "对方正在接收另一份文件。".to_string() }
    else if text.contains("401") { "对方要求 PIN 码，本轮暂不支持。".to_string() }
    else { format!("等待对方接收失败：{text}") }
}

fn now_ms() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).ok()
        .and_then(|duration| i64::try_from(duration.as_millis()).ok()).unwrap_or(0)
}
