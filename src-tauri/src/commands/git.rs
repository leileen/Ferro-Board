use ferro_core::CommitDetails;
use serde::Serialize;
use tauri::State;

use crate::commands::map_err;
use crate::state::AppState;

#[derive(Debug, Clone, Serialize)]
pub struct GitCommitDto {
    pub id: String,
    pub timestamp: String,
}

#[tauri::command]
pub fn project_repository(
    state: State<'_, AppState>,
    project_id: String,
) -> Result<Option<String>, String> {
    state.store.project_repository(project_id).map_err(map_err)
}

#[tauri::command]
pub fn set_project_repository(
    state: State<'_, AppState>,
    project_id: String,
    path: Option<String>,
) -> Result<(), String> {
    state
        .store
        .set_project_repository(project_id, path)
        .map_err(map_err)
}

#[tauri::command]
pub fn resolve_commit(
    state: State<'_, AppState>,
    project_id: String,
    id: String,
) -> Result<GitCommitDto, String> {
    let commit = state.store.resolve_commit(project_id, id).map_err(map_err)?;
    Ok(GitCommitDto {
        id: commit.id,
        timestamp: commit.timestamp,
    })
}

#[tauri::command]
pub fn commit_details(
    state: State<'_, AppState>,
    project_id: String,
    id: String,
) -> Result<CommitDetails, String> {
    state.store.commit_details(project_id, id).map_err(map_err)
}
