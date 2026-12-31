use std::path::Path;

use ferro_core::{ImportMode, ImportSummary};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};

use crate::commands::map_err;
use crate::notifications;
use crate::platform::{self, AutostartStatus};
use crate::quick_capture::{self, ShortcutStatus};
use crate::settings::{self, AppSettings, LoadedSettings, WallpaperImportResult};
use crate::state::AppState;
use crate::tray;

const SAMPLE_DATA_JSON: &str = include_str!("../../resources/sample-data.json");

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
    let data_version = state.store.data_version().map_err(map_err)?;
    let project_count = state.store.projects(true).map_err(map_err)?.len();

    Ok(HealthStatus {
        ok: true,
        db_path: state.db_path.to_string_lossy().into_owned(),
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
    let summary = state
        .store
        .import_json(SAMPLE_DATA_JSON.to_string(), ImportMode::Merge)
        .map_err(map_err)?;
    crate::util::emit_state_changed(&app, &state.store, "main", "sample_data_imported");
    Ok(summary)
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
        let sc = guard.quick_capture != settings.quick_capture;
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
    Ok(())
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
pub fn get_autostart_status() -> AutostartStatus {
    platform::get_autostart_status()
}

#[tauri::command]
pub fn set_autostart_enabled(enabled: bool) -> Result<AutostartStatus, String> {
    platform::set_autostart_enabled(enabled)
}
