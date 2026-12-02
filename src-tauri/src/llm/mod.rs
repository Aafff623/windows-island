//! Shared LLM provider credentials and OpenAI-compatible streaming.
//!
//! Provider metadata (name, base URL, model) lives in the frontend settings; only keys are
//! stored here, one Windows credential per provider id, so they never enter localStorage.

mod client;
mod stream;

use keyring::{Entry, Error as KeyringError};
use serde::Deserialize;
use tauri::WebviewWindow;

use crate::legacy_migration;

/// New credential namespace. Reads fall back to the old translation entries so an existing
/// DeepSeek/OpenAI key keeps working after the upgrade.
const CREDENTIAL_SERVICE: &str = "com.ainativeisland.app.llm";
const LEGACY_CREDENTIAL_SERVICE: &str = "com.ainativeisland.app.translation";

fn valid_provider_id(id: &str) -> Result<(), String> {
    if id.is_empty() || id.len() > 64 || !id.chars().all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '-' | '_' | '.')) {
        return Err("供应商 ID 无效。".to_string());
    }
    Ok(())
}

fn read_secret(provider_id: &str) -> Result<Option<String>, String> {
    valid_provider_id(provider_id)?;
    let current = legacy_migration::read_credential_with_fallback(CREDENTIAL_SERVICE, provider_id)
        .map_err(|error| format!("无法读取 Windows 凭据：{error}"))?;
    if current.is_some() {
        return Ok(current);
    }
    legacy_migration::read_credential_with_fallback(LEGACY_CREDENTIAL_SERVICE, provider_id)
        .map_err(|error| format!("无法读取 Windows 凭据：{error}"))
}

#[tauri::command]
pub fn has_llm_secret(provider_id: String) -> Result<bool, String> {
    Ok(read_secret(&provider_id)?.is_some())
}

#[tauri::command]
pub fn save_llm_secret(provider_id: String, secret: String) -> Result<(), String> {
    valid_provider_id(&provider_id)?;
    let secret = secret.trim();
    if secret.is_empty() || secret.len() > 2_000 {
        return Err("请输入有效的 API 密钥。".to_string());
    }
    Entry::new(CREDENTIAL_SERVICE, &provider_id)
        .map_err(|error| error.to_string())?
        .set_password(secret)
        .map_err(|error| format!("无法保存到 Windows 凭据：{error}"))
}

#[tauri::command]
pub fn delete_llm_secret(provider_id: String) -> Result<(), String> {
    valid_provider_id(&provider_id)?;
    let entry = Entry::new(CREDENTIAL_SERVICE, &provider_id).map_err(|error| error.to_string())?;
    match entry.delete_credential() {
        Ok(()) | Err(KeyringError::NoEntry) => Ok(()),
        Err(error) => Err(format!("无法删除 Windows 凭据：{error}")),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TestProviderArgs {
    pub provider_id: String,
    pub base_url: String,
    pub model: String,
    /// A draft key from the form; never stored by the test.
    pub api_key: Option<String>,
}

#[tauri::command]
pub async fn test_llm_provider(args: TestProviderArgs) -> Result<String, String> {
    valid_provider_id(&args.provider_id)?;
    let url = client::completions_url(&args.base_url)?;
    let model = client::validate_model(&args.model)?;
    let secret = match args.api_key.map(|key| key.trim().to_string()).filter(|key| !key.is_empty()) {
        Some(key) => key,
        None => read_secret(&args.provider_id)?.ok_or_else(|| "请先填写 API 密钥。".to_string())?,
    };
    let body = serde_json::json!({
        "model": model,
        "messages": [{ "role": "user", "content": "ping" }],
        "max_tokens": 1,
        "stream": false
    });
    let http = client::client(std::time::Duration::from_secs(20))?;
    let response = http.post(url).bearer_auth(&secret).json(&body).send().await
        .map_err(|error| format!("无法连接模型服务：{error}"))?;
    let status = response.status();
    if !status.is_success() {
        let text = response.text().await.unwrap_or_default();
        return Err(client::safe_error(status.as_u16(), &text, &secret));
    }
    let value: serde_json::Value = response.json().await.map_err(|error| format!("模型返回了无法解析的内容：{error}"))?;
    let reply = value.get("choices").and_then(|choices| choices.get(0))
        .and_then(|choice| choice.get("message")).and_then(|message| message.get("content"))
        .and_then(|content| content.as_str()).unwrap_or("连接成功");
    Ok(reply.chars().take(80).collect())
}

#[tauri::command]
pub async fn start_ai_stream(
    window: WebviewWindow,
    request_id: String,
    provider_id: String,
    base_url: String,
    model: String,
    messages: Vec<serde_json::Value>,
    options: Option<serde_json::Value>,
) -> Result<(), String> {
    if request_id.trim().is_empty() {
        return Err("请求 ID 无效。".to_string());
    }
    if messages.is_empty() {
        return Err("消息为空。".to_string());
    }
    let url = client::completions_url(&base_url)?;
    let model = client::validate_model(&model)?;
    let secret = read_secret(&provider_id)?.ok_or_else(|| "请先在设置中填写该供应商的 API 密钥。".to_string())?;
    let body = client::request_body(&model, &messages, options.as_ref());
    tauri::async_runtime::spawn(async move {
        stream::run(window, request_id, url, secret, body).await;
    });
    Ok(())
}

#[tauri::command]
pub fn cancel_ai_stream(request_id: String) -> Result<bool, String> {
    Ok(stream::cancel(&request_id))
}

macro_rules! tauri_commands {
    ($next:ident [$($done:tt)*] $($rest:tt)*) => {
        $next!([$($done)*
            crate::llm::has_llm_secret,
            crate::llm::save_llm_secret,
            crate::llm::delete_llm_secret,
            crate::llm::test_llm_provider,
            crate::llm::start_ai_stream,
            crate::llm::cancel_ai_stream,
        ] $($rest)*)
    };
}
pub(crate) use tauri_commands;
