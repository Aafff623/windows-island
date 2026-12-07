use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

const FILE_NAME: &str = "network.json";

#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum NetworkMode {
    #[default]
    Auto,
    Custom,
    Direct,
}

#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum ProxyProtocol {
    #[default]
    Http,
    Https,
    Socks5,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(default, deny_unknown_fields, rename_all = "camelCase")]
pub(crate) struct NetworkSettings {
    pub(crate) mode: NetworkMode,
    pub(crate) protocol: ProxyProtocol,
    pub(crate) host: String,
    pub(crate) port: u16,
    pub(crate) username: String,
}

impl Default for NetworkSettings {
    fn default() -> Self {
        Self {
            mode: NetworkMode::Auto,
            protocol: ProxyProtocol::Http,
            host: String::new(),
            port: 7890,
            username: String::new(),
        }
    }
}

pub(crate) fn path(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|root| root.join(FILE_NAME))
        .map_err(|_| "network:unavailable".to_string())
}

pub(crate) fn load(app: &AppHandle) -> Result<NetworkSettings, String> {
    let path = path(app)?;
    if !path.is_file() {
        return Ok(NetworkSettings::default());
    }
    let bytes = fs::read(&path).map_err(|_| "network:unavailable")?;
    let mut settings: NetworkSettings = serde_json::from_slice(&bytes).map_err(|_| "network:invalidConfig")?;
    settings.normalize();
    settings.validate()?;
    Ok(settings)
}

pub(crate) fn save(app: &AppHandle, settings: &NetworkSettings) -> Result<(), String> {
    let mut settings = settings.clone();
    settings.normalize();
    settings.validate()?;
    let path = path(app)?;
    let parent = path.parent().ok_or("network:unavailable")?;
    fs::create_dir_all(parent).map_err(|_| "network:unavailable")?;
    let bytes = serde_json::to_vec_pretty(&settings).map_err(|_| "network:invalidConfig")?;
    write_atomic(&path, &bytes)
}

pub(crate) fn validate_value(value: &serde_json::Value) -> Result<(), String> {
    let mut settings: NetworkSettings = serde_json::from_value(value.clone()).map_err(|_| "network:invalidConfig")?;
    settings.normalize();
    settings.validate()
}

fn write_atomic(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let mut temporary = tempfile::NamedTempFile::new_in(path.parent().ok_or("network:unavailable")?)
        .map_err(|_| "network:unavailable")?;
    temporary.write_all(bytes).map_err(|_| "network:unavailable")?;
    temporary.persist(path).map(|_| ()).map_err(|_| "network:unavailable".to_string())
}

impl NetworkSettings {
    fn normalize(&mut self) {
        self.host = self.host.trim().to_ascii_lowercase();
        self.username = self.username.trim().to_string();
    }

    fn validate(&self) -> Result<(), String> {
        if self.username.len() > 128 || self.username.chars().any(|ch| matches!(ch, '\r' | '\n' | ':')) {
            return Err("network:invalidUsername".into());
        }
        if self.mode != NetworkMode::Custom {
            return Ok(());
        }
        if self.host.is_empty() || self.host.len() > 253 || self.port == 0 {
            return Err("network:invalidAddress".into());
        }
        if self.host.chars().any(|ch| matches!(ch, '/' | '\\' | '@' | ' ')) || self.host.contains("://") {
            return Err("network:invalidAddress".into());
        }
        let valid = if self.host.starts_with('[') && self.host.ends_with(']') {
            self.host[1..self.host.len() - 1].parse::<std::net::Ipv6Addr>().is_ok()
        } else {
            !self.host.contains(':')
                && self.host.split('.').all(|label| {
                    !label.is_empty()
                        && label.len() <= 63
                        && !label.starts_with('-')
                        && !label.ends_with('-')
                        && label.bytes().all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
                })
        };
        if !valid {
            return Err("network:invalidAddress".into());
        }
        Ok(())
    }
}

fn credential(settings: &NetworkSettings) -> Result<keyring::Entry, String> {
    use sha2::{Digest, Sha256};

    let app = super::APP.get().ok_or("network:unavailable")?;
    let service = format!("{}.network", app.config().identifier);
    let account = format!("{:x}", Sha256::digest(format!("{:?}\n{}\n{}\n{}", settings.protocol, settings.host, settings.port, settings.username)));
    keyring::Entry::new(&service, &account).map_err(|_| "network:credentialUnavailable".into())
}

pub(crate) fn read_password(settings: &NetworkSettings) -> Result<Option<String>, String> {
    if settings.username.is_empty() { return Ok(None); }
    match credential(settings)?.get_password() {
        Ok(secret) => Ok(Some(secret)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(_) => Err("network:credentialUnavailable".into()),
    }
}

pub(crate) fn write_password(settings: &NetworkSettings, password: &str) -> Result<(), String> {
    credential(settings)?.set_password(password).map_err(|_| "network:credentialUnavailable".into())
}

pub(crate) fn delete_password(settings: &NetworkSettings) -> Result<(), String> {
    match credential(settings)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(_) => Err("network:credentialUnavailable".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn custom_addresses_are_strict_and_credentials_are_not_in_the_file() {
        let mut settings = NetworkSettings { mode: NetworkMode::Custom, host: "proxy.example".into(), port: 8080, username: "alice".into(), ..NetworkSettings::default() };
        assert!(settings.validate().is_ok());
        settings.host = "http://proxy.example/path".into();
        assert!(settings.validate().is_err());
        settings.host = "[::1]".into();
        assert!(settings.validate().is_ok());
        settings.host = "proxy.example".into();
        let json = serde_json::to_string(&settings).expect("json");
        assert!(json.contains("alice"));
        assert!(!json.contains("password"));
    }

    #[test]
    fn imported_unknown_fields_are_rejected() {
        let value = serde_json::json!({ "mode": "auto", "password": "secret" });
        assert!(validate_value(&value).is_err());
    }
}
