use std::{
    collections::HashMap,
    io::{Read, Write},
    net::{SocketAddr, SocketAddrV4},
    path::{Path, PathBuf},
    sync::OnceLock,
    time::Duration,
};

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use keyring::{Entry, Error as KeyringError};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Manager};
use tokio::sync::Mutex;

use super::pane_quota::{now_ms, valid_shared, PaneQuota};

const HOST: &str = "pane-share.invalid";
const SCHEMA: &str = "pane.share.v1";
const PAIR_PATH: &str = "/share/v1/pair";
const LIMITS_PATH: &str = "/share/v1/limits";
const SERVICE: &str = "com.ainativeisland.app.pane-share";
const MAX_BYTES: usize = 512 * 1024;
const MAX_SOURCES: usize = 32;
const MAX_CACHE: usize = (MAX_BYTES + 16_384) * MAX_SOURCES;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Invite {
    schema: String,
    address: SocketAddrV4,
    certificate: String,
    code: String,
    expires_at: i64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Paired {
    schema: String,
    grant_id: String,
    expires_at: i64,
    credential: String,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Source {
    id: String,
    label: String,
    address: SocketAddrV4,
    certificate: String,
    grant_id: String,
    expires_at: i64,
    synced_at: Option<i64>,
    snapshot: Option<Value>,
    #[serde(default)]
    terminal: Option<Terminal>,
    #[serde(skip)]
    status: &'static str,
    #[serde(skip)]
    due: i64,
}

#[derive(Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
enum Terminal {
    Revoked,
    Expired,
}

impl Terminal {
    fn status(self) -> &'static str {
        match self {
            Self::Revoked => "revoked",
            Self::Expired => "expired",
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceView {
    id: String,
    label: String,
    last_successful_sync: Option<i64>,
    expires_at: i64,
    status: &'static str,
    snapshot: Option<PaneQuota>,
}

#[derive(Default)]
struct Store {
    entries: HashMap<String, Source>,
    corrupt: bool,
}

static SOURCES: OnceLock<Mutex<Store>> = OnceLock::new();

fn cache_path(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|dir| dir.join("pane-share-v1.json"))
        .map_err(|_| "cache_error".into())
}

fn store(path: &Path) -> &'static Mutex<Store> {
    SOURCES.get_or_init(|| {
        Mutex::new(match load(path) {
            Ok(entries) => Store {
                entries,
                corrupt: false,
            },
            Err(()) => Store {
                corrupt: true,
                ..Store::default()
            },
        })
    })
}

fn valid_encoded(value: &str, bytes: usize) -> bool {
    value.len() == (bytes * 4).div_ceil(3)
        && URL_SAFE_NO_PAD
            .decode(value)
            .is_ok_and(|value| value.len() == bytes)
}

fn valid_address(address: SocketAddrV4) -> bool {
    address.ip().is_private() && address.port() != 0 && address.port() != 6736
}

fn valid_label(value: &str) -> bool {
    !value.is_empty()
        && value.chars().count() <= 40
        && value
            .chars()
            .all(|value| value.is_alphanumeric() || " -_.".contains(value))
}

fn load(path: &Path) -> Result<HashMap<String, Source>, ()> {
    let file = match std::fs::File::open(path) {
        Ok(file) => file,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(HashMap::new()),
        Err(_) => return Err(()),
    };
    let mut body = Vec::new();
    file.take((MAX_CACHE + 1) as u64)
        .read_to_end(&mut body)
        .map_err(|_| ())?;
    if body.len() > MAX_CACHE {
        return Err(());
    }
    let mut entries: HashMap<String, Source> = serde_json::from_slice(&body).map_err(|_| ())?;
    if entries.len() > MAX_SOURCES
        || !entries.iter().all(|(id, entry)| {
            id == &entry.id
                && valid_encoded(id, 16)
                && valid_encoded(&entry.grant_id, 16)
                && valid_address(entry.address)
                && valid_label(&entry.label)
                && entry.certificate.len() <= 8192
                && (0..=8_640_000_000_000_000).contains(&entry.expires_at)
                && entry
                    .synced_at
                    .is_none_or(|time| time > 0 && time <= entry.expires_at)
                && entry
                    .snapshot
                    .clone()
                    .is_none_or(|value| valid_shared(value).is_some())
        })
    {
        return Err(());
    }
    for source in entries.values_mut() {
        source.status = if let Some(terminal) = source.terminal {
            source.snapshot = None;
            source.synced_at = None;
            source.due = i64::MAX;
            terminal.status()
        } else if source.snapshot.is_some() {
            "cached"
        } else {
            "pending"
        };
    }
    Ok(entries)
}

fn persist(path: &Path, entries: &HashMap<String, Source>) -> Result<(), String> {
    let directory = path.parent().ok_or("cache_error")?;
    std::fs::create_dir_all(directory).map_err(|_| "cache_error")?;
    let body = serde_json::to_vec(entries).map_err(|_| "cache_error")?;
    if body.len() > MAX_CACHE {
        return Err("cache_error".into());
    }
    let mut temporary = tempfile::NamedTempFile::new_in(directory).map_err(|_| "cache_error")?;
    temporary.write_all(&body).map_err(|_| "cache_error")?;
    temporary
        .persist(path)
        .map(|_| ())
        .map_err(|_| "cache_error".into())
}

fn client(address: SocketAddrV4, certificate: &str) -> Result<reqwest::Client, &'static str> {
    if !valid_address(address) || certificate.len() > 8192 {
        return Err("certificate_error");
    }
    let der = URL_SAFE_NO_PAD
        .decode(certificate)
        .map_err(|_| "certificate_error")?;
    let certificate = reqwest::Certificate::from_der(&der).map_err(|_| "certificate_error")?;
    reqwest::Client::builder()
        .https_only(true)
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .tls_certs_only([certificate])
        .resolve(HOST, SocketAddr::V4(address))
        .timeout(Duration::from_secs(5))
        .build()
        .map_err(|_| "certificate_error")
}

async fn body(mut response: reqwest::Response) -> Result<Vec<u8>, &'static str> {
    if response
        .content_length()
        .is_some_and(|size| size > MAX_BYTES as u64)
    {
        return Err("incompatible");
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| "offline")? {
        if bytes.len().saturating_add(chunk.len()) > MAX_BYTES {
            return Err("incompatible");
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(bytes)
}

fn connection_status(error: reqwest::Error) -> &'static str {
    use std::error::Error;
    let mut cause = error.source();
    while let Some(inner) = cause {
        if inner
            .downcast_ref::<tokio_rustls::rustls::Error>()
            .is_some()
        {
            return "certificate_error";
        }
        cause = inner.source();
    }
    "offline"
}

async fn poll(source: &Source) -> Result<Value, &'static str> {
    let entry = Entry::new(SERVICE, &source.id).map_err(|_| "credential_error")?;
    let credential = match entry.get_password() {
        Ok(value) if valid_encoded(&value, 32) => value,
        Err(KeyringError::NoEntry) => return Err("revoked"),
        _ => return Err("credential_error"),
    };
    let response = client(source.address, &source.certificate)?
        .get(format!(
            "https://{HOST}:{}{LIMITS_PATH}",
            source.address.port()
        ))
        .bearer_auth(credential)
        .send()
        .await
        .map_err(connection_status)?;
    match response.status().as_u16() {
        200 => {}
        401 | 403 => return Err("revoked"),
        410 => return Err("expired"),
        429 | 503 => return Err("retry"),
        _ => return Err("incompatible"),
    }
    let snapshot: Value =
        serde_json::from_slice(&body(response).await?).map_err(|_| "incompatible")?;
    if valid_shared(snapshot.clone()).is_none() {
        return Err("incompatible");
    }
    Ok(snapshot)
}

