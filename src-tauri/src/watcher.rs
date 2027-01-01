use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tauri::{AppHandle, Emitter};

use crate::vault::{VaultHandle, snapshot_vault};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DbChangedPayload {
    pub data_version: i64,
    pub timestamp: u64,
}

pub fn spawn_db_watcher(
    app_handle: AppHandle,
    vault: VaultHandle,
    background_paused: Arc<AtomicBool>,
) -> Arc<AtomicBool> {
    let stop = Arc::new(AtomicBool::new(false));
    let stop_flag = Arc::clone(&stop);

    let _ = thread::Builder::new()
        .name("ferro-db-watcher".into())
        .spawn(move || {
            let mut last_vault_id = String::new();
            let mut last_version: Option<i64> = None;

            while !stop_flag.load(Ordering::Relaxed) {
                thread::sleep(Duration::from_secs(1));
                if stop_flag.load(Ordering::Relaxed) {
                    break;
                }
                if background_paused.load(Ordering::Relaxed) {
                    continue;
                }

                let snap = snapshot_vault(&vault);
                if snap.vault_id != last_vault_id {
                    last_vault_id = snap.vault_id;
                    last_version = snap.store.data_version().ok();
                    continue;
                }

                if let Ok(current) = snap.store.data_version() {
                    let changed = match last_version {
                        Some(prev) => prev != current,
                        None => false,
                    };
                    last_version = Some(current);

                    if changed {
                        let timestamp = SystemTime::now()
                            .duration_since(UNIX_EPOCH)
                            .map(|d| d.as_millis() as u64)
                            .unwrap_or(0);
                        let _ = app_handle.emit(
                            "db:changed",
                            DbChangedPayload {
                                data_version: current,
                                timestamp,
                            },
                        );
                    }
                }
            }
        });

    stop
}
