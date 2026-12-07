use std::{collections::HashSet, time::Duration};

use reqwest::{Client, RequestBuilder, StatusCode, Url};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

const RESULT_LIMIT: usize = 5;
const MAX_RESPONSE_BYTES: usize = 256 * 1024;
const DEEPSEEK_SEARCH_URL: &str = "https://api.deepseek.com/v1/tools/search";
const TAVILY_SEARCH_URL: &str = "https://api.tavily.com/search";
const BRAVE_SEARCH_URL: &str = "https://api.search.brave.com/res/v1/web/search";
const FIRECRAWL_SEARCH_URL: &str = "https://api.firecrawl.dev/v2/search";

#[derive(Clone, Copy, Debug, Deserialize, Eq, Hash, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Provider {
    Deepseek,
    Tavily,
    Brave,
    Firecrawl,
}

impl Provider {
    pub(super) fn key(self) -> &'static str {
        match self {
            Self::Deepseek => "deepseek",
            Self::Tavily => "tavily",
            Self::Brave => "brave",
            Self::Firecrawl => "firecrawl",
        }
    }

    pub(super) fn label(self) -> &'static str {
        match self {
            Self::Deepseek => "DeepSeek",
            Self::Tavily => "Tavily",
            Self::Brave => "Brave Search",
            Self::Firecrawl => "Firecrawl",
        }
    }
}

#[derive(Debug, Serialize)]
pub(super) struct SearchResult {
    title: String,
    url: String,
    snippet: String,
}

pub(super) fn is_official_deepseek(raw: &str) -> bool {
    Url::parse(raw.trim()).is_ok_and(|url| {
        url.scheme() == "https"
            && url.host_str() == Some("api.deepseek.com")
            && url.port().is_none()
            && url.username().is_empty()
            && url.password().is_none()
            && url.query().is_none()
            && url.fragment().is_none()
            && matches!(
                url.path().trim_end_matches('/'),
                "" | "/v1" | "/chat/completions" | "/v1/chat/completions"
            )
    })
}

pub(super) fn client(timeout: Duration) -> Result<Client, String> {
    crate::network::builder()?
        .timeout(timeout)
        .connect_timeout(Duration::from_secs(4))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| "无法初始化网页搜索连接。".to_string())
}

fn request(
    client: &Client,
    provider: Provider,
    query: &str,
    key: &str,
) -> Result<RequestBuilder, String> {
    let request = match provider {
        Provider::Deepseek => client
            .post(DEEPSEEK_SEARCH_URL)
            .bearer_auth(key)
            .json(&json!({
                "query": query,
                "count": RESULT_LIMIT,
                "need_content": false,
            })),
        Provider::Tavily => client
            .post(TAVILY_SEARCH_URL)
            .bearer_auth(key)
            .json(&json!({
                "query": query,
                "search_depth": "basic",
                "max_results": RESULT_LIMIT,
            })),
        Provider::Brave => {
            let mut url = Url::parse(BRAVE_SEARCH_URL)
                .map_err(|_| "Brave Search 接口地址无效。".to_string())?;
            url.query_pairs_mut()
                .append_pair("q", query)
                .append_pair("count", &RESULT_LIMIT.to_string())
                .append_pair("result_filter", "web")
                .append_pair("text_decorations", "false");
            let mut token = reqwest::header::HeaderValue::from_str(key)
                .map_err(|_| "Brave Search API Key 格式无效。".to_string())?;
            token.set_sensitive(true);
            client.get(url).header("X-Subscription-Token", token)
        }
        Provider::Firecrawl => client
            .post(FIRECRAWL_SEARCH_URL)
            .bearer_auth(key)
            .json(&json!({
                "query": query,
                "limit": RESULT_LIMIT,
                "sources": ["web"],
            })),
    };
    Ok(request.header(reqwest::header::ACCEPT, "application/json"))
}

fn status_error(status: StatusCode) -> String {
    let hint = match status.as_u16() {
        401 | 403 => "请检查 API Key 和搜索权限",
        402 => "请检查账户余额或使用额度",
        429 => "请求过于频繁或已达到使用限额",
        500..=599 => "搜索服务暂不可用",
        _ => "搜索请求失败",
    };
    format!("{hint}（HTTP {}）。", status.as_u16())
}

