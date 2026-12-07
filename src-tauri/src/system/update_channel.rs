//! Update channels. The stable channel reads the endpoints in tauri.conf.json,
//! which point at the GitHub "latest" release; GitHub never marks a pre-release
//! as latest, so stable users never see a beta. The beta channel reads a
//! separate manifest that the release script keeps on the `beta-channel`
//! release, so only users who opt in are offered pre-releases.

use std::{sync::Mutex, time::Duration};

use serde::Serialize;
use tauri::{ipc::Channel, AppHandle, Url, WebviewWindow};
use tauri_plugin_updater::{Error, Update, UpdaterExt};
use tokio_util::sync::CancellationToken;

const STABLE_MANIFEST: &str = "releases/latest/download/latest.json";
const BETA_MANIFEST: &str = "releases/download/beta-channel/latest.json";
const CHECK_TIMEOUT: Duration = Duration::from_secs(20);
const DOWNLOAD_TIMEOUT: Duration = Duration::from_secs(600);
static STATE: Mutex<UpdateState> = Mutex::new(UpdateState {
    pending: None,
    verified: None,
    activity: None,
});

struct UpdateState {
    pending: Option<Update>,
    verified: Option<Vec<u8>>,
    activity: Option<Activity>,
}

enum Activity {
    Check,
    Download(CancellationToken),
    Install,
}

struct Operation;

impl Operation {
    fn start(activity: Activity) -> Result<Self, String> {
        let mut state = state()?;
        if state.activity.is_some() {
            return Err("An update operation is already in progress.".into());
        }
        state.activity = Some(activity);
        Ok(Self)
    }
}

impl Drop for Operation {
    fn drop(&mut self) {
        STATE.lock().unwrap_or_else(std::sync::PoisonError::into_inner).activity = None;
    }
}

#[derive(Serialize)]
pub struct UpdateInfo {
    version: String,
    body: Option<String>,
}

/// Mirrors the download events of `@tauri-apps/plugin-updater`, so the
/// settings panel handles them the same way.
#[derive(Clone, Serialize)]
#[serde(tag = "event", content = "data")]
pub enum DownloadEvent {
    Started {
        #[serde(rename = "contentLength")]
        content_length: Option<u64>,
    },
    Progress {
        #[serde(rename = "chunkLength")]
        chunk_length: usize,
    },
    Finished,
}

/// The endpoints to check for `channel`. The beta manifest sits next to the
/// stable one on every configured mirror. The stable endpoints follow it, so a
/// missing or unreachable beta manifest still lets beta users get final releases
/// (the updater moves on to the next endpoint when one fails).
pub(crate) fn channel_endpoints(configured: &[Url], channel: &str) -> Result<Vec<Url>, String> {
    match channel {
        "stable" => Ok(configured.to_vec()),
        "beta" => {
            let mut endpoints = configured
                .iter()
                .map(|endpoint| {
                    let url = endpoint.as_str();
                    let base = url
                        .strip_suffix(STABLE_MANIFEST)
                        .ok_or_else(|| format!("Cannot derive the beta channel from {url}"))?;
                    Url::parse(&format!("{base}{BETA_MANIFEST}")).map_err(|error| error.to_string())
                })
                .collect::<Result<Vec<_>, _>>()?;
            endpoints.extend_from_slice(configured);
            Ok(endpoints)
        }
        other => Err(format!("Unknown update channel: {other}")),
    }
}

fn configured_endpoints(app: &AppHandle) -> Result<Vec<Url>, String> {
    let config = app
        .config()
        .plugins
        .0
        .get("updater")
        .cloned()
        .ok_or("The updater is not configured")?;
    serde_json::from_value::<tauri_plugin_updater::Config>(config)
        .map(|config| config.endpoints)
        .map_err(|error| error.to_string())
}

fn state() -> Result<std::sync::MutexGuard<'static, UpdateState>, String> {
    STATE.lock().map_err(|_| "The update state is unavailable".to_string())
}

