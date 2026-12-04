//! Incoming LocalSend sessions, verified files, and aggregate progress.

use std::{collections::HashMap, fs::File, io::{self, Read}, path::{Path, PathBuf}, sync::Arc, time::{Duration, Instant}};

use image::{guess_format, ImageFormat};
use localsend::{
    http::server::{
        common::save::FileUploadTarget,
        v2::{PrepareUploadDecisionV2, ServerEventV2, SessionEndReasonV2},
    },
    model::transfer::FileDto,
    util::filename::{sanitize_path, Rules},
};
use tempfile::TempPath;
use tokio::sync::{mpsc, oneshot};

use super::{
    copy_paths_to_clipboard, emit_snapshot, now_ms, record_transfer, service::observe_registration,
    HistoryFile, ReceiveFileView, ReceiveRequestView, Service, TransferRecord,
};

pub(super) struct ReceiveSession {
    pub view: ReceiveRequestView,
    pub decision: Option<oneshot::Sender<PrepareUploadDecisionV2>>,
    directory: PathBuf,
    saved: Vec<HistoryFile>,
    progress: HashMap<String, u64>,
    pending: usize,
    ended: Option<SessionEndReasonV2>,
    last_activity: Instant,
}

impl ReceiveSession {
    fn update_progress(&mut self, id: &str, bytes: u64) {
        self.progress.insert(id.to_owned(), bytes);
        self.view.received_bytes = self.progress.values().copied().fold(0, u64::saturating_add);
    }
}

pub(super) async fn pump(service: Arc<Service>, mut events: mpsc::Receiver<ServerEventV2>) {
    let mut check = tokio::time::interval(Duration::from_secs(15));
    loop {
        let event = tokio::select! {
            event = events.recv() => event,
            _ = check.tick() => {
                expire_idle(&service).await;
                continue;
            }
        };
        let Some(event) = event else { break };
        match event {
            ServerEventV2::Register { ip, info } => observe_registration(&service, &ip, &info),
            ServerEventV2::PrepareUpload { session_id, info, files, decision_tx, .. } => {
                on_prepare(&service, session_id, info, files, decision_tx);
            }
            ServerEventV2::FileUpload { session_id, file_id, file, target_tx } => {
                on_file(&service, session_id, file_id, file, target_tx);
            }
            ServerEventV2::SessionEnd { session_id, reason } => {
                on_session_end(&service, &session_id, reason);
            }
            ServerEventV2::PrepareUploadAborted { session_id } => {
                on_session_end(&service, &session_id, SessionEndReasonV2::Cancelled);
            }
            ServerEventV2::CancelReceived { .. } => {}
            ServerEventV2::ListenerFailed { error } => {
                if let Ok(mut state) = service.state.lock() {
                    state.running = false;
                    state.error = Some(format!("接收服务中断：{error}"));
                }
                emit_snapshot(&service);
            }
        }
    }
}

async fn expire_idle(service: &Service) {
    let idle = service.state.lock().ok().and_then(|mut state| {
        let session = state.receive.as_mut()?;
        if session.pending != 0 || session.last_activity.elapsed() < Duration::from_secs(120) {
            return None;
        }
        let id = session.view.session_id.clone();
        if let Some(decision) = session.decision.take() {
            let _ = decision.send(PrepareUploadDecisionV2::Decline);
        }
        Some((id, session.view.accepted))
    });
    if let Some((id, accepted)) = idle {
        if accepted {
            let _ = cancel_receive(service, &id).await;
        } else {
            on_session_end(service, &id, SessionEndReasonV2::Cancelled);
        }
    }
}

pub(super) async fn cancel_receive(service: &Service, id: &str) -> bool {
    let server = service.server.lock().ok().and_then(|guard| guard.clone());
    let Some(server) = server else { return false };
    if !server.cancel_v2_session(id).await { return false; }
    on_session_end(service, id, SessionEndReasonV2::Cancelled);
    true
}

