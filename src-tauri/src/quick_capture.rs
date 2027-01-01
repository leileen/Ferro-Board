use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut};

use crate::state::AppState;

pub const QUICK_CAPTURE_WINDOW_LABEL: &str = "quick-capture";
const BLUR_DEBOUNCE: Duration = Duration::from_millis(250);

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ShortcutStatus {
    pub enabled: bool,
    pub shortcut: String,
    pub registered: bool,
    pub error: Option<String>,
}

fn update_status(app: &AppHandle, status: &ShortcutStatus) {
    if let Some(state) = app.try_state::<AppState>()
        && let Ok(mut guard) = state.shortcut_status.lock()
    {
        *guard = status.clone();
    }
}

pub fn parse_shortcut(shortcut_str: &str) -> Result<Shortcut, String> {
    let trimmed = shortcut_str.trim();
    if trimmed.is_empty() {
        return Err("Shortcut cannot be empty.".to_string());
    }
    trimmed
        .parse::<Shortcut>()
        .map_err(|err| format!("Invalid shortcut '{trimmed}': {err}"))
}

pub fn suspend_global_shortcuts(app: &AppHandle) {
    let _ = app.global_shortcut().unregister_all();
}

pub fn resume_global_shortcuts(app: &AppHandle) -> (ShortcutStatus, ShortcutStatus) {
    sync_global_shortcuts(app)
}