fn require_main(window: &WebviewWindow) -> Result<(), String> {
    if window.label() != crate::island::WINDOW_LABEL {
        return Err("Only the main island can manage updates.".into());
    }
    Ok(())
}

fn safe_update_error(error: Error) -> String {
    match error {
        Error::Reqwest(error) if error.is_timeout() => "The update request timed out.".into(),
        Error::Reqwest(_) | Error::Network(_) => "The update server could not be reached. Check your connection or proxy.".into(),
        Error::Minisign(_) | Error::Base64(_) | Error::SignatureUtf8(_)
        | Error::SignedVersionMismatch { .. } | Error::MissingSignedVersion => {
            "The installer failed signature or signed-version verification.".into()
        }
        Error::ReleaseNotFound | Error::Serialization(_) | Error::Semver(_) => {
            "The update server did not return a valid version manifest.".into()
        }
        _ => "The update operation failed. Check the update configuration and try again.".into(),
    }
}

/// Reports `download` progress as `Started` once, then one `Progress` per chunk.
fn progress(on_event: &Channel<DownloadEvent>) -> impl FnMut(usize, Option<u64>) + '_ {
    let mut started = false;
    move |chunk_length, content_length| {
        if !started {
            started = true;
            let _ = on_event.send(DownloadEvent::Started { content_length });
        }
        let _ = on_event.send(DownloadEvent::Progress { chunk_length });
    }
}

#[tauri::command]
pub async fn updater_check(
    app: AppHandle,
    window: WebviewWindow,
    channel: String,
    _proxy: Option<String>,
    allow_downgrade: Option<bool>,
) -> Result<Option<UpdateInfo>, String> {
    require_main(&window)?;
    let _operation = Operation::start(Activity::Check)?;
    let start = std::time::Instant::now();
    let result = check_update(&app, &channel, allow_downgrade).await;
    let reason = match &result {
        Ok(Some(_)) => "available",
        Ok(None) => "no_update",
        Err(error) if error.contains("valid version manifest") => "manifest_unavailable",
        Err(error) if error.contains("timed out") => "timeout",
        Err(_) => "check_failed",
    };
    let target = match channel.as_str() { "stable" => "stable", "beta" => "beta", _ => "invalid" };
    let version = result.as_ref().ok().and_then(Option::as_ref).map_or("none", |info| info.version.as_str());
    crate::app_log::event(crate::app_log::Category::Update, "check", &[("reason", reason), ("channel", target),
        ("version", version), ("elapsed_ms", &start.elapsed().as_millis().to_string())]);
    result
}

async fn check_update(app: &tauri::AppHandle, channel: &str, allow_downgrade: Option<bool>) -> Result<Option<UpdateInfo>, String> {
    {
        let mut state = state()?;
        state.pending = None;
        state.verified = None;
    }
    let endpoints = channel_endpoints(&configured_endpoints(app)?, channel)?;
    let proxy = endpoints
        .first()
        .map(crate::network::updater_proxy)
        .transpose()?
        .flatten();
    let mut builder = app
        .updater_builder()
        .endpoints(endpoints)
        .map_err(safe_update_error)?
        .timeout(CHECK_TIMEOUT);
    // Going back from a beta to the latest stable release: any other version is the update.
    if allow_downgrade == Some(true) {
        builder = builder.version_comparator(|current, update| update.version != current);
    }
    builder = if let Some(proxy) = proxy { builder.proxy(proxy) } else { builder.no_proxy() };
    let found = builder
        .build()
        .map_err(safe_update_error)?
        .check()
        .await
        .map_err(safe_update_error)?;

    let info = found.as_ref().map(|update| UpdateInfo {
        version: update.version.clone(),
        body: update.body.clone(),
    });
    state()?.pending = found;
    Ok(info)
}

