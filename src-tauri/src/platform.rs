use std::path::{Path, PathBuf};
use std::process::Command;

use serde::Serialize;
use tauri::WebviewWindow;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CliPathStatus {
    pub supported: bool,
    pub installed: bool,
    pub bin_dir: String,
    pub exe_path: String,
    pub mcp_command: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AutostartStatus {
    pub supported: bool,
    pub enabled: bool,
    pub exe_path: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OsPlatformInfo {
    pub os: String,
    pub build: u32,
    pub scale_factor: f64,
}

pub fn classify_windows_build(build: u32) -> &'static str {
    if build > 0 && build < 22_000 {
        "win10"
    } else {
        "win11"
    }
}

#[cfg(target_os = "windows")]
pub fn get_windows_build_number() -> u32 {
    #[repr(C)]
    struct OsVersionInfoExW {
        dw_os_version_info_size: u32,
        dw_major_version: u32,
        dw_minor_version: u32,
        dw_build_number: u32,
        dw_platform_id: u32,
        sz_csd_version: [u16; 128],
        w_service_pack_major: u16,
        w_service_pack_minor: u16,
        w_suite_mask: u16,
        w_product_type: u8,
        w_reserved: u8,
    }

    #[link(name = "ntdll")]
    unsafe extern "system" {
        fn RtlGetVersion(lp_version_information: *mut OsVersionInfoExW) -> i32;
    }

    let mut info = OsVersionInfoExW {
        dw_os_version_info_size: std::mem::size_of::<OsVersionInfoExW>() as u32,
        dw_major_version: 0,
        dw_minor_version: 0,
        dw_build_number: 0,
        dw_platform_id: 0,
        sz_csd_version: [0; 128],
        w_service_pack_major: 0,
        w_service_pack_minor: 0,
        w_suite_mask: 0,
        w_product_type: 0,
        w_reserved: 0,
    };

    let status = unsafe { RtlGetVersion(&mut info) };
    if status == 0 && info.dw_build_number > 0 {
        return info.dw_build_number;
    }

    // Fallback: Registry CurrentBuildNumber (never use GetVersionExW).
    use winreg::RegKey;
    use winreg::enums::HKEY_LOCAL_MACHINE;
    RegKey::predef(HKEY_LOCAL_MACHINE)
        .open_subkey(r"SOFTWARE\Microsoft\Windows NT\CurrentVersion")
        .and_then(|key| key.get_value::<String, _>("CurrentBuildNumber"))
        .ok()
        .and_then(|raw| raw.trim().parse::<u32>().ok())
        .unwrap_or(0)
}

#[cfg(not(target_os = "windows"))]
pub fn get_windows_build_number() -> u32 {
    0
}

pub fn get_os_platform_info(window: &WebviewWindow) -> OsPlatformInfo {
    let scale_factor = window.scale_factor().unwrap_or(1.0);
    if let Ok(forced) = std::env::var("FERRO_FORCE_OS") {
        let lower = forced.trim().to_ascii_lowercase();
        if lower == "win10" {
            return OsPlatformInfo {
                os: "win10".to_string(),
                build: 19_045,
                scale_factor,
            };
        }
        if lower == "win11" {
            return OsPlatformInfo {
                os: "win11".to_string(),
                build: 22_631,
                scale_factor,
            };
        }
    }
    #[cfg(target_os = "windows")]
    {
        let build = get_windows_build_number();
        OsPlatformInfo {
            os: classify_windows_build(build).to_string(),
            build,
            scale_factor,
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        OsPlatformInfo {
            os: current_platform().to_string(),
            build: 0,
            scale_factor,
        }
    }
}

pub fn apply_initial_window_background(
    window: &WebviewWindow,
    is_dark: bool,
    transparent: bool,
) {
    let color = if transparent {
        tauri::window::Color(0, 0, 0, 0)
    } else if is_dark {
        tauri::window::Color(17, 18, 24, 255)
    } else {
        tauri::window::Color(247, 247, 252, 255)
    };
    let _ = window.set_background_color(Some(color));
}

#[cfg(target_os = "windows")]
pub fn configure_win10_frameless_snap(window: &WebviewWindow) {
    const GWL_STYLE: i32 = -16;
    const WS_THICKFRAME: isize = 0x0004_0000;
    const WS_MAXIMIZEBOX: isize = 0x0001_0000;
    const WS_MINIMIZEBOX: isize = 0x0002_0000;

    #[link(name = "user32")]
    unsafe extern "system" {
        fn GetWindowLongPtrW(hwnd: *mut std::ffi::c_void, index: i32) -> isize;
        fn SetWindowLongPtrW(
            hwnd: *mut std::ffi::c_void,
            index: i32,
            new_long: isize,
        ) -> isize;
    }

    if let Ok(hwnd) = window.hwnd() {
        let ptr = hwnd.0 as *mut std::ffi::c_void;
        unsafe {
            let current = GetWindowLongPtrW(ptr, GWL_STYLE);
            let desired = current | WS_THICKFRAME | WS_MAXIMIZEBOX | WS_MINIMIZEBOX;
            if desired != current {
                let _ = SetWindowLongPtrW(ptr, GWL_STYLE, desired);
            }
        }
    }
}

#[cfg(not(target_os = "windows"))]
pub fn configure_win10_frameless_snap(_window: &WebviewWindow) {}

pub fn current_platform() -> &'static str {
    if cfg!(target_os = "windows") {
        "windows"
    } else if cfg!(target_os = "macos") {
        "macos"
    } else {
        "linux"
    }
}

#[cfg(target_os = "windows")]
pub fn apply_window_effect(
    window: &WebviewWindow,
    design_system: &str,
    is_dark: bool,
) -> Result<(), String> {
    let build = get_windows_build_number();
    let is_win10 = std::env::var("FERRO_FORCE_OS")
        .map(|v| v.trim().eq_ignore_ascii_case("win10"))
        .unwrap_or(false)
        || (build > 0 && build < 22_000);

    if design_system == "liquid-glass" {
        let tint = if is_dark {
            Some((24, 24, 28, 170))
        } else {
            Some((245, 245, 248, 180))
        };
        if is_win10 {
            let _ = window_vibrancy::clear_mica(window);
            let _ = window_vibrancy::apply_acrylic(window, tint);
        } else if window_vibrancy::apply_mica(window, Some(is_dark)).is_err() {
            let _ = window_vibrancy::apply_acrylic(window, tint);
        }
    } else {
        let _ = window_vibrancy::clear_mica(window);
        let _ = window_vibrancy::clear_acrylic(window);
    }
    Ok(())
}

#[cfg(target_os = "macos")]
pub fn apply_window_effect(
    window: &WebviewWindow,
    design_system: &str,
    _is_dark: bool,
) -> Result<(), String> {
    if design_system == "liquid-glass" {
        window_vibrancy::apply_vibrancy(
            window,
            window_vibrancy::NSVisualEffectMaterial::UnderWindowBackground,
            None,
            None,
        )
        .map_err(|err| format!("Failed to apply macOS vibrancy: {err}"))?;
    } else {
        let _ = window_vibrancy::clear_vibrancy(window);
    }
    Ok(())
}

#[cfg(not(any(target_os = "windows", target_os = "macos")))]
pub fn apply_window_effect(
    _window: &WebviewWindow,
    _design_system: &str,
    _is_dark: bool,
) -> Result<(), String> {
    Ok(())
}

pub fn open_path(path: &str) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        Command::new("cmd")
            .args(["/C", "start", "", path])
            .creation_flags(0x08000000)
            .spawn()
            .map_err(|e| format!("Failed to open path: {e}"))?;
        Ok(())
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(path)
            .spawn()
            .map_err(|e| format!("Failed to open path: {e}"))?;
        Ok(())
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        Command::new("xdg-open")
            .arg(path)
            .spawn()
            .map_err(|e| format!("Failed to open path: {e}"))?;
        Ok(())
    }
}

