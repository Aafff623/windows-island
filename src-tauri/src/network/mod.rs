mod config;
mod http;
mod resolve;
pub(crate) mod tunnel;

use std::{
    io::Read,
    sync::{Mutex, OnceLock},
    time::Duration,
};

use reqwest::{Method, Url};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, WebviewWindow};

use config::NetworkSettings;
use resolve::PublicProxy;

static APP: OnceLock<AppHandle> = OnceLock::new();
static LAST_RESOLUTION: Mutex<Option<resolve::Resolution>> = Mutex::new(None);

pub(crate) fn init(app: &AppHandle) {
    let _ = APP.set(app.clone());
    if let Ok(mut previous) = LAST_RESOLUTION.lock() {
        *previous = config::load(app).and_then(|settings| resolve::resolve(&settings)).ok();
    }
}

pub(crate) fn builder() -> Result<reqwest::ClientBuilder, String> {
    http::builder()
}

pub(crate) fn validate_import(value: &serde_json::Value) -> Result<(), String> {
    config::validate_value(value)
}

pub(crate) fn tunnel_connect(host: &str, port: u16, timeout: Duration) -> Result<(tunnel::TunnelStream, std::net::TcpStream), String> {
    tunnel::connect(host, port, timeout)
}

/// The updater needs its own URL because the plugin accepts a proxy URL rather than a client.
pub(crate) fn updater_proxy(url: &Url) -> Result<Option<Url>, String> {
    let app = APP.get().ok_or("network:unavailable")?;
    let settings = config::load(app)?;
    let resolution = resolve::resolve(&settings)?;
    let Some(proxy) = resolution.proxy.filter(|_| !resolve::bypasses(&resolution.bypass, url.host_str().unwrap_or(""), url.port_or_known_default().unwrap_or(443))) else {
        return Ok(None);
    };
    proxy.authenticated_url().map(Some)
}

