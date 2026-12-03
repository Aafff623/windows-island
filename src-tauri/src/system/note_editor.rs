//! Opens a daily note in the user's Markdown editor by writing a temporary file.

use std::io::Write;

#[tauri::command]
pub async fn open_markdown_note(content: String, title: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || open_note(&content, &title))
        .await.map_err(|error| error.to_string())?
}

fn open_note(content: &str, title: &str) -> Result<String, String> {
    let dir = std::env::temp_dir().join("ai-native-island-notes");
    std::fs::create_dir_all(&dir).map_err(|error| format!("无法创建临时笔记目录：{error}"))?;
    let stem: String = title.chars().take(60)
        .map(|ch| if ch.is_alphanumeric() || matches!(ch, '-' | '_' | ' ') { ch } else { '-' })
        .collect();
    let stem = stem.trim().trim_matches('-');
    let name = if stem.is_empty() { "daily-note" } else { stem };
    let mut file = tempfile::Builder::new().prefix(&format!("{name}-")).suffix(".md").tempfile_in(dir)
        .map_err(|error| format!("无法创建临时笔记：{error}"))?;
    file.write_all(content.as_bytes()).map_err(|error| format!("无法写入临时笔记：{error}"))?;
    let path = file.into_temp_path();
    tauri_plugin_opener::open_path(&path, None::<&str>)
        .map_err(|error| format!("无法打开 Markdown 编辑器：{error}"))?;
    let path = path.keep().map_err(|error| format!("无法保留临时笔记：{error}"))?;
    Ok(path.to_string_lossy().to_string())
}