pub fn sync_global_shortcuts(app: &AppHandle) -> (ShortcutStatus, ShortcutStatus) {
    let (qc_enabled, qc_str, ghost_str, widget_enabled, widget_str, drop_enabled, drop_str) = app
        .try_state::<AppState>()
        .map(|s| {
            let (qe, qs, we, ws, de, ds) = s
                .settings
                .read()
                .map(|g| {
                    (
                        g.quick_capture.enabled,
                        g.quick_capture.shortcut.clone(),
                        g.widget.shortcut_enabled,
                        g.widget.shortcut.clone(),
                        g.deep_work.drop_shelf_enabled,
                        g.deep_work.drop_shelf_shortcut.clone(),
                    )
                })
                .unwrap_or((
                    true,
                    "Ctrl+Shift+Space".to_string(),
                    true,
                    "Ctrl+Shift+W".to_string(),
                    true,
                    "Alt+Shift+D".to_string(),
                ));
            let gs = s
                .companion_prefs
                .read()
                .map(|g| g.ghost_shortcut.clone())
                .unwrap_or_else(|_| "Alt+Shift+P".to_string());
            (qe, qs, gs, we, ws, de, ds)
        })
        .unwrap_or((
            true,
            "Ctrl+Shift+Space".to_string(),
            "Alt+Shift+P".to_string(),
            true,
            "Ctrl+Shift+W".to_string(),
            true,
            "Alt+Shift+D".to_string(),
        ));

    let _ = app.global_shortcut().unregister_all();

    let mut qc_parsed: Option<Shortcut> = None;
    let qc_status = if !qc_enabled || qc_str.trim().is_empty() {
        ShortcutStatus {
            enabled: qc_enabled,
            shortcut: qc_str.trim().to_string(),
            registered: false,
            error: None,
        }
    } else {
        match parse_shortcut(&qc_str) {
            Ok(sc) => match app.global_shortcut().register(sc) {
                Ok(()) => {
                    qc_parsed = Some(sc);
                    ShortcutStatus {
                        enabled: true,
                        shortcut: qc_str.trim().to_string(),
                        registered: true,
                        error: None,
                    }
                }
                Err(err) => ShortcutStatus {
                    enabled: true,
                    shortcut: qc_str.trim().to_string(),
                    registered: false,
                    error: Some(err.to_string()),
                },
            },
            Err(err) => ShortcutStatus {
                enabled: true,
                shortcut: qc_str.trim().to_string(),
                registered: false,
                error: Some(err),
            },
        }
    };
    update_status(app, &qc_status);

    let mut ghost_parsed: Option<Shortcut> = None;
    let ghost_trimmed = ghost_str.trim().to_string();
    let ghost_status = if ghost_trimmed.is_empty() {
        ShortcutStatus {
            enabled: false,
            shortcut: ghost_trimmed,
            registered: false,
            error: None,
        }
    } else {
        match parse_shortcut(&ghost_trimmed) {
            Ok(sc) if qc_parsed.as_ref() == Some(&sc) => ShortcutStatus {
                enabled: true,
                shortcut: ghost_trimmed,
                registered: false,
                error: Some("Conflicts with Quick Capture shortcut.".to_string()),
            },
            Ok(sc) => match app.global_shortcut().register(sc) {
                Ok(()) => {
                    ghost_parsed = Some(sc);
                    ShortcutStatus {
                        enabled: true,
                        shortcut: ghost_trimmed,
                        registered: true,
                        error: None,
                    }
                }
                Err(err) => ShortcutStatus {
                    enabled: true,
                    shortcut: ghost_trimmed,
                    registered: false,
                    error: Some(err.to_string()),
                },
            },
            Err(err) => ShortcutStatus {
                enabled: true,
                shortcut: ghost_trimmed,
                registered: false,
                error: Some(err),
            },
        }
    };

    let mut widget_parsed: Option<Shortcut> = None;
    let widget_trimmed = widget_str.trim().to_string();
    let widget_status = if !widget_enabled || widget_trimmed.is_empty() {
        ShortcutStatus {
            enabled: widget_enabled,
            shortcut: widget_trimmed,
            registered: false,
            error: None,
        }
    } else {
        match parse_shortcut(&widget_trimmed) {
            Ok(sc) if qc_parsed.as_ref() == Some(&sc) => ShortcutStatus {
                enabled: true,
                shortcut: widget_trimmed,
                registered: false,
                error: Some("Conflicts with Quick Capture shortcut.".to_string()),
            },
            Ok(sc) if ghost_parsed.as_ref() == Some(&sc) => ShortcutStatus {
                enabled: true,
                shortcut: widget_trimmed,
                registered: false,
                error: Some("Conflicts with Ghost Mode shortcut.".to_string()),
            },
            Ok(sc) => match app.global_shortcut().register(sc) {
                Ok(()) => {
                    widget_parsed = Some(sc);
                    ShortcutStatus {
                        enabled: true,
                        shortcut: widget_trimmed,
                        registered: true,
                        error: None,
                    }
                }
                Err(err) => ShortcutStatus {
                    enabled: true,
                    shortcut: widget_trimmed,
                    registered: false,
                    error: Some(err.to_string()),
                },
            },
            Err(err) => ShortcutStatus {
                enabled: true,
                shortcut: widget_trimmed,
                registered: false,
                error: Some(err),
            },
        }
    };

    let mut drop_parsed: Option<Shortcut> = None;
    let drop_trimmed = drop_str.trim().to_string();
    let drop_status = if !drop_enabled || drop_trimmed.is_empty() {
        ShortcutStatus {
            enabled: drop_enabled,
            shortcut: drop_trimmed,
            registered: false,
            error: None,
        }
    } else {
        match parse_shortcut(&drop_trimmed) {
            Ok(sc)
                if qc_parsed.as_ref() == Some(&sc)
                    || ghost_parsed.as_ref() == Some(&sc)
                    || widget_parsed.as_ref() == Some(&sc) =>
            {
                ShortcutStatus {
                    enabled: true,
                    shortcut: drop_trimmed,
                    registered: false,
                    error: Some("Conflicts with another global shortcut.".to_string()),
                }
            }
            Ok(sc) => match app.global_shortcut().register(sc) {
                Ok(()) => {
                    drop_parsed = Some(sc);
                    ShortcutStatus {
                        enabled: true,
                        shortcut: drop_trimmed,
                        registered: true,
                        error: None,
                    }
                }
                Err(err) => ShortcutStatus {
                    enabled: true,
                    shortcut: drop_trimmed,
                    registered: false,
                    error: Some(err.to_string()),
                },
            },
            Err(err) => ShortcutStatus {
                enabled: true,
                shortcut: drop_trimmed,
                registered: false,
                error: Some(err),
            },
        }
    };

    if let Some(state) = app.try_state::<AppState>() {
        if let Ok(mut g) = state.qc_shortcut.lock() {
            *g = qc_parsed;
        }
        if let Ok(mut g) = state.ghost_shortcut.lock() {
            *g = ghost_parsed;
        }
        if let Ok(mut g) = state.widget_shortcut.lock() {
            *g = widget_parsed;
        }
        if let Ok(mut g) = state.drop_shelf_shortcut.lock() {
            *g = drop_parsed;
        }
        if let Ok(mut g) = state.ghost_shortcut_status.lock() {
            *g = ghost_status.clone();
        }
        if let Ok(mut g) = state.widget_shortcut_status.lock() {
            *g = widget_status.clone();
        }
        if let Ok(mut g) = state.drop_shelf_shortcut_status.lock() {
            *g = drop_status;
        }
    }

    (qc_status, ghost_status)
}

