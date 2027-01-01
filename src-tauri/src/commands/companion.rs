use chrono::{Local, Timelike};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};

use crate::commands::local_ai::{ReqwestTransport, chat_with};
use crate::companion::{self, CompanionPrefs, CompanionStatusDto, TimerSyncPayload};
use crate::quick_capture;
use crate::state::AppState;
use crate::tray;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompanionBriefingRequest {
    pub persona: String,
    pub locale: String,
    pub overdue_count: usize,
    pub due_today_count: usize,
    pub top_tasks: Vec<String>,
    pub use_local_ai: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompanionBriefingResponse {
    pub message: String,
    pub source: String,
    pub error: Option<String>,
}

#[tauri::command]
pub fn get_companion_prefs(state: State<'_, AppState>) -> CompanionPrefs {
    state
        .companion_prefs
        .read()
        .map(|g| g.clone())
        .unwrap_or_default()
}

#[tauri::command]
pub fn save_companion_prefs(
    app: AppHandle,
    state: State<'_, AppState>,
    mut prefs: CompanionPrefs,
) -> Result<CompanionPrefs, String> {
    companion::normalize_prefs(&mut prefs);
    companion::save_prefs(&state.companion_prefs_path(), &prefs)?;

    let (shortcut_changed, ghost_changed, tray_changed) =
        if let Ok(mut guard) = state.companion_prefs.write() {
            let sc = guard.ghost_shortcut != prefs.ghost_shortcut;
            let gh = guard.ghost_mode != prefs.ghost_mode;
            let tc = guard.sleep_mode != prefs.sleep_mode
                || guard.ghost_mode != prefs.ghost_mode
                || guard.ghost_shortcut != prefs.ghost_shortcut;
            *guard = prefs.clone();
            (sc, gh, tc)
        } else {
            (true, true, true)
        };

    if ghost_changed {
        let _ = companion::set_ignore_cursor(&app, prefs.ghost_mode);
    }
    if shortcut_changed {
        quick_capture::sync_global_shortcuts(&app);
    }
    if !prefs.enabled {
        companion::hide_companion(&app);
    }
    if tray_changed {
        let (locale, qc_sc) = state
            .settings
            .read()
            .map(|g| (g.locale.clone(), g.quick_capture.shortcut.clone()))
            .unwrap_or_else(|_| ("en".to_string(), "Ctrl+Shift+Space".to_string()));
        tray::refresh_tray_menu(&app, &locale, &qc_sc);
    }

    let _ = app.emit("companion:prefs-changed", &prefs);
    Ok(prefs)
}

#[tauri::command]
pub fn get_companion_status(app: AppHandle) -> CompanionStatusDto {
    companion::status(&app)
}

#[tauri::command]
pub fn companion_mark_ready(app: AppHandle) {
    companion::mark_ready(&app);
}

#[tauri::command]
pub async fn show_companion(app: AppHandle) -> Result<(), String> {
    companion::show_companion(&app)
}

#[tauri::command]
pub fn hide_companion(app: AppHandle) {
    companion::hide_companion(&app);
}

#[tauri::command]
pub async fn toggle_companion(app: AppHandle) -> Result<bool, String> {
    companion::toggle_companion(&app)
}

#[tauri::command]
pub fn toggle_companion_sleep(app: AppHandle) -> Result<bool, String> {
    companion::toggle_sleep_mode(&app)
}

#[tauri::command]
pub fn toggle_companion_ghost(app: AppHandle) -> Result<bool, String> {
    companion::toggle_ghost_mode(&app)
}

#[tauri::command]
pub fn set_companion_ignore_cursor(app: AppHandle, ignore: bool) -> Result<(), String> {
    companion::set_ignore_cursor(&app, ignore)
}

#[tauri::command]
pub fn snap_companion_to_corner(
    app: AppHandle,
    corner: String,
) -> Result<(i32, i32, String), String> {
    companion::snap_to_corner(&app, &corner)
}

#[tauri::command]
pub fn snap_companion_nearest_corner(app: AppHandle) -> Result<(i32, i32, String), String> {
    companion::snap_to_nearest_corner(&app)
}

#[tauri::command]
pub fn resize_companion_anchored(
    app: AppHandle,
    width: u32,
    height: u32,
) -> Result<(), String> {
    companion::resize_anchored(&app, width, height)
}

#[tauri::command]
pub fn set_companion_chat_open(
    app: AppHandle,
    open: bool,
    width: Option<u32>,
    height: Option<u32>,
) -> Result<(), String> {
    companion::set_chat_open(&app, open, width, height)
}

#[tauri::command]
pub fn broadcast_timer_sync(app: AppHandle, payload: TimerSyncPayload) -> Result<(), String> {
    let _ = app.emit("ferro:timer-sync", &payload);
    Ok(())
}

#[tauri::command]
pub fn request_timer_sync(app: AppHandle) -> Result<(), String> {
    let _ = app.emit_to("main", "companion:request-timer-sync", ());
    Ok(())
}

#[tauri::command]
pub fn companion_open_daily_review(app: AppHandle) -> Result<(), String> {
    tray::show_main_window(&app);
    let _ = app.emit_to("main", "companion:open-daily-review", ());
    Ok(())
}

#[tauri::command]
pub fn companion_open_settings(app: AppHandle) -> Result<(), String> {
    tray::show_main_window(&app);
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.set_focus();
    }
    let _ = app.emit_to("main", "companion:open-settings", "companion");
    Ok(())
}