fn on_prepare(
    service: &Arc<Service>,
    session_id: String,
    info: localsend::http::dto_v2::RegisterDtoV2,
    files: HashMap<String, FileDto>,
    decision: oneshot::Sender<PrepareUploadDecisionV2>,
) {
    let Ok(mut state) = service.state.lock() else { return };
    // The core can free its slot before the app finishes publishing the previous session.
    if state.receive.is_some() || files.is_empty() {
        let _ = decision.send(PrepareUploadDecisionV2::Decline);
        return;
    }
    let mut files: Vec<_> = files.into_iter()
        .map(|(id, file)| ReceiveFileView { id, name: file.file_name, size: file.size })
        .collect();
    files.sort_by_key(|file| file.name.to_lowercase());
    let total_bytes = files.iter().map(|file| file.size).fold(0, u64::saturating_add);
    state.receive = Some(ReceiveSession {
        view: ReceiveRequestView { session_id: session_id.clone(), sender_alias: info.alias, sender_model: info.device_model,
            sender_device_type: info.device_type.map(|kind| format!("{kind:?}")),
            receive_dir: state.settings.receive_dir.clone(), files, total_bytes, accepted: false, received_bytes: 0 },
        directory: PathBuf::from(&state.settings.receive_dir),
        decision: Some(decision),
        saved: Vec::new(),
        progress: HashMap::new(),
        pending: 0,
        ended: None,
        last_activity: Instant::now(),
    });
    state.error = None;
    drop(state);
    emit_snapshot(service);
    let service = Arc::clone(service);
    tauri::async_runtime::spawn(async move {
        if let Err(error) = super::receive_window::open(&service, Some(&session_id)).await {
            if let Ok(mut state) = service.state.lock() {
                if state.receive.as_ref().is_some_and(|session| session.view.session_id == session_id) {
                    state.error = Some(error);
                }
            }
            emit_snapshot(&service);
        }
    });
}

fn on_file(
    service: &Arc<Service>,
    session_id: String,
    file_id: String,
    file: FileDto,
    target_tx: oneshot::Sender<FileUploadTarget>,
) {
    let Ok(mut state) = service.state.lock() else { return };
    let Some(session) = state.receive.as_mut().filter(|session| {
        session.view.session_id == session_id && session.view.accepted && session.ended.is_none()
    }) else { return };
    let directory = session.directory.clone();
    let staged = std::fs::create_dir_all(&directory).and_then(|()| {
        tempfile::Builder::new().prefix(".island-upload-").tempfile_in(&directory)
    });
    let temporary = match staged {
        Ok(file) => file.into_temp_path(),
        Err(error) => {
            state.error = Some(format!("无法写入接收目录：{error}"));
            drop(state);
            emit_snapshot(service);
            return;
        }
    };
    let (result_tx, result_rx) = oneshot::channel();
    let (progress_tx, mut progress_rx) = mpsc::channel(16);
    let (commit_tx, commit_rx) = oneshot::channel();
    if target_tx.send(FileUploadTarget::StagedPath {
        path: temporary.to_path_buf(), result_tx, progress_tx, commit_rx,
    }).is_err() {
        return;
    }
    session.pending += 1;
    drop(state);
    let service = Arc::clone(service);
    tauri::async_runtime::spawn(async move {
        let mut last_emitted = None;
        while let Some(bytes) = progress_rx.recv().await {
            if let Ok(mut state) = service.state.lock() {
                if let Some(session) = state.receive.as_mut().filter(|s| s.view.session_id == session_id) {
                    session.update_progress(&file_id, bytes);
                }
            }
            let now = Instant::now();
            if last_emitted.is_none_or(|previous| now.duration_since(previous).as_millis() >= 160) {
                last_emitted = Some(now);
                emit_snapshot(&service);
            }
        }
        let verified = matches!(result_rx.await, Ok(Ok(())));
        let Ok(mut state) = service.state.lock() else { return };
        let Some(session) = state.receive.as_mut().filter(|s| s.view.session_id == session_id) else { return };
        if verified && !commit_tx.is_closed() && session.ended != Some(SessionEndReasonV2::Cancelled) {
            match publish(temporary, &directory, &file.file_name) {
                Ok(path) => {
                    session.saved.push(HistoryFile { name: file.file_name, path: path.to_string_lossy().into_owned(), size: file.size });
                    session.update_progress(&file_id, file.size);
                    let _ = commit_tx.send(Ok(()));
                }
                Err(error) => {
                    session.update_progress(&file_id, 0);
                    let _ = commit_tx.send(Err(error.to_string()));
                }
            }
        } else {
            session.update_progress(&file_id, 0);
        }
        session.pending -= 1;
        session.last_activity = Instant::now();
        let finished = take_finished(&mut state.receive);
        drop(state);
        publish_outcome(&service, finished);
    });
}

