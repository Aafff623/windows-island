mod sampler;

use serde::{Deserialize, Serialize};
use std::{
    sync::{Condvar, Mutex, PoisonError},
    thread,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};

#[derive(Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
enum Mode {
    Off,
    Compact,
    Full,
}

#[derive(Clone, Copy, PartialEq, Eq)]
struct Subscription {
    mode: Mode,
    interval: Duration,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Request {
    mode: Mode,
    interval_ms: u64,
}

struct Control {
    subscription: Subscription,
    revision: u64,
    running: bool,
    shutdown: bool,
}

static CONTROL: Mutex<Control> = Mutex::new(Control {
    subscription: Subscription { mode: Mode::Off, interval: Duration::from_secs(1) },
    revision: 0,
    running: false,
    shutdown: false,
});
static CHANGED: Condvar = Condvar::new();

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Devices {
    id: String,
    label: String,
    connected: bool,
    primary: Option<f64>,
    secondary: Option<f64>,
    tertiary: Option<f64>,
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct Sample {
    timestamp: u64,
    cpu: Option<f64>,
    cpu_ghz: Option<f64>,
    memory_used: Option<u64>,
    memory_total: Option<u64>,
    disks: Option<Vec<Devices>>,
    ethernet: Option<Vec<Devices>>,
    wifi: Option<Vec<Devices>>,
    gpus: Option<Vec<Devices>>,
    interval_ms: u64,
    warming: bool,
}

fn control() -> std::sync::MutexGuard<'static, Control> {
    CONTROL.lock().unwrap_or_else(PoisonError::into_inner)
}

#[tauri::command]
pub(crate) fn set_performance_sampling(window: WebviewWindow, request: Request) -> Result<(), String> {
    if window.label() != crate::island::WINDOW_LABEL {
        return Err("Only the island can sample performance".into());
    }
    let interval = match request.mode {
        Mode::Compact => Duration::from_secs(3),
        _ => Duration::from_millis(request.interval_ms.clamp(1_000, 5_000)),
    };
    let mut state = control();
    let subscription = Subscription { mode: request.mode, interval };
    if request.mode != Mode::Off && !state.running {
        let app = window.app_handle().clone();
        thread::Builder::new().name("island-performance".into()).spawn(move || sample_loop(app))
            .map_err(|_| "Could not start performance sampling")?;
        state.running = true;
    }
    if state.subscription != subscription {
        state.subscription = subscription;
        state.revision += 1;
        CHANGED.notify_one();
    }
    Ok(())
}

fn timestamp() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis() as u64
}

fn sample_loop(app: AppHandle) {
    let mut sampler = None;
    let mut started = None;
    let mut revision = 0;
    let mut state = control();
    loop {
        if state.shutdown {
            return;
        }
        let subscription = state.subscription;
        if subscription.mode == Mode::Off {
            sampler = None;
            started = None;
            state = CHANGED.wait(state).unwrap_or_else(PoisonError::into_inner);
            continue;
        }
        if revision != state.revision {
            revision = state.revision;
            sampler = None;
            started = None;
        }
        drop(state);
        let visible = app.get_webview_window(crate::island::WINDOW_LABEL)
            .and_then(|window| window.is_visible().ok()).unwrap_or(false);
        let now = Instant::now();
        if started.is_some_and(|previous| now.duration_since(previous) > subscription.interval * 3) || !visible {
            sampler = None;
            started = None;
        }
        let emitted = visible.then(|| {
            started = Some(now);
            let sampler = sampler.get_or_insert_with(|| sampler::Sampler::new(subscription.mode == Mode::Full));
            let mut sample = sampler.sample(now);
            sample.timestamp = timestamp();
            sample.interval_ms = subscription.interval.as_millis() as u64;
            sample
        });
        state = control();
        if state.revision != revision || state.shutdown {
            continue;
        }
        if let Some(sample) = emitted {
            let _ = app.emit_to(crate::island::WINDOW_LABEL, "performance-sample", &sample);
        }
        let remaining = subscription.interval.saturating_sub(now.elapsed());
        (state, _) = CHANGED.wait_timeout(state, if remaining.is_zero() { subscription.interval } else { remaining })
            .unwrap_or_else(PoisonError::into_inner);
    }
}

pub(crate) fn shutdown() {
    control().shutdown = true;
    CHANGED.notify_one();
}

macro_rules! tauri_commands {
    ($next:ident [$($done:tt)*] $($rest:ident);*) => {
        $next!([$($done)* crate::performance::set_performance_sampling,] $($rest);*)
    };
}
pub(crate) use tauri_commands;
