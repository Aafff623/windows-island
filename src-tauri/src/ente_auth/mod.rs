mod cli;

use std::{
    collections::HashSet,
    path::PathBuf,
    sync::Mutex,
    time::{Duration, SystemTime},
};

use serde::Serialize;
use tauri::{Emitter, WebviewWindow};
use tokio_util::sync::CancellationToken;

const CLOSED_EVENT: &str = "ente-auth-closed";
static PANEL: Mutex<Option<Session>> = Mutex::new(None);
static CLI_ACCESS: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

struct Session {
    id: String,
    request: Request,
    entries: HashSet<String>,
}

#[derive(Clone)]
struct Request {
    token: CancellationToken,
    path: PathBuf,
    account: Option<String>,
}

#[derive(Serialize)]
pub struct AuthEntries {
    entries: Vec<cli::AuthEntry>,
    version: String,
    source: &'static str,
}

fn session(id: &str) -> Result<std::sync::MutexGuard<'static, Option<Session>>, &'static str> {
    let state = PANEL.lock().map_err(|_| "requestFailed")?;
    if state
        .as_ref()
        .is_some_and(|active| active.id == id && !active.request.token.is_cancelled())
    {
        Ok(state)
    } else {
        Err("closed")
    }
}

fn require_main(window: &WebviewWindow) -> Result<(), &'static str> {
    if window.label() == crate::island::WINDOW_LABEL {
        Ok(())
    } else {
        Err("unavailable")
    }
}

fn gate(window: &WebviewWindow) -> Result<(), &'static str> {
    require_main(window)?;
    if !crate::island::allows_sensitive_panel() || !window.is_visible().unwrap_or(false) {
        return Err("closed");
    }
    if !crate::win32::session::is_unlocked() {
        return Err("locked");
    }
    Ok(())
}

fn close(id: &str) {
    if let Ok(mut panel) = session(id) {
        if let Some(active) = panel.take() {
            active.request.token.cancel();
        }
    }
}

fn watch(window: WebviewWindow, id: String, token: CancellationToken) {
    tauri::async_runtime::spawn(async move {
        let mut checked = SystemTime::now();
        loop {
            tokio::select! {
                _ = token.cancelled() => return,
                _ = tokio::time::sleep(Duration::from_millis(350)) => {}
            }
            if checked
                .elapsed()
                .map_or(true, |elapsed| elapsed > Duration::from_secs(2))
                || gate(&window).is_err()
            {
                close(&id);
                let _ = window.emit(CLOSED_EVENT, &id);
                return;
            }
            checked = SystemTime::now();
        }
    });
}

impl Request {
    async fn run(&self, mut args: Vec<&str>, offline: bool) -> Result<Vec<u8>, &'static str> {
        let _serial = tokio::select! {
            _ = self.token.cancelled() => return Err("closed"),
            guard = CLI_ACCESS.lock() => guard,
        };
        args.extend(["--json", "--no-input"]);
        if offline {
            args.push("--offline");
        }
        if let Some(account) = &self.account {
            args.extend(["--account", account]);
        }
        cli::run(&self.path, &args, &self.token).await
    }
}

#[tauri::command]
pub async fn ente_auth_list(
    window: WebviewWindow,
    session_id: String,
    account: Option<String>,
    online: bool,
) -> Result<AuthEntries, &'static str> {
    gate(&window)?;
    if uuid::Uuid::parse_str(&session_id).is_err() {
        return Err("unavailable");
    }
    let account = account
        .map(|value| value.trim().to_owned())
        .filter(|value| !value.is_empty());
    if account.as_ref().is_some_and(|value| {
        value.starts_with('-') || value.len() > 128 || value.chars().any(char::is_control)
    }) {
        return Err("invalidAccount");
    }
    let request = Request {
        path: cli::find()?,
        account,
        token: CancellationToken::new(),
    };
    {
        let mut panel = PANEL.lock().map_err(|_| "requestFailed")?;
        let next = Session {
            id: session_id.clone(),
            request: request.clone(),
            entries: HashSet::new(),
        };
        if let Some(previous) = panel.replace(next) {
            previous.request.token.cancel();
        }
    }
    watch(window.clone(), session_id.clone(), request.token.clone());
    let outcome = async {
        let version =
            cli::version(&cli::run(&request.path, &["--version"], &request.token).await?)?;
        let command = || vec!["auth", "code", "list"];
        let (bytes, source) = match request.run(command(), !online).await {
            Ok(bytes) => (bytes, if online { "synced" } else { "cache" }),
            Err(err @ ("requestFailed" | "timeout")) if online => {
                let cached = request.run(command(), true).await.map_err(|_| err)?;
                (cached, "stale")
            }
            Err(error) => return Err(error),
        };
        let entries = cli::entries(&bytes)?;
        gate(&window)?;
        if let Some(active) = session(&session_id)?.as_mut() {
            active.entries = entries.iter().map(|entry| entry.id.clone()).collect();
        }
        Ok(AuthEntries {
            entries,
            version,
            source,
        })
    }
    .await;
    if outcome.is_err() {
        close(&session_id);
    }
    outcome
}

async fn read(
    window: &WebviewWindow,
    session_id: &str,
    id: &str,
) -> Result<cli::AuthCode, &'static str> {
    gate(window)?;
    let request = {
        let panel = session(session_id)?;
        let active = panel
            .as_ref()
            .filter(|active| active.entries.contains(id))
            .ok_or("unavailable")?;
        active.request.clone()
    };
    let output = request.run(vec!["auth", "code", "view", id], true).await?;
    gate(window)?;
    drop(session(session_id)?);
    cli::code(&output, id, chrono::Utc::now().timestamp_millis())
}

#[tauri::command]
pub async fn ente_auth_read(
    window: WebviewWindow,
    session_id: String,
    id: String,
) -> Result<cli::AuthCode, &'static str> {
    read(&window, &session_id, &id).await
}

#[tauri::command]
pub async fn ente_auth_copy(
    window: WebviewWindow,
    session_id: String,
    id: String,
) -> Result<(), &'static str> {
    let code = read(&window, &session_id, &id).await?;
    gate(&window)?;
    let owner = window.hwnd().map_err(|_| "copyFailed")?;
    let _open = session(&session_id)?;
    if code.valid_until - chrono::Utc::now().timestamp_millis() < 3_000 {
        return Err("expired");
    }
    crate::system::clipboard::copy_private_text(owner, &code.code).map_err(|_| "copyFailed")
}

#[tauri::command]
pub fn ente_auth_close(window: WebviewWindow, session_id: String) -> Result<(), &'static str> {
    require_main(&window)?;
    close(&session_id);
    Ok(())
}

pub(crate) fn ipc() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri::plugin::Builder::new("ente-auth")
        .invoke_handler(tauri::generate_handler![
            ente_auth_list,
            ente_auth_read,
            ente_auth_copy,
            ente_auth_close
        ])
        .build()
}