#[tauri::command]
pub async fn updater_download(window: WebviewWindow, on_event: Channel<DownloadEvent>) -> Result<bool, String> {
    require_main(&window)?;
    let cancellation = CancellationToken::new();
    let _operation = Operation::start(Activity::Download(cancellation.clone()))?;
    let mut update = state()?.pending.clone().ok_or("No update to download.")?;
    update.proxy = crate::network::updater_proxy(&update.download_url)?;
    update.no_proxy = update.proxy.is_none();
    update.timeout = Some(DOWNLOAD_TIMEOUT);
    let bytes = tokio::select! {
        biased;
        () = cancellation.cancelled() => return Ok(false),
        result = update.download(progress(&on_event), || {}) => result.map_err(safe_update_error)?,
    };
    let mut state = state()?;
    if cancellation.is_cancelled() {
        return Ok(false);
    }
    state.verified = Some(bytes);
    let _ = on_event.send(DownloadEvent::Finished);
    Ok(true)
}

#[tauri::command]
pub fn updater_cancel_download(window: WebviewWindow) -> Result<(), String> {
    require_main(&window)?;
    let state = state()?;
    if state.verified.is_none() {
        if let Some(Activity::Download(token)) = &state.activity {
            token.cancel();
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn updater_install(window: WebviewWindow) -> Result<(), String> {
    require_main(&window)?;
    let _operation = Operation::start(Activity::Install)?;
    let (update, bytes) = {
        let mut state = state()?;
        let update = state.pending.clone().ok_or("No update to install.")?;
        let bytes = state.verified.take().ok_or("Download and verify the update first.")?;
        (update, bytes)
    };
    if update.install(&bytes).is_err() {
        state()?.verified = Some(bytes);
        return Err("Windows could not start the update installer. Try again.".into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn urls(list: &[&str]) -> Vec<Url> {
        list.iter().filter_map(|url| Url::parse(url).ok()).collect()
    }

    #[test]
    fn stable_keeps_the_configured_endpoints() {
        let configured = urls(&["https://github.com/o/r/releases/latest/download/latest.json"]);
        assert_eq!(channel_endpoints(&configured, "stable"), Ok(configured));
    }

    #[test]
    fn beta_reads_the_beta_manifest_on_every_mirror_then_falls_back_to_stable() {
        let configured = urls(&[
            "https://github.com/o/r/releases/latest/download/latest.json",
            "https://ghfast.top/https://github.com/o/r/releases/latest/download/latest.json",
        ]);
        let beta = urls(&[
            "https://github.com/o/r/releases/download/beta-channel/latest.json",
            "https://ghfast.top/https://github.com/o/r/releases/download/beta-channel/latest.json",
            "https://github.com/o/r/releases/latest/download/latest.json",
            "https://ghfast.top/https://github.com/o/r/releases/latest/download/latest.json",
        ]);
        assert_eq!(channel_endpoints(&configured, "beta"), Ok(beta));
    }

    #[test]
    fn unknown_channels_and_unrecognized_endpoints_are_refused() {
        let configured = urls(&["https://example.com/update.json"]);
        assert!(channel_endpoints(&configured, "beta").is_err());
        assert!(channel_endpoints(&configured, "nightly").is_err());
    }

    #[test]
    fn update_operations_are_exclusive_and_release_on_drop() {
        let download = Operation::start(Activity::Download(CancellationToken::new())).expect("download");
        assert!(Operation::start(Activity::Check).is_err());
        assert!(Operation::start(Activity::Install).is_err());
        drop(download);
        assert!(Operation::start(Activity::Install).is_ok());
    }

    #[test]
    fn the_shipped_endpoints_have_a_beta_channel() {
        let config: serde_json::Value = serde_json::from_str(include_str!("../../tauri.conf.json"))
            .expect("tauri.conf.json must be valid JSON");
        let updater: tauri_plugin_updater::Config =
            serde_json::from_value(config["plugins"]["updater"].clone())
                .expect("plugins.updater must deserialize");
        let beta = channel_endpoints(&updater.endpoints, "beta").expect("beta endpoints");
        assert_eq!(beta.len(), 2 * updater.endpoints.len());
    }
}
