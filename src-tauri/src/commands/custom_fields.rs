use std::collections::HashMap;

use ferro_core::{CustomFieldDef, CustomFieldValue, FerroDomainEvent};
use tauri::State;

use crate::commands::map_err;
use crate::state::AppState;

#[tauri::command]
pub fn list_custom_field_defs(
    state: State<'_, AppState>,
    project_id: String,
) -> Result<Vec<CustomFieldDef>, String> {
    let store = state.vault_store();
    store.list_custom_field_defs(&project_id).map_err(map_err)
}

#[tauri::command]
pub fn upsert_custom_field_def(
    state: State<'_, AppState>,
    def: CustomFieldDef,
) -> Result<CustomFieldDef, String> {
    let store = state.vault_store();
    store.upsert_custom_field_def(def).map_err(map_err)
}

#[tauri::command]
pub fn delete_custom_field_def(
    state: State<'_, AppState>,
    field_id: String,
) -> Result<(), String> {
    let store = state.vault_store();
    store.delete_custom_field_def(&field_id).map_err(map_err)
}

#[tauri::command]
pub fn get_custom_fields_for_tasks(
    state: State<'_, AppState>,
    task_ids: Vec<String>,
) -> Result<HashMap<String, Vec<CustomFieldValue>>, String> {
    let store = state.vault_store();
    store.get_custom_fields_for_tasks(&task_ids).map_err(map_err)
}

#[tauri::command]
pub fn set_custom_field_value(
    state: State<'_, AppState>,
    task_id: String,
    field_id: String,
    value_text: Option<String>,
    value_num: Option<f64>,
    value_json: Option<String>,
) -> Result<CustomFieldValue, String> {
    let store = state.vault_store();
    let saved = store
        .set_custom_field_value(&task_id, &field_id, value_text, value_num, value_json)
        .map_err(map_err)?;
    state.event_bus.publish(FerroDomainEvent::TaskUpdated {
        task_id,
        fields: vec![format!("custom_field:{field_id}")],
    });
    Ok(saved)
}

#[tauri::command]
pub fn delete_custom_field_value(
    state: State<'_, AppState>,
    task_id: String,
    field_id: String,
) -> Result<(), String> {
    let store = state.vault_store();
    store
        .delete_custom_field_value(&task_id, &field_id)
        .map_err(map_err)
}