#[tauri::command]
pub async fn ai_companion_briefing(
    state: State<'_, AppState>,
    req: CompanionBriefingRequest,
) -> Result<CompanionBriefingResponse, String> {
    let hour = Local::now().hour();
    let top_title = req.top_tasks.first().map(String::as_str);
    let fallback_state = if req.overdue_count > 0 {
        "overdue"
    } else {
        "normal"
    };
    let fallback_msg = companion::evaluate_contextual_dialogue(
        &req.persona,
        &req.locale,
        hour,
        req.overdue_count,
        req.due_today_count,
        top_title,
        0,
        0,
        fallback_state,
    );

    if !req.use_local_ai {
        return Ok(CompanionBriefingResponse {
            message: fallback_msg,
            source: "offline".to_string(),
            error: None,
        });
    }

    let mut cfg = state
        .settings
        .read()
        .map(|g| g.local_ai.clone())
        .unwrap_or_default();
    if !cfg.enabled {
        return Ok(CompanionBriefingResponse {
            message: fallback_msg,
            source: "fallback".to_string(),
            error: Some("Local AI is disabled in Settings.".to_string()),
        });
    }

    // Strict 5-second timeout so the Companion never stalls
    cfg.timeout_secs = 5;

    let tasks_block = if req.top_tasks.is_empty() {
        "(none)".to_string()
    } else {
        req.top_tasks
            .iter()
            .take(5)
            .enumerate()
            .map(|(i, t)| format!("{}. {t}", i + 1))
            .collect::<Vec<_>>()
            .join("\n")
    };

    let lang = if req.locale == "vi" {
        "Vietnamese"
    } else {
        "English"
    };
    let tone = match req.persona.as_str() {
        "zen" => "calm, minimal, serene",
        "coach" => "energetic, direct, playfully strict",
        _ => "warm, supportive, concise",
    };

    let system_prompt = format!(
        "You are Ferro Companion, a tiny desktop productivity pet. Reply in {lang} in strictly 1-2 short sentences (under 30 words total). Tone: {tone}. No markdown, no bullet lists."
    );
    let user_prompt = format!(
        "Hour: {hour}:00\nOverdue: {}\nDue today: {}\nTop tasks:\n{tasks_block}",
        req.overdue_count, req.due_today_count
    );

    let transport = ReqwestTransport;
    match chat_with(&cfg, &system_prompt, &user_prompt, &transport).await {
        Ok(reply) => {
            let trimmed = reply.trim().replace('\n', " ");
            if trimmed.is_empty() {
                Ok(CompanionBriefingResponse {
                    message: fallback_msg,
                    source: "fallback".to_string(),
                    error: Some("Local AI returned an empty reply.".to_string()),
                })
            } else {
                Ok(CompanionBriefingResponse {
                    message: trimmed,
                    source: "local_ai".to_string(),
                    error: None,
                })
            }
        }
        Err(err) => Ok(CompanionBriefingResponse {
            message: fallback_msg,
            source: "fallback".to_string(),
            error: Some(err),
        }),
    }
}
