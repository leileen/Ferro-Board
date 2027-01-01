use ferro_core::{
    Attachment, ItemLink, LinkKind, Priority, SearchResults, SwimlaneMove, TaskChange, TaskItem,
    TaskStatus,
};
use serde::Deserialize;
use tauri::{AppHandle, Emitter, State};

use crate::automation::{self, AutomationEvent};
use crate::commands::{map_err, recurrence};
use crate::platform;
use crate::quick_capture;
use crate::state::AppState;
use crate::util::emit_state_changed;

#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum SwimlaneMoveDto {
    Module {
        #[serde(rename = "moduleId")]
        module_id: Option<String>,
    },
    Priority {
        priority: Priority,
    },
    Label {
        #[serde(rename = "fromLabelId")]
        from_label_id: Option<String>,
        #[serde(rename = "toLabelId")]
        to_label_id: Option<String>,
    },
}

impl From<SwimlaneMoveDto> for SwimlaneMove {
    fn from(dto: SwimlaneMoveDto) -> Self {
        match dto {
            SwimlaneMoveDto::Module { module_id } => SwimlaneMove::Module { module_id },
            SwimlaneMoveDto::Priority { priority } => SwimlaneMove::Priority { priority },
            SwimlaneMoveDto::Label {
                from_label_id,
                to_label_id,
            } => SwimlaneMove::Label {
                from_label_id,
                to_label_id,
            },
        }
    }
}

#[tauri::command]
pub fn list_tasks(state: State<'_, AppState>, project_id: String) -> Result<Vec<TaskItem>, String> {
    state.store().tasks(project_id).map_err(map_err)
}

#[tauri::command]
pub fn list_all_tasks(state: State<'_, AppState>) -> Result<Vec<TaskItem>, String> {
    let projects = state.store().projects(false).map_err(map_err)?;
    let mut all = Vec::new();
    for project in projects {
        if let Ok(mut items) = state.store().tasks(project.id) {
            all.append(&mut items);
        }
    }
    Ok(all)
}

#[tauri::command]
pub fn get_task(state: State<'_, AppState>, id: String) -> Result<Option<TaskItem>, String> {
    state.store().task(id).map_err(map_err)
}

#[tauri::command]
pub fn archived_tasks(
    state: State<'_, AppState>,
    project_id: String,
) -> Result<Vec<TaskItem>, String> {
    state.store().archived_tasks(project_id).map_err(map_err)
}

#[tauri::command]
pub fn create_task(
    app: AppHandle,
    state: State<'_, AppState>,
    lane_id: String,
    title: String,
    at_top: Option<bool>,
    is_undo_redo: Option<bool>,
) -> Result<TaskItem, String> {
    let created = state
        .store()
        .create_task(lane_id, title, at_top.unwrap_or(false))
        .map_err(map_err)?;
    if !is_undo_redo.unwrap_or(false) {
        automation::dispatch_for_app(
            &app,
            &state,
            AutomationEvent::TaskCreatedInLane {
                task: created.clone(),
            },
        );
    }
    emit_state_changed(
        &app,
        &state.store(),
        "main",
        if is_undo_redo.unwrap_or(false) {
            "undo_redo"
        } else {
            "task_created"
        },
    );
    Ok(created)
}

#[tauri::command]
pub fn quick_capture_create_task(
    app: AppHandle,
    state: State<'_, AppState>,
    lane_id: String,
    title: String,
    priority: Option<Priority>,
    due_date: Option<String>,
    label_ids: Option<Vec<String>>,
) -> Result<TaskItem, String> {
    let mut created = state
        .store()
        .create_task(lane_id, title.trim().to_string(), true)
        .map_err(map_err)?;

    let trimmed_due = due_date
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let needs_update =
        matches!(priority, Some(p) if p != Priority::NoPriority) || trimmed_due.is_some();

    if needs_update {
        if let Some(p) = priority {
            created.priority = p;
        }
        created.due_date = trimmed_due;
        created = state.store().update_task(created).map_err(map_err)?;
    }

    if let Some(ids) = label_ids.filter(|v| !v.is_empty()) {
        created = state
            .store()
            .set_task_labels(created.id, ids)
            .map_err(map_err)?;
    }

    automation::dispatch_for_app(
        &app,
        &state,
        AutomationEvent::TaskCreatedInLane {
            task: created.clone(),
        },
    );
    emit_state_changed(&app, &state.store(), "quick-capture", "task_created");

    quick_capture::hide_quick_capture(&app);
    Ok(created)
}

