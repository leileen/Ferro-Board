use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;

use ferro_core::{DocIndexRecord, FerroDomainEvent, TaskItem};
use serde::Serialize;
use tauri::{AppHandle, State};

use crate::commands::images::{PasteImageResult, compress_image_to_webp_with_hash};
use crate::commands::map_err;
use crate::docs_hub::{
    self, DocTreeNode, atomic_write_text, build_doc_index_record, list_docs_tree,
    record_write_guard, resolve_safe_doc_path, sha256_hex, spawn_docs_watcher,
};
use crate::state::AppState;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocsRootInfo {
    pub project_id: String,
    pub docs_dir: String,
    pub is_external: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocReadResult {
    pub rel_path: String,
    pub full_path: String,
    pub content: String,
    pub content_hash: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocSaveResult {
    pub rel_path: String,
    pub content_hash: String,
    pub heading_count: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtractTaskResult {
    pub task: TaskItem,
    pub task_code: String,
}

fn resolve_docs_root(state: &AppState, project_id: &str) -> Result<(PathBuf, bool), String> {
    let snap = state.vault_snapshot();
    if let Some(link) = snap.store.get_doc_link(project_id).map_err(map_err)?
        && !link.docs_dir.trim().is_empty()
    {
        return Ok((PathBuf::from(link.docs_dir), link.is_external));
    }
    let proj_key = snap
        .store
        .projects(true)
        .map_err(map_err)?
        .into_iter()
        .find(|p| p.id == project_id)
        .map(|p| p.key)
        .unwrap_or_else(|| "DOCS".to_string());
    let dir = snap.root_dir.join("docs").join(proj_key);
    Ok((dir, false))
}

#[tauri::command]
pub fn get_project_docs_root(
    app: AppHandle,
    state: State<'_, AppState>,
    project_id: String,
) -> Result<DocsRootInfo, String> {
    let (dir, is_external) = resolve_docs_root(&state, &project_id)?;
    fs::create_dir_all(&dir)
        .map_err(|e| format!("Failed to create docs folder {}: {e}", dir.display()))?;

    // Restart docs watcher scoped to this project's root folder.
    if let Ok(mut slot) = state.docs_watcher_stop.lock() {
        if let Some(prev) = slot.take() {
            prev.store(true, Ordering::Relaxed);
        }
        *slot = Some(spawn_docs_watcher(
            app,
            project_id.clone(),
            dir.clone(),
            std::sync::Arc::clone(&state.docs_write_guard),
        ));
    }

    Ok(DocsRootInfo {
        project_id,
        docs_dir: dir.to_string_lossy().into_owned(),
        is_external,
    })
}

#[tauri::command]
pub fn set_project_docs_root(
    app: AppHandle,
    state: State<'_, AppState>,
    project_id: String,
    docs_dir: String,
    is_external: bool,
) -> Result<DocsRootInfo, String> {
    let clean = docs_dir.trim();
    if !clean.is_empty() {
        let p = PathBuf::from(clean);
        if !p.exists() || !p.is_dir() {
            return Err("Selected Docs folder does not exist.".to_string());
        }
    }
    let store = state.store();
    store
        .upsert_doc_link(&project_id, clean, is_external)
        .map_err(map_err)?;
    get_project_docs_root(app, state, project_id)
}

#[tauri::command]
pub fn list_project_docs(
    state: State<'_, AppState>,
    project_id: String,
) -> Result<Vec<DocTreeNode>, String> {
    let (root, _) = resolve_docs_root(&state, &project_id)?;
    list_docs_tree(&root)
}

/// Strictly read-only: NEVER serializes or writes back to disk on open.
#[tauri::command]
pub fn read_doc(
    state: State<'_, AppState>,
    project_id: String,
    rel_path: String,
) -> Result<DocReadResult, String> {
    let (root, _) = resolve_docs_root(&state, &project_id)?;
    let full = resolve_safe_doc_path(&root, &rel_path)?;
    if !full.is_file() {
        return Err(format!("Document not found: {rel_path}"));
    }
    let content = fs::read_to_string(&full)
        .map_err(|e| format!("Failed to read document: {e}"))?;
    let content_hash = sha256_hex(&content);
    Ok(DocReadResult {
        rel_path: rel_path.replace('\\', "/"),
        full_path: full.to_string_lossy().into_owned(),
        content,
        content_hash,
    })
}

#[tauri::command]
pub fn save_doc(
    state: State<'_, AppState>,
    project_id: String,
    rel_path: String,
    content: String,
) -> Result<DocSaveResult, String> {
    let snap = state.vault_snapshot();
    let (root, _) = resolve_docs_root(&state, &project_id)?;
    let full = resolve_safe_doc_path(&root, &rel_path)?;
    let hash = sha256_hex(&content);

    // Record write guard BEFORE writing so the notify watcher ignores our own save.
    record_write_guard(&state.docs_write_guard, &full, &hash);
    atomic_write_text(&full, &content)?;
    if let Ok(canon) = fs::canonicalize(&full) {
        record_write_guard(&state.docs_write_guard, &canon, &hash);
    }

    let fallback_title = full
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("Untitled");
    let rec = build_doc_index_record(&project_id, &full, fallback_title, &content);
    let heading_count = docs_hub::index_markdown_document(&content, fallback_title)
        .headings
        .len();
    let _ = snap.store.upsert_doc_index(&rec);

    let clean_rel = rel_path.replace('\\', "/");
    state.event_bus.publish(FerroDomainEvent::DocSaved {
        vault_id: snap.vault_id,
        project_id,
        doc_path: clean_rel.clone(),
        heading_count,
    });

    Ok(DocSaveResult {
        rel_path: clean_rel,
        content_hash: hash,
        heading_count,
    })
}

#[tauri::command]
pub fn create_doc(
    state: State<'_, AppState>,
    project_id: String,
    rel_path: String,
    initial_content: Option<String>,
) -> Result<DocReadResult, String> {
    let (root, _) = resolve_docs_root(&state, &project_id)?;
    let target_rel = if rel_path.trim().to_ascii_lowercase().ends_with(".md") {
        rel_path.trim().replace('\\', "/")
    } else {
        format!("{}.md", rel_path.trim().replace('\\', "/"))
    };
    let full = resolve_safe_doc_path(&root, &target_rel)?;
    if full.exists() {
        return Err("A document with that name already exists.".to_string());
    }
    let stem = full
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("Untitled");
    let body = initial_content.unwrap_or_else(|| format!("# {stem}\n\n"));
    let hash = sha256_hex(&body);
    record_write_guard(&state.docs_write_guard, &full, &hash);
    atomic_write_text(&full, &body)?;
    Ok(DocReadResult {
        rel_path: target_rel,
        full_path: full.to_string_lossy().into_owned(),
        content: body,
        content_hash: hash,
    })
}

#[tauri::command]
pub fn create_doc_folder(
    state: State<'_, AppState>,
    project_id: String,
    rel_path: String,
) -> Result<(), String> {
    let (root, _) = resolve_docs_root(&state, &project_id)?;
    let full = resolve_safe_doc_path(&root, &rel_path)?;
    fs::create_dir_all(&full).map_err(|e| format!("Failed to create folder: {e}"))
}

#[tauri::command]
pub fn rename_doc(
    state: State<'_, AppState>,
    project_id: String,
    old_rel_path: String,
    new_rel_path: String,
) -> Result<String, String> {
    let (root, _) = resolve_docs_root(&state, &project_id)?;
    let old_full = resolve_safe_doc_path(&root, &old_rel_path)?;
    let new_clean = if old_full.is_file() && !new_rel_path.trim().to_ascii_lowercase().ends_with(".md") {
        format!("{}.md", new_rel_path.trim().replace('\\', "/"))
    } else {
        new_rel_path.trim().replace('\\', "/")
    };
    let new_full = resolve_safe_doc_path(&root, &new_clean)?;
    if new_full.exists() {
        return Err("Target name already exists.".to_string());
    }
    if let Some(parent) = new_full.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    fs::rename(&old_full, &new_full).map_err(|e| format!("Failed to rename: {e}"))?;
    let store = state.store();
    let _ = store.delete_doc_index(&old_full.to_string_lossy());
    Ok(new_clean)
}

#[tauri::command]
pub fn delete_doc(
    state: State<'_, AppState>,
    project_id: String,
    rel_path: String,
) -> Result<(), String> {
    let (root, _) = resolve_docs_root(&state, &project_id)?;
    let full = resolve_safe_doc_path(&root, &rel_path)?;
    if full.is_dir() {
        fs::remove_dir_all(&full).map_err(|e| format!("Failed to delete folder: {e}"))?;
    } else if full.is_file() {
        fs::remove_file(&full).map_err(|e| format!("Failed to delete document: {e}"))?;
    }
    let store = state.store();
    let _ = store.delete_doc_index(&full.to_string_lossy());
    Ok(())
}

#[tauri::command]
pub fn extract_task_from_doc(
    state: State<'_, AppState>,
    project_id: String,
    doc_path: String,
    title: String,
    lane_id: Option<String>,
) -> Result<ExtractTaskResult, String> {
    let snap = state.vault_snapshot();
    let clean_title = title.trim();
    if clean_title.is_empty() {
        return Err("Task title cannot be empty.".to_string());
    }
    let target_lane = match lane_id.filter(|s| !s.trim().is_empty()) {
        Some(id) => id,
        None => snap
            .store
            .lanes(project_id.clone())
            .map_err(map_err)?
            .into_iter()
            .next()
            .ok_or_else(|| "Project has no lanes.".to_string())?
            .id,
    };
    let task = snap
        .store
        .create_task(target_lane, clean_title.to_string(), false)
        .map_err(map_err)?;
    let proj_key = snap
        .store
        .projects(true)
        .map_err(map_err)?
        .into_iter()
        .find(|p| p.id == project_id)
        .map(|p| p.key)
        .unwrap_or_else(|| "TASK".to_string());
    let task_code = format!("{proj_key}-{}", task.number);

    state.event_bus.publish(FerroDomainEvent::DocTaskExtracted {
        vault_id: snap.vault_id,
        project_id,
        doc_path,
        task_id: task.id.clone(),
        task_code: task_code.clone(),
    });

    Ok(ExtractTaskResult { task, task_code })
}

#[tauri::command]
pub async fn paste_doc_image(
    state: State<'_, AppState>,
    image_bytes: Vec<u8>,
    filename_hint: Option<String>,
) -> Result<PasteImageResult, String> {
    let att_dir = state.attachments_dir();
    let (webp_bytes, storage_key, width, height) =
        tauri::async_runtime::spawn_blocking(move || compress_image_to_webp_with_hash(&image_bytes))
            .await
            .map_err(|e| format!("Image worker failed: {e}"))??;

    fs::create_dir_all(&att_dir)
        .map_err(|e| format!("Failed to create attachments directory: {e}"))?;
    let target = att_dir.join(&storage_key);
    let deduplicated = target.exists();
    if !deduplicated {
        fs::write(&target, &webp_bytes)
            .map_err(|e| format!("Failed to save WebP image: {e}"))?;
    }

    let filename = filename_hint
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .map(|s| {
            let base = Path::new(&s)
                .file_stem()
                .and_then(|x| x.to_str())
                .unwrap_or("doc-image");
            format!("{base}.webp")
        })
        .unwrap_or_else(|| format!("doc-{}.webp", &storage_key[..8]));

    Ok(PasteImageResult {
        markdown_snippet: format!("![{filename}](ferro-att://{storage_key})"),
        storage_key,
        filename,
        size_bytes: webp_bytes.len(),
        width,
        height,
        deduplicated,
    })
}

#[tauri::command]
pub fn get_project_doc_index(
    state: State<'_, AppState>,
    project_id: String,
) -> Result<Vec<DocIndexRecord>, String> {
    let store = state.store();
    store.list_doc_index(&project_id).map_err(map_err)
}
