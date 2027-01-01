use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, State};

use crate::state::AppState;
use crate::util::emit_state_changed;
use crate::widget::{self, WidgetStatusDto};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FocusSyncPayload {
    pub source: String,
    pub task_id: Option<String>,
    pub phase: String,
    pub status: String,
    pub remaining_seconds: i64,
    pub work_minutes: i64,
    pub break_minutes: i64,
    pub timestamp: u64,
}

#[tauri::command]
pub fn get_widget_status(app: AppHandle) -> WidgetStatusDto {
    widget::status(&app)
}

#[tauri::command]
pub async fn show_widget_window(app: AppHandle) -> Result<(), String> {
    widget::show_widget(&app)
}

#[tauri::command]
pub fn hide_widget_window(app: AppHandle) -> Result<(), String> {
    widget::hide_widget(&app);
    Ok(())
}

#[tauri::command]
pub async fn toggle_widget_window(app: AppHandle) -> Result<bool, String> {
    widget::toggle_widget(&app)
}

#[tauri::command]
pub fn set_widget_always_on_top(app: AppHandle, enabled: bool) -> Result<(), String> {
    widget::set_always_on_top(&app, enabled)
}

#[tauri::command]
pub fn broadcast_state_change(
    app: AppHandle,
    state: State<'_, AppState>,
    source: String,
    reason: String,
) -> Result<(), String> {
    emit_state_changed(&app, &state.store(), &source, &reason);
    Ok(())
}

#[tauri::command]
pub fn broadcast_focus_state(app: AppHandle, payload: FocusSyncPayload) -> Result<(), String> {
    let _ = app.emit("ferro:focus-sync", &payload);
    Ok(())
}
