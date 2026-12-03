//! LocalSend identity and user settings.
//!
//! The certificate pair is generated once and kept in the app data folder; its SHA-256
//! fingerprint is the device identity other LocalSend clients pin.

use std::{fs, io::{self, Write}, path::{Path, PathBuf}};

use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TransferSettings {
    pub alias: String,
    pub port: u16,
    pub receive_dir: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct IdentityFile {
    pub cert_pem: String,
    pub key_pem: String,
    pub fingerprint: String,
}

#[derive(Clone)]
pub struct Identity {
    pub cert_pem: String,
    pub key_pem: String,
    pub fingerprint: String,
}

pub fn default_alias() -> String {
    std::env::var("COMPUTERNAME").ok().filter(|name| !name.trim().is_empty())
        .unwrap_or_else(|| "AI Native Island".to_string())
}

pub fn load_settings(path: &Path, default_receive_dir: PathBuf) -> TransferSettings {
    let fallback = TransferSettings {
        alias: default_alias(),
        port: 53317,
        receive_dir: default_receive_dir.to_string_lossy().to_string(),
    };
    let Some(text) = fs::read_to_string(path).ok() else { return fallback };
    match serde_json::from_str::<TransferSettings>(&text) {
        Ok(mut settings) => {
            if settings.alias.trim().is_empty() { settings.alias = fallback.alias; }
            if settings.receive_dir.trim().is_empty() { settings.receive_dir = fallback.receive_dir; }
            settings
        }
        Err(_) => fallback,
    }
}

pub fn save_settings(path: &Path, settings: &TransferSettings) -> Result<(), String> {
    let text = serde_json::to_string_pretty(settings).map_err(|error| error.to_string())?;
    write_json(path, text.as_bytes()).map_err(|error| format!("无法保存文件传输设置：{error}"))
}

pub(super) fn write_json(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let directory = path.parent().ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "Missing data directory"))?;
    let mut file = tempfile::NamedTempFile::new_in(directory)?;
    file.write_all(bytes)?;
    file.as_file().sync_all()?;
    file.persist(path).map(|_| ()).map_err(|error| error.error)
}

pub fn load_or_generate(dir: &Path) -> Result<Identity, String> {
    fs::create_dir_all(dir).map_err(|error| format!("无法创建文件传输目录：{error}"))?;
    let path = dir.join("identity.json");
    match fs::read_to_string(&path) {
    Ok(text) => {
        if let Ok(saved) = serde_json::from_str::<IdentityFile>(&text) {
            if !saved.cert_pem.trim().is_empty() && !saved.key_pem.trim().is_empty() && !saved.fingerprint.trim().is_empty() {
                return Ok(Identity { cert_pem: saved.cert_pem, key_pem: saved.key_pem, fingerprint: saved.fingerprint });
            }
        }
    }
    Err(error) if error.kind() == io::ErrorKind::NotFound => {}
    Err(error) => return Err(format!("无法读取设备身份：{error}")),
    }
    let cert = localsend::crypto::cert::generate_self_signed()
        .map_err(|error| format!("无法生成设备证书：{error}"))?;
    let saved = IdentityFile {
        cert_pem: cert.certificate_pem.clone(),
        key_pem: cert.private_key_pem.clone(),
        fingerprint: cert.fingerprint.clone(),
    };
    let text = serde_json::to_string_pretty(&saved).map_err(|error| error.to_string())?;
    write_json(&path, text.as_bytes()).map_err(|error| format!("无法保存设备身份：{error}"))?;
    Ok(Identity { cert_pem: cert.certificate_pem, key_pem: cert.private_key_pem, fingerprint: cert.fingerprint })
}
