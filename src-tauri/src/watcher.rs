use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use ferro_core::ProjectStore;
use serde::Serialize;
use tauri::{AppHandle, Emitter};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DbChangedPayload {
    pub data_version: i64,
    pub timestamp: u64,
}

pub fn spawn_db_watcher(
    app_handle: AppHandle,
    store: Arc<ProjectStore>,
    background_paused: Arc<AtomicBool>,
) -> Arc<AtomicBool> {
    let stop = Arc::new(AtomicBool::new(false));
    let stop_flag = Arc::clone(&stop);

    let _ = thread::Builder::new()
        .name("ferro-db-watcher".into())
        .spawn(move || {
            let mut last_version = store.data_version().ok();

            while !stop_flag.load(Ordering::Relaxed) {
                thread::sleep(Duration::from_secs(1));
                if stop_flag.load(Ordering::Relaxed) {
                    break;
                }
                if background_paused.load(Ordering::Relaxed) {
                    continue;
                }

                if let Ok(current) = store.data_version() {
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