#[tauri::command]
pub fn create_task_with_parent(
    app: AppHandle,
    state: State<'_, AppState>,
    lane_id: String,
    title: String,
    at_top: Option<bool>,
    parent_id: Option<String>,
    is_undo_redo: Option<bool>,
) -> Result<TaskItem, String> {
    let created = state
        .store()
        .create_task_with_parent(lane_id, title, at_top.unwrap_or(false), parent_id)
        .map_err(map_err)?;
    if !is_undo_redo.unwrap_or(false) {
        automation::dispatch_for_app(
            &app,
            &state,
            AutomationEvent::TaskCreatedInLane {
                task: created.clone(),
            },
        );
    }
    emit_state_changed(
        &app,
        &state.store(),
        "main",
        if is_undo_redo.unwrap_or(false) {
            "undo_redo"
        } else {
            "task_created"
        },
    );
    Ok(created)
}

#[tauri::command]
pub fn update_task(
    app: AppHandle,
    state: State<'_, AppState>,
    task: TaskItem,
    is_undo_redo: Option<bool>,
) -> Result<TaskItem, String> {
    let skip_side_effects = is_undo_redo.unwrap_or(false);
    let before = state.store().task(task.id.clone()).ok().flatten();
    let updated = state.store().update_task(task).map_err(map_err)?;
    if !skip_side_effects && let Some(prev) = before {
        if prev.priority != updated.priority {
            automation::dispatch_for_app(
                &app,
                &state,
                AutomationEvent::PriorityChanged {
                    task: updated.clone(),
                    new_priority: updated.priority,
                },
            );
        }
        if prev.lane_id != updated.lane_id || prev.status != updated.status {
            automation::dispatch_for_app(
                &app,
                &state,
                AutomationEvent::TaskMovedToLane {
                    task: updated.clone(),
                },
            );
            automation::check_and_dispatch_parent_subtasks_done(&app, &state, &updated);
        }
    }
    emit_state_changed(
        &app,
        &state.store(),
        "main",
        if skip_side_effects {
            "undo_redo"
        } else {
            "task_updated"
        },
    );
    Ok(updated)
}

#[tauri::command]
pub fn move_task(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    lane_id: String,
    index: u32,
    is_undo_redo: Option<bool>,
) -> Result<TaskItem, String> {
    let skip_side_effects = is_undo_redo.unwrap_or(false);
    let prev = state.store().task(id.clone()).ok().flatten();
    let prev_status = prev.as_ref().map(|t| t.status);
    let prev_lane = prev.as_ref().map(|t| t.lane_id.clone());
    let moved = state.store().move_task(id.clone(), lane_id, index).map_err(map_err)?;
    if !skip_side_effects {
        if prev_status != Some(TaskStatus::Done) && moved.status == TaskStatus::Done
            && let Ok(Some(spawned)) =
                recurrence::handle_task_completed(&state.store(), &state.recurrence_path(), &id)
        {
            let _ = app.emit("recurrence:spawned", &spawned);
        }
        if prev_lane.as_deref() != Some(moved.lane_id.as_str()) || prev_status != Some(moved.status) {
            automation::dispatch_for_app(
                &app,
                &state,
                AutomationEvent::TaskMovedToLane {
                    task: moved.clone(),
                },
            );
            automation::check_and_dispatch_parent_subtasks_done(&app, &state, &moved);
        }
    }
    emit_state_changed(
        &app,
        &state.store(),
        "main",
        if skip_side_effects {
            "undo_redo"
        } else {
            "task_moved"
        },
    );
    Ok(moved)
}

