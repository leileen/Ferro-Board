use ferro_core::TableViewConfigRecord;
use tauri::State;

use crate::commands::map_err;
use crate::state::AppState;

#[tauri::command]
pub fn get_table_view_config(
    state: State<'_, AppState>,
    project_id: String,
) -> Result<Option<TableViewConfigRecord>, String> {
    let store = state.store();
    store.get_table_view_config(&project_id).map_err(map_err)
}

#[tauri::command]
pub fn save_table_view_config(
    state: State<'_, AppState>,
    project_id: String,
    config_json: String,
) -> Result<TableViewConfigRecord, String> {
    let store = state.store();
    store
        .save_table_view_config(&project_id, &config_json)
        .map_err(map_err)
}