fn remove_secret(id: &str) -> Result<(), String> {
    let entry = Entry::new(SERVICE, id).map_err(|_| "credential_error")?;
    match entry.delete_credential() {
        Ok(()) | Err(KeyringError::NoEntry) => Ok(()),
        Err(_) => Err("credential_error".into()),
    }
}

async fn update(path: PathBuf, entry: Source) {
    let result = if entry.expires_at <= now_ms() {
        Err("expired")
    } else {
        poll(&entry).await
    };
    let mut state = store(&path).lock().await;
    let now = now_ms();
    let Some(current) = state.entries.get_mut(&entry.id) else {
        return;
    };
    if now < current.expires_at {
        if let Err(status) = &result {
            if !matches!(*status, "expired" | "revoked") {
                current.status = status;
                current.due = now + 90_000;
                return;
            }
        }
    }
    let terminal = current.expires_at <= now || result.is_err();
    let mut next = state.entries.clone();
    let Some(source) = next.get_mut(&entry.id) else {
        return;
    };
    if terminal {
        let reason = if source.expires_at <= now || matches!(&result, Err("expired")) {
            Terminal::Expired
        } else {
            Terminal::Revoked
        };
        source.terminal = Some(reason);
        source.status = reason.status();
        source.snapshot = None;
        source.synced_at = None;
        source.due = i64::MAX;
        let _ = remove_secret(&source.id);
    } else if let Ok(snapshot) = result {
        source.status = if snapshot["providers"].as_array().is_some_and(Vec::is_empty) {
            "empty"
        } else {
            "live"
        };
        source.snapshot = Some(snapshot);
        source.synced_at = Some(now);
        source.due = now + 45_000;
    }
    if persist(&path, &next).is_ok() {
        state.entries = next;
    } else if let Some(source) = state.entries.get_mut(&entry.id) {
        source.status = "cache_error";
        source.due = now + 90_000;
        if terminal {
            source.snapshot = None;
            source.synced_at = None;
        }
    }
}