#[tauri::command]
pub fn move_task_to_swimlane(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    lane_id: String,
    index: u32,
    swimlane: Option<SwimlaneMoveDto>,
    is_undo_redo: Option<bool>,
) -> Result<TaskItem, String> {
    let skip_side_effects = is_undo_redo.unwrap_or(false);
    let prev = state.store().task(id.clone()).ok().flatten();
    let prev_status = prev.as_ref().map(|t| t.status);
    let prev_lane = prev.as_ref().map(|t| t.lane_id.clone());
    let moved = state
        .store()
        .move_task_to_swimlane(id.clone(), lane_id, index, swimlane.map(Into::into))
        .map_err(map_err)?;
    if !skip_side_effects {
        if prev_status != Some(TaskStatus::Done) && moved.status == TaskStatus::Done
            && let Ok(Some(spawned)) =
                recurrence::handle_task_completed(&state.store(), &state.recurrence_path(), &id)
        {
            let _ = app.emit("recurrence:spawned", &spawned);
        }
        if prev_lane.as_deref() != Some(moved.lane_id.as_str()) || prev_status != Some(moved.status) {
            automation::dispatch_for_app(
                &app,
                &state,
                AutomationEvent::TaskMovedToLane {
                    task: moved.clone(),
                },
            );
            automation::check_and_dispatch_parent_subtasks_done(&app, &state, &moved);
        }
    }
    emit_state_changed(
        &app,
        &state.store(),
        "main",
        if skip_side_effects {
            "undo_redo"
        } else {
            "task_moved"
        },
    );
    Ok(moved)
}

#[tauri::command]
pub fn set_task_status(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    status: TaskStatus,
    is_undo_redo: Option<bool>,
) -> Result<TaskItem, String> {
    let skip_side_effects = is_undo_redo.unwrap_or(false);
    let prev_status = state
        .store()
        .task(id.clone())
        .ok()
        .flatten()
        .map(|t| t.status);
    let updated = state.store().set_task_status(id.clone(), status).map_err(map_err)?;
    if !skip_side_effects {
        if prev_status != Some(TaskStatus::Done) && updated.status == TaskStatus::Done
            && let Ok(Some(spawned)) =
                recurrence::handle_task_completed(&state.store(), &state.recurrence_path(), &id)
        {
            let _ = app.emit("recurrence:spawned", &spawned);
        }
        if prev_status != Some(updated.status) {
            automation::dispatch_for_app(
                &app,
                &state,
                AutomationEvent::TaskMovedToLane {
                    task: updated.clone(),
                },
            );
            automation::check_and_dispatch_parent_subtasks_done(&app, &state, &updated);
        }
    }
    emit_state_changed(
        &app,
        &state.store(),
        "main",
        if skip_side_effects {
            "undo_redo"
        } else {
            "task_status"
        },
    );
    Ok(updated)
}

#[tauri::command]
pub fn set_task_labels(
    app: AppHandle,
    state: State<'_, AppState>,
    task_id: String,
    label_ids: Vec<String>,
    is_undo_redo: Option<bool>,
) -> Result<TaskItem, String> {
    let skip_side_effects = is_undo_redo.unwrap_or(false);
    let before_labels: std::collections::HashSet<String> = state
        .store()
        .task(task_id.clone())
        .ok()
        .flatten()
        .map(|t| t.label_ids.into_iter().collect())
        .unwrap_or_default();
    let updated = state
        .store()
        .set_task_labels(task_id, label_ids)
        .map_err(map_err)?;
    if !skip_side_effects {
        for lbl in &updated.label_ids {
            if !before_labels.contains(lbl) {
                automation::dispatch_for_app(
                    &app,
                    &state,
                    AutomationEvent::LabelAdded {
                        task: updated.clone(),
                        label_id: lbl.clone(),
                    },
                );
            }
        }
    }
    emit_state_changed(
        &app,
        &state.store(),
        "main",
        if skip_side_effects {
            "undo_redo"
        } else {
            "task_labels"
        },
    );
    Ok(updated)
}