pub fn reveal_in_file_manager(path: &str) -> Result<(), String> {
    let target = Path::new(path);
    #[cfg(target_os = "windows")]
    {
        if target.is_dir() {
            Command::new("explorer")
                .arg(target)
                .spawn()
                .map_err(|e| format!("Failed to reveal folder: {e}"))?;
        } else {
            Command::new("explorer")
                .arg(format!("/select,{}", target.display()))
                .spawn()
                .map_err(|e| format!("Failed to reveal file: {e}"))?;
        }
        Ok(())
    }
    #[cfg(target_os = "macos")]
    {
        let mut cmd = Command::new("open");
        if target.is_file() {
            cmd.arg("-R");
        }
        cmd.arg(target)
            .spawn()
            .map_err(|e| format!("Failed to reveal path: {e}"))?;
        Ok(())
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let dir = if target.is_dir() {
            target
        } else {
            target.parent().unwrap_or(target)
        };
        Command::new("xdg-open")
            .arg(dir)
            .spawn()
            .map_err(|e| format!("Failed to reveal folder: {e}"))?;
        Ok(())
    }
}

pub fn reveal_or_open_parent_dir(path: &str) -> Result<(), String> {
    let target = Path::new(path);
    let mut candidate = if target.is_dir() {
        target
    } else {
        target.parent().unwrap_or(target)
    };
    while !candidate.exists() {
        match candidate.parent() {
            Some(parent) if !parent.as_os_str().is_empty() => candidate = parent,
            _ => return Err(format!("Config folder does not exist: {path}")),
        }
    }
    reveal_in_file_manager(&candidate.to_string_lossy())
}

