//! Incoming LocalSend sessions: request cards, decisions, file targets and progress.

use std::{path::{Path, PathBuf}, sync::Arc};

use localsend::{
    http::server::{common::save::FileUploadTarget, v2::{PrepareUploadDecisionV2, ServerEventV2, SessionEndReasonV2}},
    util::filename::{sanitize_path, Rules},
};
use tokio::sync::{mpsc, oneshot};

use super::{service::observe_registration, emit_snapshot, ReceiveFileView, ReceiveRequestView, Service};

pub(super) async fn pump(service: Arc<Service>, mut events: mpsc::Receiver<ServerEventV2>) {
    while let Some(event) = events.recv().await {
        match event {
            ServerEventV2::Register { ip, info } => observe_registration(&service, &ip, &info),
            ServerEventV2::PrepareUpload { session_id, info, files, decision_tx, .. } => {
                on_prepare(&service, session_id, info.alias, files, decision_tx);
            }
            ServerEventV2::FileUpload { session_id, file, target_tx, .. } => {
                on_file(&service, session_id, file, target_tx);
            }
            ServerEventV2::SessionEnd { session_id, reason } => {
                on_session_end(&service, &session_id, reason);
            }
            ServerEventV2::PrepareUploadAborted { session_id } | ServerEventV2::CancelReceived { session_id, .. } => {
                on_session_end(&service, &session_id, SessionEndReasonV2::Cancelled);
            }
            ServerEventV2::ListenerFailed { error } => {
                if let Ok(mut state) = service.state.lock() {
                    state.error = Some(format!("接收服务中断：{error}"));
                }
                emit_snapshot(&service);
            }
        }
    }
}

fn on_prepare(
    service: &Service,
    session_id: String,
    sender_alias: String,
    files: std::collections::HashMap<String, localsend::model::transfer::FileDto>,
    decision_tx: oneshot::Sender<PrepareUploadDecisionV2>,
) {
    let mut views: Vec<ReceiveFileView> = files.values()
        .map(|file| ReceiveFileView { id: file.id.clone(), name: file.file_name.clone(), size: file.size })
        .collect();
    views.sort_by_key(|a| a.name.to_lowercase());
    let total_bytes = views.iter().map(|file| file.size).sum();
    if let Ok(mut pending) = service.pending.lock() {
        pending.insert(session_id.clone(), decision_tx);
    }
    if let Ok(mut state) = service.state.lock() {
        state.receive = Some(ReceiveRequestView { session_id, sender_alias, files: views, total_bytes, accepted: false, received_bytes: 0 });
    }
    emit_snapshot(service);
}

fn on_file(
    service: &Arc<Service>,
    session_id: String,
    file: localsend::model::transfer::FileDto,
    target_tx: oneshot::Sender<FileUploadTarget>,
) {
    let dir = service.state.lock().ok().map(|state| PathBuf::from(&state.settings.receive_dir)).unwrap_or_default();
    if let Err(error) = std::fs::create_dir_all(&dir) {
        eprintln!("failed to create receive dir: {error}");
        return;
    }
    let name = sanitize_path(&file.file_name, Rules::Windows);
    let path = unique_path(&dir, &name);
    let (result_tx, result_rx) = oneshot::channel();
    let (progress_tx, mut progress_rx) = mpsc::channel(16);
    if target_tx.send(FileUploadTarget::Path { path: path.clone(), result_tx, progress_tx: Some(progress_tx) }).is_err() {
        return;
    }
    let service = Arc::clone(service);
    tauri::async_runtime::spawn(async move {
        while let Some(bytes) = progress_rx.recv().await {
            update_received(&service, &session_id, bytes);
        }
        match result_rx.await {
            Ok(Ok(())) => {}
            Ok(Err(error)) => {
                if let Ok(mut state) = service.state.lock() { state.error = Some(format!("接收 {} 失败：{error}", file.file_name)); }
                emit_snapshot(&service);
            }
            Err(_) => {}
        }
    });
}

fn update_received(service: &Service, session_id: &str, bytes: u64) {
    if let Ok(mut state) = service.state.lock() {
        if let Some(request) = state.receive.as_mut().filter(|request| request.session_id == session_id) {
            request.received_bytes = request.received_bytes.max(bytes);
        }
    }
    emit_snapshot(service);
}

fn on_session_end(service: &Service, session_id: &str, _reason: SessionEndReasonV2) {
    if let Ok(mut pending) = service.pending.lock() { pending.remove(session_id); }
    if let Ok(mut state) = service.state.lock() {
        if state.receive.as_ref().is_some_and(|request| request.session_id == session_id) {
            state.receive = None;
        }
    }
    emit_snapshot(service);
}

fn unique_path(dir: &Path, name: &str) -> PathBuf {
    let safe = if name.is_empty() { "received.bin" } else { name };
    let mut path = dir.join(safe);
    if !path.exists() { return path; }
    let stem = Path::new(safe).file_stem().and_then(|stem| stem.to_str()).unwrap_or("file");
    let extension = Path::new(safe).extension().and_then(|extension| extension.to_str());
    for index in 1..10_000 {
        let candidate = match extension {
            Some(extension) => format!("{stem} ({index}).{extension}"),
            None => format!("{stem} ({index})"),
        };
        path = dir.join(candidate);
        if !path.exists() { return path; }
    }
    dir.join(format!("{stem}-{}", uuid::Uuid::new_v4()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn received_names_keep_their_extension() {
        let dir = std::env::temp_dir().join(format!("island-receive-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).expect("temp dir");
        let first = unique_path(&dir, "photo.png");
        std::fs::write(&first, b"x").expect("first file");
        let second = unique_path(&dir, "photo.png");
        assert_ne!(first, second);
        assert!(second.to_string_lossy().contains("photo (1).png"));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
