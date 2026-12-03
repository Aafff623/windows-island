mod providers;

use std::{
    collections::{HashMap, HashSet},
    future::Future,
    sync::{Mutex, OnceLock},
    time::Duration,
};

use keyring::{Entry, Error as KeyringError};
use serde::{Deserialize, Serialize};
use tokio_util::sync::CancellationToken;

use providers::{Provider, SearchResult};

const CREDENTIAL_SERVICE: &str = "com.ainativeisland.app.web-search";
const MAX_QUERY_CHARS: usize = 128;
const MAX_ACTIVE_SEARCHES: usize = 16;
const MAX_SOURCES: usize = 4;
const SOURCE_TIMEOUT: Duration = Duration::from_secs(8);

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SearchSource {
    provider: Provider,
    deepseek_provider_id: Option<String>,
    deepseek_base_url: Option<String>,
    #[serde(default)]
    deepseek_fallback: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SearchArgs {
    request_id: String,
    query: String,
    sources: Vec<SearchSource>,
}

#[derive(Serialize)]
pub(crate) struct SearchResponse {
    provider: Provider,
    results: Vec<SearchResult>,
}

fn credential(provider: Provider) -> Result<Entry, String> {
    Entry::new(CREDENTIAL_SERVICE, provider.key())
        .map_err(|_| "无法访问 Windows 中的网页搜索凭据。".to_string())
}

fn read_key(provider: Provider) -> Result<Option<String>, String> {
    match credential(provider)?.get_password() {
        Ok(secret) => Ok(Some(secret)),
        Err(KeyringError::NoEntry) => Ok(None),
        Err(_) => Err("无法读取 Windows 中的网页搜索凭据。".to_string()),
    }
}

#[tauri::command]
pub(crate) fn has_web_search_key(provider: Provider) -> Result<bool, String> {
    Ok(read_key(provider)?.is_some())
}

#[tauri::command]
pub(crate) fn save_web_search_key(provider: Provider, secret: String) -> Result<(), String> {
    let secret = secret.trim();
    if secret.is_empty()
        || secret.len() > 2_000
        || !secret.bytes().all(|byte| byte.is_ascii_graphic())
    {
        return Err("请输入有效的搜索 API Key。".to_string());
    }
    credential(provider)?
        .set_password(secret)
        .map_err(|_| "无法保存网页搜索凭据。".to_string())
}

#[tauri::command]
pub(crate) fn delete_web_search_key(provider: Provider) -> Result<(), String> {
    match credential(provider)?.delete_credential() {
        Ok(()) | Err(KeyringError::NoEntry) => Ok(()),
        Err(_) => Err("无法删除网页搜索凭据。".to_string()),
    }
}

fn source_key(source: &SearchSource) -> Result<String, String> {
    let key = if source.provider == Provider::Deepseek {
        match (&source.deepseek_provider_id, &source.deepseek_base_url) {
            (Some(id), Some(url)) if providers::is_official_deepseek(url) => {
                match crate::llm::read_secret(id)
                    .map_err(|_| "无法读取所选 DeepSeek 模型配置的凭据。".to_string())?
                {
                    None if source.deepseek_fallback => read_key(source.provider)?,
                    key => key,
                }
            }
            (None, None) => read_key(source.provider)?,
            _ => return Err("请选择使用 DeepSeek 官方接口地址的模型配置。".to_string()),
        }
    } else {
        read_key(source.provider)?
    };
    key.filter(|secret| !secret.trim().is_empty())
        .ok_or_else(|| "尚未配置 API Key。".to_string())
}

#[derive(Default)]
struct ActiveSearches(Mutex<HashMap<String, CancellationToken>>);

struct SearchRegistration<'a> {
    active: &'a ActiveSearches,
    id: &'a str,
    token: CancellationToken,
}

impl Drop for SearchRegistration<'_> {
    fn drop(&mut self) {
        self.active
            .0
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .remove(self.id);
    }
}

impl ActiveSearches {
    fn register<'a>(&'a self, id: &'a str) -> Result<SearchRegistration<'a>, String> {
        let mut active = self
            .0
            .lock()
            .map_err(|_| "网页搜索状态不可用。".to_string())?;
        if active.contains_key(id) {
            return Err("该网页搜索请求已在运行。".to_string());
        }
        if active.len() >= MAX_ACTIVE_SEARCHES {
            return Err("同时运行的网页搜索过多。".to_string());
        }
        let token = CancellationToken::new();
        active.insert(id.to_owned(), token.clone());
        Ok(SearchRegistration {
            active: self,
            id,
            token,
        })
    }

    fn cancel(&self, id: &str) -> Result<bool, String> {
        let active = self
            .0
            .lock()
            .map_err(|_| "网页搜索状态不可用。".to_string())?;
        let Some(token) = active.get(id) else {
            return Ok(false);
        };
        token.cancel();
        Ok(true)
    }
}

