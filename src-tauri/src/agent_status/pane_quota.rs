//! Pane's local, read-only `openusage.limits.v2` contract. Pane owns all
//! provider authentication and quota collection; this module only reads its
//! loopback endpoint and persists the last validated response.

use chrono::DateTime;
use serde::{Deserialize, Serialize};
use std::{
    collections::HashSet,
    fs,
    io::Read,
    path::{Path, PathBuf},
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Manager};

const ENDPOINT: &str = "http://127.0.0.1:6736/v2/limits";
const SCHEMA: &str = "openusage.limits.v2";
pub(super) const MAX_BODY: usize = 4 * 1024 * 1024;
const TIMEOUT: Duration = Duration::from_secs(4);
const CACHE_FILE: &str = "pane-quota-v2.json";

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PaneQuota {
    schema: String,
    generated_at: String,
    #[serde(default)]
    providers: Vec<PaneProvider>,
    #[serde(default)]
    errors: Vec<serde_json::Value>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PaneProvider {
    provider_id: String,
    provider_family: String,
    account_key: String,
    account_label: String,
    product_name: String,
    plan: Option<String>,
    observed_at: Option<String>,
    cache_state: String,
    stale: bool,
    #[serde(default)]
    resources: Vec<PaneResource>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PaneResource {
    resource_id: String,
    label: String,
    kind: String,
    unit: String,
    used: Option<f64>,
    limit: Option<f64>,
    remaining: Option<f64>,
    utilization: Option<f64>,
    resets_at: Option<String>,
    window_seconds: Option<i64>,
    available: Option<bool>,
    unlimited: Option<bool>,
    estimated: bool,
    observed_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PaneQuotaState {
    source_status: &'static str,
    source_detail: Option<&'static str>,
    last_successful_sync: Option<i64>,
    snapshot: Option<PaneQuota>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Cached {
    synced_at: i64,
    snapshot: PaneQuota,
}

pub(super) fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |elapsed| {
            i64::try_from(elapsed.as_millis()).unwrap_or(i64::MAX)
        })
}

fn cache_path(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|dir| dir.join(CACHE_FILE))
        .map_err(|error| format!("resolve Pane quota cache: {error}"))
}

fn read_cache(path: &Path) -> Option<Cached> {
    let mut body = Vec::new();
    fs::File::open(path)
        .ok()?
        .take((MAX_BODY + 1024) as u64)
        .read_to_end(&mut body)
        .ok()?;
    if body.len() >= MAX_BODY + 1024 {
        return None;
    }
    let cached: Cached = serde_json::from_slice(&body).ok()?;
    (cached.synced_at > 0 && cached.synced_at <= 8_640_000_000_000_000 && valid(&cached.snapshot))
        .then_some(cached)
}

fn write_cache(path: &Path, cached: &Cached) -> Result<(), String> {
    let parent = path
        .parent()
        .ok_or_else(|| "Pane quota cache has no parent".to_string())?;
    fs::create_dir_all(parent).map_err(|error| format!("create Pane quota cache dir: {error}"))?;
    let body =
        serde_json::to_vec(cached).map_err(|error| format!("encode Pane quota cache: {error}"))?;
    let mut temporary = tempfile::NamedTempFile::new_in(parent)
        .map_err(|error| format!("stage Pane quota cache: {error}"))?;
    std::io::Write::write_all(&mut temporary, &body)
        .map_err(|error| format!("write Pane quota cache: {error}"))?;
    temporary
        .persist(path)
        .map(|_| ())
        .map_err(|error| format!("replace Pane quota cache: {}", error.error))
}

fn valid_id(value: &str, prefix: &str) -> bool {
    value.strip_prefix(prefix).is_some_and(|suffix| {
        suffix.len() == 16
            && suffix
                .bytes()
                .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
    })
}

fn valid_time(value: Option<&str>) -> bool {
    value.is_none_or(|value| DateTime::parse_from_rfc3339(value).is_ok())
}

pub(super) fn valid(payload: &PaneQuota) -> bool {
    let mut accounts = HashSet::new();
    let mut providers = HashSet::new();
    payload.schema == SCHEMA
        && valid_time(Some(&payload.generated_at))
        && payload.providers.len() <= 256
        && payload.errors.len() <= 256
        && payload.providers.iter().all(|provider| {
            let mut resources = HashSet::new();
            valid_id(&provider.provider_id, "provider_")
                && valid_id(&provider.account_key, "account_")
                && accounts.insert(&provider.account_key)
                && providers.insert(&provider.provider_id)
                && valid_time(provider.observed_at.as_deref())
                && matches!(provider.cache_state.as_str(), "live" | "stale" | "unknown")
                && provider.resources.len() <= 128
                && provider.resources.iter().all(|resource| {
                    valid_id(&resource.resource_id, "res_")
                        && resources.insert(&resource.resource_id)
                        && !resource.label.is_empty()
                        && matches!(resource.kind.as_str(), "consumption" | "balance")
                        && !resource.unit.is_empty()
                        && valid_time(resource.observed_at.as_deref())
                        && valid_time(resource.resets_at.as_deref())
                        && resource.window_seconds.is_none_or(|seconds| seconds >= 0)
                        && resource
                            .utilization
                            .is_none_or(|ratio| (0.0..=1.0).contains(&ratio))
                })
        })
}

pub(super) fn valid_shared(value: serde_json::Value) -> Option<PaneQuota> {
    fn keys(value: &serde_json::Value, fields: &[&str]) -> bool {
        value
            .as_object()
            .is_some_and(|object| object.keys().all(|key| fields.contains(&key.as_str())))
    }
    if !keys(&value, &["schema", "generatedAt", "providers", "errors"])
        || !value["errors"].as_array().is_some_and(Vec::is_empty)
    {
        return None;
    }
    let providers = value["providers"].as_array()?;
    let mut count = 0;
    for provider in providers {
        if !keys(
            provider,
            &[
                "providerId",
                "providerFamily",
                "accountKey",
                "accountLabel",
                "productName",
                "plan",
                "observedAt",
                "cacheState",
                "stale",
                "resources",
            ],
        ) {
            return None;
        }
        let resources = provider["resources"].as_array()?;
        count += resources.len();
        if resources.is_empty()
            || count > 32
            || !resources.iter().all(|resource| {
                keys(
                    resource,
                    &[
                        "resourceId",
                        "label",
                        "kind",
                        "unit",
                        "used",
                        "limit",
                        "remaining",
                        "utilization",
                        "resetsAt",
                        "windowSeconds",
                        "available",
                        "estimated",
                        "unlimited",
                        "observedAt",
                    ],
                )
            })
        {
            return None;
        }
    }
    let payload = serde_json::from_value(value).ok()?;
    valid(&payload).then_some(payload)
}

async fn fetch() -> Result<PaneQuota, &'static str> {
    let client = reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(TIMEOUT)
        .build()
        .map_err(|_| "unavailable")?;
    let response = client
        .get(ENDPOINT)
        .send()
        .await
        .map_err(|_| "unavailable")?;
    if response.status() == reqwest::StatusCode::NOT_FOUND || response.status().is_redirection() {
        return Err("incompatible");
    }
    if !response.status().is_success() {
        return Err("unavailable");
    }
    if response
        .content_length()
        .is_some_and(|length| length > MAX_BODY as u64)
    {
        return Err("incompatible");
    }
    let mut body = Vec::new();
    let mut stream = response;
    while let Some(chunk) = stream.chunk().await.map_err(|_| "unavailable")? {
        if body.len() + chunk.len() > MAX_BODY {
            return Err("incompatible");
        }
        body.extend_from_slice(&chunk);
    }
    let payload: PaneQuota = serde_json::from_slice(&body).map_err(|_| "incompatible")?;
    valid(&payload).then_some(payload).ok_or("incompatible")
}

