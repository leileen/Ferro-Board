use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use ferro_core::ProjectStore;
use serde::{Deserialize, Serialize};
use tauri::AppHandle;

use crate::state::AppState;
use crate::util::{emit_state_changed, read_json_or_default, write_json_atomic};

pub const MAX_BACKUPS: usize = 14;
const CHECK_INTERVAL: Duration = Duration::from_secs(60 * 60);
const ONE_DAY_MILLIS: u64 = 24 * 60 * 60 * 1000;
const META_FILENAME: &str = "backups-meta.json";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupMeta {
    pub timestamp: u64,
    pub size_bytes: u64,
    pub project_count: usize,
    pub task_count: usize,
    pub reason: String,
    #[serde(default = "default_sqlite_format")]
    pub format: String,
}

fn default_sqlite_format() -> String {
    "sqlite".to_string()
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupEntry {
    pub filename: String,
    pub path: String,
    pub size_bytes: u64,
    pub modified_at: u64,
    pub format: String,
    pub project_count: usize,
    pub task_count: usize,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreResult {
    pub restored_from: String,
    pub pre_restore_backup: String,
    pub project_count: usize,
    pub task_count: usize,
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

fn meta_path(backups_dir: &Path) -> PathBuf {
    backups_dir.join(META_FILENAME)
}

fn load_meta_map(backups_dir: &Path) -> HashMap<String, BackupMeta> {
    read_json_or_default(&meta_path(backups_dir)).unwrap_or_default()
}

fn save_meta_map(backups_dir: &Path, map: &HashMap<String, BackupMeta>) {
    let _ = write_json_atomic(&meta_path(backups_dir), map);
}

pub fn list_backups(backups_dir: &Path) -> Result<Vec<BackupEntry>, String> {
    if !backups_dir.exists() {
        return Ok(Vec::new());
    }
    let meta_map = load_meta_map(backups_dir);
    let mut entries = Vec::new();
    for item in fs::read_dir(backups_dir).map_err(|e| format!("Failed to read backups dir: {e}"))? {
        let item = item.map_err(|e| e.to_string())?;
        let path = item.path();
        let filename = path
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default();
        if filename == META_FILENAME {
            continue;
        }
        let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("");
        if ext != "sqlite" && ext != "json" {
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
        let stored = meta_map.get(&filename);
        let format = stored
            .map(|m| m.format.clone())
            .unwrap_or_else(|| ext.to_string());
        entries.push(BackupEntry {
            filename,
            path: path.to_string_lossy().into_owned(),
            size_bytes: meta.len(),
            modified_at: stored.map(|m| m.timestamp).unwrap_or(modified_at),
            format,
            project_count: stored.map(|m| m.project_count).unwrap_or(0),
            task_count: stored.map(|m| m.task_count).unwrap_or(0),
            reason: stored
                .map(|m| m.reason.clone())
                .unwrap_or_else(|| if ext == "json" { "legacy-json".to_string() } else { "manual".to_string() }),
        });
    }
    entries.sort_by(|a, b| b.modified_at.cmp(&a.modified_at).then_with(|| b.filename.cmp(&a.filename)));
    Ok(entries)
}

pub fn prune_backups(backups_dir: &Path, keep: usize) {
    let Ok(entries) = list_backups(backups_dir) else {
        return;
    };
    let mut meta_map = load_meta_map(backups_dir);
    let mut dirty = false;
    for old in entries.into_iter().skip(keep) {
        let _ = fs::remove_file(&old.path);
        if meta_map.remove(&old.filename).is_some() {
            dirty = true;
        }
    }
    if dirty {
        save_meta_map(backups_dir, &meta_map);
    }
}

/// WAL-safe SQLite snapshot via `VACUUM INTO` (non-blocking, consistent point-in-time copy).
pub fn run_sqlite_backup(
    store: &ProjectStore,
    backups_dir: &Path,
    reason: &str,
) -> Result<BackupEntry, String> {
    fs::create_dir_all(backups_dir).map_err(|e| format!("Failed to create backups dir: {e}"))?;

    let safe_reason: String = reason
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '-' { c.to_ascii_lowercase() } else { '-' })
        .collect();
    let slug = timestamp_slug();
    let mut path = backups_dir.join(format!("FerroBoard-{slug}-{safe_reason}.sqlite"));
    let mut suffix = 1u32;
    while path.exists() {
        path = backups_dir.join(format!("FerroBoard-{slug}-{safe_reason}-{suffix:03}.sqlite"));
        suffix += 1;
    }

    store.vacuum_into(&path).map_err(|e| format!("VACUUM INTO backup failed: {e}"))?;

    let meta = fs::metadata(&path).map_err(|e| e.to_string())?;
    let project_count = store.projects(true).map(|p| p.len()).unwrap_or(0);
    let task_count = store.all_tasks_including_archived().map(|t| t.len()).unwrap_or(0);
    let now = now_millis();
    let filename = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();

    let mut meta_map = load_meta_map(backups_dir);
    meta_map.insert(
        filename.clone(),
        BackupMeta {
            timestamp: now,
            size_bytes: meta.len(),
            project_count,
            task_count,
            reason: reason.to_string(),
            format: "sqlite".to_string(),
        },
    );
    save_meta_map(backups_dir, &meta_map);

    prune_backups(backups_dir, MAX_BACKUPS);

    Ok(BackupEntry {
        filename,
        path: path.to_string_lossy().into_owned(),
        size_bytes: meta.len(),
        modified_at: now,
        format: "sqlite".to_string(),
        project_count,
        task_count,
        reason: reason.to_string(),
    })
}

/// Legacy wrapper kept for existing callers/tests; uses `VACUUM INTO` SQLite snapshot.
pub fn run_backup_now(
    store: &ProjectStore,
    backups_dir: &Path,
    include_attachments: bool,
) -> Result<BackupEntry, String> {
    let entry = run_sqlite_backup(store, backups_dir, "manual")?;
    if include_attachments {
        let _ = store.back_up_attachments(true);
    }
    Ok(entry)
}

/// 7-step atomic WAL-safe restore procedure (core logic, testable without Tauri AppHandle).
pub fn restore_sqlite_backup_core(
    store: &ProjectStore,
    db_path: &Path,
    backups_dir: &Path,
    backup_path: &Path,
    background_paused: &AtomicBool,
    pause_extra: impl FnOnce(),
    resume_extra: impl FnOnce(),
) -> Result<RestoreResult, String> {
    if !backup_path.exists() || !backup_path.is_file() {
        return Err(format!("Backup file not found: {}", backup_path.display()));
    }

    // Step 1: Verify source backup integrity before touching anything live.
    let checks = ProjectStore::check_sqlite_file_integrity(backup_path)
        .map_err(|e| format!("Failed to inspect backup file: {e}"))?;
    if checks.len() != 1 || !checks[0].eq_ignore_ascii_case("ok") {
        return Err(format!(
            "Backup integrity check failed — restore aborted: {}",
            checks.join("; ")
        ));
    }

    // Step 2: Pause Sync, Watcher, Automations, and Connectors.
    background_paused.store(true, Ordering::SeqCst);
    pause_extra();

    struct ResumeGuard<'a, F: FnOnce()> {
        paused: &'a AtomicBool,
        resume: Option<F>,
    }
    impl<'a, F: FnOnce()> Drop for ResumeGuard<'a, F> {
        fn drop(&mut self) {
            self.paused.store(false, Ordering::SeqCst);
            if let Some(f) = self.resume.take() {
                f();
            }
        }
    }
    let _guard = ResumeGuard {
        paused: background_paused,
        resume: Some(resume_extra),
    };

    // Step 3: Snapshot current live DB as pre-restore safety net.
    let pre_restore = run_sqlite_backup(store, backups_dir, "pre-restore")?;
    let pre_restore_path = PathBuf::from(&pre_restore.path);

    // Steps 4, 5, 6: Close live pool, delete stale -wal/-shm, atomically swap file, reopen pool.
    store
        .replace_database_file(backup_path, db_path, &pre_restore_path)
        .map_err(|e| format!("Database restore failed: {e}"))?;

    let project_count = store.projects(true).map(|p| p.len()).unwrap_or(0);
    let task_count = store.all_tasks_including_archived().map(|t| t.len()).unwrap_or(0);

    Ok(RestoreResult {
        restored_from: backup_path
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default(),
        pre_restore_backup: pre_restore.filename,
        project_count,
        task_count,
    })
}

/// Full 7-step restore wired to Tauri AppHandle (clears pending hard-deletes & emits `ferro:state-changed`).
pub fn restore_backup_7_steps(
    app: &AppHandle,
    state: &AppState,
    backup_filename_or_path: &str,
) -> Result<RestoreResult, String> {
    let backups_dir = state.backups_dir();
    let candidate = PathBuf::from(backup_filename_or_path);
    let backup_path = if candidate.is_absolute() {
        candidate
    } else {
        backups_dir.join(backup_filename_or_path)
    };

    let result = restore_sqlite_backup_core(
        &state.store(),
        &state.db_path(),
        &backups_dir,
        &backup_path,
        &state.background_paused,
        || {
            state.connectors().stop();
        },
        || {
            state.connectors().start();
        },
    )?;

    if let Ok(mut pending) = state.pending_hard_deletes.lock() {
        pending.clear();
    }

    // Step 7: Notify all windows (`main`, `widget`, `quick-capture`, `companion`).
    emit_state_changed(app, &state.store(), "main", "backup_restored");
    Ok(result)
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
    vault: crate::vault::VaultHandle,
    background_paused: Arc<AtomicBool>,
) -> Arc<AtomicBool> {
    let stop = Arc::new(AtomicBool::new(false));
    let stop_flag = Arc::clone(&stop);

    let _ = thread::Builder::new()
        .name("ferro-backup-scheduler".into())
        .spawn(move || {
            thread::sleep(Duration::from_secs(10));
            while !stop_flag.load(Ordering::Relaxed) {
                if !background_paused.load(Ordering::Relaxed) {
                    let snap = crate::vault::snapshot_vault(&vault);
                    if is_backup_due(&snap.store, &snap.backups_dir) {
                        let _ = run_sqlite_backup(&snap.store, &snap.backups_dir, "daily");
                    }
                }
                let mut elapsed = Duration::ZERO;
                while elapsed < CHECK_INTERVAL && !stop_flag.load(Ordering::Relaxed) {
                    thread::sleep(Duration::from_secs(1));
                    elapsed += Duration::from_secs(1);
                }
            }
        });

    stop
}

#[cfg(test)]
mod tests {
    use super::*;
    use ferro_core::TaskStatus;

    #[test]
    fn wal_safe_7_step_restore_handles_corrupt_backup_and_cleans_wal_shm() {
        let root = std::env::temp_dir().join(format!(
            "ferro-restore-test-{}-{}",
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0)
        ));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(&root).unwrap();

        let db_path = root.join("OpenBoard.sqlite");
        let backups_dir = root.join("Backups");
        let store = ProjectStore::open(db_path.to_string_lossy().into_owned()).unwrap();

        // Seed initial state & take WAL-safe VACUUM INTO backup
        let proj = store.create_project("Original".into()).unwrap();
        let todo = store
            .lanes(proj.id.clone())
            .unwrap()
            .into_iter()
            .find(|l| l.status == TaskStatus::Todo)
            .unwrap();
        store.create_task(todo.id.clone(), "Task v1".into(), false).unwrap();
        let snap = run_sqlite_backup(&store, &backups_dir, "daily").unwrap();
        assert_eq!(snap.format, "sqlite");
        assert_eq!(snap.project_count, 1);
        assert_eq!(snap.task_count, 1);

        // Mutate live DB (leaves WAL writes pending)
        store.create_task(todo.id, "Task v2 (should vanish after restore)".into(), false).unwrap();
        assert_eq!(store.all_tasks_including_archived().unwrap().len(), 2);

        // 1. Corrupt backup MUST be rejected before touching live DB
        let corrupt = backups_dir.join("corrupt.sqlite");
        fs::write(&corrupt, b"NOT A SQLITE FILE AT ALL").unwrap();
        let paused = AtomicBool::new(false);
        let err = restore_sqlite_backup_core(
            &store,
            &db_path,
            &backups_dir,
            &corrupt,
            &paused,
            || {},
            || {},
        )
        .unwrap_err();
        assert!(err.to_lowercase().contains("integrity") || err.to_lowercase().contains("backup"));
        assert_eq!(store.all_tasks_including_archived().unwrap().len(), 2);
        assert!(!paused.load(Ordering::SeqCst));

        // 2. Valid backup restores cleanly with pre-restore snapshot and healthy integrity_check
        let mut did_pause = false;
        let mut did_resume = false;
        let res = restore_sqlite_backup_core(
            &store,
            &db_path,
            &backups_dir,
            Path::new(&snap.path),
            &paused,
            || did_pause = true,
            || did_resume = true,
        )
        .unwrap();
        assert!(did_pause);
        assert!(did_resume);
        assert!(!paused.load(Ordering::SeqCst));
        assert!(res.pre_restore_backup.contains("pre-restore"));
        assert_eq!(res.task_count, 1);
        assert_eq!(store.all_tasks_including_archived().unwrap().len(), 1);
        assert_eq!(store.integrity_check().unwrap(), vec!["ok"]);

        drop(store);
        let _ = fs::remove_dir_all(&root);
    }
}
