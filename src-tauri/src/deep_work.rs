use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
use std::time::{Duration, Instant};

use ferro_core::FocusTelemetrySummary;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

use crate::commands::map_err;
use crate::notifications;
use crate::settings::AppSettings;
use crate::state::AppState;

const POLL_INTERVAL: Duration = Duration::from_secs(4);
const DISTRACTION_THRESHOLD_SECS: i64 = 30;
const DISTRACTION_NUDGE_COOLDOWN: Duration = Duration::from_secs(300); // max 1 per 5 min

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FocusAssistStatus {
    pub supported: bool,
    pub dnd_active: bool,
}

/// Extracts ONLY the lowercase executable basename (e.g. `code.exe`).
/// Never reads window titles, URLs, or private window content.
#[cfg(target_os = "windows")]
pub fn active_foreground_process_name() -> Option<String> {
    use std::ffi::c_void;

    const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x1000;

    #[link(name = "user32")]
    unsafe extern "system" {
        fn GetForegroundWindow() -> *mut c_void;
        fn GetWindowThreadProcessId(hwnd: *mut c_void, lpdw_process_id: *mut u32) -> u32;
    }

    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn OpenProcess(dw_desired_access: u32, b_inherit_handle: i32, dw_process_id: u32) -> *mut c_void;
        fn QueryFullProcessImageNameW(
            h_process: *mut c_void,
            dw_flags: u32,
            lp_exe_name: *mut u16,
            lpdw_size: *mut u32,
        ) -> i32;
        fn CloseHandle(h_object: *mut c_void) -> i32;
    }

    unsafe {
        let hwnd = GetForegroundWindow();
        if hwnd.is_null() {
            return None;
        }
        let mut pid: u32 = 0;
        GetWindowThreadProcessId(hwnd, &mut pid);
        if pid == 0 {
            return None;
        }
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if handle.is_null() {
            return None;
        }
        let mut buf = vec![0u16; 512];
        let mut len: u32 = buf.len() as u32;
        let ok = QueryFullProcessImageNameW(handle, 0, buf.as_mut_ptr(), &mut len);
        let _ = CloseHandle(handle);
        if ok == 0 || len == 0 {
            return None;
        }
        let full = String::from_utf16_lossy(&buf[..len as usize]);
        let name = full.rsplit(['\\', '/']).next()?.trim().to_ascii_lowercase();
        if name.is_empty() { None } else { Some(name) }
    }
}

#[cfg(not(target_os = "windows"))]
pub fn active_foreground_process_name() -> Option<String> {
    None
}

pub fn classify_process(app_name: &str, work_apps: &[String], distraction_apps: &[String]) -> &'static str {
    let lower = app_name.trim().to_ascii_lowercase();
    if work_apps.iter().any(|w| w.trim().eq_ignore_ascii_case(&lower)) {
        return "work";
    }
    if distraction_apps.iter().any(|d| d.trim().eq_ignore_ascii_case(&lower)) {
        return "distraction";
    }
    "neutral"
}

/// Safely enables/disables Windows toast notifications (Focus Assist / DND proxy) via HKCU registry.
/// Falls back silently if OS or Group Policy denies write access.
#[cfg(target_os = "windows")]
pub fn set_windows_dnd_enabled(enabled: bool, state: &AppState) {
    use winreg::RegKey;
    use winreg::enums::{HKEY_CURRENT_USER, KEY_READ, KEY_WRITE};

    const SUBKEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Notifications\Settings";
    const VALUE: &str = "NOC_GLOBAL_SETTING_TOASTS_ENABLED";

    let mut prev_guard = match state.os_dnd_prev_state.lock() {
        Ok(g) => g,
        Err(_) => return,
    };

    if enabled {
        if prev_guard.is_some() {
            return; // already applied
        }
        if let Ok(key) = RegKey::predef(HKEY_CURRENT_USER).open_subkey_with_flags(SUBKEY, KEY_READ | KEY_WRITE) {
            let previous: Option<u32> = key.get_value(VALUE).ok();
            if key.set_value(VALUE, &0u32).is_ok() {
                *prev_guard = Some(previous);
            }
        }
    } else if let Some(prev) = prev_guard.take()
        && let Ok(key) = RegKey::predef(HKEY_CURRENT_USER).open_subkey_with_flags(SUBKEY, KEY_WRITE)
    {
        match prev {
            Some(v) => {
                let _ = key.set_value(VALUE, &v);
            }
            None => {
                let _ = key.delete_value(VALUE);
            }
        }
    }
}

