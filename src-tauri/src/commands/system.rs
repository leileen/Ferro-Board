use std::path::Path;

use ferro_core::{ImportMode, ImportSummary};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};

use crate::commands::map_err;
use crate::notifications;
use crate::platform::{self, AutostartStatus, OsPlatformInfo};
use crate::quick_capture::{self, ShortcutStatus};
use crate::settings::{self, AppSettings, LoadedSettings, WallpaperImportResult};
use crate::state::AppState;
use crate::tray;

const SAMPLE_DATA_JSON: &str = include_str!("../../resources/sample-data.json");
const SAMPLE_MANIFEST_KEY: &str = "sample_data_manifest";

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SampleTaskFingerprint {
    pub id: String,
    pub project_id: String,
    pub title: String,
    pub notes: String,
    pub status: String,
    pub priority: String,
    pub due_date: Option<String>,
    #[serde(default)]
    pub time_entry_count: usize,
    #[serde(default)]
    pub attachment_count: usize,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SampleDataManifest {
    pub project_ids: Vec<String>,
    pub tasks: Vec<SampleTaskFingerprint>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SampleDataStatus {
    pub has_sample_data: bool,
    pub sample_project_count: usize,
    pub sample_task_count: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClearSampleDataResult {
    pub deleted_tasks: usize,
    pub deleted_projects: usize,
    pub preserved_modified_tasks: usize,
    pub preserved_projects: Vec<String>,
}

fn task_fingerprint(
    store: &ferro_core::ProjectStore,
    t: &ferro_core::TaskItem,
) -> SampleTaskFingerprint {
    let time_entry_count = store
        .time_entries(t.id.clone())
        .map(|e| e.len())
        .unwrap_or(0);
    let attachment_count = store
        .attachments(t.id.clone())
        .map(|a| a.len())
        .unwrap_or(0);
    SampleTaskFingerprint {
        id: t.id.clone(),
        project_id: t.project_id.clone(),
        title: t.title.clone(),
        notes: t.notes.clone(),
        status: format!("{:?}", t.status),
        priority: format!("{:?}", t.priority),
        due_date: t.due_date.clone(),
        time_entry_count,
        attachment_count,
    }
}

pub fn import_sample_data_with_manifest(
    store: &ferro_core::ProjectStore,
) -> Result<ImportSummary, String> {
    let before_proj_ids: std::collections::HashSet<String> = store
        .projects(true)
        .map_err(map_err)?
        .into_iter()
        .map(|p| p.id)
        .collect();
    let before_task_ids: std::collections::HashSet<String> = store
        .all_tasks_including_archived()
        .map_err(map_err)?
        .into_iter()
        .map(|t| t.id)
        .collect();

    let summary = store
        .import_json(SAMPLE_DATA_JSON.to_string(), ImportMode::Merge)
        .map_err(map_err)?;

    let mut manifest = SampleDataManifest::default();
    for p in store.projects(true).map_err(map_err)? {
        if !before_proj_ids.contains(&p.id) {
            manifest.project_ids.push(p.id);
        }
    }
    for t in store.all_tasks_including_archived().map_err(map_err)? {
        if !before_task_ids.contains(&t.id) {
            manifest.tasks.push(task_fingerprint(store, &t));
        }
    }

    if let Ok(json) = serde_json::to_string(&manifest) {
        let _ = store.set_ferro_meta(SAMPLE_MANIFEST_KEY, &json);
    }

    Ok(summary)
}

pub fn clear_sample_data_in_store(
    store: &ferro_core::ProjectStore,
) -> Result<ClearSampleDataResult, String> {
    let raw = store.get_ferro_meta(SAMPLE_MANIFEST_KEY).map_err(map_err)?;
    let Some(json) = raw else {
        return Ok(ClearSampleDataResult {
            deleted_tasks: 0,
            deleted_projects: 0,
            preserved_modified_tasks: 0,
            preserved_projects: Vec::new(),
        });
    };
    let manifest: SampleDataManifest = serde_json::from_str(&json).unwrap_or_default();

    let mut deleted_tasks = 0usize;
    let mut preserved_modified_tasks = 0usize;

    for fp in &manifest.tasks {
        let Ok(Some(current)) = store.task(fp.id.clone()) else {
            continue;
        };
        let unmodified = current.title == fp.title
            && current.notes == fp.notes
            && format!("{:?}", current.status) == fp.status
            && format!("{:?}", current.priority) == fp.priority
            && current.due_date == fp.due_date;
        let has_new_time = store
            .time_entries(fp.id.clone())
            .map(|e| e.len() > fp.time_entry_count)
            .unwrap_or(false);
        let has_new_att = store
            .attachments(fp.id.clone())
            .map(|a| a.len() > fp.attachment_count)
            .unwrap_or(false);

        if unmodified && !has_new_time && !has_new_att {
            if store.delete_task(fp.id.clone()).is_ok() {
                deleted_tasks += 1;
            }
        } else {
            preserved_modified_tasks += 1;
        }
    }

    let mut deleted_projects = 0usize;
    let mut preserved_projects = Vec::new();
    let all_projects = store.projects(true).map_err(map_err)?;
    for pid in &manifest.project_ids {
        let Some(proj) = all_projects.iter().find(|p| p.id == *pid) else {
            continue;
        };
        let active_left = store.tasks(pid.clone()).map(|t| t.len()).unwrap_or(0);
        let archived_left = store
            .archived_tasks(pid.clone())
            .map(|t| t.len())
            .unwrap_or(0);
        if active_left == 0 && archived_left == 0 {
            if store.delete_project(pid.clone()).is_ok() {
                deleted_projects += 1;
            }
        } else {
            preserved_projects.push(proj.name.clone());
        }
    }

    let _ = store.delete_ferro_meta(SAMPLE_MANIFEST_KEY);

    Ok(ClearSampleDataResult {
        deleted_tasks,
        deleted_projects,
        preserved_modified_tasks,
        preserved_projects,
    })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HealthStatus {
    pub ok: bool,
    pub db_path: String,
    pub data_version: i64,
    pub project_count: usize,
    pub platform: &'static str,
}

#[tauri::command]
pub fn health_check(state: State<'_, AppState>) -> Result<HealthStatus, String> {
    let data_version = state.store().data_version().map_err(map_err)?;
    let project_count = state.store().projects(true).map_err(map_err)?.len();

    Ok(HealthStatus {
        ok: true,
        db_path: state.db_path().to_string_lossy().into_owned(),
        data_version,
        project_count,
        platform: platform::current_platform(),
    })
}

#[tauri::command]
pub fn import_sample_data(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<ImportSummary, String> {
    let summary = import_sample_data_with_manifest(&state.store())?;
    crate::util::emit_state_changed(&app, &state.store(), "main", "sample_data_imported");
    Ok(summary)
}

#[tauri::command]
pub fn get_sample_data_status(state: State<'_, AppState>) -> SampleDataStatus {
    let Ok(Some(json)) = state.store().get_ferro_meta(SAMPLE_MANIFEST_KEY) else {
        return SampleDataStatus {
            has_sample_data: false,
            sample_project_count: 0,
            sample_task_count: 0,
        };
    };
    let manifest: SampleDataManifest = serde_json::from_str(&json).unwrap_or_default();
    let sample_project_count = manifest.project_ids.len();
    let sample_task_count = manifest.tasks.len();
    SampleDataStatus {
        has_sample_data: sample_project_count > 0 || sample_task_count > 0,
        sample_project_count,
        sample_task_count,
    }
}

#[tauri::command]
pub fn clear_sample_data(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<ClearSampleDataResult, String> {
    let res = clear_sample_data_in_store(&state.store())?;
    crate::util::emit_state_changed(&app, &state.store(), "main", "sample_data_cleared");
    Ok(res)
}

#[tauri::command]
pub fn prepare_for_update(app: AppHandle, state: State<'_, AppState>) -> Result<String, String> {
    // 1. Close/destroy auxiliary windows so nothing holds webview/DB locks during updater relaunch.
    crate::window_coordinator::destroy_all_aux_windows(&app);

    // 2. Create pre-update WAL-safe backup.
    let backup = crate::backup::run_sqlite_backup(&state.store(), &state.backups_dir(), "pre-update")?;

    // 3. Flush WAL cleanly into the main SQLite database.
    let _ = state.store().wal_checkpoint_truncate();

    Ok(backup.filename)
}

#[tauri::command]
pub fn get_os_platform_info(window: WebviewWindow) -> OsPlatformInfo {
    platform::get_os_platform_info(&window)
}

#[tauri::command]
pub fn set_window_effect(
    window: WebviewWindow,
    design_system: String,
    is_dark: bool,
) -> Result<(), String> {
    platform::apply_window_effect(&window, &design_system, is_dark)
}

#[tauri::command]
pub fn load_app_settings(state: State<'_, AppState>) -> Result<LoadedSettings, String> {
    settings::load_settings(&state.settings_path())
}

#[tauri::command]
pub fn save_app_settings(
    app: AppHandle,
    state: State<'_, AppState>,
    settings: AppSettings,
) -> Result<(), String> {
    settings::save_settings(&state.settings_path(), &settings)?;

    let (shortcut_changed, tray_changed) = if let Ok(mut guard) = state.settings.write() {
        let sc = guard.quick_capture != settings.quick_capture
            || guard.widget.shortcut != settings.widget.shortcut
            || guard.widget.shortcut_enabled != settings.widget.shortcut_enabled;
        let tc = guard.locale != settings.locale
            || guard.quick_capture.shortcut != settings.quick_capture.shortcut;
        *guard = settings.clone();
        (sc, tc)
    } else {
        (true, true)
    };

    if shortcut_changed {
        quick_capture::sync_global_shortcuts(&app);
    }

    if tray_changed {
        tray::refresh_tray_menu(&app, &settings.locale, &settings.quick_capture.shortcut);
    }

    if let Some(win) = app.get_webview_window(crate::widget::WIDGET_WINDOW_LABEL) {
        let _ = win.set_always_on_top(settings.widget.always_on_top);
    }

    let _ = app.emit("settings:changed", &settings);
    let _ = app.emit("ferro:settings-changed", &settings);
    Ok(())
}

#[tauri::command]
pub fn get_widget_shortcut_status(state: State<'_, AppState>) -> ShortcutStatus {
    state
        .widget_shortcut_status
        .lock()
        .map(|g| g.clone())
        .unwrap_or_else(|_| ShortcutStatus {
            enabled: false,
            shortcut: String::new(),
            registered: false,
            error: Some("Unable to read widget shortcut state".to_string()),
        })
}

#[tauri::command]
pub fn suspend_global_shortcuts(app: AppHandle) {
    quick_capture::suspend_global_shortcuts(&app);
}

#[tauri::command]
pub fn resume_global_shortcuts(app: AppHandle) -> ShortcutStatus {
    quick_capture::resume_global_shortcuts(&app).0
}

#[tauri::command]
pub fn get_quick_capture_status(state: State<'_, AppState>) -> ShortcutStatus {
    state
        .shortcut_status
        .lock()
        .map(|g| g.clone())
        .unwrap_or_else(|_| ShortcutStatus {
            enabled: false,
            shortcut: String::new(),
            registered: false,
            error: Some("Unable to read shortcut state".to_string()),
        })
}

#[tauri::command]
pub async fn open_quick_capture(app: AppHandle) -> Result<(), String> {
    quick_capture::show_quick_capture(&app);
    Ok(())
}

#[tauri::command]
pub fn show_main_window(app: AppHandle) -> Result<(), String> {
    tray::show_main_window(&app);
    Ok(())
}

#[tauri::command]
pub fn hide_quick_capture(app: AppHandle) -> Result<(), String> {
    quick_capture::hide_quick_capture(&app);
    Ok(())
}

#[tauri::command]
pub fn send_test_notification(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let locale = state
        .settings
        .read()
        .map(|g| g.locale.clone())
        .unwrap_or_else(|_| "en".to_string());

    let (title, body) = if locale == "vi" {
        (
            "Ferro Board · Thông báo thử nghiệm",
            "Thông báo desktop đang hoạt động bình thường.",
        )
    } else {
        (
            "Ferro Board · Test Notification",
            "Desktop notifications are working properly.",
        )
    };

    notifications::send_notification(&app, title, body)
}

#[tauri::command]
pub fn import_custom_wallpaper(
    state: State<'_, AppState>,
    source_path: String,
    previous_file: Option<String>,
) -> Result<WallpaperImportResult, String> {
    settings::import_wallpaper(
        &state.wallpapers_dir(),
        Path::new(&source_path),
        previous_file.as_deref(),
    )
}

#[tauri::command]
pub fn read_custom_wallpaper(
    state: State<'_, AppState>,
    filename: String,
) -> Result<String, String> {
    settings::read_wallpaper_data_url(&state.wallpapers_dir(), &filename)
}

#[tauri::command]
pub fn delete_custom_wallpaper(
    state: State<'_, AppState>,
    filename: String,
) -> Result<(), String> {
    settings::delete_wallpaper(&state.wallpapers_dir(), &filename)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdaterConfigStatus {
    pub current_version: String,
    pub configured: bool,
    pub endpoint: String,
}

#[tauri::command]
pub fn get_updater_status(app: AppHandle) -> UpdaterConfigStatus {
    let updater_cfg = app.config().plugins.0.get("updater");
    let pubkey = updater_cfg
        .and_then(|v| v.get("pubkey"))
        .and_then(|v| v.as_str())
        .map(str::trim)
        .unwrap_or("");
    let endpoint = updater_cfg
        .and_then(|v| v.get("endpoints"))
        .and_then(|v| v.as_array())
        .and_then(|arr| arr.first())
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let configured = !pubkey.is_empty() && !pubkey.starts_with("REPLACE_WITH_");

    UpdaterConfigStatus {
        current_version: env!("CARGO_PKG_VERSION").to_string(),
        configured,
        endpoint,
    }
}

#[tauri::command]
pub fn send_desktop_notification(
    app: AppHandle,
    title: String,
    body: String,
) -> Result<(), String> {
    notifications::send_notification(&app, &title, &body)
}

#[tauri::command]
pub fn list_notifications(state: State<'_, AppState>) -> Vec<notifications::InboxNotification> {
    notifications::load_notifications_state(&state.notifications_state_path()).items
}

#[tauri::command]
pub fn mark_notification_read(
    state: State<'_, AppState>,
    id: String,
) -> Result<Vec<notifications::InboxNotification>, String> {
    let path = state.notifications_state_path();
    let mut data = notifications::load_notifications_state(&path);
    if let Some(item) = data.items.iter_mut().find(|x| x.id == id) {
        item.read = true;
    }
    notifications::save_notifications_state(&path, &data)?;
    Ok(data.items)
}

#[tauri::command]
pub fn mark_all_notifications_read(
    state: State<'_, AppState>,
) -> Result<Vec<notifications::InboxNotification>, String> {
    let path = state.notifications_state_path();
    let mut data = notifications::load_notifications_state(&path);
    for item in &mut data.items {
        item.read = true;
    }
    notifications::save_notifications_state(&path, &data)?;
    Ok(data.items)
}

#[tauri::command]
pub fn snooze_notification(
    state: State<'_, AppState>,
    id: String,
    minutes: Option<i64>,
) -> Result<Vec<notifications::InboxNotification>, String> {
    let now_ms = chrono::Local::now().timestamp_millis();
    notifications::snooze_notification_in_file(
        &state.notifications_state_path(),
        &id,
        minutes.unwrap_or(15),
        now_ms,
    )
}

#[tauri::command]
pub fn dismiss_notification(
    state: State<'_, AppState>,
    id: String,
) -> Result<Vec<notifications::InboxNotification>, String> {
    let path = state.notifications_state_path();
    let mut data = notifications::load_notifications_state(&path);
    data.items.retain(|x| x.id != id);
    notifications::save_notifications_state(&path, &data)?;
    Ok(data.items)
}

#[tauri::command]
pub fn set_focus_dnd_active(state: State<'_, AppState>, active: bool) {
    state
        .is_focus_active
        .store(active, std::sync::atomic::Ordering::SeqCst);
    let os_dnd_opt_in = state
        .settings
        .read()
        .map(|g| g.deep_work.os_focus_assist_enabled)
        .unwrap_or(false);
    if active && os_dnd_opt_in {
        crate::deep_work::set_windows_dnd_enabled(true, &state);
    } else if !active {
        crate::deep_work::set_windows_dnd_enabled(false, &state);
    }
    state
        .event_bus
        .publish(ferro_core::FerroDomainEvent::FocusSessionChanged {
            active,
            task_id: None,
        });
}

#[tauri::command]
pub fn get_autostart_status() -> AutostartStatus {
    platform::get_autostart_status()
}

#[tauri::command]
pub fn set_autostart_enabled(enabled: bool) -> Result<AutostartStatus, String> {
    platform::set_autostart_enabled(enabled)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Instant;

    #[test]
    fn sample_data_clear_preserves_modified_tasks_and_user_projects() {
        let store = ferro_core::ProjectStore::open(":memory:".into()).unwrap();
        let summary = import_sample_data_with_manifest(&store).unwrap();
        assert!(summary.projects > 0 && summary.tasks > 0);

        let projects = store.projects(false).unwrap();
        let first_proj = &projects[0];
        let tasks = store.tasks(first_proj.id.clone()).unwrap();
        assert!(!tasks.is_empty());

        // Modify 1 sample task & add 1 real user task to first_proj
        let mut edited = tasks[0].clone();
        edited.title = "User edited sample task".to_string();
        store.update_task(edited).unwrap();
        let todo = store
            .lanes(first_proj.id.clone())
            .unwrap()
            .into_iter()
            .find(|l| l.status == ferro_core::TaskStatus::Todo)
            .unwrap();
        store.create_task(todo.id, "Real user task".into(), false).unwrap();

        let res = clear_sample_data_in_store(&store).unwrap();
        assert!(res.deleted_tasks > 0);
        assert_eq!(res.preserved_modified_tasks, 1);
        assert!(res.preserved_projects.contains(&first_proj.name));

        // Real task and modified sample task MUST still exist
        let remaining = store.tasks(first_proj.id.clone()).unwrap();
        assert!(remaining.iter().any(|t| t.title == "User edited sample task"));
        assert!(remaining.iter().any(|t| t.title == "Real user task"));
        assert!(store.get_ferro_meta(SAMPLE_MANIFEST_KEY).unwrap().is_none());
    }

    #[test]
    fn stress_test_2000_tasks_500_days_cold_open_under_500ms() {
        let dir = std::env::temp_dir().join(format!("ferro-stress-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let db_path = dir.join("stress-2000.sqlite");

        {
            let store = ferro_core::ProjectStore::open(db_path.to_string_lossy().into_owned()).unwrap();
            let proj = store.create_project("Stress Test 2K".into()).unwrap();
            let lanes = store.lanes(proj.id.clone()).unwrap();
            let now = chrono::Local::now().date_naive();
            let mut batch_tasks = Vec::with_capacity(2050);

            // Seed via fast external CSV import (1 single transaction!) — 2,050 tasks over 520 days
            let mut csv = String::from("Title;Notes;Status;Priority;Due Date\n");
            for i in 0..2050 {
                let day_offset = (i % 520) as i64;
                let due = (now - chrono::Duration::days(day_offset))
                    .format("%Y-%m-%d")
                    .to_string();
                let status = match i % 4 {
                    0 => "Backlog",
                    1 => "To Do",
                    2 => "In Progress",
                    _ => "Done",
                };
                let prio = match i % 5 {
                    0 => "Urgent",
                    1 => "High",
                    2 => "Medium",
                    3 => "Low",
                    _ => "None",
                };
                csv.push_str(&format!(
                    "Stress task #{i};Load note for task {i};{};{};{}\n",
                    status, prio, due
                ));
                batch_tasks.push(i);
            }
            let _ = lanes;
            let imported = ferro_core::execute_external_import(
                &store,
                &proj.id,
                &csv,
                ferro_core::ExternalImportFormat::GenericCsv,
            )
            .unwrap();
            assert_eq!(imported.imported_count, 2050);
            let _ = store.wal_checkpoint_truncate();
        }

        // Measure cold open + full project task load + search query (< 500ms budget)
        let started = Instant::now();
        let reopened = ferro_core::ProjectStore::open(db_path.to_string_lossy().into_owned()).unwrap();
        let projects = reopened.projects(false).unwrap();
        let loaded = reopened.tasks(projects[0].id.clone()).unwrap();
        let hits = reopened.search("Stress task #1999".into(), 20).unwrap();
        let elapsed = started.elapsed();

        assert_eq!(loaded.len(), 2050);
        assert!(!hits.tasks.is_empty());
        assert!(
            elapsed.as_millis() < 500,
            "Cold open + load 2,050 tasks + search took {}ms (budget < 500ms)",
            elapsed.as_millis()
        );

        drop(reopened);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
