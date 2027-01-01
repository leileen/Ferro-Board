use tauri::{AppHandle, State};

use crate::state::AppState;
use crate::sync_engine::{self, SyncRunSummary, SyncStatusDto};
use crate::util::emit_state_changed;

#[tauri::command]
pub fn get_sync_status(state: State<'_, AppState>) -> Result<SyncStatusDto, String> {
    let snap = state.vault_snapshot();
    sync_engine::build_status_for_vault(
        &snap.vault_id,
        &snap.store,
        &snap.root_dir.join("sync-state.json"),
    )
}

#[tauri::command]
pub fn configure_sync(
    state: State<'_, AppState>,
    folder_path: Option<String>,
    enabled: bool,
    e2e_enabled: bool,
) -> Result<SyncStatusDto, String> {
    let snap = state.vault_snapshot();
    let path = snap.root_dir.join("sync-state.json");
    let mut cfg = sync_engine::load_sync_state(&path)?;
    // Take a WAL-safe backup before enabling sync for the very first time.
    if enabled && !cfg.enabled && cfg.last_synced_at.is_none() {
        let _ = crate::backup::run_sqlite_backup(&snap.store, &snap.backups_dir, "pre-sync");
    }
    cfg.folder_path = folder_path
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    cfg.enabled = enabled;
    cfg.e2e_enabled = e2e_enabled;
    sync_engine::save_sync_state(&path, &cfg)?;
    sync_engine::build_status_for_vault(&snap.vault_id, &snap.store, &path)
}

#[tauri::command]
pub fn set_sync_passphrase(state: State<'_, AppState>, passphrase: String) -> Result<(), String> {
    sync_engine::save_passphrase_for_vault(&state.active_vault_id(), &passphrase)
}

#[tauri::command]
pub fn clear_sync_passphrase(state: State<'_, AppState>) -> Result<(), String> {
    sync_engine::delete_passphrase_for_vault(&state.active_vault_id())
}

#[tauri::command]
pub fn sync_now(app: AppHandle, state: State<'_, AppState>) -> Result<SyncRunSummary, String> {
    let snap = state.vault_snapshot();
    let summary = sync_engine::sync_once_with_passphrase_for_vault(
        &snap.vault_id,
        &snap.store,
        &snap.root_dir.join("sync-state.json"),
        &state.is_syncing,
        None,
    )?;
    if summary.applied_lines > 0 {
        emit_state_changed(&app, &snap.store, "sync", "manual_sync");
    }
    Ok(summary)
}