fn require_ui(window: &WebviewWindow) -> Result<(), String> {
    match window.label() {
        "main" | "settings" => Ok(()),
        _ => Err("network:unavailable".into()),
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NetworkStatus {
    settings: NetworkSettings,
    source: &'static str,
    proxy: Option<PublicProxy>,
    bypass: Vec<String>,
    has_password: bool,
    warnings: Vec<&'static str>,
}

fn refresh_route(
    previous: &mut Option<resolve::Resolution>,
    next: Result<resolve::Resolution, String>,
    configuration_changed: bool,
    reconnect: impl FnOnce(),
) -> Result<(), String> {
    match next {
        Ok(next) => {
            let reconnect_needed = previous.as_ref().is_none_or(|old| old.routing_differs(&next));
            *previous = Some(next);
            if reconnect_needed {
                reconnect();
            }
            Ok(())
        }
        Err(error) => {
            if previous.take().is_some() || configuration_changed {
                reconnect();
            }
            Err(error)
        }
    }
}

fn status(configuration_changed: bool) -> Result<NetworkStatus, String> {
    let mut previous = LAST_RESOLUTION.lock().map_err(|_| "network:unavailable")?;
    let app = APP.get().ok_or("network:unavailable")?;
    let settings = config::load(app);
    let next = settings.as_ref().map_err(Clone::clone).and_then(resolve::resolve);
    refresh_route(&mut previous, next, configuration_changed, crate::mail::reconnect_for_network)?;
    let settings = settings?;
    let resolution = previous.as_ref().ok_or("network:unavailable")?;
    let mut warnings = resolution.warnings.clone();
    let has_password = if settings.mode == config::NetworkMode::Custom {
        resolution.proxy.as_ref().and_then(resolve::EffectiveProxy::password).is_some()
    } else {
        match config::read_password(&settings) {
            Ok(password) => password.is_some(),
            Err(_) => {
                warnings.push("credentialUnavailable");
                false
            }
        }
    };
    if settings.mode == config::NetworkMode::Custom && !settings.username.is_empty() && !has_password {
        warnings.push("passwordMissing");
    }
    let status = NetworkStatus {
        settings,
        source: resolution.source,
        proxy: resolution.proxy.as_ref().map(resolve::EffectiveProxy::public),
        bypass: resolution.bypass.clone(),
        has_password,
        warnings,
    };
    Ok(status)
}

#[tauri::command]
pub fn network_get_status(window: WebviewWindow) -> Result<NetworkStatus, String> {
    require_ui(&window)?;
    status(false)
}

#[tauri::command]
pub fn network_save_settings(window: WebviewWindow, settings: NetworkSettings) -> Result<NetworkStatus, String> {
    require_ui(&window)?;
    let app = APP.get().ok_or("network:unavailable")?;
    config::save(app, &settings)?;
    status(true)
}

#[tauri::command]
pub fn network_set_password(window: WebviewWindow, password: String) -> Result<NetworkStatus, String> {
    require_ui(&window)?;
    let app = APP.get().ok_or("network:unavailable")?;
    let settings = config::load(app)?;
    if settings.username.is_empty() {
        return Err("network:usernameRequired".into());
    }
    if password.len() > 2048 || password.chars().any(char::is_control) {
        return Err("network:invalidPassword".into());
    }
    if password.is_empty() { return Err("network:invalidPassword".into()); }
    config::write_password(&settings, &password)?;
    status(true)
}

#[tauri::command]
pub fn network_clear_password(window: WebviewWindow) -> Result<NetworkStatus, String> {
    require_ui(&window)?;
    let settings = config::load(APP.get().ok_or("network:unavailable")?)?;
    config::delete_password(&settings)?;
    status(true)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TestRequest {
    target: String,
    llm_base_url: Option<String>,
    search_provider: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TestResult {
    target: String,
    ok: bool,
    code: String,
    status: Option<u16>,
}

fn result(target: &str, outcome: Result<Option<u16>, String>) -> TestResult {
    match outcome {
        Ok(status) => TestResult { target: target.into(), ok: true, code: "ok".into(), status },
        Err(code) => TestResult { target: target.into(), ok: false, code, status: None },
    }
}

#[tauri::command]
pub async fn network_test(window: WebviewWindow, request: TestRequest) -> Result<TestResult, String> {
    require_ui(&window)?;
    let target = request.target.as_str();
    let outcome = match target {
        "update" => probe_http(Method::GET, "https://api.github.com/repos/Aafff623/windows-island/releases/latest", true).await,
        "llm" => match request.llm_base_url.as_deref() {
            Some(base) => probe_llm(base).await,
            None => Err("network:notConfigured".into()),
        },
        "search" => probe_search(request.search_provider.as_deref()).await,
        "gmail" => tokio::task::spawn_blocking(probe_gmail).await.map_err(|_| "network:connect".to_string())?,
        _ => Err("network:invalidTarget".into()),
    };
    Ok(result(target, outcome))
}

async fn probe_llm(base: &str) -> Result<Option<u16>, String> {
    let mut url = Url::parse(base).map_err(|_| "network:invalidUrl")?;
    if !matches!(url.scheme(), "http" | "https") || !url.username().is_empty() || url.password().is_some() {
        return Err("network:invalidUrl".into());
    }
    let path = url.path().trim_end_matches('/');
    if path == "/v1" || path.starts_with("/v1/") {
        url.set_path("/v1/models");
        url.set_query(None);
    }
    probe_http(Method::HEAD, url.as_str(), false).await
}

async fn probe_search(provider: Option<&str>) -> Result<Option<u16>, String> {
    let url = match provider.unwrap_or("deepseek") {
        "tavily" => "https://api.tavily.com/",
        "brave" => "https://api.search.brave.com/",
        "firecrawl" => "https://api.firecrawl.dev/",
        "deepseek" => "https://api.deepseek.com/",
        _ => return Err("network:invalidTarget".into()),
    };
    probe_http(Method::HEAD, url, false).await
}

async fn probe_http(method: Method, url: &str, require_manifest: bool) -> Result<Option<u16>, String> {
    let client = builder()?.user_agent("AI-Native-Island/0.0.2")
        .connect_timeout(Duration::from_secs(6)).timeout(Duration::from_secs(12))
        .redirect(reqwest::redirect::Policy::limited(3)).build().map_err(|_| "network:client")?;
    let response = client.request(method, url).send().await.map_err(classify_reqwest)?;
    let status = response.status();
    if status.as_u16() == 407 { return Err("network:proxyAuth".into()); }
    if matches!(status.as_u16(), 502..=504) { return Err("network:upstream".into()); }
    if require_manifest {
        if !status.is_success() { return Err(format!("network:http:{}", status.as_u16())); }
        let bytes = response.bytes().await.map_err(|_| "network:response")?;
        let body = String::from_utf8_lossy(&bytes);
        if bytes.len() > 64 * 1024 || !(body.contains("\"tag_name\"") || body.contains("\"version\"")) {
            return Err("network:manifest".into());
        }
    }
    Ok(Some(status.as_u16()))
}

fn probe_gmail() -> Result<Option<u16>, String> {
    let (stream, _) = tunnel::connect("imap.gmail.com", 993, Duration::from_secs(10))?;
    let tls = native_tls::TlsConnector::new().map_err(|_| "network:tls")?;
    let mut stream = tls.connect("imap.gmail.com", stream).map_err(|_| "network:tls")?;
    let mut buffer = [0u8; 512];
    let read = stream.read(&mut buffer).map_err(|_| "network:imap")?;
    let greeting = String::from_utf8_lossy(&buffer[..read]);
    if greeting.starts_with('*') && greeting.contains("OK") {
        Ok(Some(993))
    } else {
        Err("network:imap".into())
    }
}

fn classify_reqwest(error: reqwest::Error) -> String {
    if error.is_timeout() { "network:timeout".into() }
    else if error.is_connect() { "network:connect".into() }
    else if error.is_decode() { "network:response".into() }
    else { "network:request".into() }
}

macro_rules! tauri_commands {
    ($next:ident [$($done:tt)*] $($rest:ident);*) => {
        $next!([$($done)*
            crate::network::network_get_status,
            crate::network::network_save_settings,
            crate::network::network_set_password,
            crate::network::network_clear_password,
            crate::network::network_test,
        ] $($rest);*)
    };
}
pub(crate) use tauri_commands;

#[cfg(test)]
mod tests {
    use super::*;
    use crate::network::config::ProxyProtocol;

    #[test]
    fn failed_route_resolution_invalidates_old_mail_once_and_recovers() {
        let route = || resolve::Resolution {
            source: "custom",
            proxy: Some(resolve::EffectiveProxy::test(ProxyProtocol::Http, "localhost", 8080, "test", "test")),
            bypass: Vec::new(),
            warnings: Vec::new(),
        };
        let mut previous = Some(route());
        let mut reconnects = 0;
        let failure = || Err("network:credentialUnavailable".into());

        assert_eq!(
            refresh_route(&mut previous, failure(), true, || reconnects += 1),
            Err("network:credentialUnavailable".into())
        );
        assert!(previous.is_none());
        assert!(refresh_route(&mut previous, failure(), false, || reconnects += 1).is_err());
        assert_eq!(reconnects, 1);

        assert!(refresh_route(&mut previous, Ok(route()), false, || reconnects += 1).is_ok());
        assert!(refresh_route(&mut previous, Ok(route()), false, || reconnects += 1).is_ok());
        assert_eq!(reconnects, 2);

        let mut unavailable_at_startup = None;
        assert!(refresh_route(&mut unavailable_at_startup, failure(), true, || reconnects += 1).is_err());
        assert_eq!(reconnects, 3);
    }
}
