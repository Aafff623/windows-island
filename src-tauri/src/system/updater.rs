use tauri::AppHandle;

/// Whether this build has both a public key and an update manifest.
#[tauri::command]
pub fn updater_configured(app: AppHandle) -> bool {
    app.config()
        .plugins
        .0
        .get("updater")
        .is_some_and(|config| {
            config["pubkey"].as_str().is_some_and(|key| !key.trim().is_empty())
                && config["endpoints"].as_array().is_some_and(|endpoints| !endpoints.is_empty())
        })
}

#[cfg(test)]
mod tests {
    use serde_json::Value;

    fn shipped_updater_config() -> Value {
        let config: Value = serde_json::from_str(include_str!("../../tauri.conf.json"))
            .expect("tauri.conf.json must be valid JSON");
        config
            .pointer("/plugins/updater")
            .cloned()
            .expect("tauri.conf.json must define plugins.updater")
    }

    #[test]
    fn shipped_updater_config_parses_with_the_empty_pubkey_placeholder() {
        let parsed: tauri_plugin_updater::Config = serde_json::from_value(shipped_updater_config())
            .expect("plugins.updater must deserialize or the app aborts at startup");

        assert_eq!(parsed.pubkey, "");
        assert!(parsed.endpoints.is_empty());
    }
}
