use std::{
    collections::HashMap,
    future::Future,
    io::{self, Read},
    os::windows::process::CommandExt,
    path::{Path, PathBuf},
    process::Stdio,
    sync::{LazyLock, Mutex},
    time::Duration,
};

use serde::{Deserialize, Serialize};
use tauri::{Manager, WebviewWindow};
use tokio::{io::AsyncWriteExt, process::Command, sync::Semaphore};
use tokio_util::sync::CancellationToken;

const PAGE_SIZE: usize = 50;
const MAX_OFFSET: u32 = 9_950;
const QUERY_TIMEOUT: Duration = Duration::from_secs(3);
const QUERY_WORKER: &str = "--everything-query-worker";
static QUERY_SLOT: Semaphore = Semaphore::const_new(1);
static ACTIVE: LazyLock<Mutex<HashMap<String, (String, CancellationToken)>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

struct Query {
    window: String,
    id: String,
    token: CancellationToken,
}

#[derive(Deserialize, Serialize)]
struct QueryInput {
    dll: PathBuf,
    expression: String,
    offset: u32,
}

impl QueryInput {
    fn validate(&self) -> Result<(), String> {
        if self.expression.trim().is_empty() || self.expression.len() > 2_048
            || self.expression.chars().any(char::is_control) || self.offset > MAX_OFFSET
        {
            return Err("invalidQuery".into());
        }
        Ok(())
    }
}

pub(crate) fn run_query_worker() -> bool {
    if !std::env::args_os().nth(1).is_some_and(|arg| arg == QUERY_WORKER) {
        return false;
    }
    let result = (|| {
        let mut input = Vec::new();
        io::stdin().take(32_768).read_to_end(&mut input).map_err(|_| "requestFailed")?;
        let query: QueryInput = serde_json::from_slice(&input).map_err(|_| "invalidQuery")?;
        query.validate()?;
        crate::win32::everything_sdk::query(&query.dll, &query.expression, query.offset, PAGE_SIZE as u32 + 1)
    })();
    if serde_json::to_writer(io::stdout().lock(), &result).is_err() {
        std::process::exit(1);
    }
    true
}

async fn run_serialized<T>(
    slot: &Semaphore,
    token: &CancellationToken,
    timeout: Duration,
    operation: impl Future<Output = Result<T, String>>,
) -> Result<T, String> {
    tokio::select! {
        biased;
        () = token.cancelled() => Err("cancelled".into()),
        result = tokio::time::timeout(timeout, async {
            let _permit = slot.acquire().await.map_err(|_| "requestFailed")?;
            operation.await
        }) => result.map_err(|_| "timeout")?,
    }
}

async fn query_in_child(input: QueryInput) -> Result<Vec<String>, String> {
    let executable = std::env::current_exe().map_err(|_| "requestFailed")?;
    let serialized = serde_json::to_vec(&input).map_err(|_| "requestFailed")?;
    let mut command = std::process::Command::new(executable);
    command.arg(QUERY_WORKER)
        .creation_flags(crate::system::CREATE_NO_WINDOW)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    let mut child = Command::from(command).kill_on_drop(true).spawn().map_err(|_| "requestFailed")?;
    let mut stdin = child.stdin.take().ok_or("requestFailed")?;
    stdin.write_all(&serialized).await.map_err(|_| "requestFailed")?;
    drop(stdin);
    let output = child.wait_with_output().await.map_err(|_| "requestFailed")?;
    if !output.status.success() {
        return Err("requestFailed".into());
    }
    serde_json::from_slice(&output.stdout).map_err(|_| "requestFailed")?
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
    let input = QueryInput { dll: sdk_path(&app)?, expression: query, offset };
    input.validate()?;
    let active = Query::start(window.label(), request_id)?;
    let paths = run_serialized(&QUERY_SLOT, &active.token, QUERY_TIMEOUT, query_in_child(input)).await?;
    parse_results(paths, offset)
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

    #[tokio::test]
    async fn cancelled_waiter_does_not_start_a_query() {
        let slot = Semaphore::new(0);
        let token = CancellationToken::new();
        let pending = run_serialized(&slot, &token, QUERY_TIMEOUT, async { panic!("cancelled request started") });
        let (result, ()) = tokio::join!(pending, async {
            tokio::task::yield_now().await;
            token.cancel();
            slot.add_permits(1);
        });
        assert_eq!(result, Err::<(), _>("cancelled".into()));
        assert_eq!(slot.available_permits(), 1);
    }

    #[tokio::test]
    async fn timed_out_worker_releases_the_slot_for_the_next_query() {
        let slot = Semaphore::new(1);
        let token = CancellationToken::new();
        let result = run_serialized(&slot, &token, Duration::from_millis(20), std::future::pending::<Result<(), String>>()).await;
        assert_eq!(result, Err("timeout".into()));
        assert_eq!(run_serialized(&slot, &token, QUERY_TIMEOUT, async { Ok(42) }).await, Ok(42));
    }
}
