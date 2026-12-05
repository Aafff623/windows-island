use std::{
    env,
    path::{Path, PathBuf},
    process::Stdio,
    time::Duration,
};

use chrono::DateTime;
use serde::{Deserialize, Serialize};
use tokio::{io::AsyncReadExt, process::Command};
use tokio_util::sync::CancellationToken;

const LIMIT: u64 = 1024 * 1024;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Entry {
    id: String,
    name: String,
    issuer: String,
    account_name: String,
    #[serde(rename = "type")]
    kind: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct AuthEntry {
    pub id: String,
    pub name: String,
    pub account: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct View {
    id: String,
    otp: String,
    valid_until: String,
    #[serde(rename = "type")]
    kind: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthCode {
    pub code: String,
    pub valid_until: i64,
}

pub(super) fn valid_id(id: &str) -> bool {
    uuid::Uuid::parse_str(id).is_ok()
}

pub(super) fn find() -> Result<PathBuf, &'static str> {
    let standard =
        env::var_os("LOCALAPPDATA").map(|dir| PathBuf::from(dir).join("Programs/EnteCLI/ente.exe"));
    let paths = env::var_os("PATH").unwrap_or_default();
    standard
        .into_iter()
        .chain(
            env::split_paths(&paths)
                .filter(|dir| dir.is_absolute())
                .map(|dir| dir.join("ente.exe")),
        )
        .filter(|path| path.is_absolute() && path.is_file())
        .find_map(|path| path.canonicalize().ok())
        .ok_or("missingCli")
}

pub(super) async fn run(
    path: &Path,
    args: &[&str],
    token: &CancellationToken,
) -> Result<Vec<u8>, &'static str> {
    let mut command = Command::new(path);
    const CLI_ENV: &[&str] = &[
        "SystemRoot",
        "USERPROFILE",
        "LOCALAPPDATA",
        "APPDATA",
        "TEMP",
        "TMP",
        "ENTE_CLI_HOME",
        "HTTP_PROXY",
        "HTTPS_PROXY",
        "NO_PROXY",
        "ALL_PROXY",
    ];
    command
        .args(args)
        .kill_on_drop(true)
        .env_clear()
        .envs(
            CLI_ENV
                .iter()
                .filter_map(|name| env::var_os(name).map(|value| (*name, value))),
        )
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .creation_flags(crate::system::CREATE_NO_WINDOW);
    let mut child = command.spawn().map_err(|_| "startFailed")?;
    let stdout = child.stdout.take().ok_or("requestFailed")?;
    let stderr = child.stderr.take().ok_or("requestFailed")?;
    let collect = async {
        tokio::try_join!(read_pipe(stdout), read_pipe(stderr), async {
            child.wait().await.map_err(|_| "requestFailed")
        })
    };
    let (output, errors, status) = tokio::select! {
        _ = token.cancelled() => return Err("closed"),
        result = tokio::time::timeout(Duration::from_secs(20), collect) => {
            result.map_err(|_| "timeout")??
        }
    };
    if !status.success() {
        return Err(map_error(status.code(), &errors));
    }
    Ok(output)
}

async fn read_pipe(pipe: impl tokio::io::AsyncRead + Unpin) -> Result<Vec<u8>, &'static str> {
    let mut output = Vec::new();
    if pipe
        .take(LIMIT + 1)
        .read_to_end(&mut output)
        .await
        .map_err(|_| "requestFailed")? as u64
        > LIMIT
    {
        return Err("invalidResponse");
    }
    Ok(output)
}

fn map_error(status: Option<i32>, errors: &[u8]) -> &'static str {
    let text = String::from_utf8_lossy(errors).to_ascii_lowercase();
    if status == Some(2) {
        "incompatibleCli"
    } else if text.contains("vault") || text.contains("keyring") {
        "vaultLocked"
    } else if text.contains("login")
        || text.contains("no account")
        || text.contains("account not found")
        || text.contains("not logged")
        || text.contains("unauthorized")
    {
        "needsLogin"
    } else if text.contains("offline") || text.contains("cache") || text.contains("no local data") {
        "needsSync"
    } else {
        "requestFailed"
    }
}