pub(super) async fn search(
    client: &Client,
    provider: Provider,
    query: &str,
    key: &str,
) -> Result<Vec<SearchResult>, String> {
    let mut response = request(client, provider, query, key)?
        .send()
        .await
        .map_err(|error| {
            if error.is_timeout() {
                "搜索服务响应超时。".to_string()
            } else {
                "无法连接搜索服务。".to_string()
            }
        })?;
    if !response.status().is_success() {
        return Err(status_error(response.status()));
    }
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|error| {
        if error.is_timeout() {
            "搜索服务响应超时。".to_string()
        } else {
            "无法读取搜索结果。".to_string()
        }
    })? {
        if body.len() + chunk.len() > MAX_RESPONSE_BYTES {
            return Err("搜索结果超过大小限制。".to_string());
        }
        body.extend_from_slice(&chunk);
    }
    let payload: Value =
        serde_json::from_slice(&body).map_err(|_| "搜索结果不是有效的 JSON。".to_string())?;
    normalize(provider, &payload, key)
}

fn safe_url(raw: &str, secret: &str) -> Option<Url> {
    if raw.len() > 2_048 || raw.contains(secret) {
        return None;
    }
    let url = Url::parse(raw.trim()).ok()?;
    (matches!(url.scheme(), "http" | "https")
        && url.host().is_some()
        && url.username().is_empty()
        && url.password().is_none()
        && !url.as_str().contains(secret))
    .then_some(url)
}

fn safe_text(value: &str, secret: &str, limit: usize) -> String {
    value
        .replace(secret, "[已隐藏]")
        .trim()
        .chars()
        .filter(|character| !character.is_control() || character.is_whitespace())
        .take(limit)
        .collect()
}

