use std::fs;

use ferro_core::{
    ExternalImportFormat, ExternalImportPreview, ExternalImportResult, ImportMode, ImportSummary,
};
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

fn resolve_import_content(
    source_path: Option<String>,
    raw_content: Option<String>,
) -> Result<String, String> {
    if let Some(content) = raw_content {
        return Ok(content);
    }
    if let Some(path) = source_path {
        return fs::read_to_string(&path)
            .map_err(|e| format!("Failed to read import file: {e}"));
    }
    Err("No import source file or content provided.".to_string())
}

#[tauri::command]
pub fn preview_external_import(
    source_path: Option<String>,
    raw_content: Option<String>,
    format: Option<ExternalImportFormat>,
) -> Result<ExternalImportPreview, String> {
    let content = resolve_import_content(source_path, raw_content)?;
    ferro_core::preview_external_import(&content, format.unwrap_or_default()).map_err(map_err)
}

#[tauri::command]
pub fn execute_external_import(
    state: State<'_, AppState>,
    target_project_id: Option<String>,
    new_project_name: Option<String>,
    source_path: Option<String>,
    raw_content: Option<String>,
    format: Option<ExternalImportFormat>,
) -> Result<ExternalImportResult, String> {
    let content = resolve_import_content(source_path, raw_content)?;
    let resolved_project_id = match (
        target_project_id.filter(|s| !s.trim().is_empty()),
        new_project_name.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()),
    ) {
        (Some(id), _) => id,
        (None, Some(name)) => {
            state
                .store
                .create_project(name)
                .map_err(map_err)?
                .id
        }
        (None, None) => {
            return Err("Select an existing project or enter a name for a new project.".to_string());
        }
    };

    ferro_core::execute_external_import(
        &state.store,
        &resolved_project_id,
        &content,
        format.unwrap_or_default(),
    )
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
