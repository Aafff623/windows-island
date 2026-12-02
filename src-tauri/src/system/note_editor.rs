//! Opens a daily note in the user's Markdown editor by writing a temporary file.

use std::path::PathBuf;

#[tauri::command]
pub fn open_markdown_note(content: String, title: String) -> Result<String, String> {
    let dir = std::env::temp_dir().join("ai-native-island-notes");
    std::fs::create_dir_all(&dir).map_err(|error| format!("无法创建临时笔记目录：{error}"))?;
    let stem: String = title.chars()
        .map(|ch| if ch.is_alphanumeric() || matches!(ch, '-' | '_' | ' ') { ch } else { '-' })
        .collect();
    let stem = stem.trim().trim_matches('-');
    let name = if stem.is_empty() { "daily-note" } else { stem };
    let path: PathBuf = dir.join(format!("{name}.md"));
    std::fs::write(&path, content).map_err(|error| format!("无法写入临时笔记：{error}"))?;
    tauri_plugin_opener::open_path(&path, None::<&str>)
        .map_err(|error| format!("无法打开 Markdown 编辑器：{error}"))?;
    Ok(path.to_string_lossy().to_string())
}
