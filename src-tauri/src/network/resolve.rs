use std::env;

use reqwest::Url;
use serde::Serialize;
use windows::Win32::System::Registry::HKEY_CURRENT_USER;

use super::config::{self, NetworkMode, NetworkSettings, ProxyProtocol};
use crate::win32::registry;

const INTERNET_SETTINGS: &str = r"Software\Microsoft\Windows\CurrentVersion\Internet Settings";

#[derive(Clone, PartialEq, Eq)]
pub(crate) struct EffectiveProxy {
    protocol: ProxyProtocol,
    host: String,
    port: u16,
    username: String,
    password: Option<String>,
}

impl EffectiveProxy {
    pub(crate) fn protocol(&self) -> ProxyProtocol {
        self.protocol
    }

    pub(crate) fn host(&self) -> &str {
        &self.host
    }

    pub(crate) fn port(&self) -> u16 {
        self.port
    }

    pub(crate) fn username(&self) -> &str {
        &self.username
    }

    pub(crate) fn password(&self) -> Option<&str> {
        self.password.as_deref()
    }

    pub(crate) fn url(&self) -> Result<Url, String> {
        let host = if self.host.contains(':') && !self.host.starts_with('[') {
            format!("[{}]", self.host)
        } else {
            self.host.clone()
        };
        Url::parse(&format!("{}://{host}:{}", scheme(self.protocol), self.port))
            .map_err(|_| "network:invalidAddress".into())
    }

    pub(crate) fn authenticated_url(&self) -> Result<Url, String> {
        let mut url = self.url()?;
        if !self.username.is_empty() {
            url.set_username(&self.username).map_err(|_| "network:invalidConfig")?;
            url.set_password(Some(self.password.as_deref().unwrap_or(""))).map_err(|_| "network:invalidConfig")?;
        }
        Ok(url)
    }
}

pub(crate) struct Resolution {
    pub(crate) source: &'static str,
    pub(crate) proxy: Option<EffectiveProxy>,
    pub(crate) bypass: Vec<String>,
    pub(crate) warnings: Vec<&'static str>,
}

impl Resolution {
    pub(crate) fn routing_differs(&self, next: &Self) -> bool {
        self.proxy != next.proxy || (self.proxy.is_some() && self.bypass != next.bypass)
    }
}

pub(crate) fn system_bypass() -> Vec<String> {
    registry::read_string(HKEY_CURRENT_USER, INTERNET_SETTINGS, "ProxyOverride")
        .unwrap_or_default()
        .split(';')
        .map(str::trim)
        .filter(|entry| !entry.is_empty())
        .map(ToOwned::to_owned)
        .collect()
}

pub(crate) fn resolve(settings: &NetworkSettings) -> Result<Resolution, String> {
    let mut bypass = system_bypass();
    for key in ["NO_PROXY", "no_proxy"] {
        if let Ok(value) = env::var(key) {
            bypass.extend(value.split(',').map(str::trim).filter(|entry| !entry.is_empty()).map(ToOwned::to_owned));
        }
    }
    let mut seen = std::collections::HashSet::new();
    bypass.retain(|entry| seen.insert(entry.clone()));
    let mut warnings = Vec::new();
    if settings.mode == NetworkMode::Auto
        && registry::read_string(HKEY_CURRENT_USER, INTERNET_SETTINGS, "AutoConfigURL").is_some_and(|url| !url.trim().is_empty())
    {
        warnings.push("pacUnsupported");
    }
    let (source, proxy) = match settings.mode {
        NetworkMode::Direct => ("direct", None),
        NetworkMode::Custom => {
            let password = config::read_password(settings)?;
            ("custom", Some(EffectiveProxy {
                protocol: settings.protocol,
                host: settings.host.trim_matches(['[', ']']).to_string(),
                port: settings.port,
                username: settings.username.clone(),
                password,
            }))
        }
        NetworkMode::Auto => auto_proxy(&mut warnings)?,
    };
    Ok(Resolution { source, proxy, bypass, warnings })
}

fn auto_proxy(warnings: &mut Vec<&'static str>) -> Result<(&'static str, Option<EffectiveProxy>), String> {
    for key in ["HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy", "ALL_PROXY", "all_proxy"] {
        if let Ok(value) = env::var(key) {
            if value.trim().is_empty() {
                continue;
            }
            if let Some(proxy) = parse_proxy(&value, ProxyProtocol::Http) {
                return Ok(("environment", Some(proxy)));
            }
            if !warnings.contains(&"invalidEnvironmentProxy") {
                warnings.push("invalidEnvironmentProxy");
            }
        }
    }
    if registry::read_proxy_enabled(HKEY_CURRENT_USER, INTERNET_SETTINGS) {
        if let Some(raw) = registry::read_string(HKEY_CURRENT_USER, INTERNET_SETTINGS, "ProxyServer") {
            if !raw.trim().is_empty() {
                return match parse_proxy(&raw, ProxyProtocol::Http) {
                    Some(proxy) => Ok(("system", Some(proxy))),
                    None => {
                        warnings.push("invalidSystemProxy");
                        Ok(("direct", None))
                    }
                };
            }
        }
    }
    Ok(("direct", None))
}

