//! SSE chat-completions streaming and cancellation.

use std::{
    collections::{BTreeMap, HashMap},
    sync::{Mutex, OnceLock},
};

use serde::Serialize;
use serde_json::Value;
use tauri::{Emitter, WebviewWindow};
use tokio_util::sync::CancellationToken;

use super::client;

pub const AI_STREAM_EVENT: &str = "ai-stream";
const MAX_STREAM_EVENT_BYTES: usize = 1_048_576;
const MAX_REASONING_BYTES: usize = 2 * MAX_STREAM_EVENT_BYTES;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolCall {
    pub id: String,
    pub name: String,
    pub arguments: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum StreamEvent {
    #[serde(rename_all = "camelCase")]
    Delta { request_id: String, seq: u64, channel: &'static str, text: String },
    #[serde(rename_all = "camelCase")]
    Done {
        request_id: String,
        finish_reason: Option<String>,
        tool_calls: Vec<ToolCall>,
        #[serde(skip_serializing_if = "Option::is_none")]
        reasoning_content: Option<String>,
        usage: Option<Value>,
    },
    #[serde(rename_all = "camelCase")]
    Error { request_id: String, message: String },
    #[serde(rename_all = "camelCase")]
    Cancelled { request_id: String },
}

static ACTIVE: OnceLock<Mutex<HashMap<String, CancellationToken>>> = OnceLock::new();

fn registry() -> &'static Mutex<HashMap<String, CancellationToken>> {
    ACTIVE.get_or_init(|| Mutex::new(HashMap::new()))
}

pub(super) fn register(request_id: &str) -> Result<CancellationToken, String> {
    let mut map = registry().lock().map_err(|_| "模型请求状态不可用。".to_string())?;
    if map.contains_key(request_id) { return Err("请求已在运行。".to_string()); }
    let token = CancellationToken::new();
    map.insert(request_id.to_owned(), token.clone());
    Ok(token)
}

pub fn cancel(request_id: &str) -> bool {
    let Some(active) = registry().lock().ok().and_then(|map| map.get(request_id).cloned()) else {
        return false;
    };
    active.cancel();
    true
}

fn unregister(request_id: &str) {
    if let Ok(mut map) = registry().lock() {
        map.remove(request_id);
    }
}

fn emit(window: &WebviewWindow, event: &StreamEvent) {
    if let Err(error) = window.emit(AI_STREAM_EVENT, event) {
        eprintln!("failed to emit AI stream event: {error}");
    }
}

pub async fn run(window: WebviewWindow, request_id: String, url: reqwest::Url, secret: Option<String>, body: serde_json::Value, token: CancellationToken) {
    let result = tokio::select! {
        biased;
        _ = token.cancelled() => Ok(StreamEnd::Cancelled),
        result = run_inner(&window, &request_id, url, secret.as_deref(), &body) => result,
    };
    unregister(&request_id);
    match result {
        Ok(StreamEnd::Cancelled) => emit(&window, &StreamEvent::Cancelled { request_id: request_id.clone() }),
        Ok(StreamEnd::Done(completion)) => emit(&window, &completion.into_event(request_id)),
        Err(message) => emit(&window, &StreamEvent::Error { request_id: request_id.clone(), message }),
    }
}

enum StreamEnd {
    Cancelled,
    Done(Completion),
}

#[derive(Default)]
struct Completion {
    finish_reason: Option<String>,
    calls: BTreeMap<usize, ToolBuilder>,
    reasoning_content: Option<String>,
    usage: Option<Value>,
}

impl Completion {
    fn append_reasoning(&mut self, text: &str) -> Result<(), String> {
        let reasoning = self.reasoning_content.get_or_insert_with(String::new);
        if text.len() > MAX_REASONING_BYTES.saturating_sub(reasoning.len()) {
            return Err("模型返回了过长的思考内容，无法完整续接工具调用。".to_string());
        }
        reasoning.push_str(text);
        Ok(())
    }

    fn into_event(self, request_id: String) -> StreamEvent {
        StreamEvent::Done {
            request_id,
            finish_reason: self.finish_reason,
            tool_calls: finish_calls(self.calls),
            reasoning_content: self.reasoning_content,
            usage: self.usage,
        }
    }
}

struct ToolBuilder {
    id: String,
    name: String,
    arguments: String,
}

async fn run_inner(
    window: &WebviewWindow,
    request_id: &str,
    url: reqwest::Url,
    secret: Option<&str>,
    body: &Value,
) -> Result<StreamEnd, String> {
    let http = client::client(std::time::Duration::from_secs(300))?;
    let request = http.post(url).json(body);
    let request = if let Some(secret) = secret { request.bearer_auth(secret) } else { request };
    let response = request.send()
        .await
        .map_err(|error| format!("无法连接模型服务：{error}"))?;
    let status = response.status();
    if !status.is_success() {
        let text = response.text().await.unwrap_or_default();
        return Err(client::safe_error(status.as_u16(), &text, secret));
    }

    let mut response = response;
    let mut buffer: Vec<u8> = Vec::new();
    let mut seq = 0_u64;
    let mut completion = Completion::default();

    loop {
                match response.chunk().await {
                    Ok(Some(bytes)) => {
                        buffer.extend_from_slice(&bytes);
                        while let Some(event) = next_event(&mut buffer) {
                            let Some(data) = event_data(&event) else { continue };
                            if data.trim() == "[DONE]" {
                                return Ok(StreamEnd::Done(completion));
                            }
                            let Ok(value) = serde_json::from_str::<Value>(&data) else { continue };
                            if let Some(error) = value.get("error") {
                                return Err(format!("模型返回错误：{}", client::redact(&error.to_string(), secret, 500)));
                            }
                            if let Some(choice) = value.get("choices").and_then(|choices| choices.get(0)) {
                                if let Some(delta) = choice.get("delta") {
                                    if let Some(text) = delta.get("content").and_then(|value| value.as_str()).filter(|text| !text.is_empty()) {
                                        seq += 1;
                                        emit(window, &StreamEvent::Delta { request_id: request_id.to_string(), seq, channel: "content", text: text.to_string() });
                                    }
                                    if let Some(text) = delta.get("reasoning_content").and_then(Value::as_str) {
                                        completion.append_reasoning(text)?;
                                        if !text.is_empty() {
                                            seq += 1;
                                            emit(window, &StreamEvent::Delta { request_id: request_id.to_string(), seq, channel: "reasoning", text: text.to_string() });
                                        }
                                    }
                                    if let Some(tool_calls) = delta.get("tool_calls").and_then(|value| value.as_array()) {
                                        for (fallback, call) in tool_calls.iter().enumerate() {
                                            let index = call.get("index").and_then(|value| value.as_u64()).map_or(fallback, |value| value as usize);
                                            let entry = completion.calls.entry(index).or_insert_with(|| ToolBuilder { id: String::new(), name: String::new(), arguments: String::new() });
                                            if let Some(id) = call.get("id").and_then(|value| value.as_str()) { entry.id.push_str(id); }
                                            if let Some(name) = call.get("function").and_then(|f| f.get("name")).and_then(|value| value.as_str()) { entry.name.push_str(name); }
                                            if let Some(arguments) = call.get("function").and_then(|f| f.get("arguments")).and_then(|value| value.as_str()) { entry.arguments.push_str(arguments); }
                                        }
                                    }
                                }
                                if let Some(reason) = choice.get("finish_reason").and_then(|value| value.as_str()) {
                                    completion.finish_reason = Some(reason.to_string());
                                }
                            }
                            if let Some(next_usage) = value.get("usage") {
                                completion.usage = Some(next_usage.clone());
                            }
                        }
                        if buffer.len() > MAX_STREAM_EVENT_BYTES {
                            return Err("模型返回了过长的流式事件。".to_string());
                        }
                        tokio::task::yield_now().await;
                    }
                    Ok(None) if completion.finish_reason.is_some() => return Ok(StreamEnd::Done(completion)),
                    Ok(None) => return Err("模型连接在回复完成前关闭。".to_string()),
                    Err(error) => return Err(format!("模型连接中断：{error}")),
                }
    }
}

fn finish_calls(calls: BTreeMap<usize, ToolBuilder>) -> Vec<ToolCall> {
    calls.into_values().filter(|call| !call.name.is_empty()).map(|call| ToolCall { id: call.id, name: call.name, arguments: call.arguments }).collect()
}

/// Takes one SSE event (bytes through the blank line) from the front of the buffer.
fn next_event(buffer: &mut Vec<u8>) -> Option<String> {
    let mut start = 0;
    let mut boundary = None;
    for (index, byte) in buffer.iter().enumerate() {
        if *byte != b'\n' { continue; }
        if start == index || (start + 1 == index && buffer[start] == b'\r') {
            boundary = Some((start, index + 1));
            break;
        }
        start = index + 1;
    }
    let (position, end) = boundary?;
    let event = String::from_utf8_lossy(&buffer[..position]).trim_end_matches(['\r', '\n']).to_owned();
    buffer.drain(..end);
    Some(event)
}

fn event_data(event: &str) -> Option<String> {
    let data = event
        .lines()
        .filter_map(|line| line.trim_end().strip_prefix("data:"))
        .map(|line| line.trim_start())
        .collect::<Vec<_>>()
        .join("\n");
    (!data.is_empty()).then_some(data)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn events_split_on_both_line_endings() {
        let mut buffer = b"data: one\r\n\r\ndata: two\n\n".to_vec();
        assert_eq!(next_event(&mut buffer).as_deref(), Some("data: one"));
        assert_eq!(next_event(&mut buffer).as_deref(), Some("data: two"));
        assert_eq!(next_event(&mut buffer), None);
    }

    #[test]
    fn data_lines_join_and_comments_are_ignored() {
        assert_eq!(event_data("event: x\ndata: {\"a\":1}"), Some("{\"a\":1}".to_string()));
        assert_eq!(event_data(": ping"), None);
    }

    #[test]
    fn mixed_events_and_split_utf8_stay_in_order() {
        let mut buffer = b"data: one\n\ndata: two\r\n\r\ndata: ".to_vec();
        buffer.extend_from_slice(&"中".as_bytes()[..1]);
        assert_eq!(event_data(&next_event(&mut buffer).expect("first")).as_deref(), Some("one"));
        assert_eq!(event_data(&next_event(&mut buffer).expect("second")).as_deref(), Some("two"));
        assert_eq!(next_event(&mut buffer), None);
        buffer.extend_from_slice(&"中".as_bytes()[1..]);
        buffer.extend_from_slice(b"\r\n\n");
        assert_eq!(event_data(&next_event(&mut buffer).expect("third")).as_deref(), Some("中"));
    }

    #[test]
    fn completion_preserves_reasoning_separately_and_only_when_provided() {
        let no_reasoning = serde_json::to_value(Completion::default().into_event("one".into()))
            .expect("ordinary completion");
        assert!(no_reasoning.get("reasoningContent").is_none());

        let mut thinking = Completion::default();
        thinking.append_reasoning("先查网页").expect("first fragment");
        thinking.append_reasoning("，再回答").expect("second fragment");
        assert!(thinking.append_reasoning(&"x".repeat(MAX_REASONING_BYTES)).is_err());
        let event = serde_json::to_value(thinking.into_event("two".into())).expect("thinking completion");
        assert_eq!(event["reasoningContent"], "先查网页，再回答");
        assert!(event.get("text").is_none());

        let mut empty_reasoning = Completion::default();
        empty_reasoning.append_reasoning("").expect("explicit empty fragment");
        let event = serde_json::to_value(empty_reasoning.into_event("three".into()))
            .expect("explicit empty reasoning");
        assert_eq!(event["reasoningContent"], "");
    }
}
