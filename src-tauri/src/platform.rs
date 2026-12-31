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
    if design_system == "liquid-glass" {
        if window_vibrancy::apply_mica(window, Some(is_dark)).is_err() {
            let tint = if is_dark {
                Some((24, 24, 28, 170))
            } else {
                Some((245, 245, 248, 180))
            };
            window_vibrancy::apply_acrylic(window, tint)
                .map_err(|err| format!("Failed to apply window vibrancy: {err}"))?;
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