pub fn find_mcp_binary() -> PathBuf {
    let bin_name = if cfg!(target_os = "windows") {
        "ferro-mcp.exe"
    } else {
        "ferro-mcp"
    };
    if let Ok(exe) = std::env::current_exe()
        && let Some(dir) = exe.parent()
    {
        let sibling = dir.join(bin_name);
        if sibling.exists() {
            return sibling;
        }
        let bin_sub = dir.join("bin").join(bin_name);
        if bin_sub.exists() {
            return bin_sub;
        }
        if let Some(parent) = dir.parent() {
            let release_bin = parent.join("release").join(bin_name);
            if release_bin.exists() {
                return release_bin;
            }
            let debug_bin = parent.join("debug").join(bin_name);
            if debug_bin.exists() {
                return debug_bin;
            }
        }
        return sibling;
    }
    PathBuf::from(bin_name)
}

pub fn find_cli_binary() -> PathBuf {
    let bin_name = if cfg!(target_os = "windows") {
        "ferroboard.exe"
    } else {
        "ferroboard"
    };
    if let Ok(exe) = std::env::current_exe()
        && let Some(dir) = exe.parent()
    {
        let sibling = dir.join(bin_name);
        if sibling.exists() {
            return sibling;
        }
        let bin_sub = dir.join("bin").join(bin_name);
        if bin_sub.exists() {
            return bin_sub;
        }
        // Development build layout: target/debug/ferro-board.exe -> target/debug/ferroboard.exe
        // or target/release/ferroboard.exe
        if let Some(parent) = dir.parent() {
            let release_bin = parent.join("release").join(bin_name);
            if release_bin.exists() {
                return release_bin;
            }
            let debug_bin = parent.join("debug").join(bin_name);
            if debug_bin.exists() {
                return debug_bin;
            }
        }
        return sibling;
    }
    PathBuf::from(bin_name)
}

fn normalize_dir(path: &str) -> String {
    path.trim()
        .trim_end_matches(['\\', '/'])
        .to_ascii_lowercase()
}

#[cfg(target_os = "windows")]
pub fn get_cli_path_status() -> CliPathStatus {
    use winreg::RegKey;
    use winreg::enums::HKEY_CURRENT_USER;

    let exe = find_cli_binary();
    let bin_dir = exe
        .parent()
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_default();
    let exe_path = exe.to_string_lossy().into_owned();
    let target_norm = normalize_dir(&bin_dir);

    let installed = RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey("Environment")
        .and_then(|env| env.get_value::<String, _>("Path"))
        .map(|raw| {
            raw.split(';')
                .any(|entry| !entry.trim().is_empty() && normalize_dir(entry) == target_norm)
        })
        .unwrap_or(false);

    let mcp_command = format!("claude mcp add ferroboard -- \"{exe_path}\" mcp");

    CliPathStatus {
        supported: true,
        installed,
        bin_dir,
        exe_path,
        mcp_command,
    }
}

