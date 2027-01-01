use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use ferro_core::ProjectStore;
use serde::Serialize;

use crate::commands::templates::load_templates;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageDiagnostics {
    pub db_path: String,
    pub db_bytes: u64,
    pub wal_bytes: u64,
    pub shm_bytes: u64,
    pub attachments_bytes: u64,
    pub attachments_count: usize,
    pub backups_bytes: u64,
    pub backups_count: usize,
    pub total_bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IntegrityCheckReport {
    pub ok: bool,
    pub messages: Vec<String>,
    pub checked_at: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VacuumReport {
    pub before_bytes: u64,
    pub after_bytes: u64,
    pub reclaimed_bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OrphanCleanupReport {
    pub orphan_files: Vec<String>,
    pub orphan_bytes: u64,
    pub deleted_count: usize,
}

fn file_size(path: &Path) -> u64 {
    fs::metadata(path).map(|m| m.len()).unwrap_or(0)
}

fn dir_stats(dir: &Path) -> (u64, usize) {
    let Ok(entries) = fs::read_dir(dir) else {
        return (0, 0);
    };
    let mut bytes = 0u64;
    let mut count = 0usize;
    for entry in entries.flatten() {
        let p = entry.path();
        if let Ok(m) = entry.metadata() {
            if m.is_file() {
                bytes = bytes.saturating_add(m.len());
                count += 1;
            } else if m.is_dir() {
                let (b, c) = dir_stats(&p);
                bytes = bytes.saturating_add(b);
                count += c;
            }
        }
    }
    (bytes, count)
}

fn sidecar_path(db_path: &Path, suffix: &str) -> PathBuf {
    let mut os = db_path.as_os_str().to_os_string();
    os.push(suffix);
    PathBuf::from(os)
}

pub fn get_storage_diagnostics(db_path: &Path, backups_dir: &Path) -> StorageDiagnostics {
    let db_bytes = file_size(db_path);
    let wal_bytes = file_size(&sidecar_path(db_path, "-wal"));
    let shm_bytes = file_size(&sidecar_path(db_path, "-shm"));
    let att_dir = db_path
        .parent()
        .unwrap_or_else(|| Path::new("."))
        .join("attachments");
    let (attachments_bytes, attachments_count) = dir_stats(&att_dir);
    let (backups_bytes, backups_count) = dir_stats(backups_dir);
    let total_bytes = db_bytes + wal_bytes + shm_bytes + attachments_bytes + backups_bytes;

    StorageDiagnostics {
        db_path: db_path.to_string_lossy().into_owned(),
        db_bytes,
        wal_bytes,
        shm_bytes,
        attachments_bytes,
        attachments_count,
        backups_bytes,
        backups_count,
        total_bytes,
    }
}

pub fn run_integrity_check(store: &ProjectStore) -> Result<IntegrityCheckReport, String> {
    let messages = store.integrity_check().map_err(|e| e.to_string())?;
    let ok = messages.len() == 1 && messages[0].eq_ignore_ascii_case("ok");
    let checked_at = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    Ok(IntegrityCheckReport {
        ok,
        messages,
        checked_at,
    })
}

pub fn run_db_vacuum(store: &ProjectStore, db_path: &Path) -> Result<VacuumReport, String> {
    let before = file_size(db_path) + file_size(&sidecar_path(db_path, "-wal"));
    store.vacuum().map_err(|e| e.to_string())?;
    let _ = store.wal_checkpoint_truncate();
    let after = file_size(db_path) + file_size(&sidecar_path(db_path, "-wal"));
    Ok(VacuumReport {
        before_bytes: before,
        after_bytes: after,
        reclaimed_bytes: before.saturating_sub(after),
    })
}

/// Scans the `attachments/` folder and cross-checks ALL **4 required reference sources**:
/// 1. `attachment` SQLite table
/// 2. Markdown notes in ALL tasks (active & archived)
/// 3. Task templates (`templates.json`)
/// 4. Tasks pending in the Undo soft-delete queue (`pending_hard_deletes`)
pub fn scan_orphan_attachments(
    store: &ProjectStore,
    db_path: &Path,
    templates_path: &Path,
    pending_hard_deletes: &HashSet<String>,
    delete: bool,
) -> Result<OrphanCleanupReport, String> {
    let att_dir = db_path
        .parent()
        .unwrap_or_else(|| Path::new("."))
        .join("attachments");
    if !att_dir.exists() {
        return Ok(OrphanCleanupReport {
            orphan_files: Vec::new(),
            orphan_bytes: 0,
            deleted_count: 0,
        });
    }

    // Collect every candidate regular file on disk (skip temp files `.tmp-*`).
    let mut disk_files: Vec<(String, PathBuf, u64)> = Vec::new();
    for entry in fs::read_dir(&att_dir).map_err(|e| format!("Failed to read attachments dir: {e}"))? {
        let entry = entry.map_err(|e| e.to_string())?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.starts_with(".tmp-") {
            continue;
        }
        if let Ok(meta) = entry.metadata()
            && meta.is_file()
        {
            disk_files.push((name, entry.path(), meta.len()));
        }
    }

    if disk_files.is_empty() {
        return Ok(OrphanCleanupReport {
            orphan_files: Vec::new(),
            orphan_bytes: 0,
            deleted_count: 0,
        });
    }

    let mut referenced: HashSet<String> = HashSet::new();

    // Source 1: `attachment` table
    if let Ok(db_keys) = store.list_all_attachment_keys() {
        for key in db_keys {
            referenced.insert(key);
        }
    }

    // Source 2: Markdown strings in ALL tasks (active + archived)
    let all_tasks = store.all_tasks_including_archived().unwrap_or_default();
    let mut corpus = String::new();
    for task in &all_tasks {
        if !task.notes.is_empty() {
            corpus.push_str(&task.notes);
            corpus.push('\n');
        }
    }

    // Source 3: Templates (`templates.json`)
    if let Ok(templates) = load_templates(templates_path, "en") {
        for tpl in templates {
            if !tpl.description_markdown.is_empty() {
                corpus.push_str(&tpl.description_markdown);
                corpus.push('\n');
            }
        }
    }

    // Source 4: Pending Undo soft-delete queue (keep all attachment rows belonging to pending task IDs)
    for task_id in pending_hard_deletes {
        if let Ok(atts) = store.attachments(task_id.clone()) {
            for att in atts {
                referenced.insert(att.storage_key);
            }
        }
        if let Ok(Some(task)) = store.task(task_id.clone())
            && !task.notes.is_empty()
        {
            corpus.push_str(&task.notes);
            corpus.push('\n');
        }
    }

    let mut orphan_files = Vec::new();
    let mut orphan_bytes = 0u64;
    let mut deleted_count = 0usize;

    for (name, path, size) in disk_files {
        let is_used = referenced.contains(&name) || corpus.contains(&name);
        if !is_used {
            orphan_files.push(name);
            orphan_bytes = orphan_bytes.saturating_add(size);
            if delete && fs::remove_file(&path).is_ok() {
                deleted_count += 1;
            }
        }
    }

    orphan_files.sort();
    Ok(OrphanCleanupReport {
        orphan_files,
        orphan_bytes,
        deleted_count,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::templates::{TaskTemplate, save_templates_list};
    use ferro_core::{Priority, TaskStatus};

    #[test]
    fn orphan_cleanup_respects_all_4_reference_sources() {
        let root = std::env::temp_dir().join(format!(
            "ferro-orphan-test-{}-{}",
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0)
        ));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(&root).unwrap();

        let db_path = root.join("OpenBoard.sqlite");
        let att_dir = root.join("attachments");
        let tpl_path = root.join("templates.json");
        fs::create_dir_all(&att_dir).unwrap();

        let store = ProjectStore::open(db_path.to_string_lossy().into_owned()).unwrap();
        let proj = store.create_project("Diag".into()).unwrap();
        let todo = store
            .lanes(proj.id.clone())
            .unwrap()
            .into_iter()
            .find(|l| l.status == TaskStatus::Todo)
            .unwrap();

        // Source 1: DB attachment row
        let src_file = root.join("db-linked.txt");
        fs::write(&src_file, b"linked-in-db").unwrap();
        let task1 = store.create_task(todo.id.clone(), "Task 1".into(), false).unwrap();
        let att1 = store
            .add_attachment(task1.id, src_file.to_string_lossy().into_owned(), None)
            .unwrap();

        // Source 2: Referenced only in task Markdown notes
        let md_key = "11111111111111111111111111111111.webp";
        fs::write(att_dir.join(md_key), b"md-image").unwrap();
        let mut task2 = store.create_task(todo.id.clone(), "Task 2".into(), false).unwrap();
        task2.notes = format!("See screenshot ![shot](ferro-att://{md_key})");
        store.update_task(task2).unwrap();

        // Source 3: Referenced only in templates.json
        let tpl_key = "22222222222222222222222222222222.webp";
        fs::write(att_dir.join(tpl_key), b"tpl-image").unwrap();
        save_templates_list(
            &tpl_path,
            &[TaskTemplate {
                id: "tpl-custom".into(),
                name: "Custom".into(),
                description_markdown: format!("Banner: ferro-att://{tpl_key}"),
                default_priority: Priority::NoPriority,
                default_labels: vec![],
                default_subtasks: vec![],
                built_in: false,
            }],
        )
        .unwrap();

        // Source 4: Belongs to a task pending in Undo soft-delete queue
        let pending_key = "33333333333333333333333333333333.webp";
        fs::write(att_dir.join(pending_key), b"pending-image").unwrap();
        let mut task4 = store.create_task(todo.id, "Task 4".into(), false).unwrap();
        task4.notes = format!("Pending ![p](ferro-att://{pending_key})");
        store.update_task(task4.clone()).unwrap();
        store.archive_task(task4.id.clone()).unwrap();
        let mut pending = HashSet::new();
        pending.insert(task4.id);

        // True orphan (not in any of the 4 sources!)
        let orphan_key = "44444444444444444444444444444444.webp";
        fs::write(att_dir.join(orphan_key), b"orphan-data").unwrap();

        // Scan first (no delete)
        let preview = scan_orphan_attachments(&store, &db_path, &tpl_path, &pending, false).unwrap();
        assert_eq!(preview.orphan_files, vec![orphan_key.to_string()]);
        assert_eq!(preview.deleted_count, 0);
        assert!(att_dir.join(orphan_key).exists());

        // Now delete orphans
        let cleaned = scan_orphan_attachments(&store, &db_path, &tpl_path, &pending, true).unwrap();
        assert_eq!(cleaned.deleted_count, 1);
        assert!(!att_dir.join(orphan_key).exists());

        // All 4 protected files MUST remain intact
        assert!(att_dir.join(&att1.storage_key).exists());
        assert!(att_dir.join(md_key).exists());
        assert!(att_dir.join(tpl_key).exists());
        assert!(att_dir.join(pending_key).exists());

        drop(store);
        let _ = fs::remove_dir_all(&root);
    }
}
