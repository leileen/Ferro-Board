use std::path::Path;

use ferro_core::{ImportMode, ImportSummary};
use serde::Serialize;
use tauri::{State, WebviewWindow};

use crate::commands::map_err;
use crate::platform::{self, AutostartStatus};
use crate::settings::{self, AppSettings, LoadedSettings, WallpaperImportResult};
use crate::state::AppState;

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
pub fn import_sample_data(state: State<'_, AppState>) -> Result<ImportSummary, String> {
    state
        .store
        .import_json(SAMPLE_DATA_JSON.to_string(), ImportMode::Merge)
        .map_err(map_err)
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
    state: State<'_, AppState>,
    settings: AppSettings,
) -> Result<(), String> {
    settings::save_settings(&state.settings_path(), &settings)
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

#[tauri::command]
pub fn get_autostart_status() -> AutostartStatus {
    platform::get_autostart_status()
}

#[tauri::command]
pub fn set_autostart_enabled(enabled: bool) -> Result<AutostartStatus, String> {
    platform::set_autostart_enabled(enabled)
}
