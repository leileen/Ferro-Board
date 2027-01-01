use ferro_core::Cycle;
use tauri::State;

use crate::commands::map_err;
use crate::state::AppState;

#[tauri::command]
pub fn create_cycle(
    state: State<'_, AppState>,
    project_id: String,
    name: String,
    start_date: String,
    end_date: String,
) -> Result<Cycle, String> {
    state
        .store()
        .create_cycle(project_id, name, start_date, end_date)
        .map_err(map_err)
}

#[tauri::command]
pub fn update_cycle(state: State<'_, AppState>, cycle: Cycle) -> Result<Cycle, String> {
    state.store().update_cycle(cycle).map_err(map_err)
}

#[tauri::command]
pub fn delete_cycle(state: State<'_, AppState>, id: String) -> Result<(), String> {
    state.store().delete_cycle(id).map_err(map_err)
}
