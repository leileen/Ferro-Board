use std::fs;
use std::io::Write;
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

use ferro_core::ProjectStore;
use serde::Serialize;
use tauri::{AppHandle, Emitter};

use crate::watcher::DbChangedPayload;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StateChangedPayload {
    pub source: String,
    pub reason: String,
    pub data_version: i64,
    pub timestamp: u64,
}

pub fn now_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

pub fn write_bytes_atomic(path: &Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(parent) = path.parent()
        && !parent.as_os_str().is_empty()
    {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create directory {}: {e}", parent.display()))?;
    }
    let tmp_name = format!(
        "{}.tmp",
        path.file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("ferro-data")
    );
    let tmp_path = path.with_file_name(tmp_name);
    {
        let mut file = fs::File::create(&tmp_path)
            .map_err(|e| format!("Failed to create temp file {}: {e}", tmp_path.display()))?;
        file.write_all(bytes)
            .map_err(|e| format!("Failed to write temp file {}: {e}", tmp_path.display()))?;
        file.sync_all()
            .map_err(|e| format!("Failed to flush temp file {}: {e}", tmp_path.display()))?;
    }
    if let Err(err) = fs::rename(&tmp_path, path) {
        // Windows fallback when destination already exists or is transiently held
        let _ = fs::remove_file(path);
        fs::rename(&tmp_path, path).map_err(|_| {
            let _ = fs::remove_file(&tmp_path);
            format!("Failed to commit file {}: {err}", path.display())
        })?;
    }
    Ok(())
}

pub fn write_json_atomic<T: Serialize>(path: &Path, value: &T) -> Result<(), String> {
    let json = serde_json::to_string_pretty(value)
        .map_err(|e| format!("Failed to serialize JSON for {}: {e}", path.display()))?;
    write_bytes_atomic(path, json.as_bytes())
}

pub fn read_json_or_default<T>(path: &Path) -> Result<T, String>
where
    T: serde::de::DeserializeOwned + Default,
{
    if !path.exists() {
        return Ok(T::default());
    }
    let raw = fs::read_to_string(path)
        .map_err(|e| format!("Failed to read {}: {e}", path.display()))?;
    let clean = raw.trim_start_matches('\u{feff}');
    serde_json::from_str::<T>(clean)
        .map_err(|e| format!("Failed to parse {}: {e}", path.display()))
}

pub fn emit_state_changed(app: &AppHandle, store: &ProjectStore, source: &str, reason: &str) {
    let data_version = store.data_version().unwrap_or(0);
    let timestamp = now_millis();
    let _ = app.emit(
        "db:changed",
        DbChangedPayload {
            data_version,
            timestamp,
        },
    );
    let _ = app.emit(
        "ferro:state-changed",
        StateChangedPayload {
            source: source.to_string(),
            reason: reason.to_string(),
            data_version,
            timestamp,
        },
    );
}
