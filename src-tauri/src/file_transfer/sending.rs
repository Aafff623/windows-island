//! Outgoing sessions: prepare-upload, streamed file uploads, progress and cancellation.

use std::{collections::HashMap, path::PathBuf, sync::{atomic::{AtomicBool, AtomicU64, Ordering}, Arc}, time::Duration};

use futures_util::StreamExt;
use localsend::{
    http::{client::v2::LsHttpClientV2, dto_v2::{PrepareUploadRequestDtoV2, RegisterDtoV2}},
    model::{discovery::{ProtocolType, PROTOCOL_VERSION_V2}, transfer::{FileContent, FileDto}},
    reqwest::Body,
};
use tokio_util::sync::CancellationToken;

use super::{emit_snapshot, identity::Identity, now_ms, record_transfer, HistoryFile, QueuedFile, SendState, Service, TransferRecord};

struct SendPlan {
    device: localsend::discovery::StatefulDevice,
    identity: Identity,
    alias: String,
    port: u16,
}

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
        (items, state.identity.clone(), state.active_alias.clone(), state.port)
    };
    let peer = device.device.alias.clone();
    let cancel = CancellationToken::new();
    let total = items.iter().map(|item| item.size).fold(0, u64::saturating_add);
    {
        let mut slot = service.cancel.lock().map_err(|_| "发送状态不可用。".to_string())?;
        if slot.is_some() { return Err("已有文件正在发送。".to_string()); }
        let mut state = service.state.lock().map_err(|_| "文件传输状态不可用。".to_string())?;
        state.send = Some(SendState { device_alias: peer.clone(), sent_bytes: 0, total_bytes: total, state: "waiting".to_string(), error: None });
        state.error = None;
        *slot = Some(cancel.clone());
    }
    emit_snapshot(&service);
    let task_service = Arc::clone(&service);
    tauri::async_runtime::spawn(async move {
        let plan = SendPlan { device, identity, alias, port };
        let progress = Arc::new(AtomicU64::new(0));
        let started = AtomicBool::new(false);
        let mut sent = Vec::new();
        let result = {
            let transfer = run(plan, &items, &cancel, &started, &progress, &mut sent);
            tokio::pin!(transfer);
            let mut ticker = tokio::time::interval(Duration::from_millis(160));
            loop {
                tokio::select! {
                    result = &mut transfer => break result,
                    _ = ticker.tick() => {
                        if started.load(Ordering::Relaxed) {
                            if let Ok(mut state) = task_service.state.lock() {
                                if let Some(send) = state.send.as_mut() {
                                    send.sent_bytes = progress.load(Ordering::Relaxed).min(total);
                                    send.state = "sending".to_string();
                                }
                            }
                            emit_snapshot(&task_service);
                        }
                    }
                }
            }
        };
        let outcome = if result.is_ok() { "completed" } else if cancel.is_cancelled() { "cancelled" } else { "failed" };
        if let Ok(mut state) = task_service.state.lock() {
            if let Some(send) = state.send.as_mut() {
                send.state = if outcome == "completed" { "done" } else { outcome }.to_owned();
                send.error = result.err().filter(|_| outcome == "failed");
                send.sent_bytes = sent.iter().map(|item: &&QueuedFile| item.size).fold(0, u64::saturating_add).min(total);
            }
            let ids: std::collections::HashSet<&str> = sent.iter().map(|item| item.id.as_str()).collect();
            state.queue.retain(|item| !ids.contains(item.id.as_str()));
        }
        record_transfer(&task_service, TransferRecord {
            id: uuid::Uuid::new_v4().to_string(), direction: "send".to_string(), peer,
            files: sent.iter().map(|item| HistoryFile { name: item.name.clone(), path: item.path.clone(), size: item.size }).collect(),
            total_bytes: sent.iter().map(|item| item.size).fold(0, u64::saturating_add), finished_at: now_ms(), outcome: outcome.to_owned(),
        });
        if let Ok(mut slot) = task_service.cancel.lock() { *slot = None; }
        emit_snapshot(&task_service);
    });
    super::snapshot(&service)
}

async fn run<'a>(
    plan: SendPlan,
    items: &'a [QueuedFile],
    cancel: &CancellationToken,
    started: &AtomicBool,
    progress: &Arc<AtomicU64>,
    sent: &mut Vec<&'a QueuedFile>,
) -> Result<(), String> {
    let SendPlan { device, identity, alias, port } = plan;
    let local_addresses = localsend::util::interface::host_addresses().unwrap_or_default();
    let http = super::service::remote_channel(&device, &local_addresses)
        .ok_or_else(|| "设备没有可连接的地址。".to_string())?;
    let protocol = http.protocol;
    let expected = if protocol == ProtocolType::Https { Some(device.device.fingerprint.clone()) } else { None };
    let client = LsHttpClientV2::try_new(&identity.key_pem, &identity.cert_pem, expected, None)
        .map_err(|error| format!("无法建立安全连接：{error}"))?;
    let mut files = HashMap::new();
    for item in items {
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
    }
    let prepared = client.prepare_upload(
        protocol, &http.host, http.port, None,
        PrepareUploadRequestDtoV2 {
            info: RegisterDtoV2 {
                alias, version: PROTOCOL_VERSION_V2.to_string(), device_model: Some("AI Native Island".to_string()),
                device_type: Some(localsend::model::discovery::DeviceType::Desktop),
                fingerprint: identity.fingerprint.clone(), port, protocol: ProtocolType::Https, download: false,
            },
            files,
        }, None, cancel.clone(),
    ).await.map_err(|error| describe_prepare(&error))?;
    let Some(response) = prepared.response else {
        return Err("对方没有接收本批文件。".to_string());
    };
    started.store(true, Ordering::Relaxed);
    for item in items {
        let Some(token) = response.files.get(&item.id) else { continue };
        let path = PathBuf::from(&item.path);
        let progress = Arc::clone(progress);
        let stream = FileContent::Path(path).into_stream().map(move |chunk| {
            let chunk = chunk?;
            progress.fetch_add(chunk.len() as u64, Ordering::Relaxed);
            Ok::<_, std::io::Error>(chunk)
        });
        if let Err(error) = client.upload(protocol, &http.host, http.port, None, &response.session_id, &item.id, token, Body::wrap_stream(stream), cancel.clone()).await {
            let notification = client.cancel(protocol, &http.host, http.port, &response.session_id);
            if !matches!(tokio::time::timeout(Duration::from_secs(2), notification).await, Ok(Ok(()))) {
                eprintln!("could not notify the receiving device that the transfer ended");
            }
            return Err(format!("上传 {} 失败：{error}", item.name));
        }
        sent.push(item);
    }
    if sent.len() != items.len() { return Err("对方只接受了部分文件，剩余文件仍在队列中。".to_string()); }
    Ok(())
}
fn describe_prepare(error: &localsend::http::client::ClientError) -> String {
    let text = error.to_string();
    if text.contains("403") { "对方拒绝了这次传输。".to_string() }
    else if text.contains("409") { "对方正在接收另一份文件。".to_string() }
    else if text.contains("401") { "对方要求 PIN 码，本轮暂不支持。".to_string() }
    else { format!("等待对方接收失败：{text}") }
}
