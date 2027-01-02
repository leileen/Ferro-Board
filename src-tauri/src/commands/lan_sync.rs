use tauri::State;

use crate::lan_sync::{LanDiagnosticsDto, LanSyncStatusDto, PairedDeviceDto, PairingSessionDto};
use crate::settings;
use crate::state::AppState;

#[tauri::command]
pub fn get_lan_sync_status(state: State<'_, AppState>) -> LanSyncStatusDto {
    state.lan_sync.status()
}

#[tauri::command]
pub async fn start_lan_sync_hub(
    state: State<'_, AppState>,
    port: Option<u16>,
) -> Result<LanSyncStatusDto, String> {
    let target_port = port.unwrap_or_else(|| {
        state
            .settings
            .read()
            .map(|g| g.lan_sync.port)
            .unwrap_or(27443)
    });
    let status = state.lan_sync.start(target_port, true).await?;
    {
        let mut guard = state.settings.write().unwrap_or_else(|e| e.into_inner());
        guard.lan_sync.enabled = true;
        guard.lan_sync.port = status.port;
        let _ = settings::save_settings(&state.settings_path(), &guard);
    }
    Ok(status)
}

#[tauri::command]
pub fn stop_lan_sync_hub(state: State<'_, AppState>) -> LanSyncStatusDto {
    state.lan_sync.stop();
    {
        let mut guard = state.settings.write().unwrap_or_else(|e| e.into_inner());
        guard.lan_sync.enabled = false;
        let _ = settings::save_settings(&state.settings_path(), &guard);
    }
    state.lan_sync.status()
}

#[tauri::command]
pub fn create_lan_pairing_qr(
    state: State<'_, AppState>,
    allowed_vault_ids: Vec<String>,
    ttl_secs: Option<u64>,
) -> Result<PairingSessionDto, String> {
    state
        .lan_sync
        .create_pairing_qr(allowed_vault_ids, ttl_secs.unwrap_or(60))
}

#[tauri::command]
pub fn list_lan_paired_devices(state: State<'_, AppState>) -> Result<Vec<PairedDeviceDto>, String> {
    state.lan_sync.list_paired_devices()
}

#[tauri::command]
pub fn update_lan_device_vaults(
    state: State<'_, AppState>,
    device_id: String,
    allowed_vault_ids: Vec<String>,
) -> Result<bool, String> {
    state
        .lan_sync
        .update_device_vaults(&device_id, allowed_vault_ids)
}

#[tauri::command]
pub fn revoke_lan_device(
    state: State<'_, AppState>,
    device_id: String,
) -> Result<bool, String> {
    state.lan_sync.revoke_device(&device_id)
}

#[tauri::command]
pub fn get_lan_diagnostics(state: State<'_, AppState>) -> LanDiagnosticsDto {
    state.lan_sync.diagnostics()
}
