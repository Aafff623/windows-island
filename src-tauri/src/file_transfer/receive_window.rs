use std::sync::{Arc, Mutex};

use tauri::{
    window::Color, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, WindowEvent,
};

use super::{answer_receive, receiving, snapshot, Service};
use crate::{system::window_focus, win32::window};

const LABEL: &str = "transfer-receive";
const WIDTH: f64 = 512.0;
static OPEN: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
static SHOWN_SESSION: Mutex<Option<String>> = Mutex::new(None);

pub(super) async fn open(service: &Arc<Service>, expected: Option<&str>) -> Result<(), String> {
    let _opening = OPEN.lock().await;
    let Some(request) = snapshot(service)?.receive else {
        return Ok(());
    };
    if expected.is_some_and(|id| id != request.session_id) {
        return Ok(());
    }
    let app = &service.app;
    let monitor = window::window_rect(window::foreground_window())
        .and_then(|rect| {
            app.monitor_from_point(
                f64::from(rect.left) + f64::from(rect.right - rect.left) / 2.0,
                f64::from(rect.top) + f64::from(rect.bottom - rect.top) / 2.0,
            )
            .ok()
            .flatten()
        })
        .or_else(|| app.primary_monitor().ok().flatten());
    let height = preferred_height(request.files.len());
    let existing = app.get_webview_window(LABEL);
    let created = existing.is_none();
    let dialog = match existing {
        Some(dialog) => dialog,
        None => prepare(service, height)?,
    };
    if snapshot(service)?
        .receive
        .is_none_or(|active| active.session_id != request.session_id)
    {
        if created {
            dialog.destroy().map_err(|error| error.to_string())?;
        }
        return Ok(());
    }
    if let Some(monitor) = monitor {
        let area = monitor.work_area();
        let width = (WIDTH * monitor.scale_factor()).round() as u32;
        let height = (height * monitor.scale_factor()).round() as u32;
        dialog
            .set_position(centered(
                area.position,
                area.size,
                PhysicalSize::new(width, height),
            ))
            .map_err(|error| error.to_string())?;
        dialog
            .set_size(PhysicalSize::new(
                width.min(area.size.width),
                height.min(area.size.height.saturating_sub(48)),
            ))
            .map_err(|error| error.to_string())?;
        let outer = dialog.outer_size().map_err(|error| error.to_string())?;
        dialog
            .set_position(centered(area.position, area.size, outer))
            .map_err(|error| error.to_string())?;
    }
    dialog.unminimize().map_err(|error| error.to_string())?;
    dialog
        .set_always_on_top(!request.accepted)
        .map_err(|error| error.to_string())?;
    dialog.show().map_err(|error| error.to_string())?;
    *SHOWN_SESSION.lock().map_err(|_| "接收窗口状态不可用。")? = Some(request.session_id);
    window_focus::focus_window(&dialog)
}

pub(super) fn receiving_started(service: &Service) {
    if let Some(dialog) = service.app.get_webview_window(LABEL) {
        if let Err(error) = dialog.set_always_on_top(false) {
            eprintln!("Could not release the receive window from the foreground: {error}");
        }
    }
}

fn preferred_height(files: usize) -> f64 {
    336.0 + files.saturating_sub(1).min(4) as f64 * 40.0
}

pub(super) fn set_theme(window: &WebviewWindow, dark: bool) -> Result<(), String> {
    if window.label() != LABEL {
        return Err("Only the receive window can set its appearance.".into());
    }
    let hwnd = window.hwnd().map_err(|error| error.to_string())?;
    crate::win32::window::set_dark_title_bar(hwnd, dark);
    let color = if dark {
        Color(0x17, 0x19, 0x1d, 0xff)
    } else {
        Color(0xf3, 0xf3, 0xf6, 0xff)
    };
    window
        .set_background_color(Some(color))
        .map_err(|error| error.to_string())
}

fn prepare(service: &Arc<Service>, height: f64) -> Result<WebviewWindow, String> {
    let dialog = WebviewWindowBuilder::new(
        &service.app,
        LABEL,
        WebviewUrl::App("index.html?window=transfer-receive".into()),
    )
    .title(if cfg!(debug_assertions) { "AI Native Island (Dev)" } else { "AI Native Island" })
    .inner_size(WIDTH, height)
    .visible(false)
    .focused(false)
    .build()
    .map_err(|error| error.to_string())?;
    let service = Arc::clone(service);
    dialog.on_window_event(move |event| {
        if !matches!(event, WindowEvent::CloseRequested { .. }) {
            return;
        }
        let id = SHOWN_SESSION
            .lock()
            .ok()
            .and_then(|mut session| session.take());
        let Some(request) = snapshot(&service)
            .ok()
            .and_then(|state| state.receive)
            .filter(|request| id.as_deref() == Some(request.session_id.as_str()))
        else {
            return;
        };
        if request.accepted {
            let service = Arc::clone(&service);
            tauri::async_runtime::spawn(async move {
                receiving::cancel_receive(&service, &request.session_id).await;
            });
        } else if let Err(error) = answer_receive(&service, &request.session_id, false, None, None)
        {
            eprintln!("Could not decline the closed receive request: {error}");
        }
    });
    Ok(dialog)
}

fn centered(
    origin: PhysicalPosition<i32>,
    area: PhysicalSize<u32>,
    size: PhysicalSize<u32>,
) -> PhysicalPosition<i32> {
    PhysicalPosition::new(
        origin.x + (area.width.saturating_sub(size.width) / 2) as i32,
        origin.y + (area.height.saturating_sub(size.height) / 2) as i32,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn centers_in_the_current_monitor_work_area() {
        assert_eq!(
            centered(
                PhysicalPosition::new(-1920, 40),
                PhysicalSize::new(1920, 1040),
                PhysicalSize::new(512, 500)
            ),
            PhysicalPosition::new(-1216, 310)
        );
    }
}
#[test]
fn one_file_stays_compact_and_large_batches_have_a_height_limit() {
    assert_eq!(preferred_height(1), 336.0);
    assert_eq!(preferred_height(2), 376.0);
    assert_eq!(preferred_height(100), preferred_height(5));
}