fn normalize(provider: Provider, payload: &Value, key: &str) -> Result<Vec<SearchResult>, String> {
    if provider == Provider::Firecrawl
        && payload.get("success").and_then(Value::as_bool) == Some(false)
    {
        return Err("搜索服务未能完成请求。".to_string());
    }
    let results = match provider {
        Provider::Deepseek | Provider::Tavily => payload.get("results"),
        Provider::Brave => payload.pointer("/web/results"),
        Provider::Firecrawl => payload.pointer("/data/web"),
    };
    // Brave can omit the entire web section if no web result matched the query.
    if results.is_none()
        && provider == Provider::Brave
        && payload.get("type").and_then(Value::as_str) == Some("search")
        && payload.get("web").is_none()
    {
        return Ok(Vec::new());
    }
    let results = results
        .and_then(Value::as_array)
        .ok_or_else(|| "搜索服务返回了无法识别的结果。".to_string())?;
    let mut seen = HashSet::new();
    let mut output = Vec::new();
    for entry in results {
        let Some(mut url) = entry
            .get("url")
            .and_then(Value::as_str)
            .and_then(|url| safe_url(url, key))
        else {
            continue;
        };
        url.set_fragment(None);
        let url: String = url.into();
        if !seen.insert(url.clone()) {
            continue;
        }
        let title = entry
            .get("title")
            .and_then(Value::as_str)
            .map(|value| safe_text(value, key, 180))
            .filter(|value| !value.is_empty())
            .unwrap_or_else(|| url.clone());
        let snippet_fields: &[&str] = match provider {
            Provider::Deepseek => &["summary", "snippet"],
            Provider::Tavily => &["content"],
            Provider::Brave | Provider::Firecrawl => &["description"],
        };
        let snippet = snippet_fields
            .iter()
            .filter_map(|field| entry.get(field).and_then(Value::as_str))
            .map(|value| safe_text(value, key, 800))
            .find(|value| !value.is_empty())
            .unwrap_or_default();
        output.push(SearchResult {
            title,
            url,
            snippet,
        });
        if output.len() == RESULT_LIMIT {
            break;
        }
    }
    Ok(output)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_official_deepseek_addresses_are_accepted_for_credential_reuse() {
        for url in [
            "https://api.deepseek.com/",
            "https://api.deepseek.com/v1",
            "https://api.deepseek.com/v1/chat/completions",
        ] {
            assert!(is_official_deepseek(url), "{url}");
        }
        for url in [
            "http://api.deepseek.com",
            "https://api.deepseek.com.example.org",
            "https://api.deepseek.com:8443",
            "https://name@api.deepseek.com",
            "https://api.deepseek.com/v1?x=1",
            "https://api.deepseek.com/other",
        ] {
            assert!(!is_official_deepseek(url), "{url}");
        }
    }

    #[test]
    fn each_provider_uses_its_base_url_and_required_auth() {
        let client = client(Duration::from_secs(1)).unwrap();
        let cases = [
            (
                Provider::Deepseek,
                DEEPSEEK_SEARCH_URL,
                reqwest::Method::POST,
                "authorization",
                "Bearer test-token",
            ),
            (
                Provider::Tavily,
                TAVILY_SEARCH_URL,
                reqwest::Method::POST,
                "authorization",
                "Bearer test-token",
            ),
            (
                Provider::Brave,
                BRAVE_SEARCH_URL,
                reqwest::Method::GET,
                "x-subscription-token",
                "test-token",
            ),
            (
                Provider::Firecrawl,
                FIRECRAWL_SEARCH_URL,
                reqwest::Method::POST,
                "authorization",
                "Bearer test-token",
            ),
        ];
        for (provider, endpoint, method, header, value) in cases {
            let request = request(&client, provider, "a & b", "test-token")
                .unwrap()
                .build()
                .unwrap();
            assert_eq!(request.method(), method);
            assert_eq!(request.headers()[header], value);
            assert!(request.headers()[header].is_sensitive());
            if provider == Provider::Brave {
                assert_eq!(
                    request
                        .url()
                        .query_pairs()
                        .find(|(name, _)| name == "q")
                        .unwrap()
                        .1,
                    "a & b"
                );
            }
            assert_eq!(request.url().as_str().split('?').next(), Some(endpoint));
        }
    }

    #[test]
    fn each_response_shape_returns_the_same_fields() {
        let row = json!({
            "title": "Result", "url": "https://example.org/landing#part",
            "summary": "Summary", "content": "Content", "description": "Description",
        });
        let cases = [
            (Provider::Deepseek, json!({"results": [row]}), "Summary"),
            (Provider::Tavily, json!({"results": [row]}), "Content"),
            (
                Provider::Brave,
                json!({"web": {"results": [row]}}),
                "Description",
            ),
            (
                Provider::Firecrawl,
                json!({"success": true, "data": {"web": [row]}}),
                "Description",
            ),
        ];
        for (provider, payload, snippet) in cases {
            let result = normalize(provider, &payload, "secret-key").unwrap();
            assert_eq!(result.len(), 1);
            assert_eq!(result[0].title, "Result");
            assert_eq!(result[0].url, "https://example.org/landing");
            assert_eq!(result[0].snippet, snippet);
        }
        assert!(
            normalize(Provider::Brave, &json!({"type": "search"}), "secret-key")
                .unwrap()
                .is_empty()
        );
        assert!(normalize(
            Provider::Firecrawl,
            &json!({"success": false}),
            "secret-key"
        )
        .is_err());
    }

    #[test]
    fn output_filters_unsafe_and_duplicate_urls_and_removes_echoed_key() {
        let payload = json!({"results": [
            {"url": "javascript:alert(1)", "title": "unsafe"},
            {"url": "https://user:pass@example.com", "title": "credentials"},
            {"url": "https://example.com/token/secret-key", "title": "echo"},
            {"url": "https://example.com/#part", "title": "hi secret-key", "snippet": "secret-key"},
            {"url": "https://example.com/#other", "title": "duplicate"},
        ]});
        let result = normalize(Provider::Deepseek, &payload, "secret-key").unwrap();
        assert_eq!(result.len(), 1);
        assert_eq!(result[0].title, "hi [已隐藏]");
        assert_eq!(result[0].snippet, "[已隐藏]");
    }
}