fn on_session_end(service: &Service, session_id: &str, reason: SessionEndReasonV2) {
    let Ok(mut state) = service.state.lock() else { return };
    let Some(session) = state.receive.as_mut().filter(|s| s.view.session_id == session_id) else { return };
    session.ended = Some(reason);
    if reason == SessionEndReasonV2::Cancelled { session.pending = 0; }
    session.decision.take();
    let finished = take_finished(&mut state.receive);
    drop(state);
    publish_outcome(service, finished);
}

pub(super) fn selected_files(files: &[ReceiveFileView], ids: Option<&[String]>) -> Result<Vec<ReceiveFileView>, String> {
    let Some(ids) = ids else { return Ok(files.to_vec()) };
    let selected: Vec<_> = files.iter().filter(|file| ids.contains(&file.id)).cloned().collect();
    if selected.is_empty() || selected.len() != ids.len() {
        return Err("请选择要接收的文件。".into());
    }
    Ok(selected)
}

pub(super) fn mark_accepted(session: &mut ReceiveSession, files: Vec<ReceiveFileView>, destination: Option<PathBuf>) {
    session.view.total_bytes = files.iter().map(|file| file.size).fold(0, u64::saturating_add);
    session.view.files = files;
    if let Some(directory) = destination {
        session.view.receive_dir = directory.to_string_lossy().into_owned();
        session.directory = directory;
    }
    session.view.accepted = true;
    session.last_activity = Instant::now();
}

fn take_finished(session: &mut Option<ReceiveSession>) -> Option<ReceiveSession> {
    if session.as_ref().is_some_and(|s| s.ended.is_some() && s.pending == 0) {
        session.take()
    } else {
        None
    }
}

fn publish_outcome(service: &Service, finished: Option<ReceiveSession>) {
    if let Some(session) = finished.filter(|s| s.view.accepted) {
        let outcome = if session.ended == Some(SessionEndReasonV2::Cancelled) {
            "cancelled"
        } else if session.saved.len() == session.view.files.len() {
            "completed"
        } else {
            "failed"
        };
        let record = TransferRecord {
            id: session.view.session_id,
            direction: "receive".to_string(),
            peer: session.view.sender_alias,
            total_bytes: session.saved.iter().map(|file| file.size).fold(0, u64::saturating_add),
            files: session.saved,
            finished_at: now_ms(),
            outcome: outcome.to_owned(),
        };
        let paths = clipboard_image_paths(&record.files);
        if !paths.is_empty() {
            if let Err(error) = copy_paths_to_clipboard(&paths) {
                if let Ok(mut state) = service.state.lock() { state.error = Some(error); }
            }
        }
        record_transfer(service, record);
        return;
    }
    emit_snapshot(service);
}

fn clipboard_image_paths(files: &[HistoryFile]) -> Vec<String> {
    files.iter().filter_map(|file| {
        let path = Path::new(&file.path);
        let expected = ImageFormat::from_path(path).ok()?;
        let mut header = Vec::with_capacity(32);
        File::open(path).ok()?.take(32).read_to_end(&mut header).ok()?;
        (guess_format(&header).ok()? == expected).then(|| file.path.clone())
    }).collect()
}

