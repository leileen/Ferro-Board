use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

const MAX_WALLPAPER_BYTES: u64 = 25 * 1024 * 1024; // 25 MB

fn default_version() -> u32 {
    1
}
fn default_locale() -> String {
    "en".to_string()
}
fn default_design_system() -> String {
    "m3-expressive".to_string()
}
fn default_color_mode() -> String {
    "system".to_string()
}
fn default_work_field() -> String {
    "dev".to_string()
}
fn default_accent_mode() -> String {
    "project".to_string()
}
fn default_accent_hex() -> String {
    "#5856D6".to_string()
}
fn default_wallpaper_source() -> String {
    "none".to_string()
}
fn default_wallpaper_preset() -> String {
    "aurora-silk".to_string()
}
fn default_wallpaper_blur() -> u32 {
    12
}
fn default_wallpaper_dim() -> u32 {
    20
}
fn default_wallpaper_opacity() -> u32 {
    85
}
fn default_glass_preset() -> String {
    "standard".to_string()
}
fn default_glass_blur() -> u32 {
    26
}
fn default_glass_surface_opacity() -> u32 {
    56
}
fn default_glass_rim_brightness() -> u32 {
    65
}
fn default_true() -> bool {
    true
}
fn default_quick_capture_shortcut() -> String {
    "Ctrl+Shift+Space".to_string()
}
fn default_due_date_lead_hours() -> u32 {
    24
}
fn default_timer_threshold_minutes() -> u32 {
    120
}
fn default_time_block_lead_minutes() -> u32 {
    5
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(default, rename_all = "camelCase")]
pub struct TraySettings {
    pub minimize_to_tray_on_close: bool,
}

