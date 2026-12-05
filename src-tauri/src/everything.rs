use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    sync::{LazyLock, Mutex},
    time::Duration,
};

use serde::Serialize;
use tauri::{Manager, WebviewWindow};
use tokio_util::sync::CancellationToken;

const PAGE_SIZE: usize = 50;
const MAX_OFFSET: u32 = 9_950;
const QUERY_TIMEOUT: Duration = Duration::from_secs(3);
static ACTIVE: LazyLock<Mutex<HashMap<String, (String, CancellationToken)>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

struct Query {
    window: String,
    id: String,
    token: CancellationToken,
}

impl Query {
    fn start(window: &str, id: String) -> Result<Self, String> {
        if uuid::Uuid::parse_str(&id).is_err() {
            return Err("invalidQuery".into());
        }
        let token = CancellationToken::new();
        let mut active = ACTIVE.lock().map_err(|_| "requestFailed")?;
        if let Some((_, previous)) = active.insert(window.into(), (id.clone(), token.clone())) {
            previous.cancel();
        }
        Ok(Self { window: window.into(), id, token })
    }
}

impl Drop for Query {
    fn drop(&mut self) {
        if let Ok(mut active) = ACTIVE.lock() {
            if active.get(&self.window).is_some_and(|(id, _)| id == &self.id) {
                active.remove(&self.window);
            }
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchPage {
    paths: Vec<String>,
    has_more: bool,
}

fn require_window(window: &WebviewWindow) -> Result<(), String> {
    match window.label() {
        crate::island::WINDOW_LABEL | "file-search" => Ok(()),
        _ => Err("unavailable".into()),
    }
}

fn sdk_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let path = app
        .path()
        .resolve("Everything-SDK/Everything64.dll", tauri::path::BaseDirectory::Resource)
        .map_err(|_| "clientMissing")?;
    if path.is_file() {
        return Ok(path);
    }
    #[cfg(debug_assertions)]
    {
        let development = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("resources/Everything-SDK/Everything64.dll");
        if development.is_file() {
            return Ok(development);
        }
    }
    Err("clientMissing".into())
}

fn parse_results(paths: Vec<String>, offset: u32) -> Result<SearchPage, String> {
    let mut paths = paths;
    for path in &paths {
        if path.is_empty() || !Path::new(path).is_absolute() {
            return Err("requestFailed".into());
        }
    }
    let has_more = paths.len() > PAGE_SIZE && offset < MAX_OFFSET;
    paths.truncate(PAGE_SIZE);
    Ok(SearchPage { paths, has_more })
}

#[tauri::command]
pub async fn search_everything(app: tauri::AppHandle, window: WebviewWindow, request_id: String, query: String, offset: u32) -> Result<SearchPage, String> {
    require_window(&window)?;
    if query.trim().is_empty() || query.len() > 2_048 || query.chars().any(char::is_control) || offset > MAX_OFFSET {
        return Err("invalidQuery".into());
    }
    let active = Query::start(window.label(), request_id)?;
    let sdk = sdk_path(&app)?;
    if active.token.is_cancelled() {
        return Err("cancelled".into());
    }
    let search = tauri::async_runtime::spawn_blocking(move || {
        crate::win32::everything_sdk::query(&sdk, &query, offset, PAGE_SIZE as u32 + 1)
    });
    let paths = tokio::select! {
        () = active.token.cancelled() => return Err("cancelled".into()),
        result = tokio::time::timeout(QUERY_TIMEOUT, search) => {
            result.map_err(|_| "timeout")?.map_err(|_| "requestFailed")?
        }
    };
    if active.token.is_cancelled() {
        return Err("cancelled".into());
    }
    parse_results(paths?, offset)
}

#[tauri::command]
pub fn cancel_everything_search(window: WebviewWindow, request_id: String) -> Result<(), String> {
    require_window(&window)?;
    let active = ACTIVE.lock().map_err(|_| "requestFailed")?;
    if let Some((id, token)) = active.get(window.label()) {
        if id == &request_id {
            token.cancel();
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn everything_open_result(window: WebviewWindow, path: String, reveal: bool) -> Result<(), String> {
    require_window(&window)?;
    let path = Path::new(&path);
    if !path.is_absolute() || !path.exists() {
        return Err("pathUnavailable".into());
    }
    if reveal {
        tauri_plugin_opener::reveal_item_in_dir(path).map_err(|_| "pathUnavailable".into())
    } else {
        tauri_plugin_opener::open_path(path, None::<&str>).map_err(|_| "pathUnavailable".into())
    }
}

#[tauri::command]
pub async fn open_everything_window(app: tauri::AppHandle, window: WebviewWindow) -> Result<(), String> {
    use tauri::{WebviewUrl, WebviewWindowBuilder};
    require_window(&window)?;
    let search = if let Some(search) = app.get_webview_window("file-search") {
        search
    } else {
        WebviewWindowBuilder::new(&app, "file-search", WebviewUrl::App("index.html?window=file-search".into()))
            .title("AI Native Island")
            .inner_size(640.0, 540.0)
            .min_inner_size(360.0, 320.0)
            .build().map_err(|_| "requestFailed")?
    };
    search.show().and_then(|()| search.set_focus()).map_err(|_| "requestFailed".into())
}

macro_rules! tauri_commands {
    ($next:ident [$($done:tt)*] $($rest:ident);*) => {
        $next!([$($done)* crate::everything::search_everything, crate::everything::cancel_everything_search, crate::everything::everything_open_result,
            crate::everything::open_everything_window,] $($rest);*)
    };
}
pub(crate) use tauri_commands;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_unicode_and_rejects_relative_results() {
        let results = parse_results(vec!["C:\\中文\\my file,2.pdf".into(), "C:\\docs\\plain.pdf".into()], 0).expect("paths");
        assert_eq!(results.paths, ["C:\\中文\\my file,2.pdf", "C:\\docs\\plain.pdf"]);
        assert!(!results.has_more);
        assert!(parse_results(vec!["relative.pdf".into()], 0).is_err());
    }

    #[test]
    fn limits_and_paginates_results() {
        let paths = (0..=PAGE_SIZE).map(|index| format!("C:\\file{index}")).collect::<Vec<_>>();
        let page = parse_results(paths.clone(), 0).expect("page");
        assert_eq!(page.paths.len(), PAGE_SIZE);
        assert!(page.has_more);
        assert!(!parse_results(paths, MAX_OFFSET).expect("last page").has_more);
    }
}
