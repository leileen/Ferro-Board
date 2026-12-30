use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use ferro_core::ProjectStore;
use serde::Serialize;

pub const MAX_BACKUPS: usize = 14;
const CHECK_INTERVAL: Duration = Duration::from_secs(60 * 60);
const ONE_DAY_MILLIS: u64 = 24 * 60 * 60 * 1000;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupEntry {
    pub filename: String,
    pub path: String,
    pub size_bytes: u64,
    pub modified_at: u64,
}

fn now_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn timestamp_slug() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    // Civil date conversion (Howard Hinnant's algorithm) so we need no chrono dependency.
    let days = (secs / 86_400) as i64;
    let tod = secs % 86_400;
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = if m <= 2 { y + 1 } else { y };
    let hour = tod / 3600;
    let min = (tod % 3600) / 60;
    let sec = tod % 60;
    format!("{year:04}-{m:02}-{d:02}T{hour:02}-{min:02}-{sec:02}")
}

pub fn list_backups(backups_dir: &Path) -> Result<Vec<BackupEntry>, String> {
    if !backups_dir.exists() {
        return Ok(Vec::new());
    }
    let mut entries = Vec::new();
    for item in fs::read_dir(backups_dir).map_err(|e| format!("Failed to read backups dir: {e}"))? {
        let item = item.map_err(|e| e.to_string())?;
        let path = item.path();
        if path.extension().and_then(|e| e.to_str()) != Some("json") {
            continue;
        }
        let meta = match item.metadata() {
            Ok(m) if m.is_file() => m,
            _ => continue,
        };
        let modified_at = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);
        let filename = path
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default();
        entries.push(BackupEntry {
            filename,
            path: path.to_string_lossy().into_owned(),
            size_bytes: meta.len(),
            modified_at,
        });
    }
    entries.sort_by(|a, b| b.filename.cmp(&a.filename));
    Ok(entries)
}

pub fn prune_backups(backups_dir: &Path, keep: usize) {
    let Ok(entries) = list_backups(backups_dir) else {
        return;
    };
    for old in entries.into_iter().skip(keep) {
        let _ = fs::remove_file(old.path);
    }
}

pub fn run_backup_now(
    store: &ProjectStore,
    backups_dir: &Path,
    include_attachments: bool,
) -> Result<BackupEntry, String> {
    let json = store.export_json().map_err(|e| e.to_string())?;
    fs::create_dir_all(backups_dir).map_err(|e| format!("Failed to create backups dir: {e}"))?;

    let base_slug = timestamp_slug();
    let mut path = backups_dir.join(format!("FerroBoard {base_slug}.json"));
    let mut suffix = 1u32;
    while path.exists() {
        path = backups_dir.join(format!("FerroBoard {base_slug}-{suffix:03}.json"));
        suffix += 1;
    }
    let temp = path.with_extension("json.tmp");
    fs::write(&temp, json.as_bytes()).map_err(|e| format!("Failed to write backup: {e}"))?;
    fs::rename(&temp, &path).map_err(|e| format!("Failed to finalize backup: {e}"))?;

    let meta = fs::metadata(&path).map_err(|e| e.to_string())?;
    let modified_at = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or_else(now_millis);

    prune_backups(backups_dir, MAX_BACKUPS);

    // Best-effort attachment backup (non-fatal if store is in-memory or has none).
    let _ = store.back_up_attachments(include_attachments);

    Ok(BackupEntry {
        filename: path
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default(),
        path: path.to_string_lossy().into_owned(),
        size_bytes: meta.len(),
        modified_at,
    })
}

pub fn is_backup_due(store: &ProjectStore, backups_dir: &Path) -> bool {
    let has_projects = store
        .projects(true)
        .map(|p| !p.is_empty())
        .unwrap_or(false);
    if !has_projects {
        return false;
    }
    match list_backups(backups_dir) {
        Ok(entries) => match entries.first() {
            Some(latest) => now_millis().saturating_sub(latest.modified_at) >= ONE_DAY_MILLIS,
            None => true,
        },
        Err(_) => false,
    }
}

pub fn spawn_backup_scheduler(
    store: Arc<ProjectStore>,
    backups_dir: PathBuf,
) -> Arc<AtomicBool> {
    let stop = Arc::new(AtomicBool::new(false));
    let stop_flag = Arc::clone(&stop);

    let _ = thread::Builder::new()
        .name("ferro-backup-scheduler".into())
        .spawn(move || {
            // Short initial delay so startup stays snappy
            thread::sleep(Duration::from_secs(10));
            while !stop_flag.load(Ordering::Relaxed) {
                if is_backup_due(&store, &backups_dir) {
                    let _ = run_backup_now(&store, &backups_dir, true);
                }
                // Sleep in 1s chunks so app shutdown exits promptly
                let mut elapsed = Duration::ZERO;
                while elapsed < CHECK_INTERVAL && !stop_flag.load(Ordering::Relaxed) {
                    thread::sleep(Duration::from_secs(1));
                    elapsed += Duration::from_secs(1);
                }
            }
        });

    stop
}
