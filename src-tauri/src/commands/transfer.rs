use std::fs;

use ferro_core::{ImportMode, ImportSummary};
use tauri::State;

use crate::backup::{self, BackupEntry};
use crate::commands::map_err;
use crate::platform::{self, CliPathStatus};
use crate::state::AppState;

#[tauri::command]
pub fn list_backups(state: State<'_, AppState>) -> Result<Vec<BackupEntry>, String> {
    backup::list_backups(&state.backups_dir())
}

#[tauri::command]
pub fn run_backup_now(
    state: State<'_, AppState>,
    include_attachments: Option<bool>,
) -> Result<BackupEntry, String> {
    backup::run_backup_now(
        &state.store,
        &state.backups_dir(),
        include_attachments.unwrap_or(true),
    )
}

#[tauri::command]
pub fn open_backups_folder(state: State<'_, AppState>) -> Result<(), String> {
    let dir = state.backups_dir();
    fs::create_dir_all(&dir).map_err(|e| format!("Failed to create backups folder: {e}"))?;
    platform::reveal_in_file_manager(&dir.to_string_lossy())
}

#[tauri::command]
pub fn export_json_to_file(
    state: State<'_, AppState>,
    destination: String,
) -> Result<(), String> {
    let json = state.store.export_json().map_err(map_err)?;
    fs::write(&destination, json.as_bytes()).map_err(|e| format!("Failed to write export file: {e}"))
}

#[tauri::command]
pub fn export_project_json_to_file(
    state: State<'_, AppState>,
    project_id: String,
    destination: String,
) -> Result<(), String> {
    let json = state
        .store
        .export_project_json(project_id)
        .map_err(map_err)?;
    fs::write(&destination, json.as_bytes()).map_err(|e| format!("Failed to write export file: {e}"))
}

#[tauri::command]
pub fn import_json_from_file(
    state: State<'_, AppState>,
    source: String,
    mode: ImportMode,
) -> Result<ImportSummary, String> {
    let json =
        fs::read_to_string(&source).map_err(|e| format!("Failed to read import file: {e}"))?;
    state.store.import_json(json, mode).map_err(map_err)
}

#[tauri::command]
pub fn import_external_from_file(
    state: State<'_, AppState>,
    project_id: String,
    source: String,
) -> Result<i64, String> {
    let content =
        fs::read_to_string(&source).map_err(|e| format!("Failed to read import file: {e}"))?;
    state
        .store
        .import_external(project_id, content)
        .map_err(map_err)
}

#[tauri::command]
pub fn get_cli_path_status() -> CliPathStatus {
    platform::get_cli_path_status()
}

#[tauri::command]
pub fn set_cli_path_installed(enabled: bool) -> Result<CliPathStatus, String> {
    platform::set_cli_path_installed(enabled)
}
