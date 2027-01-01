use std::fs;
use std::path::{Component, Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use ferro_core::{
    ExternalImportFormat, ExternalImportPreview, ExternalImportResult, ImportMode, ImportSummary,
};
use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, State};

use crate::backup::{self, BackupEntry, RestoreResult};
use crate::commands::map_err;
use crate::diagnostics::{self, IntegrityCheckReport, OrphanCleanupReport, StorageDiagnostics, VacuumReport};
use crate::migration;
use crate::platform::{self, CliPathStatus};
use crate::state::AppState;
use crate::util::emit_state_changed;

#[tauri::command]
pub fn list_backups(state: State<'_, AppState>) -> Result<Vec<BackupEntry>, String> {
    backup::list_backups(&state.backups_dir())
}

#[tauri::command]
pub fn run_backup_now(
    state: State<'_, AppState>,
    include_attachments: Option<bool>,
) -> Result<BackupEntry, String> {
    backup::run_backup_now(
        &state.store(),
        &state.backups_dir(),
        include_attachments.unwrap_or(true),
    )
}

#[tauri::command]
pub fn restore_backup(
    app: AppHandle,
    state: State<'_, AppState>,
    filename: String,
) -> Result<RestoreResult, String> {
    backup::restore_backup_7_steps(&app, &state, &filename)
}

#[tauri::command]
pub fn get_storage_diagnostics(state: State<'_, AppState>) -> StorageDiagnostics {
    diagnostics::get_storage_diagnostics(&state.db_path(), &state.backups_dir())
}

#[tauri::command]
pub fn run_integrity_check(state: State<'_, AppState>) -> Result<IntegrityCheckReport, String> {
    diagnostics::run_integrity_check(&state.store())
}

#[tauri::command]
pub fn run_db_vacuum(state: State<'_, AppState>) -> Result<VacuumReport, String> {
    diagnostics::run_db_vacuum(&state.store(), &state.db_path())
}

#[tauri::command]
pub fn scan_orphan_attachments(state: State<'_, AppState>) -> Result<OrphanCleanupReport, String> {
    let pending = state
        .pending_hard_deletes
        .lock()
        .map(|g| g.clone())
        .unwrap_or_default();
    diagnostics::scan_orphan_attachments(
        &state.store(),
        &state.db_path(),
        &state.templates_path(),
        &pending,
        false,
    )
}

#[tauri::command]
pub fn cleanup_orphan_attachments(state: State<'_, AppState>) -> Result<OrphanCleanupReport, String> {
    let pending = state
        .pending_hard_deletes
        .lock()
        .map(|g| g.clone())
        .unwrap_or_default();
    diagnostics::scan_orphan_attachments(
        &state.store(),
        &state.db_path(),
        &state.templates_path(),
        &pending,
        true,
    )
}

#[tauri::command]
pub fn export_project_report(
    state: State<'_, AppState>,
    project_id: String,
    format: String,
    destination: String,
) -> Result<String, String> {
    migration::export_project_report_to_file(&state.store(), &project_id, &format, &destination)
}

#[tauri::command]
pub fn open_backups_folder(state: State<'_, AppState>) -> Result<(), String> {
    let dir = state.backups_dir();
    fs::create_dir_all(&dir).map_err(|e| format!("Failed to create backups folder: {e}"))?;
    platform::reveal_in_file_manager(&dir.to_string_lossy())
}

#[tauri::command]
pub fn export_json_to_file(
    state: State<'_, AppState>,
    destination: String,
) -> Result<(), String> {
    let json = state.store().export_json().map_err(map_err)?;
    fs::write(&destination, json.as_bytes()).map_err(|e| format!("Failed to write export file: {e}"))
}

#[tauri::command]
pub fn export_project_json_to_file(
    state: State<'_, AppState>,
    project_id: String,
    destination: String,
) -> Result<(), String> {
    let json = state
        .store()
        .export_project_json(project_id)
        .map_err(map_err)?;
    fs::write(&destination, json.as_bytes()).map_err(|e| format!("Failed to write export file: {e}"))
}

#[tauri::command]
pub fn import_json_from_file(
    state: State<'_, AppState>,
    source: String,
    mode: ImportMode,
) -> Result<ImportSummary, String> {
    let json =
        fs::read_to_string(&source).map_err(|e| format!("Failed to read import file: {e}"))?;
    state.store().import_json(json, mode).map_err(map_err)
}