#[allow(dead_code)]
pub fn apply_shortcut(app: &AppHandle, enabled: bool, shortcut_str: &str) -> ShortcutStatus {
    if let Some(state) = app.try_state::<AppState>()
        && let Ok(mut guard) = state.settings.write()
    {
        guard.quick_capture.enabled = enabled;
        guard.quick_capture.shortcut = shortcut_str.trim().to_string();
    }
    sync_global_shortcuts(app).0
}

pub fn ensure_quick_capture_window(
    app: &AppHandle,
    visible: bool,
) -> tauri::Result<WebviewWindow> {
    if let Some(window) = app.get_webview_window(QUICK_CAPTURE_WINDOW_LABEL) {
        return Ok(window);
    }

    let url = WebviewUrl::App("index.html".into());
    let window = WebviewWindowBuilder::new(app, QUICK_CAPTURE_WINDOW_LABEL, url)
        .initialization_script("window.__FERRO_WINDOW__ = 'quick-capture';")
        .title("Ferro Board — Quick Capture")
        .inner_size(560.0, 340.0)
        .resizable(false)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .center()
        .focused(visible)
        .visible(visible)
        .build()?;
    crate::platform::apply_initial_window_background(&window, false, true);
    Ok(window)
}

pub fn show_quick_capture(app: &AppHandle) {
    if let Some(state) = app.try_state::<AppState>()
        && let Ok(mut last) = state.quick_capture_last_shown.lock()
    {
        *last = Some(Instant::now());
    }

    if let Some(window) = app.get_webview_window(QUICK_CAPTURE_WINDOW_LABEL) {
        let _ = window.center();
        let _ = window.show();
        let _ = window.set_focus();
        let _ = app.emit_to(QUICK_CAPTURE_WINDOW_LABEL, "quick-capture:opened", ());
        return;
    }

    let app_clone = app.clone();
    tauri::async_runtime::spawn(async move {
        if let Ok(window) = ensure_quick_capture_window(&app_clone, true) {
            let _ = window.center();
            let _ = window.show();
            let _ = window.set_focus();
        }
    });
}

pub fn toggle_quick_capture(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(QUICK_CAPTURE_WINDOW_LABEL)
        && window.is_visible().unwrap_or(false)
    {
        let _ = window.hide();
        return;
    }
    show_quick_capture(app);
}

pub fn hide_quick_capture(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(QUICK_CAPTURE_WINDOW_LABEL) {
        let _ = window.hide();
    }
}

pub fn should_hide_on_blur(state: &AppState) -> bool {
    match state.quick_capture_last_shown.lock() {
        Ok(guard) => match *guard {
            Some(ts) => ts.elapsed() > BLUR_DEBOUNCE,
            None => true,
        },
        Err(_) => true,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_supported_global_shortcuts_and_rejects_invalid_ones() {
        assert!(parse_shortcut("Ctrl+Shift+Space").is_ok());
        assert!(parse_shortcut("Alt+Shift+Space").is_ok());
        assert!(parse_shortcut("Ctrl+Alt+N").is_ok());
        assert!(parse_shortcut("").is_err());
        assert!(parse_shortcut("NotARealKey+???").is_err());
    }
}