#[tauri::command]
pub fn archive_task(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    is_undo_redo: Option<bool>,
) -> Result<TaskItem, String> {
    let archived = state.store().archive_task(id).map_err(map_err)?;
    emit_state_changed(
        &app,
        &state.store(),
        "main",
        if is_undo_redo.unwrap_or(false) {
            "undo_redo"
        } else {
            "task_archived"
        },
    );
    Ok(archived)
}

#[tauri::command]
pub fn restore_task(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    is_undo_redo: Option<bool>,
) -> Result<TaskItem, String> {
    let restored = state.store().restore_task(id).map_err(map_err)?;
    emit_state_changed(
        &app,
        &state.store(),
        "main",
        if is_undo_redo.unwrap_or(false) {
            "undo_redo"
        } else {
            "task_restored"
        },
    );
    Ok(restored)
}

#[tauri::command]
pub fn delete_task(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    is_undo_redo: Option<bool>,
) -> Result<(), String> {
    state.store().delete_task(id).map_err(map_err)?;
    emit_state_changed(
        &app,
        &state.store(),
        "main",
        if is_undo_redo.unwrap_or(false) {
            "undo_redo"
        } else {
            "task_deleted"
        },
    );
    Ok(())
}

/// Soft-delete a task (archive) while keeping its metadata and physical files in
/// `attachments/` intact during the Undo toast window.
#[tauri::command]
pub fn schedule_task_delete(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<TaskItem, String> {
    let archived = state.store().archive_task(id.clone()).map_err(map_err)?;
    if let Ok(mut pending) = state.pending_hard_deletes.lock() {
        pending.insert(id);
    }
    emit_state_changed(&app, &state.store(), "main", "task_soft_deleted");
    Ok(archived)
}

/// Cancel a pending soft-delete and restore the task without firing automations.
#[tauri::command]
pub fn cancel_scheduled_task_delete(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<TaskItem, String> {
    if let Ok(mut pending) = state.pending_hard_deletes.lock() {
        pending.remove(&id);
    }
    let restored = state.store().restore_task(id).map_err(map_err)?;
    emit_state_changed(&app, &state.store(), "main", "undo_redo");
    Ok(restored)
}

/// Permanently delete a task (and its attachment files) only if it is still queued.
#[tauri::command]
pub fn flush_scheduled_task_delete(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<bool, String> {
    let should_delete = state
        .pending_hard_deletes
        .lock()
        .map(|mut pending| pending.remove(&id))
        .unwrap_or(false);
    if !should_delete {
        return Ok(false);
    }
    state.store().delete_task(id).map_err(map_err)?;
    emit_state_changed(&app, &state.store(), "main", "task_deleted");
    Ok(true)
}

#[tauri::command]
pub fn release_task(state: State<'_, AppState>, id: String) -> Result<TaskItem, String> {
    state.store().release_task(id, None, None).map_err(map_err)
}

#[tauri::command]
pub fn subtasks(state: State<'_, AppState>, task_id: String) -> Result<Vec<TaskItem>, String> {
    state.store().subtasks(task_id).map_err(map_err)
}

#[tauri::command]
pub fn task_history(
    state: State<'_, AppState>,
    task_id: String,
) -> Result<Vec<TaskChange>, String> {
    state.store().task_history(task_id).map_err(map_err)
}

#[tauri::command]
pub fn restore_change(state: State<'_, AppState>, change: String) -> Result<(), String> {
    state.store().restore_change(change).map_err(map_err)
}

#[tauri::command]
pub fn list_item_links(
    state: State<'_, AppState>,
    task_id: Option<String>,
) -> Result<Vec<ItemLink>, String> {
    state.store().item_links(task_id).map_err(map_err)
}

#[tauri::command]
pub fn create_item_link(
    state: State<'_, AppState>,
    source_item: String,
    kind: LinkKind,
    target_item: Option<String>,
    target_ref: Option<String>,
) -> Result<ItemLink, String> {
    state
        .store()
        .create_item_link(source_item, kind, target_item, target_ref)
        .map_err(map_err)
}

#[tauri::command]
pub fn delete_item_link(state: State<'_, AppState>, id: String) -> Result<(), String> {
    state.store().delete_item_link(id).map_err(map_err)
}

#[tauri::command]
pub fn blocked_task_ids(
    state: State<'_, AppState>,
    project_id: Option<String>,
) -> Result<Vec<String>, String> {
    state.store().blocked_task_ids(project_id).map_err(map_err)
}

#[tauri::command]
pub fn list_attachments(
    state: State<'_, AppState>,
    task_id: String,
) -> Result<Vec<Attachment>, String> {
    state.store().attachments(task_id).map_err(map_err)
}

#[tauri::command]
pub fn add_attachment(
    state: State<'_, AppState>,
    task_id: String,
    source_path: String,
    filename: Option<String>,
) -> Result<Attachment, String> {
    state
        .store()
        .add_attachment(task_id, source_path, filename)
        .map_err(map_err)
}

#[tauri::command]
pub fn remove_attachment(state: State<'_, AppState>, id: String) -> Result<(), String> {
    state.store().remove_attachment(id).map_err(map_err)
}

#[tauri::command]
pub fn attachment_path(state: State<'_, AppState>, id: String) -> Result<String, String> {
    state.store().attachment_path(id).map_err(map_err)
}

#[tauri::command]
pub fn open_attachment(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let path = state.store().attachment_path(id).map_err(map_err)?;
    platform::open_path(&path)
}

#[tauri::command]
pub fn reveal_path(path: String) -> Result<(), String> {
    platform::reveal_in_file_manager(&path)
}

#[tauri::command]
pub fn search_items(
    state: State<'_, AppState>,
    query: String,
    limit: Option<u32>,
) -> Result<SearchResults, String> {
    state
        .store()
        .search(query, limit.unwrap_or(20))
        .map_err(map_err)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;
    use uuid::Uuid;

    #[test]
    fn soft_delete_preserves_attachments_until_flushed_and_cancel_restores() {
        let dir = std::env::temp_dir().join(format!("ferro-soft-del-{}", Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let db_path = dir.join("FerroBoard.sqlite");
        let att_src = dir.join("spec.txt");
        std::fs::write(&att_src, b"attachment-payload").unwrap();

        let store = ferro_core::ProjectStore::open(db_path.to_string_lossy().into_owned()).unwrap();
        let proj = store.create_project("UndoSafe".into()).unwrap();
        let todo = store
            .lanes(proj.id.clone())
            .unwrap()
            .into_iter()
            .find(|l| l.status == TaskStatus::Todo)
            .unwrap();
        let task = store.create_task(todo.id, "Keep attachment".into(), false).unwrap();
        let att = store
            .add_attachment(task.id.clone(), att_src.to_string_lossy().into_owned(), None)
            .unwrap();
        let stored_path = store.attachment_path(att.id.clone()).unwrap();
        assert!(std::path::Path::new(&stored_path).exists());

        // Soft-delete (archive + queue) keeps file intact
        let mut pending: HashSet<String> = HashSet::new();
        let archived = store.archive_task(task.id.clone()).unwrap();
        assert!(archived.archived_at.is_some());
        pending.insert(task.id.clone());
        assert!(std::path::Path::new(&stored_path).exists());

        // Undo cancels soft-delete and restores task with file intact
        assert!(pending.remove(&task.id));
        let restored = store.restore_task(task.id.clone()).unwrap();
        assert!(restored.archived_at.is_none());
        assert!(std::path::Path::new(&stored_path).exists());

        // Soft-delete again and flush hard-deletes task and file
        store.archive_task(task.id.clone()).unwrap();
        pending.insert(task.id.clone());
        assert!(pending.remove(&task.id));
        store.delete_task(task.id).unwrap();
        assert!(!std::path::Path::new(&stored_path).exists());

        drop(store);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
