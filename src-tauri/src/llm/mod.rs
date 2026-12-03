//! Shared LLM provider credentials and OpenAI-compatible streaming.
//!
//! Provider metadata (name, base URL, model) lives in the frontend settings; only keys are
//! stored here, one Windows credential per provider id, so they never enter localStorage.

mod client;
mod stream;

use keyring::Entry;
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
    legacy_migration::delete_credential_with_fallback(LEGACY_CREDENTIAL_SERVICE, &provider_id)
        .and_then(|()| legacy_migration::delete_credential_with_fallback(CREDENTIAL_SERVICE, &provider_id))
        .map_err(|error| format!("无法删除 Windows 凭据：{error}"))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TestProviderArgs {
    pub provider_id: String,
    pub base_url: String,
    pub model: String,
    /// A draft key from the form; never stored by the test.
    pub api_key: Option<String>,
    pub requires_key: Option<bool>,
}

fn provider_secret(id: &str, draft: Option<String>, requires_key: Option<bool>) -> Result<Option<String>, String> {
    if let Some(draft) = draft.map(|key| key.trim().to_owned()).filter(|key| !key.is_empty()) {
        return Ok(Some(draft));
    }
    if requires_key == Some(false) { return Ok(None); }
    read_secret(id)?.map(Some).ok_or_else(|| "请先在设置中填写该供应商的 API 密钥。".to_string())
}

#[tauri::command]
pub async fn test_llm_provider(args: TestProviderArgs) -> Result<String, String> {
    valid_provider_id(&args.provider_id)?;
    let url = client::completions_url(&args.base_url)?;
    let model = client::validate_model(&args.model)?;
    let secret = provider_secret(&args.provider_id, args.api_key, args.requires_key)?;
    let body = serde_json::json!({
        "model": model,
        "messages": [{ "role": "user", "content": "ping" }],
        "max_tokens": 1,
        "stream": false
    });
    let http = client::client(std::time::Duration::from_secs(20))?;
    let request = http.post(url).json(&body);
    let request = if let Some(key) = &secret { request.bearer_auth(key) } else { request };
    let response = request.send().await
        .map_err(|error| format!("无法连接模型服务：{error}"))?;
    let status = response.status();
    if !status.is_success() {
        let text = response.text().await.unwrap_or_default();
        return Err(client::safe_error(status.as_u16(), &text, secret.as_deref()));
    }
    let value: serde_json::Value = response.json().await.map_err(|error| format!("模型返回了无法解析的内容：{error}"))?;
    let reply = value.get("choices").and_then(|choices| choices.get(0))
        .and_then(|choice| choice.get("message")).and_then(|message| message.get("content"))
        .and_then(|content| content.as_str()).unwrap_or("连接成功");
    Ok(client::redact(reply, secret.as_deref(), 80))
}

#[tauri::command]
#[expect(clippy::too_many_arguments, reason = "Flat parameters are the existing Tauri command contract")]
pub async fn start_ai_stream(
    window: WebviewWindow,
    request_id: String,
    provider_id: String,
    base_url: String,
    model: String,
    messages: Vec<serde_json::Value>,
    options: Option<serde_json::Value>,
    requires_key: Option<bool>,
) -> Result<(), String> {
    if request_id.trim().is_empty() {
        return Err("请求 ID 无效。".to_string());
    }
    if messages.is_empty() {
        return Err("消息为空。".to_string());
    }
    let url = client::completions_url(&base_url)?;
    let model = client::validate_model(&model)?;
    valid_provider_id(&provider_id)?;
    let secret = provider_secret(&provider_id, None, requires_key)?;
    let body = client::request_body(&model, &messages, options.as_ref());
    let token = stream::register(&request_id)?;
    tauri::async_runtime::spawn(async move {
        stream::run(window, request_id, url, secret, body, token).await;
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