pub fn start(app: &AppHandle) {
    let Ok(path) = cache_path(app) else {
        return;
    };
    tauri::async_runtime::spawn(async move {
        loop {
            let now = now_ms();
            let entries: Vec<_> = store(&path)
                .lock()
                .await
                .entries
                .values()
                .filter(|source| source.due <= now)
                .cloned()
                .collect();
            for group in entries.chunks(4) {
                let mut jobs = tokio::task::JoinSet::new();
                for source in group {
                    jobs.spawn(update(path.clone(), source.clone()));
                }
                while jobs.join_next().await.is_some() {}
            }
            tokio::time::sleep(Duration::from_secs(5)).await;
        }
    });
}

#[tauri::command]
pub async fn get_pane_shares(app: AppHandle) -> Result<Vec<SourceView>, String> {
    let state = store(&cache_path(&app)?).lock().await;
    if state.corrupt {
        return Err("cache_corrupt".into());
    }
    let now = now_ms();
    let mut views: Vec<_> = state
        .entries
        .values()
        .map(|source| {
            let expired = source.expires_at <= now;
            SourceView {
                id: source.id.clone(),
                label: source.label.clone(),
                expires_at: source.expires_at,
                last_successful_sync: if expired { None } else { source.synced_at },
                status: if expired { "expired" } else { source.status },
                snapshot: if expired {
                    None
                } else {
                    source.snapshot.clone().and_then(valid_shared)
                },
            }
        })
        .collect();
    views.sort_by(|left, right| left.label.cmp(&right.label).then(left.id.cmp(&right.id)));
    Ok(views)
}

#[tauri::command]
pub async fn add_pane_share(
    app: AppHandle,
    label: String,
    invitation: String,
    fingerprint: String,
) -> Result<(), String> {
    let label = label.trim();
    if !valid_label(label) || invitation.len() > 12_000 {
        return Err("invalid_invite".into());
    }
    let invite: Invite = serde_json::from_str(&invitation).map_err(|_| "invalid_invite")?;
    if invite.schema != SCHEMA
        || invite.expires_at <= now_ms()
        || !valid_address(invite.address)
        || !valid_encoded(&invite.code, 32)
        || invite.certificate.len() > 8192
    {
        return Err("invalid_invite".into());
    }
    let der = URL_SAFE_NO_PAD
        .decode(&invite.certificate)
        .map_err(|_| "certificate_error")?;
    if format!("{:x}", Sha256::digest(der)) != fingerprint.trim().to_ascii_lowercase() {
        return Err("certificate_error".into());
    }
    let path = cache_path(&app)?;
    let mut state = store(&path).lock().await;
    if state.corrupt || state.entries.len() >= MAX_SOURCES {
        return Err("cache_error".into());
    }
    let response = client(invite.address, &invite.certificate)?
        .post(format!(
            "https://{HOST}:{}{PAIR_PATH}",
            invite.address.port()
        ))
        .bearer_auth(invite.code)
        .send()
        .await
        .map_err(connection_status)?;
    if response.status() != reqwest::StatusCode::OK {
        return Err("invite_rejected".into());
    }
    let paired: Paired =
        serde_json::from_slice(&body(response).await?).map_err(|_| "incompatible")?;
    if paired.schema != SCHEMA
        || !valid_encoded(&paired.credential, 32)
        || !valid_encoded(&paired.grant_id, 16)
        || !(now_ms()..=now_ms() + 31 * 86_400_000).contains(&paired.expires_at)
    {
        return Err("incompatible".into());
    }
    let id = URL_SAFE_NO_PAD.encode(uuid::Uuid::new_v4().as_bytes());
    let credential = Entry::new(SERVICE, &id).map_err(|_| "credential_error")?;
    credential
        .set_password(&paired.credential)
        .map_err(|_| "credential_error")?;
    let mut next = state.entries.clone();
    next.insert(
        id.clone(),
        Source {
            id: id.clone(),
            label: label.into(),
            address: invite.address,
            certificate: invite.certificate,
            grant_id: paired.grant_id,
            expires_at: paired.expires_at,
            synced_at: None,
            snapshot: None,
            terminal: None,
            status: "pending",
            due: 0,
        },
    );
    if let Err(error) = persist(&path, &next) {
        let _ = remove_secret(&id);
        return Err(error);
    }
    state.entries = next;
    Ok(())
}

#[tauri::command]
pub async fn remove_pane_share(app: AppHandle, id: String) -> Result<(), String> {
    let path = cache_path(&app)?;
    let mut state = store(&path).lock().await;
    let mut next = state.entries.clone();
    if next.remove(&id).is_some() {
        persist(&path, &next)?;
        state.entries = next;
        remove_secret(&id)?;
    }
    Ok(())
}