#[cfg(not(target_os = "windows"))]
pub fn set_windows_dnd_enabled(_enabled: bool, _state: &AppState) {}

pub fn restore_windows_dnd_on_exit(app: &AppHandle) {
    if let Some(state) = app.try_state::<AppState>() {
        set_windows_dnd_enabled(false, &state);
    }
}

pub fn spawn_context_tracker(
    app: AppHandle,
    vault: crate::vault::VaultHandle,
    settings: Arc<std::sync::RwLock<AppSettings>>,
    is_focus_active: Arc<AtomicBool>,
) -> Arc<AtomicBool> {
    let stop = Arc::new(AtomicBool::new(false));
    let stop_flag = Arc::clone(&stop);

    let _ = thread::Builder::new()
        .name("ferro-context-tracker".into())
        .spawn(move || {
            let mut distraction_streak_secs = 0i64;
            let mut last_nudge = Instant::now() - DISTRACTION_NUDGE_COOLDOWN;

            while !stop_flag.load(Ordering::Relaxed) {
                thread::sleep(POLL_INTERVAL);
                if stop_flag.load(Ordering::Relaxed) {
                    break;
                }
                if !is_focus_active.load(Ordering::Relaxed) {
                    distraction_streak_secs = 0;
                    continue;
                }

                let (enabled, work_apps, distraction_apps, locale) = match settings.read() {
                    Ok(g) => (
                        g.deep_work.context_tracking_enabled,
                        g.deep_work.work_apps.clone(),
                        g.deep_work.distraction_apps.clone(),
                        g.locale.clone(),
                    ),
                    Err(_) => continue,
                };
                if !enabled {
                    distraction_streak_secs = 0;
                    continue;
                }

                let Some(proc_name) = active_foreground_process_name() else {
                    continue;
                };
                let cat = classify_process(&proc_name, &work_apps, &distraction_apps);
                let session_id = chrono::Local::now().format("%Y-%m-%d").to_string();
                let store = crate::vault::clone_vault_store(&vault);
                let _ = store.record_focus_telemetry(&session_id, &proc_name, cat, POLL_INTERVAL.as_secs() as i64);

                if cat == "distraction" {
                    distraction_streak_secs += POLL_INTERVAL.as_secs() as i64;
                    if distraction_streak_secs >= DISTRACTION_THRESHOLD_SECS
                        && last_nudge.elapsed() >= DISTRACTION_NUDGE_COOLDOWN
                    {
                        last_nudge = Instant::now();
                        let (title, body) = if locale == "vi" {
                            (
                                "Nhắc nhẹ Deep Work",
                                format!("Bạn đang mở {proc_name} trong phiên Focus. Quay lại công việc nhé!"),
                            )
                        } else {
                            (
                                "Deep Work Nudge",
                                format!("You opened {proc_name} during Focus. Gently head back when ready."),
                            )
                        };
                        let _ = notifications::send_notification(&app, title, &body);
                        let _ = app.emit("ferro:deep-work-nudge", &proc_name);
                    }
                } else {
                    distraction_streak_secs = 0;
                }
            }
        });

    stop
}

#[tauri::command]
pub fn get_deep_work_summary(
    state: State<'_, AppState>,
    days: Option<i64>,
) -> Result<FocusTelemetrySummary, String> {
    let store = state.store();
    let lookback_days = days.unwrap_or(7).clamp(1, 365);
    let since_ms = (chrono::Local::now() - chrono::Duration::days(lookback_days)).timestamp_millis();
    store.get_focus_telemetry_summary(since_ms).map_err(map_err)
}

#[tauri::command]
pub fn get_focus_assist_status(state: State<'_, AppState>) -> FocusAssistStatus {
    let dnd_active = state
        .os_dnd_prev_state
        .lock()
        .map(|g| g.is_some())
        .unwrap_or(false);
    FocusAssistStatus {
        supported: cfg!(target_os = "windows"),
        dnd_active,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn classifies_processes_case_insensitively_without_titles() {
        let work = vec!["Code.exe".into(), "idea64.exe".into()];
        let dist = vec!["steam.exe".into(), "discord.exe".into()];
        assert_eq!(classify_process("code.exe", &work, &dist), "work");
        assert_eq!(classify_process("STEAM.EXE", &work, &dist), "distraction");
        assert_eq!(classify_process("explorer.exe", &work, &dist), "neutral");
    }
}