pub(super) fn version(bytes: &[u8]) -> Result<String, &'static str> {
    let text = std::str::from_utf8(bytes).map_err(|_| "incompatibleCli")?;
    let version = text
        .split_whitespace()
        .last()
        .and_then(|part| semver::Version::parse(part).ok());
    version
        .filter(|value| {
            value.major > 0 || value.minor > 4 || (value.minor == 4 && value.patch >= 7)
        })
        .map(|parsed| parsed.to_string())
        .ok_or("incompatibleCli")
}

pub(super) fn entries(bytes: &[u8]) -> Result<Vec<AuthEntry>, &'static str> {
    let entries = serde_json::from_slice::<Vec<Entry>>(bytes).map_err(|_| "invalidResponse")?;
    let mut ids = std::collections::HashSet::new();
    Ok(entries
        .into_iter()
        .filter(|entry| entry.kind == "totp" && valid_id(&entry.id) && ids.insert(entry.id.clone()))
        .map(|entry| {
            let name = if entry.issuer.trim().is_empty() {
                entry.name
            } else {
                entry.issuer
            };
            AuthEntry {
                id: entry.id,
                name: name
                    .chars()
                    .filter(|ch| !ch.is_control())
                    .take(120)
                    .collect(),
                account: entry
                    .account_name
                    .chars()
                    .filter(|ch| !ch.is_control())
                    .take(120)
                    .collect(),
            }
        })
        .collect())
}

pub(super) fn code(bytes: &[u8], id: &str, now: i64) -> Result<AuthCode, &'static str> {
    let view = serde_json::from_slice::<View>(bytes).map_err(|_| "invalidResponse")?;
    if view.id != id
        || view.kind != "totp"
        || !(4..=10).contains(&view.otp.len())
        || !view.otp.bytes().all(|byte| byte.is_ascii_digit())
    {
        return Err("invalidResponse");
    }
    let valid_until = DateTime::parse_from_rfc3339(&view.valid_until)
        .map_err(|_| "invalidResponse")?
        .timestamp_millis();
    if valid_until <= now {
        return Err("expired");
    }
    Ok(AuthCode {
        code: view.otp,
        valid_until,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cli_version_and_errors_are_sanitized() {
        assert_eq!(version(b"ente 0.4.7\n").as_deref(), Ok("0.4.7"));
        assert_eq!(version(b"ente 0.3.0"), Err("incompatibleCli"));
        assert_eq!(map_error(Some(1), b"no account, run login"), "needsLogin");
        assert_eq!(map_error(Some(1), b"my private response"), "requestFailed");
    }

    #[test]
    fn list_preserves_distinct_ids_and_whitelists_totp() {
        let data = br#"[
            {"id":"00000000-0000-0000-0000-000000000001","name":"Same","issuer":"Demo","accountName":"a","type":"totp"},
            {"id":"00000000-0000-0000-0000-000000000002","name":"Same","issuer":"Demo","accountName":"b","type":"totp"},
            {"id":"--offline","name":"Same","issuer":"Demo","accountName":"b","type":"totp"},
            {"id":"00000000-0000-0000-0000-000000000003","name":"Same","issuer":"Demo","accountName":"b","type":"steam"}
        ]"#;
        let parsed = entries(data).unwrap();
        assert_eq!(parsed.len(), 2);
        assert_ne!(parsed[0].id, parsed[1].id);
    }

    #[test]
    fn code_checks_identity_expiry_and_leading_zero() {
        let data =
            br#"{"id":"first","type":"totp","otp":"012345","validUntil":"2026-12-05T02:00:30Z"}"#;
        let parsed = code(data, "first", 0).unwrap();
        assert_eq!(parsed.code, "012345");
        assert_eq!(
            code(data, "first", parsed.valid_until).err(),
            Some("expired")
        );
        assert_eq!(code(data, "other", 0).err(), Some("invalidResponse"));
    }
}