#[cfg(target_os = "windows")]
pub fn set_cli_path_installed(enabled: bool) -> Result<CliPathStatus, String> {
    use winreg::RegKey;
    use winreg::enums::{HKEY_CURRENT_USER, KEY_READ, KEY_WRITE};

    let exe = find_cli_binary();
    let bin_dir = exe
        .parent()
        .map(|p| p.to_string_lossy().into_owned())
        .ok_or_else(|| "Could not determine CLI directory.".to_string())?;
    let target_norm = normalize_dir(&bin_dir);

    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let (env, _) = hkcu
        .create_subkey_with_flags("Environment", KEY_READ | KEY_WRITE)
        .map_err(|e| format!("Failed to open HKCU\\Environment: {e}"))?;

    let current: String = env.get_value("Path").unwrap_or_default();
    let mut parts: Vec<String> = current
        .split(';')
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned)
        .collect();

    if enabled {
        if !parts.iter().any(|p| normalize_dir(p) == target_norm) {
            parts.push(bin_dir);
        }
    } else {
        parts.retain(|p| normalize_dir(p) != target_norm);
    }

    let updated = parts.join(";");
    env.set_value("Path", &updated)
        .map_err(|e| format!("Failed to update User PATH: {e}"))?;

    Ok(get_cli_path_status())
}

#[cfg(not(target_os = "windows"))]
pub fn get_cli_path_status() -> CliPathStatus {
    let exe = find_cli_binary();
    let bin_dir = exe
        .parent()
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_default();
    let exe_path = exe.to_string_lossy().into_owned();
    let mcp_command = format!("claude mcp add ferroboard -- \"{exe_path}\" mcp");
    CliPathStatus {
        supported: false,
        installed: false,
        bin_dir,
        exe_path,
        mcp_command,
    }
}

#[cfg(not(target_os = "windows"))]
pub fn set_cli_path_installed(_enabled: bool) -> Result<CliPathStatus, String> {
    Ok(get_cli_path_status())
}

#[cfg(target_os = "windows")]
const AUTOSTART_RUN_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
#[cfg(target_os = "windows")]
const AUTOSTART_VALUE_NAME: &str = "FerroBoard";

#[cfg(target_os = "windows")]
pub fn get_autostart_status() -> AutostartStatus {
    use winreg::RegKey;
    use winreg::enums::HKEY_CURRENT_USER;

    let exe_path = std::env::current_exe()
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_default();

    let enabled = RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey(AUTOSTART_RUN_KEY)
        .and_then(|run| run.get_value::<String, _>(AUTOSTART_VALUE_NAME))
        .map(|val| !val.trim().is_empty())
        .unwrap_or(false);

    AutostartStatus {
        supported: true,
        enabled,
        exe_path,
    }
}

#[cfg(target_os = "windows")]
pub fn set_autostart_enabled(enabled: bool) -> Result<AutostartStatus, String> {
    use winreg::RegKey;
    use winreg::enums::{HKEY_CURRENT_USER, KEY_READ, KEY_WRITE};

    let exe_path = std::env::current_exe()
        .map(|p| p.to_string_lossy().into_owned())
        .map_err(|e| format!("Could not determine application executable path: {e}"))?;

    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let (run_key, _) = hkcu
        .create_subkey_with_flags(AUTOSTART_RUN_KEY, KEY_READ | KEY_WRITE)
        .map_err(|e| format!("Failed to open HKCU\\{AUTOSTART_RUN_KEY}: {e}"))?;

    if enabled {
        let value = format!("\"{exe_path}\"");
        run_key
            .set_value(AUTOSTART_VALUE_NAME, &value)
            .map_err(|e| format!("Failed to enable autostart: {e}"))?;
    } else if let Err(err) = run_key.delete_value(AUTOSTART_VALUE_NAME)
        && err.kind() != std::io::ErrorKind::NotFound
    {
        return Err(format!("Failed to disable autostart: {err}"));
    }

    Ok(get_autostart_status())
}

#[cfg(not(target_os = "windows"))]
pub fn get_autostart_status() -> AutostartStatus {
    let exe_path = std::env::current_exe()
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_default();
    AutostartStatus {
        supported: false,
        enabled: false,
        exe_path,
    }
}

#[cfg(not(target_os = "windows"))]
pub fn set_autostart_enabled(_enabled: bool) -> Result<AutostartStatus, String> {
    Ok(get_autostart_status())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn classifies_windows_builds_accurately() {
        assert_eq!(classify_windows_build(19_041), "win10");
        assert_eq!(classify_windows_build(19_045), "win10");
        assert_eq!(classify_windows_build(21_999), "win10");
        assert_eq!(classify_windows_build(22_000), "win11");
        assert_eq!(classify_windows_build(22_631), "win11");
        assert_eq!(classify_windows_build(26_300), "win11");
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn reads_real_windows_build_number() {
        let build = get_windows_build_number();
        assert!(build >= 10_240, "expected modern Windows build, got {build}");
    }
}
