use ferro_core::TimeEntry;
use tauri::State;

use crate::commands::map_err;
use crate::state::AppState;

#[tauri::command]
pub fn start_timer(
    state: State<'_, AppState>,
    task_id: String,
    note: Option<String>,
) -> Result<TimeEntry, String> {
    state
        .store
        .start_timer(task_id, note.unwrap_or_default())
        .map_err(map_err)
}

#[tauri::command]
pub fn stop_timer(
    state: State<'_, AppState>,
    task_id: String,
) -> Result<Option<TimeEntry>, String> {
    state.store.stop_timer(task_id).map_err(map_err)
}

#[tauri::command]
pub fn log_time(
    state: State<'_, AppState>,
    task_id: String,
    seconds: i64,
    note: Option<String>,
) -> Result<TimeEntry, String> {
    state
        .store
        .log_time(task_id, seconds, note.unwrap_or_default())
        .map_err(map_err)
}

#[tauri::command]
pub fn list_time_entries(
    state: State<'_, AppState>,
    task_id: String,
) -> Result<Vec<TimeEntry>, String> {
    state.store.time_entries(task_id).map_err(map_err)
}

#[tauri::command]
pub fn list_project_time_entries(
    state: State<'_, AppState>,
    project_id: String,
) -> Result<Vec<TimeEntry>, String> {
    let tasks = state.store.tasks(project_id).map_err(map_err)?;
    let mut all = Vec::new();
    for task in tasks {
        if let Ok(mut entries) = state.store.time_entries(task.id) {
            all.append(&mut entries);
        }
    }
    Ok(all)
}

#[tauri::command]
pub fn delete_time_entry(state: State<'_, AppState>, id: String) -> Result<(), String> {
    state.store.delete_time_entry(id).map_err(map_err)
}
