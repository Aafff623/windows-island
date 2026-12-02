//! Persistent todo reminders for the WebView that may be hidden or throttled.
//!
//! The frontend still owns the todo data: it mirrors only unfinished items that have a
//! reminder into this service. The service checks wall-clock time every few seconds, so a
//! hidden island, sleep/resume or an app restart still produces the due event once.

use std::{
    collections::HashSet,
    sync::{
        mpsc::{self, Receiver, SyncSender},
        Arc, Mutex, OnceLock,
    },
    thread,
    time::{Duration, SystemTime, UNIX_EPOCH},
};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};

use crate::island;

pub(crate) const TODO_REMINDER_FIRED_EVENT: &str = "todo-reminder-fired";
const MAX_ITEMS: usize = 256;
const MAX_WAIT_MS: u64 = 30_000;

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TodoReminder {
    pub id: String,
    pub title: String,
    /// Absolute Unix time in milliseconds.
    pub due_at: i64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TodoReminderState {
    pub revision: u64,
    pub enabled: bool,
    pub items: Vec<TodoReminder>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct FiredReminder {
    id: String,
    title: String,
    due_at: i64,
    /// The reminder was already due when this app process started.
    missed: bool,
}

#[derive(Default)]
struct State {
    revision: u64,
    enabled: bool,
    items: Vec<TodoReminder>,
    fired: HashSet<(String, i64)>,
    started_at: i64,
}

struct Service {
    app: AppHandle,
    state: Mutex<State>,
    wake: SyncSender<()>,
    stopped: std::sync::atomic::AtomicBool,
}

static SERVICE: OnceLock<Arc<Service>> = OnceLock::new();

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .ok()
        .and_then(|duration| i64::try_from(duration.as_millis()).ok())
        .unwrap_or(0)
}

fn snapshot(state: &State) -> TodoReminderState {
    TodoReminderState {
        revision: state.revision,
        enabled: state.enabled,
        items: state.items.clone(),
    }
}

/// Starts the one reminder worker. Safe to call once from setup.
pub fn init(app: &AppHandle) {
    if SERVICE.get().is_some() {
        return;
    }
    let (wake, receiver) = mpsc::sync_channel(1);
    let service = Arc::new(Service {
        app: app.clone(),
        state: Mutex::new(State {
            started_at: now_ms(),
            ..State::default()
        }),
        wake,
        stopped: std::sync::atomic::AtomicBool::new(false),
    });
    if SERVICE.set(service.clone()).is_err() {
        return;
    }
    let spawned = thread::Builder::new()
        .name("todo-reminders".to_string())
        .spawn(move || worker(service, receiver));
    if let Err(error) = spawned {
        eprintln!("failed to start todo reminders: {error}");
    }
}

pub fn shutdown() {
    if let Some(service) = SERVICE.get() {
        service.stopped.store(true, std::sync::atomic::Ordering::Release);
        let _ = service.wake.try_send(());
    }
}

/// Replaces the mirrored plan. `revision` is monotonic so an out-of-order IPC call cannot
/// reinstall an older plan.
#[tauri::command]
pub fn sync_todo_reminders(
    revision: u64,
    enabled: bool,
    items: Vec<TodoReminder>,
) -> Result<TodoReminderState, String> {
    if items.len() > MAX_ITEMS {
        return Err(format!("待办提醒最多 {MAX_ITEMS} 条。"));
    }
    if items.iter().any(|item| item.id.trim().is_empty() || item.title.trim().is_empty() || item.due_at <= 0) {
        return Err("待办提醒数据无效。".to_string());
    }
    let Some(service) = SERVICE.get() else {
        return Err("提醒服务尚未启动。".to_string());
    };
    let state = service.state.lock().map_err(|_| "提醒服务状态不可用。".to_string())?;
    if revision < state.revision {
        return Ok(snapshot(&state));
    }
    let mut state = state;
    state.revision = revision;
    state.enabled = enabled;
    state.items = if enabled { items } else { Vec::new() };
    // Forget fired marks for reminders that were removed or retimed.
    let current = state.items.clone();
    state.fired.retain(|(id, due_at)| {
        current.iter().any(|item| &item.id == id && item.due_at == *due_at)
    });
    let next = snapshot(&state);
    drop(state);
    let _ = service.wake.try_send(());
    Ok(next)
}

#[tauri::command]
pub fn get_todo_reminder_state() -> Result<TodoReminderState, String> {
    let Some(service) = SERVICE.get() else {
        return Err("提醒服务尚未启动。".to_string());
    };
    service.state.lock().map(|state| snapshot(&state)).map_err(|_| "提醒服务状态不可用。".to_string())
}

fn worker(service: Arc<Service>, receiver: Receiver<()>) {
    while !service.stopped.load(std::sync::atomic::Ordering::Acquire) {
        let now = now_ms();
        let wait = {
            let Ok(state) = service.state.lock() else { return };
            if !state.enabled {
                MAX_WAIT_MS
            } else {
                state
                    .items
                    .iter()
                    .filter(|item| !state.fired.contains(&(item.id.clone(), item.due_at)))
                    .map(|item| item.due_at.saturating_sub(now))
                    .min()
                    .unwrap_or(MAX_WAIT_MS as i64)
                    .clamp(0, MAX_WAIT_MS as i64) as u64
            }
        };
        match receiver.recv_timeout(Duration::from_millis(wait)) {
            Ok(()) => continue,
            Err(mpsc::RecvTimeoutError::Disconnected) => return,
            Err(mpsc::RecvTimeoutError::Timeout) => {}
        }
        let now = now_ms();
        let due = {
            let Ok(mut state) = service.state.lock() else { return };
            if !state.enabled {
                continue;
            }
            let started_at = state.started_at;
            let items = state.items.clone();
            let mut due = Vec::new();
            for item in &items {
                if item.due_at > now || !state.fired.insert((item.id.clone(), item.due_at)) {
                    continue;
                }
                due.push(FiredReminder {
                    id: item.id.clone(),
                    title: item.title.clone(),
                    due_at: item.due_at,
                    missed: item.due_at < started_at,
                });
            }
            due
        };
        for reminder in due {
            if let Err(error) = service
                .app
                .emit_to(island::WINDOW_LABEL, TODO_REMINDER_FIRED_EVENT, reminder)
            {
                eprintln!("failed to emit todo reminder: {error}");
            }
        }
    }
}

macro_rules! tauri_commands {
    ($next:ident [$($done:tt)*] $($rest:tt)*) => {
        $next!([$($done)*
            crate::todo_reminders::sync_todo_reminders,
            crate::todo_reminders::get_todo_reminder_state,
        ] $($rest)*)
    };
}
pub(crate) use tauri_commands;