#[tauri::command]
pub fn import_external_from_file(
    state: State<'_, AppState>,
    project_id: String,
    source: String,
) -> Result<i64, String> {
    let content =
        fs::read_to_string(&source).map_err(|e| format!("Failed to read import file: {e}"))?;
    state
        .store()
        .import_external(project_id, content)
        .map_err(map_err)
}

fn resolve_import_content(
    source_path: Option<String>,
    raw_content: Option<String>,
) -> Result<String, String> {
    if let Some(content) = raw_content {
        return Ok(content);
    }
    if let Some(path) = source_path {
        return fs::read_to_string(&path)
            .map_err(|e| format!("Failed to read import file: {e}"));
    }
    Err("No import source file or content provided.".to_string())
}

#[tauri::command]
pub fn preview_external_import(
    source_path: Option<String>,
    raw_content: Option<String>,
    format: Option<ExternalImportFormat>,
) -> Result<ExternalImportPreview, String> {
    let content = resolve_import_content(source_path, raw_content)?;
    ferro_core::preview_external_import(&content, format.unwrap_or_default()).map_err(map_err)
}

#[tauri::command]
pub fn execute_external_import(
    app: AppHandle,
    state: State<'_, AppState>,
    target_project_id: Option<String>,
    new_project_name: Option<String>,
    source_path: Option<String>,
    raw_content: Option<String>,
    format: Option<ExternalImportFormat>,
) -> Result<ExternalImportResult, String> {
    use std::sync::atomic::Ordering;

    let content = resolve_import_content(source_path, raw_content)?;
    // Take automatic WAL-safe pre-import backup before mutating database.
    let _ = backup::run_sqlite_backup(&state.store(), &state.backups_dir(), "pre-import");

    // Suppress automations, sync, and notification spam for the duration of import.
    state.is_importing.store(true, Ordering::SeqCst);
    struct ImportGuard<'a>(&'a std::sync::atomic::AtomicBool);
    impl<'a> Drop for ImportGuard<'a> {
        fn drop(&mut self) {
            self.0.store(false, Ordering::SeqCst);
        }
    }
    let _guard = ImportGuard(&state.is_importing);

    let resolved_project_id = match (
        target_project_id.filter(|s| !s.trim().is_empty()),
        new_project_name.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()),
    ) {
        (Some(id), _) => id,
        (None, Some(name)) => {
            state
                .store()
                .create_project(name)
                .map_err(map_err)?
                .id
        }
        (None, None) => {
            return Err("Select an existing project or enter a name for a new project.".to_string());
        }
    };

    let res = ferro_core::execute_external_import(
        &state.store(),
        &resolved_project_id,
        &content,
        format.unwrap_or_default(),
    )
    .map_err(map_err)?;

    emit_state_changed(&app, &state.store(), "main", "external_import_completed");
    Ok(res)
}

#[tauri::command]
pub fn get_cli_path_status() -> CliPathStatus {
    platform::get_cli_path_status()
}

