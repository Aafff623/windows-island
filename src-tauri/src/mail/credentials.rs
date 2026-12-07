//! Authorization code storage in the Windows Credential Manager, and address validation.

use keyring::{Entry, Error as KeyringError};

use crate::legacy_migration;

const CREDENTIAL_SERVICE: &str = "com.ainativeisland.app.qq-mail";

pub(super) fn credential(email: &str) -> Result<Entry, String> {
    Entry::new(CREDENTIAL_SERVICE, email).map_err(|_| "无法访问 Windows 邮箱凭据。".into())
}

pub(super) fn read_secret(email: &str) -> Result<Option<String>, String> {
    match legacy_migration::read_credential_with_fallback(CREDENTIAL_SERVICE, email) {
        Ok(secret) => Ok(secret),
        Err(_) => Err("无法读取 Windows 邮箱凭据。".into()),
    }
}

pub(super) fn delete_secret(email: &str) -> Result<(), String> {
    match legacy_migration::delete_credential_with_fallback(CREDENTIAL_SERVICE, email) {
        Ok(()) | Err(KeyringError::NoEntry) => Ok(()),
        Err(_) => Err("无法删除 Windows 邮箱凭据。".into()),
    }
}

fn is_domain(value: &str) -> bool {
    value.len() <= 253
        && value.contains('.')
        && value.split('.').all(|label| {
            !label.is_empty()
                && label.len() <= 63
                && !label.starts_with('-')
                && !label.ends_with('-')
                && label
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
        })
}

// The address is also the IMAP login and the credential key, so only plain ASCII is accepted.
pub(super) fn normalize_email(email: &str) -> Result<String, String> {
    let email = email.trim().to_ascii_lowercase();
    let valid = email.split_once('@').is_some_and(|(local, domain)| {
        !local.is_empty()
            && local.len() <= 64
            && local
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || b"._+-".contains(&byte))
            && is_domain(domain)
    });
    if !valid {
        return Err("请输入有效的邮箱地址。".into());
    }
    Ok(email)
}

/// `imap.<domain>` serves QQ, 163, 126 and most school and company mail.
pub(super) fn imap_host(email: &str) -> String {
    let domain = email.split_once('@').map_or(email, |(_, domain)| domain);
    if matches!(domain, "gmail.com" | "googlemail.com") {
        return "imap.gmail.com".to_string();
    }
    format!("imap.{domain}")
}

/// The IMAPS port used when the server is given without one.
pub(super) const DEFAULT_IMAP_PORT: u16 = 993;

/// The IMAP server the user typed, or `imap.<domain>` when left empty: a domain,
/// optionally with `:port`; no path or scheme. The connection is always TLS, so a
/// port is for servers that offer IMAPS somewhere other than 993. `:993` is dropped.
pub(super) fn resolve_host(email: &str, host: Option<&str>) -> Result<String, String> {
    if is_gmail(email) {
        return Ok("imap.gmail.com".into());
    }
    let host = match host.map(str::trim).filter(|host| !host.is_empty()) {
        Some(host) => host.to_ascii_lowercase(),
        None => imap_host(email),
    };
    let invalid = || "IMAP 服务器地址无效：填写域名，需要时加端口，例如 imap.example.com 或 imap.example.com:9993。".to_string();
    let (name, port) = match host.split_once(':') {
        Some((name, port)) => {
            let port = port.parse::<u16>().ok().filter(|port| *port > 0).ok_or_else(invalid)?;
            (name, port)
        }
        None => (host.as_str(), DEFAULT_IMAP_PORT),
    };
    if !is_domain(name) {
        return Err(invalid());
    }
    Ok(if port == DEFAULT_IMAP_PORT { name.to_string() } else { format!("{name}:{port}") })
}

pub(super) fn is_gmail(email: &str) -> bool {
    email.rsplit_once('@').is_some_and(|(_, domain)| matches!(domain, "gmail.com" | "googlemail.com"))
}

pub(super) fn authorization_secret(email: &str, code: &str) -> Result<String, String> {
    if is_gmail(email) {
        let secret: String = code.chars().filter(|character| *character != ' ').collect();
        if secret.len() != 16 || !secret.bytes().all(|character| character.is_ascii_alphabetic()) {
            return Err("请输入 Google 生成的 16 位应用专用密码。部分组织账户或高级保护账户无法生成应用专用密码。".into());
        }
        return Ok(secret);
    }
    let secret = code.trim();
    if secret.is_empty() || secret.len() > 256 || secret.chars().any(char::is_control) {
        return Err("请输入有效的邮箱授权码。".into());
    }
    Ok(secret.into())
}

/// Splits a resolved server into its name and port.
pub(super) fn server_address(server: &str) -> (&str, u16) {
    match server.split_once(':') {
        Some((name, port)) => (name, port.parse().unwrap_or(DEFAULT_IMAP_PORT)),
        None => (server, DEFAULT_IMAP_PORT),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gmail_domains_use_the_official_imap_host() {
        assert_eq!(imap_host("first@gmail.com"), "imap.gmail.com");
        assert_eq!(imap_host("second@googlemail.com"), "imap.gmail.com");
        assert_eq!(imap_host("person@example.com"), "imap.example.com");
        assert_eq!(resolve_host("first@gmail.com", Some("imap.example.com")).expect("Gmail host"), "imap.gmail.com");
        assert_eq!(authorization_secret("first@gmail.com", "abcd efgh ijkl mnop").expect("app password"), "abcdefghijklmnop");
        assert!(authorization_secret("first@gmail.com", "wrong").is_err());
    }
}