/// Read the local Pane contract. A network failure returns only the cached,
/// already validated snapshot; `lastSuccessfulSync` never moves on failure.
#[tauri::command]
pub async fn get_pane_quota(app: AppHandle) -> Result<PaneQuotaState, String> {
    let path = cache_path(&app)?;
    let cached = read_cache(&path);
    match fetch().await {
        Ok(snapshot) => {
            let synced_at = now_ms();
            let _ = write_cache(
                &path,
                &Cached {
                    synced_at,
                    snapshot: snapshot.clone(),
                },
            );
            Ok(PaneQuotaState {
                source_status: "live",
                source_detail: None,
                last_successful_sync: Some(synced_at),
                snapshot: Some(snapshot),
            })
        }
        Err(status) => {
            let has_cache = cached.is_some();
            Ok(PaneQuotaState {
                source_status: if has_cache { "cached" } else { status },
                source_detail: Some(status),
                last_successful_sync: cached.as_ref().map(|cached| cached.synced_at),
                snapshot: cached.map(|cached| cached.snapshot),
            })
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn payload() -> PaneQuota {
        serde_json::from_value(serde_json::json!({
            "schema": SCHEMA,
            "generatedAt": "2026-12-05T08:00:00Z",
            "providers": [{
                "providerId": "provider_0123456789abcdef",
                "providerFamily": "codex",
                "accountKey": "account_0123456789abcdef",
                "accountLabel": "Team seat",
                "productName": "Codex",
                "plan": "Team",
                "observedAt": "2026-12-05T07:59:30Z",
                "cacheState": "live",
                "stale": false,
                "resources": [{
                    "resourceId": "res_0123456789abcdef",
                    "label": "Weekly",
                    "kind": "consumption",
                    "unit": "percent",
                    "used": 33.0,
                    "limit": 100.0,
                    "remaining": 67.0,
                    "utilization": 0.33,
                    "estimated": false
                }]
            }],
            "errors": []
        }))
        .expect("fixture")
    }

    #[test]
    fn validates_schema_identities_and_resource_units() {
        assert!(valid(&payload()));
        let mut wrong = payload();
        wrong.schema = "openusage.limits.v1".into();
        assert!(!valid(&wrong));
        let mut raw = payload();
        raw.providers[0].account_key = "private@example.invalid".into();
        assert!(!valid(&raw));
        let mut empty_unit = payload();
        empty_unit.providers[0].resources[0].unit.clear();
        assert!(!valid(&empty_unit));
        let mut duplicates = payload();
        let repeated = duplicates.providers[0].resources[0].clone();
        duplicates.providers[0].resources.push(repeated);
        assert!(!valid(&duplicates));
    }

    #[test]
    fn shared_fixture_requires_exact_fields_and_keeps_explicit_unlimited() {
        let value = serde_json::json!({
            "schema": SCHEMA,
            "generatedAt": "2026-12-05T08:00:00Z",
            "providers": [{
                "providerId": "provider_0123456789abcdef",
                "providerFamily": "codex",
                "accountKey": "account_0123456789abcdef",
                "accountLabel": "Shared seat",
                "productName": "ChatGPT",
                "plan": "Team",
                "observedAt": "2026-12-05T07:59:30Z",
                "cacheState": "stale",
                "stale": true,
                "resources": [{
                    "resourceId": "res_0123456789abcdef",
                    "label": "7-day quota",
                    "kind": "consumption",
                    "unit": "credits",
                    "unlimited": true,
                    "estimated": false
                }]
            }],
            "errors": []
        });
        let snapshot = valid_shared(value.clone()).expect("shared fixture");
        assert_eq!(snapshot.providers[0].resources[0].unlimited, Some(true));
        assert!(snapshot.providers[0].resources[0].remaining.is_none());
        let mut extra = value;
        extra["providers"][0]["privateUrl"] = serde_json::json!("https://private.invalid");
        assert!(valid_shared(extra).is_none());
    }

    #[test]
    fn cache_roundtrip_preserves_collection_time_separately() {
        let dir = tempfile::tempdir().expect("temp");
        let path = dir.path().join(CACHE_FILE);
        let cached = Cached {
            synced_at: 101,
            snapshot: payload(),
        };
        write_cache(&path, &cached).expect("write");
        let read = read_cache(&path).expect("read");
        assert_eq!(read.synced_at, 101);
        assert_eq!(
            read.snapshot.providers[0].observed_at.as_deref(),
            Some("2026-12-05T07:59:30Z")
        );
        let mut invalid = cached;
        invalid.snapshot.generated_at = "invalid".into();
        write_cache(&path, &invalid).expect("write");
        assert!(read_cache(&path).is_none());
    }

    #[test]
    fn cached_state_keeps_reason_and_does_not_move_collection_time() {
        let state = PaneQuotaState {
            source_status: "cached",
            source_detail: Some("incompatible"),
            last_successful_sync: Some(101),
            snapshot: Some(payload()),
        };
        assert_eq!(state.last_successful_sync, Some(101));
        assert_eq!(
            state.snapshot.unwrap().providers[0].observed_at.as_deref(),
            Some("2026-12-05T07:59:30Z")
        );
    }
}