fn parse_proxy(raw: &str, fallback: ProxyProtocol) -> Option<EffectiveProxy> {
    let raw = raw.trim();
    let named = |scheme: &str| {
        raw.split(';')
            .filter_map(|entry| entry.split_once('='))
            .find_map(|(name, value)| name.trim().eq_ignore_ascii_case(scheme).then_some(value.trim()))
    };
    let (selected, default_protocol) = if let Some(http) = named("https").or_else(|| named("http")) {
        (http, fallback)
    } else if let Some(socks) = named("socks") {
        (socks, ProxyProtocol::Socks5)
    } else {
        (raw.split(';').find(|entry| !entry.contains('=')).unwrap_or_default(), fallback)
    };
    let has_scheme = selected.contains("://");
    let candidate = if has_scheme { selected.to_string() } else { format!("{}://{selected}", scheme(default_protocol)) };
    let url = Url::parse(&candidate).ok()?;
    let protocol = match url.scheme() {
        "http" => ProxyProtocol::Http,
        "https" => ProxyProtocol::Https,
        "socks5" | "socks5h" => ProxyProtocol::Socks5,
        _ => return None,
    };
    let host = url.host_str()?.trim_matches(['[', ']']).to_string();
    let port = url.port_or_known_default()?;
    let password = url.password().map(ToOwned::to_owned);
    let username = if url.username().is_empty() { String::new() } else { url.username().to_string() };
    Some(EffectiveProxy { protocol, host, port, username, password })
}

fn scheme(protocol: ProxyProtocol) -> &'static str {
    match protocol {
        ProxyProtocol::Http => "http",
        ProxyProtocol::Https => "https",
        ProxyProtocol::Socks5 => "socks5h",
    }
}

pub(crate) fn bypasses(bypass: &[String], host: &str, port: u16) -> bool {
    let host = host.trim_matches(['[', ']']).to_ascii_lowercase();
    if host == "localhost" || host.ends_with(".local") || host.parse::<std::net::IpAddr>().is_ok_and(is_private) {
        return true;
    }
    bypass.iter().any(|entry| {
        let entry = entry.trim().to_ascii_lowercase();
        if entry == "*" { return true; }
        if entry == "<local>" { return !host.contains('.'); }
        let (name, entry_port) = entry.rsplit_once(':')
            .filter(|(_, value)| value.parse::<u16>().is_ok())
            .map_or((entry.as_str(), None), |(name, value)| (name, value.parse::<u16>().ok()));
        if entry_port.is_some_and(|value| value != port) { return false; }
        let name = name.trim_start_matches("*.").trim_start_matches('*').trim_start_matches('.');
        host == name || host.ends_with(&format!(".{name}"))
    })
}

fn is_private(address: std::net::IpAddr) -> bool {
    match address {
        std::net::IpAddr::V4(ip) => ip.is_loopback() || ip.is_private() || ip.is_link_local(),
        std::net::IpAddr::V6(ip) => ip.is_loopback() || ip.is_unique_local() || ip.is_unicast_link_local(),
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PublicProxy {
    pub(crate) protocol: ProxyProtocol,
    pub(crate) host: String,
    pub(crate) port: u16,
    pub(crate) username: String,
}

impl EffectiveProxy {
    pub(crate) fn public(&self) -> PublicProxy {
        PublicProxy {
            protocol: self.protocol,
            host: self.host.clone(),
            port: self.port,
            username: self.username.clone(),
        }
    }

    #[cfg(test)]
    pub(crate) fn test(protocol: ProxyProtocol, host: &str, port: u16, username: &str, password: &str) -> Self {
        Self { protocol, host: host.into(), port, username: username.into(), password: (!password.is_empty()).then(|| password.into()) }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_environment_and_windows_proxy_forms() {
        let authenticated = parse_proxy("http://u:p@127.0.0.1:7890", ProxyProtocol::Http).expect("proxy");
        assert_eq!((authenticated.host(), authenticated.port(), authenticated.username()), ("127.0.0.1", 7890, "u"));
        assert_eq!(authenticated.password(), Some("p"));

        let socks = parse_proxy("socks=127.0.0.1:1080", ProxyProtocol::Http).expect("socks");
        assert_eq!((socks.protocol(), socks.host(), socks.port()), (ProxyProtocol::Socks5, "127.0.0.1", 1080));
        assert_eq!(parse_proxy("http=a:1;https=b:2", ProxyProtocol::Http).expect("https").host(), "b");
        assert!(parse_proxy("ftp=127.0.0.1:21", ProxyProtocol::Http).is_none());
    }

    #[test]
    fn only_effective_route_changes_require_a_reconnect() {
        let mut route = Resolution { source: "custom", proxy: None, bypass: vec![], warnings: vec![] };
        let direct = Resolution { source: "direct", proxy: None, bypass: vec!["example.org".into()], warnings: vec![] };
        assert!(!route.routing_differs(&direct));
        route.proxy = parse_proxy("http://user:old@127.0.0.1:8080", ProxyProtocol::Http);
        assert!(direct.routing_differs(&route));
        let mut other = Resolution {
            source: "environment", proxy: route.proxy.clone(), bypass: route.bypass.clone(), warnings: vec!["pacUnsupported"],
        };
        assert!(!route.routing_differs(&other));
        other.proxy = parse_proxy("http://user:new@127.0.0.1:8080", ProxyProtocol::Http);
        assert!(route.routing_differs(&other));
        other.proxy = route.proxy.clone();
        other.bypass.push("example.org".into());
        assert!(route.routing_differs(&other));
    }

    #[test]
    fn bypasses_loopback_private_and_listed_hosts() {
        let rules = vec!["<local>".into(), "*.corp.example".into(), "exact.example:8443".into()];
        assert!(bypasses(&rules, "localhost", 443));
        assert!(bypasses(&rules, "printer", 80));
        assert!(bypasses(&rules, "10.2.3.4", 443));
        assert!(bypasses(&rules, "api.corp.example", 443));
        assert!(bypasses(&rules, "exact.example", 8443));
        assert!(!bypasses(&rules, "exact.example", 443));
        assert!(!bypasses(&rules, "api.public.example", 443));
        assert!(bypasses(&["*".into()], "api.public.example", 443));
    }
}