fn active_searches() -> &'static ActiveSearches {
    static ACTIVE_SEARCHES: OnceLock<ActiveSearches> = OnceLock::new();
    ACTIVE_SEARCHES.get_or_init(ActiveSearches::default)
}

#[tauri::command]
pub(crate) async fn run_web_search(args: SearchArgs) -> Result<SearchResponse, String> {
    let query = args.query.trim();
    if query.is_empty() || query.chars().count() > MAX_QUERY_CHARS {
        return Err("搜索词需为 1–128 个字符。".to_string());
    }
    if uuid::Uuid::parse_str(&args.request_id).is_err() {
        return Err("网页搜索请求 ID 无效。".to_string());
    }
    if args.sources.is_empty() || args.sources.len() > MAX_SOURCES {
        return Err("请选择 1–4 个网页搜索来源。".to_string());
    }
    let registration = active_searches().register(&args.request_id)?;
    tokio::select! {
        biased;
        _ = registration.token.cancelled() => Err("网页搜索已取消。".to_string()),
        outcome = search_sources(query, args.sources) => outcome,
    }
}

async fn search_sources(query: &str, sources: Vec<SearchSource>) -> Result<SearchResponse, String> {
    let client = providers::client(SOURCE_TIMEOUT)?;
    let client = &client;
    first_available(sources, |source| async move {
        let key = source_key(&source)?;
        providers::search(client, source.provider, query, &key).await
    })
    .await
}

async fn first_available<F>(
    sources: Vec<SearchSource>,
    mut search: impl FnMut(SearchSource) -> F,
) -> Result<SearchResponse, String>
where
    F: Future<Output = Result<Vec<SearchResult>, String>>,
{
    let mut attempted = HashSet::new();
    let mut errors = Vec::new();
    let mut empty = None;
    for source in sources {
        let provider = source.provider;
        if !attempted.insert(provider) {
            continue;
        }
        match search(source).await {
            Ok(results) if !results.is_empty() => return Ok(SearchResponse { provider, results }),
            Ok(results) => {
                empty.get_or_insert(SearchResponse { provider, results });
            }
            Err(error) => errors.push(format!("{}：{error}", provider.label())),
        }
    }
    empty.ok_or_else(|| errors.join("；"))
}

#[tauri::command]
pub(crate) fn cancel_web_search(request_id: String) -> Result<bool, String> {
    active_searches().cancel(&request_id)
}

macro_rules! tauri_commands {
    ($next:ident [$($done:tt)*] $($rest:tt)*) => {
        $next!([$($done)*
            crate::web_search::has_web_search_key,
            crate::web_search::save_web_search_key,
            crate::web_search::delete_web_search_key,
            crate::web_search::run_web_search,
            crate::web_search::cancel_web_search,
        ] $($rest)*)
    };
}
pub(crate) use tauri_commands;

#[cfg(test)]
mod tests {
    use super::*;
    use std::future::ready;

    fn source(provider: Provider) -> SearchSource {
        SearchSource {
            provider,
            deepseek_provider_id: None,
            deepseek_base_url: None,
            deepseek_fallback: false,
        }
    }

    #[test]
    fn cancellation_and_drop_leave_registration_reusable() {
        let active = ActiveSearches::default();
        let registration = active.register("search").unwrap();
        assert!(active.register("search").is_err());
        assert!(active.cancel("search").unwrap());
        assert!(registration.token.is_cancelled());
        drop(registration);
        assert!(!active.cancel("search").unwrap());
        assert!(active.register("search").is_ok());
    }

    #[tokio::test]
    async fn an_empty_response_tries_the_next_provider_and_preserves_the_first_empty_success() {
        let mut attempted = Vec::new();
        let sources = vec![
            source(Provider::Tavily),
            source(Provider::Tavily),
            source(Provider::Brave),
            source(Provider::Firecrawl),
        ];
        let result = first_available(sources, |source| {
            attempted.push(source.provider);
            ready(match source.provider {
                Provider::Brave => Err("timeout".to_string()),
                _ => Ok(Vec::new()),
            })
        })
        .await
        .unwrap();
        assert_eq!(
            attempted,
            [Provider::Tavily, Provider::Brave, Provider::Firecrawl]
        );
        assert_eq!(result.provider, Provider::Tavily);
        assert!(result.results.is_empty());
    }

    #[test]
    fn rejects_nonofficial_reuse_before_accessing_credentials() {
        let mut selected = source(Provider::Deepseek);
        selected.deepseek_provider_id = Some("relay".to_string());
        selected.deepseek_base_url = Some("https://relay.example.com/v1".to_string());
        selected.deepseek_fallback = true;
        assert_eq!(
            source_key(&selected),
            Err("请选择使用 DeepSeek 官方接口地址的模型配置。".to_string())
        );
    }
}
