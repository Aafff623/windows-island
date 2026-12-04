use std::collections::BTreeSet;

use crate::win32::process_tree::process_executables;

fn provider(executable: &str) -> Option<&'static str> {
    let executable = executable.to_ascii_lowercase();
    let app = executable.strip_suffix(".exe")?;
    if super::codex_process::CODEX_DESKTOP_APPS.contains(&app) {
        return Some("codex");
    }
    if super::dsh_desktop::APPS.contains(&app) || app == "dsh" {
        return Some("dsh");
    }
    Some(match app {
        "claude" | "claude-code" => "claudeCode",
        "workbuddy" => "workbuddy",
        "cursor" | "cursor-agent" => "cursor",
        "kimi" | "kimi-code" => "kimiCode",
        "codebuddy" | "codebuddy cn" | "codebuddycn" | "codebuddy ide" => "codebuddy",
        "antigravity" => "antigravity",
        "zcode" | "z code" => "zcode",
        "hermes" => "hermes",
        _ => return None,
    })
}

#[tauri::command]
pub(crate) async fn running_agent_providers() -> Result<BTreeSet<&'static str>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        process_executables().iter().filter_map(|name| provider(name)).collect()
    })
    .await
    .map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::provider;

    #[test]
    fn running_apps_use_their_client_identity() {
        assert_eq!(provider("ChatGPT.exe"), Some("codex"));
        assert_eq!(provider("CodeBuddy CN.exe"), Some("codebuddy"));
        assert_eq!(provider("DSH Desktop.exe"), Some("dsh"));
        assert_eq!(provider("ZCode.exe"), Some("zcode"));
        assert_eq!(provider("DeepSeek Relay.exe"), None);
        assert_eq!(provider("node.exe"), None);
    }
}