impl Default for TraySettings {
    fn default() -> Self {
        Self {
            minimize_to_tray_on_close: default_true(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(default, rename_all = "camelCase")]
pub struct QuickCaptureSettings {
    pub enabled: bool,
    pub shortcut: String,
}

impl Default for QuickCaptureSettings {
    fn default() -> Self {
        Self {
            enabled: default_true(),
            shortcut: default_quick_capture_shortcut(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(default, rename_all = "camelCase")]
pub struct NotificationSettings {
    pub enabled: bool,
    pub due_date_reminder: bool,
    pub due_date_lead_hours: u32,
    pub timer_reminder: bool,
    pub timer_threshold_minutes: u32,
    pub time_block_reminder: bool,
    pub time_block_lead_minutes: u32,
    pub dnd_during_focus: bool,
}

impl Default for NotificationSettings {
    fn default() -> Self {
        Self {
            enabled: default_true(),
            due_date_reminder: default_true(),
            due_date_lead_hours: default_due_date_lead_hours(),
            timer_reminder: default_true(),
            timer_threshold_minutes: default_timer_threshold_minutes(),
            time_block_reminder: default_true(),
            time_block_lead_minutes: default_time_block_lead_minutes(),
            dnd_during_focus: default_true(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(default, rename_all = "camelCase")]
pub struct UserProfileSettings {
    pub display_name: String,
    pub work_field: String,
}

impl Default for UserProfileSettings {
    fn default() -> Self {
        Self {
            display_name: String::new(),
            work_field: default_work_field(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(default, rename_all = "camelCase")]
pub struct AccentSettings {
    pub mode: String,
    pub custom_hex: String,
}

impl Default for AccentSettings {
    fn default() -> Self {
        Self {
            mode: default_accent_mode(),
            custom_hex: default_accent_hex(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(default, rename_all = "camelCase")]
pub struct WallpaperSettings {
    pub source: String,
    pub preset_id: String,
    pub custom_file: Option<String>,
    pub blur_px: u32,
    pub dim_percent: u32,
    pub opacity_percent: u32,
}

impl Default for WallpaperSettings {
    fn default() -> Self {
        Self {
            source: default_wallpaper_source(),
            preset_id: default_wallpaper_preset(),
            custom_file: None,
            blur_px: default_wallpaper_blur(),
            dim_percent: default_wallpaper_dim(),
            opacity_percent: default_wallpaper_opacity(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(default, rename_all = "camelCase")]
pub struct LiquidGlassSettings {
    pub preset: String,
    pub blur_px: u32,
    pub surface_opacity: u32,
    pub rim_brightness: u32,
}

impl Default for LiquidGlassSettings {
    fn default() -> Self {
        Self {
            preset: default_glass_preset(),
            blur_px: default_glass_blur(),
            surface_opacity: default_glass_surface_opacity(),
            rim_brightness: default_glass_rim_brightness(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(default, rename_all = "camelCase")]
pub struct UpdaterSettings {
    pub auto_check_on_launch: bool,
}

impl Default for UpdaterSettings {
    fn default() -> Self {
        Self {
            auto_check_on_launch: default_true(),
        }
    }
}

fn default_local_ai_provider() -> String {
    "ollama".to_string()
}
fn default_local_ai_base_url() -> String {
    "http://127.0.0.1:11434".to_string()
}
fn default_local_ai_model() -> String {
    "llama3.2".to_string()
}
fn default_local_ai_timeout_secs() -> u64 {
    30
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(default, rename_all = "camelCase")]
pub struct LocalAiSettings {
    pub enabled: bool,
    pub provider: String,
    pub base_url: String,
    pub model: String,
    pub timeout_secs: u64,
}

impl Default for LocalAiSettings {
    fn default() -> Self {
        Self {
            enabled: false,
            provider: default_local_ai_provider(),
            base_url: default_local_ai_base_url(),
            model: default_local_ai_model(),
            timeout_secs: default_local_ai_timeout_secs(),
        }
    }
}

fn default_widget_opacity() -> u32 {
    92
}
fn default_widget_width() -> u32 {
    320
}
fn default_widget_height() -> u32 {
    420
}
fn default_widget_shortcut() -> String {
    "Alt+Shift+W".to_string()
}
fn default_drop_shelf_shortcut() -> String {
    "Alt+Shift+D".to_string()
}
fn default_ambient_scene() -> String {
    "off".to_string()
}
fn default_ambient_volume() -> u32 {
    40
}
fn default_work_apps() -> Vec<String> {
    vec![
        "code.exe".to_string(),
        "idea64.exe".to_string(),
        "figma.exe".to_string(),
        "windowsterminal.exe".to_string(),
        "devenv.exe".to_string(),
    ]
}
fn default_distraction_apps() -> Vec<String> {
    vec![
        "steam.exe".to_string(),
        "epicgameslauncher.exe".to_string(),
        "discord.exe".to_string(),
    ]
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(default, rename_all = "camelCase")]
pub struct DeepWorkSettings {
    pub context_tracking_enabled: bool,
    pub os_focus_assist_enabled: bool,
    pub work_apps: Vec<String>,
    pub distraction_apps: Vec<String>,
    pub drop_shelf_enabled: bool,
    pub drop_shelf_shortcut: String,
    pub ambient_scene: String,
    pub ambient_volume: u32,
}

impl Default for DeepWorkSettings {
    fn default() -> Self {
        Self {
            context_tracking_enabled: false, // STRICT opt-in
            os_focus_assist_enabled: false,
            work_apps: default_work_apps(),
            distraction_apps: default_distraction_apps(),
            drop_shelf_enabled: default_true(),
            drop_shelf_shortcut: default_drop_shelf_shortcut(),
            ambient_scene: default_ambient_scene(),
            ambient_volume: default_ambient_volume(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(default, rename_all = "camelCase")]
pub struct WidgetSettings {
    pub open_on_startup: bool,
    pub always_on_top: bool,
    pub opacity_percent: u32,
    pub x: Option<i32>,
    pub y: Option<i32>,
    pub width: u32,
    pub height: u32,
    pub shortcut_enabled: bool,
    pub shortcut: String,
}

impl Default for WidgetSettings {
    fn default() -> Self {
        Self {
            open_on_startup: false,
            always_on_top: default_true(),
            opacity_percent: default_widget_opacity(),
            x: None,
            y: None,
            width: default_widget_width(),
            height: default_widget_height(),
            shortcut_enabled: default_true(),
            shortcut: default_widget_shortcut(),
        }
    }
}

fn default_lan_sync_port() -> u16 {
    27443
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(default, rename_all = "camelCase")]
pub struct LanSyncSettings {
    pub enabled: bool,
    pub port: u16,
}

impl Default for LanSyncSettings {
    fn default() -> Self {
        Self {
            enabled: false,
            port: default_lan_sync_port(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(default, rename_all = "camelCase")]
pub struct AppSettings {
    pub version: u32,
    pub onboarding_completed: bool,
    pub has_seen_quick_guide: bool,
    pub last_seen_version: String,
    pub locale: String,
    pub design_system: String,
    pub color_mode: String,
    pub profile: UserProfileSettings,
    pub accent: AccentSettings,
    pub wallpaper: WallpaperSettings,
    pub liquid_glass: LiquidGlassSettings,
    pub tray: TraySettings,
    pub quick_capture: QuickCaptureSettings,
    pub notifications: NotificationSettings,
    pub updater: UpdaterSettings,
    pub local_ai: LocalAiSettings,
    pub widget: WidgetSettings,
    pub deep_work: DeepWorkSettings,
    pub lan_sync: LanSyncSettings,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            version: default_version(),
            onboarding_completed: false,
            has_seen_quick_guide: false,
            last_seen_version: String::new(),
            locale: default_locale(),
            design_system: default_design_system(),
            color_mode: default_color_mode(),
            profile: UserProfileSettings::default(),
            accent: AccentSettings::default(),
            wallpaper: WallpaperSettings::default(),
            liquid_glass: LiquidGlassSettings::default(),
            tray: TraySettings::default(),
            quick_capture: QuickCaptureSettings::default(),
            notifications: NotificationSettings::default(),
            updater: UpdaterSettings::default(),
            local_ai: LocalAiSettings::default(),
            widget: WidgetSettings::default(),
            deep_work: DeepWorkSettings::default(),
            lan_sync: LanSyncSettings::default(),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadedSettings {
    pub exists: bool,
    pub settings: AppSettings,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WallpaperImportResult {
    pub filename: String,
    pub path: String,
    pub data_url: String,
}

pub fn load_settings(path: &Path) -> Result<LoadedSettings, String> {
    if !path.exists() {
        return Ok(LoadedSettings {
            exists: false,
            settings: AppSettings::default(),
        });
    }
    let raw = fs::read_to_string(path)
        .map_err(|e| format!("Failed to read settings file {}: {e}", path.display()))?;
    let raw = raw.trim_start_matches('\u{feff}');
    let mut settings: AppSettings = serde_json::from_str(raw)
        .map_err(|e| format!("Failed to parse settings file {}: {e}", path.display()))?;
    // v1.2.0 reserves Ctrl+Shift+W for the Vault Switcher; migrate pre-1.2.0 Widget default.
    if settings.widget.shortcut == "Ctrl+Shift+W" && is_pre_v120(&settings.last_seen_version) {
        settings.widget.shortcut = "Alt+Shift+W".to_string();
    }
    Ok(LoadedSettings {
        exists: true,
        settings,
    })
}

fn is_pre_v120(version: &str) -> bool {
    let v = version.trim().trim_start_matches('v');
    if v.is_empty() {
        return true;
    }
    let mut parts = v.split('.').map(|p| p.parse::<u32>().unwrap_or(0));
    let major = parts.next().unwrap_or(0);
    let minor = parts.next().unwrap_or(0);
    (major, minor) < (1, 2)
}

pub fn save_settings(path: &Path, settings: &AppSettings) -> Result<(), String> {
    if let Some(parent) = path.parent()
        && !parent.as_os_str().is_empty()
    {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create settings directory {}: {e}", parent.display()))?;
    }
    let json = serde_json::to_string_pretty(settings)
        .map_err(|e| format!("Failed to serialize settings: {e}"))?;

    let tmp_path = path.with_extension("json.tmp");
    fs::write(&tmp_path, json.as_bytes())
        .map_err(|e| format!("Failed to write temporary settings file: {e}"))?;

    if let Err(err) = fs::rename(&tmp_path, path) {
        // Fallback for platforms/filesystems where rename over existing fails
        let _ = fs::remove_file(path);
        fs::rename(&tmp_path, path).map_err(|_| {
            let _ = fs::remove_file(&tmp_path);
            format!("Failed to commit settings file {}: {err}", path.display())
        })?;
    }
    Ok(())
}

fn mime_for_extension(ext: &str) -> Option<&'static str> {
    match ext.to_ascii_lowercase().as_str() {
        "png" => Some("image/png"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "webp" => Some("image/webp"),
        _ => None,
    }
}

pub fn validate_wallpaper_filename(name: &str) -> Result<String, String> {
    if name.is_empty() {
        return Err("Wallpaper filename cannot be empty.".to_string());
    }
    if name.contains('/') || name.contains('\\') || name.contains("..") {
        return Err("Invalid wallpaper filename.".to_string());
    }
    let path = Path::new(name);
    if path.components().count() != 1 {
        return Err("Invalid wallpaper filename.".to_string());
    }
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .ok_or_else(|| "Wallpaper file must have an image extension.".to_string())?;
    mime_for_extension(&ext)
        .ok_or_else(|| format!("Unsupported wallpaper image format: .{ext}"))?;
    Ok(ext)
}

fn sanitize_stem(stem: &str) -> String {
    let mut out = String::new();
    for ch in stem.chars() {
        if ch.is_ascii_alphanumeric() || ch == '-' || ch == '_' {
            out.push(ch.to_ascii_lowercase());
        } else if !out.ends_with('-') && !out.is_empty() {
            out.push('-');
        }
        if out.len() >= 32 {
            break;
        }
    }
    let trimmed = out.trim_matches('-').to_string();
    if trimmed.is_empty() {
        "wallpaper".to_string()
    } else {
        trimmed
    }
}

pub fn base64_encode(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    let mut i = 0;
    while i < input.len() {
        let b0 = input[i] as u32;
        let b1 = if i + 1 < input.len() { input[i + 1] as u32 } else { 0 };
        let b2 = if i + 2 < input.len() { input[i + 2] as u32 } else { 0 };
        let triple = (b0 << 16) | (b1 << 8) | b2;

        out.push(TABLE[((triple >> 18) & 0x3f) as usize] as char);
        out.push(TABLE[((triple >> 12) & 0x3f) as usize] as char);
        if i + 1 < input.len() {
            out.push(TABLE[((triple >> 6) & 0x3f) as usize] as char);
        } else {
            out.push('=');
        }
        if i + 2 < input.len() {
            out.push(TABLE[(triple & 0x3f) as usize] as char);
        } else {
            out.push('=');
        }
        i += 3;
    }
    out
}

fn data_url_from_bytes(bytes: &[u8], ext: &str) -> Result<String, String> {
    let mime = mime_for_extension(ext)
        .ok_or_else(|| format!("Unsupported wallpaper image format: .{ext}"))?;
    Ok(format!("data:{mime};base64,{}", base64_encode(bytes)))
}

fn resolve_safe_wallpaper_path(wallpapers_dir: &Path, filename: &str) -> Result<(PathBuf, String), String> {
    let ext = validate_wallpaper_filename(filename)?;
    Ok((wallpapers_dir.join(filename), ext))
}

pub fn import_wallpaper(
    wallpapers_dir: &Path,
    source_path: &Path,
    previous_file: Option<&str>,
) -> Result<WallpaperImportResult, String> {
    if !source_path.exists() || !source_path.is_file() {
        return Err(format!("Source image not found: {}", source_path.display()));
    }

    let ext = source_path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .ok_or_else(|| "Selected file has no image extension.".to_string())?;
    mime_for_extension(&ext).ok_or_else(|| {
        format!("Unsupported wallpaper format '.{ext}'. Use PNG, JPG, JPEG, or WebP.")
    })?;

    let meta = fs::metadata(source_path)
        .map_err(|e| format!("Failed to inspect source image: {e}"))?;
    if meta.len() > MAX_WALLPAPER_BYTES {
        return Err("Wallpaper image exceeds the 25 MB limit.".to_string());
    }

    let bytes = fs::read(source_path)
        .map_err(|e| format!("Failed to read source image: {e}"))?;

    fs::create_dir_all(wallpapers_dir)
        .map_err(|e| format!("Failed to create wallpapers directory: {e}"))?;

    let stem = source_path
        .file_stem()
        .and_then(|s| s.to_str())
        .map(sanitize_stem)
        .unwrap_or_else(|| "wallpaper".to_string());
    let ts_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let filename = format!("wp-{ts_ms}-{stem}.{ext}");
    let dest_path = wallpapers_dir.join(&filename);

    fs::write(&dest_path, &bytes)
        .map_err(|e| format!("Failed to save wallpaper copy: {e}"))?;

    if let Some(prev) = previous_file
        && prev != filename
        && let Ok((prev_path, _)) = resolve_safe_wallpaper_path(wallpapers_dir, prev)
    {
        let _ = fs::remove_file(prev_path);
    }

    let data_url = data_url_from_bytes(&bytes, &ext)?;

    Ok(WallpaperImportResult {
        filename,
        path: dest_path.to_string_lossy().into_owned(),
        data_url,
    })
}

pub fn read_wallpaper_data_url(wallpapers_dir: &Path, filename: &str) -> Result<String, String> {
    let (target, ext) = resolve_safe_wallpaper_path(wallpapers_dir, filename)?;
    if !target.exists() {
        return Err("Wallpaper file no longer exists in app storage.".to_string());
    }
    let bytes = fs::read(&target)
        .map_err(|e| format!("Failed to read wallpaper file: {e}"))?;
    data_url_from_bytes(&bytes, &ext)
}

pub fn delete_wallpaper(wallpapers_dir: &Path, filename: &str) -> Result<(), String> {
    let (target, _) = resolve_safe_wallpaper_path(wallpapers_dir, filename)?;
    if target.exists() {
        fs::remove_file(&target)
            .map_err(|e| format!("Failed to delete wallpaper file: {e}"))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "ferro-settings-test-{}-{}-{}",
            name,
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
    fn settings_round_trip_and_partial_defaults() {
        let dir = temp_dir("roundtrip");
        let path = dir.join("settings.json");

        let missing = load_settings(&path).unwrap();
        assert!(!missing.exists);
        assert!(!missing.settings.onboarding_completed);
        assert!(!missing.settings.has_seen_quick_guide);
        assert_eq!(missing.settings.accent.mode, "project");

        let mut s = AppSettings::default();
        s.onboarding_completed = true;
        s.has_seen_quick_guide = true;
        s.locale = "vi".into();
        s.design_system = "liquid-glass".into();
        s.profile.display_name = "Minh Quân".into();
        s.profile.work_field = "design".into();
        s.accent.mode = "custom".into();
        s.accent.custom_hex = "#10893E".into();
        s.wallpaper.source = "preset".into();
        s.wallpaper.preset_id = "ocean-prism".into();
        s.wallpaper.blur_px = 18;
        s.liquid_glass.preset = "tinted".into();
        s.liquid_glass.blur_px = 32;

        save_settings(&path, &s).unwrap();
        let loaded = load_settings(&path).unwrap();
        assert!(loaded.exists);
        assert_eq!(loaded.settings, s);

        // Partial JSON falls back cleanly to defaults
        fs::write(&path, r#"{"onboardingCompleted": true, "locale": "vi"}"#).unwrap();
        let partial = load_settings(&path).unwrap();
        assert!(partial.exists);
        assert!(partial.settings.onboarding_completed);
        assert!(!partial.settings.has_seen_quick_guide);
        assert_eq!(partial.settings.locale, "vi");
        assert_eq!(partial.settings.liquid_glass.preset, "standard");
        assert_eq!(partial.settings.wallpaper.opacity_percent, 85);
        assert!(partial.settings.tray.minimize_to_tray_on_close);
        assert!(partial.settings.quick_capture.enabled);
        assert_eq!(partial.settings.quick_capture.shortcut, "Ctrl+Shift+Space");
        assert!(partial.settings.notifications.enabled);
        assert!(partial.settings.notifications.due_date_reminder);
        assert_eq!(partial.settings.notifications.due_date_lead_hours, 24);
        assert!(partial.settings.notifications.timer_reminder);
        assert_eq!(partial.settings.notifications.timer_threshold_minutes, 120);
        assert!(partial.settings.updater.auto_check_on_launch);
        assert!(!partial.settings.local_ai.enabled);
        assert_eq!(partial.settings.local_ai.provider, "ollama");
        assert_eq!(partial.settings.local_ai.base_url, "http://127.0.0.1:11434");
        assert_eq!(partial.settings.local_ai.model, "llama3.2");
        assert_eq!(partial.settings.local_ai.timeout_secs, 30);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn v014_local_ai_settings_round_trip() {
        let dir = temp_dir("v014-local-ai");
        let path = dir.join("settings.json");

        let mut s = AppSettings::default();
        s.local_ai.enabled = true;
        s.local_ai.provider = "lmstudio".into();
        s.local_ai.base_url = "http://127.0.0.1:1234".into();
        s.local_ai.model = "qwen2.5-7b-instruct".into();
        s.local_ai.timeout_secs = 45;

        save_settings(&path, &s).unwrap();
        let loaded = load_settings(&path).unwrap();
        assert_eq!(loaded.settings, s);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn v013_updater_settings_round_trip() {
        let dir = temp_dir("v013-updater");
        let path = dir.join("settings.json");

        let mut s = AppSettings::default();
        s.updater.auto_check_on_launch = false;

        save_settings(&path, &s).unwrap();
        let loaded = load_settings(&path).unwrap();
        assert_eq!(loaded.settings, s);
        assert!(!loaded.settings.updater.auto_check_on_launch);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn v012_settings_round_trip() {
        let dir = temp_dir("v012-roundtrip");
        let path = dir.join("settings.json");

        let mut s = AppSettings::default();
        s.tray.minimize_to_tray_on_close = false;
        s.quick_capture.enabled = false;
        s.quick_capture.shortcut = "Alt+Shift+Space".into();
        s.notifications.enabled = true;
        s.notifications.due_date_reminder = false;
        s.notifications.due_date_lead_hours = 48;
        s.notifications.timer_reminder = true;
        s.notifications.timer_threshold_minutes = 60;

        save_settings(&path, &s).unwrap();
        let loaded = load_settings(&path).unwrap();
        assert_eq!(loaded.settings, s);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn base64_matches_rfc4648_vectors() {
        assert_eq!(base64_encode(b""), "");
        assert_eq!(base64_encode(b"f"), "Zg==");
        assert_eq!(base64_encode(b"fo"), "Zm8=");
        assert_eq!(base64_encode(b"foo"), "Zm9v");
        assert_eq!(base64_encode(b"foob"), "Zm9vYg==");
        assert_eq!(base64_encode(b"fooba"), "Zm9vYmE=");
        assert_eq!(base64_encode(b"foobar"), "Zm9vYmFy");
    }

    #[test]
    fn wallpaper_import_read_delete_and_security_checks() {
        let dir = temp_dir("wallpaper");
        let wp_dir = dir.join("wallpapers");
        let src = dir.join("My Photo!.png");
        let fake_png = [137u8, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3];
        fs::write(&src, fake_png).unwrap();

        let imported = import_wallpaper(&wp_dir, &src, None).unwrap();
        assert!(imported.filename.ends_with(".png"));
        assert!(imported.data_url.starts_with("data:image/png;base64,"));
        assert!(wp_dir.join(&imported.filename).exists());

        let read_back = read_wallpaper_data_url(&wp_dir, &imported.filename).unwrap();
        assert_eq!(read_back, imported.data_url);

        // Reject replacing with invalid extension
        let bad = dir.join("malware.exe");
        fs::write(&bad, b"nope").unwrap();
        assert!(import_wallpaper(&wp_dir, &bad, None).is_err());

        // Reject path traversal
        assert!(read_wallpaper_data_url(&wp_dir, "../secret.png").is_err());
        assert!(read_wallpaper_data_url(&wp_dir, "a\\b.png").is_err());
        assert!(delete_wallpaper(&wp_dir, "..\\evil.png").is_err());

        // Replacing removes previous wallpaper copy
        let src2 = dir.join("Second.webp");
        fs::write(&src2, b"RIFF1234WEBP").unwrap();
        let imported2 = import_wallpaper(&wp_dir, &src2, Some(&imported.filename)).unwrap();
        assert!(wp_dir.join(&imported2.filename).exists());
        assert!(!wp_dir.join(&imported.filename).exists());

        delete_wallpaper(&wp_dir, &imported2.filename).unwrap();
        assert!(!wp_dir.join(&imported2.filename).exists());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn v015_widget_settings_round_trip() {
        let dir = temp_dir("widget-settings");
        let path = dir.join("settings.json");
        let mut s = AppSettings::default();
        assert_eq!(s.widget.width, 320);
        assert_eq!(s.widget.height, 420);
        assert!(s.widget.always_on_top);
        assert!(!s.widget.open_on_startup);

        s.widget.open_on_startup = true;
        s.widget.opacity_percent = 80;
        s.widget.x = Some(1200);
        s.widget.y = Some(64);
        save_settings(&path, &s).unwrap();

        let loaded = load_settings(&path).unwrap();
        assert_eq!(loaded.settings.widget, s.widget);

        let _ = fs::remove_dir_all(&dir);
    }
}
