use ferro_core::connector::app::{
    ConnectorAnswer, ConnectorInfo, ConnectorProjectInfo, ConnectorProposal,
};
use tauri::State;

use crate::commands::map_err;
use crate::state::AppState;

#[tauri::command]
pub fn list_connectors(state: State<'_, AppState>) -> Result<Vec<ConnectorInfo>, String> {
    state.connectors().list().map_err(map_err)
}

#[tauri::command]
pub fn inspect_connector(
    state: State<'_, AppState>,
    folder: String,
) -> Result<ConnectorProposal, String> {
    state.connectors().inspect(folder).map_err(map_err)
}

#[tauri::command]
pub fn add_connector(
    state: State<'_, AppState>,
    folder: String,
) -> Result<ConnectorInfo, String> {
    state.connectors().add(folder).map_err(map_err)
}

#[tauri::command]
pub fn remove_connector(state: State<'_, AppState>, id: String) -> Result<String, String> {
    state.connectors().remove(id).map_err(map_err)
}

#[tauri::command]
pub fn reset_connector(state: State<'_, AppState>, id: String) -> Result<String, String> {
    state.connectors().reset(id).map_err(map_err)
}

#[tauri::command]
pub fn set_connector_enabled(
    state: State<'_, AppState>,
    id: String,
    enabled: bool,
    project_id: Option<String>,
) -> Result<(), String> {
    state
        .connectors()
        .set_enabled(id, enabled, project_id)
        .map_err(map_err)
}

#[tauri::command]
pub fn set_connector_value(
    state: State<'_, AppState>,
    id: String,
    key: String,
    value_json: Option<String>,
    project_id: Option<String>,
) -> Result<(), String> {
    state
        .connectors()
        .set_value(id, key, value_json, project_id)
        .map_err(map_err)
}

#[tauri::command]
pub fn set_connector_every(
    state: State<'_, AppState>,
    id: String,
    every: Option<String>,
) -> Result<(), String> {
    state.connectors().set_every(id, every).map_err(map_err)
}

#[tauri::command]
pub fn connector_project_info(
    state: State<'_, AppState>,
    id: String,
    project_id: String,
) -> Result<ConnectorProjectInfo, String> {
    state.connectors().project(id, project_id).map_err(map_err)
}

#[tauri::command]
pub fn run_connector_now(state: State<'_, AppState>, id: String) -> Result<(), String> {
    state.connectors().run_now(id).map_err(map_err)
}

#[tauri::command]
pub fn stop_connector_run(state: State<'_, AppState>, id: String) {
    state.connectors().stop_run(id);
}

#[tauri::command]
pub fn check_connector(
    state: State<'_, AppState>,
    id: String,
) -> Result<ConnectorAnswer, String> {
    state.connectors().check(id).map_err(map_err)
}

#[tauri::command]
pub fn run_connector_action(
    state: State<'_, AppState>,
    id: String,
    action: String,
    input: Option<String>,
) -> Result<ConnectorAnswer, String> {
    state
        .connectors()
        .run_action(id, action, input)
        .map_err(map_err)
}

#[tauri::command]
pub fn connector_log(state: State<'_, AppState>, id: String) -> Result<String, String> {
    state.connectors().log(id).map_err(map_err)
}
