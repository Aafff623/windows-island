//! Shared OpenAI-compatible endpoint handling for the AI window and the butler.

use std::time::Duration;

use reqwest::Url;

const MAX_BASE_URL_LENGTH: usize = 500;
const MAX_MODEL_LENGTH: usize = 200;

/// The chat completions URL, with the same transport rule as translation: keys only
/// travel over HTTPS, except to this machine for locally hosted models.
pub fn completions_url(raw: &str) -> Result<Url, String> {
    let raw = raw.trim();
    if raw.is_empty() {
        return Err("请填写 API Base URL。".to_string());
    }
    if raw.len() > MAX_BASE_URL_LENGTH {
        return Err("接口地址过长。".to_string());
    }
    let url = Url::parse(raw).map_err(|_| "接口地址无效，请填写完整的 https:// 地址。".to_string())?;
    if !url.username().is_empty() || url.password().is_some() {
        return Err("接口地址中不能包含用户名或密码，密钥请填在密钥栏。".to_string());
    }
    let is_local = matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
    match url.scheme() {
        "https" => {}
        "http" if is_local => {}
        _ => return Err("接口地址必须使用 https（本机地址可用 http）。".to_string()),
    }
    if url.query().is_some() || url.fragment().is_some() {
        return Err("接口地址不能带查询参数。".to_string());
    }
    let base = url.as_str().trim_end_matches('/');
    let endpoint = if base.ends_with("/chat/completions") { base.to_string() } else { format!("{base}/chat/completions") };
    Url::parse(&endpoint).map_err(|error| format!("接口地址无效：{error}"))
}

pub fn validate_model(model: &str) -> Result<String, String> {
    let model = model.trim();
    if model.is_empty() {
        return Err("请填写模型 ID。".to_string());
    }
    if model.chars().count() > MAX_MODEL_LENGTH {
        return Err("模型名称过长。".to_string());
    }
    Ok(model.to_string())
}

pub fn client(timeout: Duration) -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(10))
        .timeout(timeout)
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|error| format!("无法初始化网络客户端：{error}"))
}

/// Redacts the key and bounds the body before it reaches the UI or a log.
pub fn redact(body: &str, secret: Option<&str>, limit: usize) -> String {
    let mut text = secret.filter(|key| !key.is_empty()).map_or_else(|| body.to_owned(), |key| body.replace(key, "[已隐藏]"));
    if text.chars().count() > limit {
        text = text.chars().take(limit).collect::<String>() + "…";
    }
    text
}

pub fn safe_error(status: u16, body: &str, secret: Option<&str>) -> String {
    let text = redact(body, secret, 500);
    format!("请求失败（HTTP {status}）：{text}")
}

/// Builds the JSON body, merging mode options but never letting them replace `stream`.
pub fn request_body(model: &str, messages: &[serde_json::Value], options: Option<&serde_json::Value>) -> serde_json::Value {
    let mut body = serde_json::Map::new();
    body.insert("model".to_string(), serde_json::Value::String(model.to_string()));
    body.insert("messages".to_string(), serde_json::Value::Array(messages.to_vec()));
    body.insert("stream".to_string(), serde_json::Value::Bool(true));
    if let Some(serde_json::Value::Object(extra)) = options {
        for (key, value) in extra {
            if !matches!(key.as_str(), "stream" | "model" | "messages") {
                body.insert(key.clone(), value.clone());
            }
        }
    }
    serde_json::Value::Object(body)
}
