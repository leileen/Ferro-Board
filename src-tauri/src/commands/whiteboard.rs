use std::collections::HashMap;
use std::fs;
use std::path::Path;

use ferro_core::{CanvasEdge, CanvasItem, FerroDomainEvent};
use serde::Serialize;
use tauri::State;

use crate::commands::graph::{NodePosition, save_graph_layout_file};
use crate::commands::images::{PasteImageResult, compress_image_to_webp_with_hash};
use crate::commands::map_err;
use crate::state::AppState;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WhiteboardData {
    pub items: Vec<CanvasItem>,
    pub edges: Vec<CanvasEdge>,
}

#[tauri::command]
pub fn get_whiteboard_data(
    state: State<'_, AppState>,
    project_id: String,
) -> Result<WhiteboardData, String> {
    let store = state.store();
    let items = store.list_canvas_items(&project_id).map_err(map_err)?;
    let edges = store.list_canvas_edges(&project_id).map_err(map_err)?;
    Ok(WhiteboardData { items, edges })
}

#[tauri::command]
pub fn upsert_canvas_item(
    state: State<'_, AppState>,
    item: CanvasItem,
) -> Result<CanvasItem, String> {
    let snap = state.vault_snapshot();
    let saved = snap.store.upsert_canvas_item(&item).map_err(map_err)?;
    let item_count = snap.store.list_canvas_items(&saved.project_id).map(|v| v.len()).unwrap_or(0);
    let edge_count = snap.store.list_canvas_edges(&saved.project_id).map(|v| v.len()).unwrap_or(0);
    state.event_bus.publish(FerroDomainEvent::CanvasUpdated {
        vault_id: snap.vault_id,
        project_id: saved.project_id.clone(),
        item_count,
        edge_count,
    });
    Ok(saved)
}

#[tauri::command]
pub fn delete_canvas_items(
    state: State<'_, AppState>,
    project_id: String,
    item_ids: Vec<String>,
) -> Result<(), String> {
    let snap = state.vault_snapshot();
    let (item_count, edge_count) = snap
        .store
        .commit_canvas_batch(&project_id, &[], &item_ids)
        .map_err(map_err)?;
    state.event_bus.publish(FerroDomainEvent::CanvasUpdated {
        vault_id: snap.vault_id,
        project_id,
        item_count,
        edge_count,
    });
    Ok(())
}

/// Atomic single-commit endpoint used on `pointerup` after dragging a Group Frame + children.
#[tauri::command]
pub fn commit_whiteboard_move(
    state: State<'_, AppState>,
    project_id: String,
    items: Vec<CanvasItem>,
    task_positions: HashMap<String, NodePosition>,
) -> Result<(), String> {
    let snap = state.vault_snapshot();
    let (item_count, edge_count) = snap
        .store
        .commit_canvas_batch(&project_id, &items, &[])
        .map_err(map_err)?;
    if !task_positions.is_empty() {
        let layout_path = snap.root_dir.join("graph-layout.json");
        save_graph_layout_file(&layout_path, &project_id, task_positions)?;
    }
    state.event_bus.publish(FerroDomainEvent::CanvasUpdated {
        vault_id: snap.vault_id,
        project_id,
        item_count,
        edge_count,
    });
    Ok(())
}

#[tauri::command]
pub fn upsert_canvas_edge(
    state: State<'_, AppState>,
    edge: CanvasEdge,
) -> Result<CanvasEdge, String> {
    let snap = state.vault_snapshot();
    let saved = snap.store.upsert_canvas_edge(&edge).map_err(map_err)?;
    let item_count = snap.store.list_canvas_items(&saved.project_id).map(|v| v.len()).unwrap_or(0);
    let edge_count = snap.store.list_canvas_edges(&saved.project_id).map(|v| v.len()).unwrap_or(0);
    state.event_bus.publish(FerroDomainEvent::CanvasUpdated {
        vault_id: snap.vault_id,
        project_id: saved.project_id.clone(),
        item_count,
        edge_count,
    });
    Ok(saved)
}

#[tauri::command]
pub fn delete_canvas_edge(
    state: State<'_, AppState>,
    edge_id: String,
) -> Result<(), String> {
    let store = state.store();
    store.delete_canvas_edge(&edge_id).map_err(map_err)
}

#[tauri::command]
pub async fn paste_whiteboard_image(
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
                .unwrap_or("diagram");
            format!("{base}.webp")
        })
        .unwrap_or_else(|| format!("wb-{}.webp", &storage_key[..8]));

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