#[tauri::command]
pub fn set_cli_path_installed(enabled: bool) -> Result<CliPathStatus, String> {
    platform::set_cli_path_installed(enabled)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderBundleExportResult {
    pub bundle_path: String,
    pub projects: u32,
    pub tasks: u32,
    pub attachments_copied: u32,
    pub attachments_missing: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderBundleImportResult {
    pub projects: u32,
    pub tasks: u32,
    pub attachments_copied: u32,
    pub attachments_missing: u32,
    pub backup_filename: String,
}

fn is_safe_bundle_entry_name(name: &str) -> bool {
    if name.trim().is_empty() || matches!(name, "." | "..") {
        return false;
    }
    if name.contains(['/', '\\', '\0']) || name.contains("..") {
        return false;
    }
    let mut comps = Path::new(name).components();
    matches!(comps.next(), Some(Component::Normal(_))) && comps.next().is_none()
}

pub fn validate_bundle_security(source_dir: &Path) -> Result<(), String> {
    if !source_dir.exists() || !source_dir.is_dir() {
        return Err(format!(
            "Bundle source is not an existing directory: {}",
            source_dir.display()
        ));
    }

    let data_path = source_dir.join("data.json");
    let data_meta = fs::symlink_metadata(&data_path)
        .map_err(|_| "Bundle directory is missing data.json.".to_string())?;
    if data_meta.file_type().is_symlink() || !data_meta.is_file() {
        return Err("Bundle data.json must be a regular file.".to_string());
    }

    let raw = fs::read_to_string(&data_path)
        .map_err(|e| format!("Failed to read bundle data.json: {e}"))?;
    let parsed: Value = serde_json::from_str(raw.trim_start_matches('\u{feff}'))
        .map_err(|e| format!("Bundle data.json is not valid JSON: {e}"))?;

    if parsed.get("format").and_then(Value::as_str) != Some("ferroboard") {
        return Err("Bundle data.json is not a valid FerroBoard export manifest.".to_string());
    }

    if let Some(attachments) = parsed.get("attachments").and_then(Value::as_array) {
        for att in attachments {
            if let Some(key) = att.get("storage_key").and_then(Value::as_str)
                && !is_safe_bundle_entry_name(key)
            {
                return Err(format!(
                    "Rejected unsafe attachment storage_key (possible path traversal): {key}"
                ));
            }
            if let Some(name) = att.get("filename").and_then(Value::as_str)
                && !is_safe_bundle_entry_name(name)
            {
                return Err(format!(
                    "Rejected unsafe attachment filename (possible path traversal): {name}"
                ));
            }
        }
    }

    let attachments_dir = source_dir.join("attachments");
    if attachments_dir.exists() {
        let dir_meta = fs::symlink_metadata(&attachments_dir)
            .map_err(|e| format!("Failed to inspect bundle attachments directory: {e}"))?;
        if dir_meta.file_type().is_symlink() || !dir_meta.is_dir() {
            return Err("Bundle attachments/ entry must be a regular directory.".to_string());
        }
        let canon_dir = fs::canonicalize(&attachments_dir)
            .map_err(|e| format!("Failed to resolve bundle attachments directory: {e}"))?;

        for entry in fs::read_dir(&attachments_dir)
            .map_err(|e| format!("Failed to read bundle attachments directory: {e}"))?
        {
            let entry = entry.map_err(|e| e.to_string())?;
            let name = entry.file_name().to_string_lossy().into_owned();
            if !is_safe_bundle_entry_name(&name) {
                return Err(format!(
                    "Rejected unsafe file in bundle attachments/: {name}"
                ));
            }
            let entry_path = entry.path();
            let entry_meta = fs::symlink_metadata(&entry_path)
                .map_err(|e| format!("Failed to inspect attachment entry '{name}': {e}"))?;
            if entry_meta.file_type().is_symlink() || !entry_meta.is_file() {
                return Err(format!(
                    "Rejected non-regular file or symlink in bundle attachments/: {name}"
                ));
            }
            let canon_entry = fs::canonicalize(&entry_path)
                .map_err(|e| format!("Failed to resolve attachment path '{name}': {e}"))?;
            if canon_entry.parent() != Some(canon_dir.as_path())
                || !canon_entry.starts_with(&canon_dir)
            {
                return Err(format!(
                    "Attachment path escapes bundle attachments/ directory: {name}"
                ));
            }
        }
    }

    Ok(())
}

fn resolve_bundle_export_destination(target_dir: &Path) -> Result<PathBuf, String> {
    if !target_dir.exists() {
        return Ok(target_dir.to_path_buf());
    }
    if !target_dir.is_dir() {
        return Err("Export destination must be a folder path.".to_string());
    }
    let is_empty = fs::read_dir(target_dir)
        .map_err(|e| format!("Failed to inspect destination folder: {e}"))?
        .next()
        .is_none();
    if is_empty {
        // ferro-core export_bundle requires destination not to exist yet for atomic rename.
        fs::remove_dir(target_dir)
            .map_err(|e| format!("Failed to prepare empty export folder: {e}"))?;
        return Ok(target_dir.to_path_buf());
    }
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let mut candidate = target_dir.join(format!("FerroBoard-Bundle-{ts}"));
    let mut idx = 1u32;
    while candidate.exists() {
        candidate = target_dir.join(format!("FerroBoard-Bundle-{ts}-{idx}"));
        idx += 1;
    }
    Ok(candidate)
}

#[tauri::command]
pub fn export_folder_bundle(
    state: State<'_, AppState>,
    target_dir: String,
) -> Result<FolderBundleExportResult, String> {
    let dest = resolve_bundle_export_destination(Path::new(&target_dir))?;
    let dest_str = dest.to_string_lossy().into_owned();
    let summary = state.store().export_bundle(dest_str.clone()).map_err(map_err)?;
    Ok(FolderBundleExportResult {
        bundle_path: dest_str,
        projects: summary.projects,
        tasks: summary.tasks,
        attachments_copied: summary.attachments_copied,
        attachments_missing: summary.attachments_missing,
    })
}

#[tauri::command]
pub fn import_folder_bundle(
    state: State<'_, AppState>,
    source_dir: String,
    mode: Option<ImportMode>,
) -> Result<FolderBundleImportResult, String> {
    let source_path = Path::new(&source_dir);
    validate_bundle_security(source_path)?;

    // Always create an automatic backup before importing a folder bundle.
    let backup_entry = backup::run_backup_now(&state.store(), &state.backups_dir(), true)?;
    let summary = state
        .store()
        .import_bundle(source_dir, mode.unwrap_or(ImportMode::Merge))
        .map_err(map_err)?;

    Ok(FolderBundleImportResult {
        projects: summary.projects,
        tasks: summary.tasks,
        attachments_copied: summary.attachments_copied,
        attachments_missing: summary.attachments_missing,
        backup_filename: backup_entry.filename,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use ferro_core::{ProjectStore, TaskStatus};

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "ferro-bundle-test-{name}-{}-{}",
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0)
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn bundle_export_import_creates_backup_and_rejects_path_traversal() {
        let root = temp_dir("security");
        let src_dir = root.join("src");
        let dst_dir = root.join("dst");
        fs::create_dir_all(&src_dir).unwrap();
        fs::create_dir_all(&dst_dir).unwrap();
        let src_db = src_dir.join("src.sqlite");
        let dst_db = dst_dir.join("dst.sqlite");
        let dst_backups = dst_dir.join("Backups");
        let bundle_dir = root.join("exported");
        let attach_src = root.join("hello.txt");
        fs::write(&attach_src, "ferro attachment payload").unwrap();

        let src_store = ProjectStore::open(src_db.to_string_lossy().into_owned()).unwrap();
        let proj = src_store.create_project("Bundle Proj".into()).unwrap();
        let todo = src_store
            .lanes(proj.id)
            .unwrap()
            .into_iter()
            .find(|l| l.status == TaskStatus::Todo)
            .unwrap();
        let task = src_store.create_task(todo.id, "With file".into(), false).unwrap();
        src_store
            .add_attachment(task.id, attach_src.to_string_lossy().into_owned(), None)
            .unwrap();

        let export_dest = resolve_bundle_export_destination(&bundle_dir).unwrap();
        let exported = src_store
            .export_bundle(export_dest.to_string_lossy().into_owned())
            .unwrap();
        assert_eq!(exported.projects, 1);
        assert_eq!(exported.tasks, 1);
        assert_eq!(exported.attachments_copied, 1);
        assert!(validate_bundle_security(&export_dest).is_ok());

        // Simulate import with automatic pre-import backup
        let dst_store = ProjectStore::open(dst_db.to_string_lossy().into_owned()).unwrap();
        dst_store.create_project("Existing".into()).unwrap();
        let bak = backup::run_backup_now(&dst_store, &dst_backups, true).unwrap();
        assert!(Path::new(&bak.path).exists());

        let imported = dst_store
            .import_bundle(export_dest.to_string_lossy().into_owned(), ImportMode::Merge)
            .unwrap();
        assert_eq!(imported.attachments_copied, 1);

        // Tamper manifest with path traversal storage_key -> MUST be rejected!
        let bad_bundle = root.join("bad-bundle");
        fs::create_dir_all(&bad_bundle).unwrap();
        fs::write(
            bad_bundle.join("data.json"),
            r#"{"format":"ferroboard","version":17,"exported_at":0,"projects":[],"tasks":[],"attachments":[{"id":"a1","task_id":"t1","filename":"ok.txt","storage_key":"../evil.txt","mime_type":"text/plain","size_bytes":1,"created_at":0}]}"#,
        )
        .unwrap();
        let err = validate_bundle_security(&bad_bundle).unwrap_err();
        assert!(err.to_lowercase().contains("path traversal"));

        let _ = fs::remove_dir_all(&root);
    }
}
