use ferro_core::{Cycle, Lane, Module, Pin, PinKind, Project, TaskLabel, TaskStatus};
use tauri::State;

use crate::commands::map_err;
use crate::state::AppState;

// ── Projects ────────────────────────────────────────────────────────────────

#[tauri::command]
pub fn list_projects(
    state: State<'_, AppState>,
    include_archived: Option<bool>,
) -> Result<Vec<Project>, String> {
    state
        .store()
        .projects(include_archived.unwrap_or(false))
        .map_err(map_err)
}

#[tauri::command]
pub fn create_project(state: State<'_, AppState>, name: String) -> Result<Project, String> {
    state.store().create_project(name).map_err(map_err)
}

#[tauri::command]
pub fn update_project(state: State<'_, AppState>, project: Project) -> Result<Project, String> {
    state.store().update_project(project).map_err(map_err)
}

#[tauri::command]
pub fn set_project_archived(
    state: State<'_, AppState>,
    id: String,
    archived: bool,
) -> Result<Project, String> {
    state.store().set_project_archived(id, archived).map_err(map_err)
}

#[tauri::command]
pub fn delete_project(state: State<'_, AppState>, id: String) -> Result<(), String> {
    state.store().delete_project(id).map_err(map_err)
}

#[tauri::command]
pub fn move_project(
    state: State<'_, AppState>,
    id: String,
    index: u32,
) -> Result<Vec<Project>, String> {
    state.store().move_project(id, index).map_err(map_err)
}

// ── Lanes ───────────────────────────────────────────────────────────────────

#[tauri::command]
pub fn list_lanes(state: State<'_, AppState>, project_id: String) -> Result<Vec<Lane>, String> {
    state.store().lanes(project_id).map_err(map_err)
}

#[tauri::command]
pub fn create_lane(
    state: State<'_, AppState>,
    project_id: String,
    name: String,
    status: TaskStatus,
) -> Result<Lane, String> {
    state
        .store()
        .create_lane(project_id, name, status)
        .map_err(map_err)
}

#[tauri::command]
pub fn rename_lane(state: State<'_, AppState>, id: String, name: String) -> Result<Lane, String> {
    state.store().rename_lane(id, name).map_err(map_err)
}

#[tauri::command]
pub fn set_lane_status(
    state: State<'_, AppState>,
    id: String,
    status: TaskStatus,
) -> Result<Lane, String> {
    state.store().set_lane_status(id, status).map_err(map_err)
}

#[tauri::command]
pub fn move_lane(
    state: State<'_, AppState>,
    id: String,
    index: u32,
) -> Result<Vec<Lane>, String> {
    state.store().move_lane(id, index).map_err(map_err)
}

#[tauri::command]
pub fn delete_lane(
    state: State<'_, AppState>,
    id: String,
    move_tasks_to: String,
) -> Result<(), String> {
    state
        .store()
        .delete_lane(id, move_tasks_to)
        .map_err(map_err)
}

// ── Labels ──────────────────────────────────────────────────────────────────

#[tauri::command]
pub fn list_labels(
    state: State<'_, AppState>,
    project_id: String,
) -> Result<Vec<TaskLabel>, String> {
    state.store().labels(project_id).map_err(map_err)
}

#[tauri::command]
pub fn create_label(
    state: State<'_, AppState>,
    project_id: String,
    name: String,
    color: String,
) -> Result<TaskLabel, String> {
    state
        .store()
        .create_label(project_id, name, color)
        .map_err(map_err)
}

#[tauri::command]
pub fn update_label(state: State<'_, AppState>, label: TaskLabel) -> Result<TaskLabel, String> {
    state.store().update_label(label).map_err(map_err)
}

#[tauri::command]
pub fn delete_label(state: State<'_, AppState>, id: String) -> Result<(), String> {
    state.store().delete_label(id).map_err(map_err)
}

// ── Modules ─────────────────────────────────────────────────────────────────

#[tauri::command]
pub fn list_modules(
    state: State<'_, AppState>,
    project_id: String,
) -> Result<Vec<Module>, String> {
    state.store().modules(project_id).map_err(map_err)
}

#[tauri::command]
pub fn create_module(
    state: State<'_, AppState>,
    project_id: String,
    name: String,
    description: Option<String>,
) -> Result<Module, String> {
    state
        .store()
        .create_module(project_id, name, description.unwrap_or_default())
        .map_err(map_err)
}

#[tauri::command]
pub fn update_module(state: State<'_, AppState>, module: Module) -> Result<Module, String> {
    state.store().update_module(module).map_err(map_err)
}

#[tauri::command]
pub fn set_module_archived(
    state: State<'_, AppState>,
    id: String,
    archived: bool,
) -> Result<Module, String> {
    state
        .store()
        .set_module_archived(id, archived)
        .map_err(map_err)
}

#[tauri::command]
pub fn delete_module(state: State<'_, AppState>, id: String) -> Result<(), String> {
    state.store().delete_module(id).map_err(map_err)
}

// ── Pins & Cycles ───────────────────────────────────────────────────────────

#[tauri::command]
pub fn list_pins(state: State<'_, AppState>, project_id: String) -> Result<Vec<Pin>, String> {
    state.store().pins(project_id).map_err(map_err)
}

#[tauri::command]
pub fn pin_item(
    state: State<'_, AppState>,
    kind: PinKind,
    item_id: String,
) -> Result<Pin, String> {
    state.store().pin_item(kind, item_id).map_err(map_err)
}

#[tauri::command]
pub fn unpin_item(
    state: State<'_, AppState>,
    kind: PinKind,
    item_id: String,
) -> Result<(), String> {
    state.store().unpin_item(kind, item_id).map_err(map_err)
}

#[tauri::command]
pub fn move_pin(
    state: State<'_, AppState>,
    id: String,
    index: u32,
) -> Result<Vec<Pin>, String> {
    state.store().move_pin(id, index).map_err(map_err)
}

#[tauri::command]
pub fn list_cycles(state: State<'_, AppState>, project_id: String) -> Result<Vec<Cycle>, String> {
    state.store().cycles(project_id).map_err(map_err)
}