fn publish(mut temporary: TempPath, dir: &Path, name: &str) -> io::Result<PathBuf> {
    let name = sanitize_path(name, Rules::Windows);
    let safe = if name.is_empty() { "received.bin" } else { &name };
    let stem = Path::new(safe).file_stem().and_then(|stem| stem.to_str()).unwrap_or("file");
    let extension = Path::new(safe).extension().and_then(|extension| extension.to_str());
    for index in 0..10_000 {
        let candidate = if index == 0 {
            safe.to_owned()
        } else if let Some(extension) = extension {
            format!("{stem} ({index}).{extension}")
        } else {
            format!("{stem} ({index})")
        };
        let path = dir.join(candidate);
        match temporary.persist_noclobber(&path) {
            Ok(()) => return Ok(path),
            Err(error) if error.error.kind() == io::ErrorKind::AlreadyExists => temporary = error.path,
            Err(error) => return Err(error.error),
        }
    }
    Err(io::Error::new(io::ErrorKind::AlreadyExists, "Too many files with the same name"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn automatic_copy_keeps_only_saved_images_with_matching_file_signatures() {
        let dir = tempfile::tempdir().unwrap();
        let png = b"\x89PNG\r\n\x1a\nplaceholder";
        let gif = b"GIF89aplaceholder";
        let files = [
            ("photo.PNG", Some(png.as_slice())),
            ("installer.exe", Some(b"MZ executable".as_slice())),
            ("fake.png", Some(b"MZ executable".as_slice())),
            ("renamed.exe", Some(png.as_slice())),
            ("animation.gif", Some(gif.as_slice())),
            ("notes.pdf", Some(b"%PDF-1.7".as_slice())),
            ("missing.png", None),
        ].map(|(name, bytes)| {
            let path = dir.path().join(name);
            if let Some(bytes) = bytes {
                std::fs::write(&path, bytes).unwrap();
            }
            HistoryFile {
                name: name.to_string(),
                path: path.to_string_lossy().into_owned(),
                size: bytes.map_or(0, |data| data.len() as u64),
            }
        });
        assert_eq!(clipboard_image_paths(&files), vec![files[0].path.clone(), files[4].path.clone()]);
        assert!(clipboard_image_paths(&files[1..4]).is_empty());
    }

    #[test]
    fn publishing_same_name_preserves_both_files() {
        let dir = tempfile::tempdir().expect("temp dir");
        let first = tempfile::NamedTempFile::new_in(dir.path()).expect("first");
        let second = tempfile::NamedTempFile::new_in(dir.path()).expect("second");
        std::fs::write(first.path(), b"first").expect("first content");
        std::fs::write(second.path(), b"second").expect("second content");
        let first = publish(first.into_temp_path(), dir.path(), "photo.png").expect("publish first");
        let second = publish(second.into_temp_path(), dir.path(), "photo.png").expect("publish second");
        assert_eq!(std::fs::read(first).expect("first content"), b"first");
        assert_eq!(std::fs::read(&second).expect("second content"), b"second");
        assert_eq!(second.file_name().and_then(|name| name.to_str()), Some("photo (1).png"));
    }

    #[tokio::test]
    async fn tls_upload_acknowledges_only_published_files() {
        use localsend::{
            crypto::cert::generate_self_signed,
            http::{
                client::v2::LsHttpClientV2,
                dto_v2::{PrepareUploadRequestDtoV2, RegisterDtoV2},
                server::{start_with_port, web::WebConfig, ServerConfigV2, TlsConfig},
                state::ClientInfo,
            },
            model::discovery::{ProtocolType, PROTOCOL_VERSION_V2},
            reqwest::Body,
        };
        use tokio_util::sync::CancellationToken;

        let directory = tempfile::tempdir().expect("receive directory");
        let location = directory.path().to_owned();
        let host = generate_self_signed().expect("host cert");
        let sender = generate_self_signed().expect("client cert");
        let (stop_tx, stop_rx) = oneshot::channel();
        let (event_tx, mut event_rx) = mpsc::channel(8);
        let server = start_with_port(
            0,
            Some(TlsConfig { cert: host.certificate_pem, private_key: host.private_key_pem }),
            ClientInfo { alias: "Receiver".to_owned(), version: PROTOCOL_VERSION_V2.to_owned(), device_model: None,
                device_type: None, token: host.fingerprint.clone() },
            None,
            Some(ServerConfigV2 { pin: None, verify_checksums: true, event_tx }),
            WebConfig::default(),
            stop_rx,
        ).await.expect("TLS server");
        let sender_fingerprint = sender.fingerprint.clone();
        let receiver = tokio::spawn(async move {
            while let Some(event) = event_rx.recv().await {
                match event {
                    ServerEventV2::PrepareUpload { sender_fingerprint: actual, files, decision_tx, .. } => {
                        assert_eq!(actual.as_deref(), Some(sender_fingerprint.as_str()));
                        decision_tx.send(PrepareUploadDecisionV2::Accept(files.into_keys().collect())).expect("accept");
                    }
                    ServerEventV2::FileUpload { file_id, target_tx, .. } => {
                        let temporary = tempfile::NamedTempFile::new_in(&location).expect("stage").into_temp_path();
                        let (result_tx, result_rx) = oneshot::channel();
                        let (progress_tx, _progress_rx) = mpsc::channel(8);
                        let (commit_tx, commit_rx) = oneshot::channel();
                        target_tx.send(FileUploadTarget::StagedPath {
                            path: temporary.to_path_buf(), result_tx, progress_tx, commit_rx,
                        }).expect("staging target");
                        result_rx.await.expect("verification reply").expect("file was verified");
                        let result = if file_id == "saved" {
                            publish(temporary, &location, "测试 photo.txt").map(|_| ()).map_err(|error| error.to_string())
                        } else {
                            Err("Destination became unavailable".to_owned())
                        };
                        commit_tx.send(result).expect("commit acknowledgement");
                    }
                    ServerEventV2::SessionEnd { reason, .. } => return reason,
                    _ => {}
                }
            }
            panic!("Session ended without a terminal event");
        });
        let client = LsHttpClientV2::try_new(&sender.private_key_pem, &sender.certificate_pem, Some(host.fingerprint), None)
            .expect("pinned TLS client");
        let port = server.port();
        let host = "::1";
        let protocol = ProtocolType::Https;
        let cancel = CancellationToken::new();
        let files = ["saved", "failed"].into_iter().map(|id| (id.to_owned(), FileDto {
            id: id.to_owned(), file_name: "测试 photo.txt".to_owned(), size: 4, file_type: "text/plain".to_owned(),
            sha256: None, preview: None, metadata: None,
        })).collect();
        let offer = PrepareUploadRequestDtoV2 {
            info: RegisterDtoV2 { alias: "Sender".to_owned(), version: PROTOCOL_VERSION_V2.to_owned(),
                device_model: None, device_type: None, fingerprint: sender.fingerprint, port, protocol, download: false },
            files,
        };
        let test = async {
            let prepared = client.prepare_upload(protocol, host, port, None, offer, None, cancel.clone())
                .await.expect("prepare").response.expect("accepted files");
            for (id, expected) in [("saved", true), ("failed", false)] {
                let result = client.upload(protocol, host, port, None, &prepared.session_id, id,
                    prepared.files.get(id).expect("file token"), Body::from("test"), cancel.clone()).await;
                assert_eq!(result.is_ok(), expected);
            }
            assert_eq!(receiver.await.expect("receiver"), SessionEndReasonV2::Finished);
        };
        tokio::time::timeout(Duration::from_secs(12), test).await.expect("bounded test");
        assert_eq!(std::fs::read(directory.path().join("测试 photo.txt")).expect("published file"), b"test");
        assert_eq!(std::fs::read_dir(directory.path()).expect("directory").count(), 1);
        let _ = stop_tx.send(());
        server.wait_stopped().await;
    }
}
    #[test]
    fn validates_a_nonempty_subset_before_declaring_acceptance() {
        let files = vec![
            ReceiveFileView { id: "a".into(), name: "a.txt".into(), size: 1 },
            ReceiveFileView { id: "b".into(), name: "b.txt".into(), size: 2 },
        ];
        assert_eq!(selected_files(&files, None).unwrap().len(), 2);
        assert_eq!(selected_files(&files, Some(&["b".into()])).unwrap()[0].size, 2);
        assert!(selected_files(&files, Some(&[])).is_err());
        assert!(selected_files(&files, Some(&["b".into(), "b".into()])).is_err());
        assert!(selected_files(&files, Some(&["unknown".into()])).is_err());
    }
