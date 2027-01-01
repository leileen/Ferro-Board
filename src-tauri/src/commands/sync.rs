use tauri::{AppHandle, State};

use crate::state::AppState;
use crate::sync_engine::{self, SyncRunSummary, SyncStatusDto};
use crate::util::emit_state_changed;

#[tauri::command]
pub fn get_sync_status(state: State<'_, AppState>) -> Result<SyncStatusDto, String> {
    sync_engine::build_status(&state.store, &state.sync_state_path())
}

#[tauri::command]
pub fn configure_sync(
    state: State<'_, AppState>,
    folder_path: Option<String>,
    enabled: bool,
    e2e_enabled: bool,
) -> Result<SyncStatusDto, String> {
    let path = state.sync_state_path();
    let mut cfg = sync_engine::load_sync_state(&path)?;
    // Take a WAL-safe backup before enabling sync for the very first time.
    if enabled && !cfg.enabled && cfg.last_synced_at.is_none() {
        let _ = crate::backup::run_sqlite_backup(&state.store, &state.backups_dir(), "pre-sync");
    }
    cfg.folder_path = folder_path
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    cfg.enabled = enabled;
    cfg.e2e_enabled = e2e_enabled;
    sync_engine::save_sync_state(&path, &cfg)?;
    sync_engine::build_status(&state.store, &path)
}

#[tauri::command]
pub fn set_sync_passphrase(passphrase: String) -> Result<(), String> {
    sync_engine::save_passphrase(&passphrase)
}

#[tauri::command]
pub fn clear_sync_passphrase() -> Result<(), String> {
    sync_engine::delete_passphrase()
}

#[tauri::command]
pub fn sync_now(app: AppHandle, state: State<'_, AppState>) -> Result<SyncRunSummary, String> {
    let summary = sync_engine::sync_once_with_passphrase(
        &state.store,
        &state.sync_state_path(),
        &state.is_syncing,
        None,
    )?;
    if summary.applied_lines > 0 {
        emit_state_changed(&app, &state.store, "sync", "manual_sync");
    }
    Ok(summary)
}
