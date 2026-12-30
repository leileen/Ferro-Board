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

pub fn apply_shortcut(app: &AppHandle, enabled: bool, shortcut_str: &str) -> ShortcutStatus {
    let trimmed = shortcut_str.trim().to_string();
    let _ = app.global_shortcut().unregister_all();

    if !enabled || trimmed.is_empty() {
        let status = ShortcutStatus {
            enabled,
            shortcut: trimmed,
            registered: false,
            error: None,
        };
        update_status(app, &status);
        return status;
    }

    let parsed = match parse_shortcut(&trimmed) {
        Ok(shortcut) => shortcut,
        Err(err) => {
            let status = ShortcutStatus {
                enabled,
                shortcut: trimmed,
                registered: false,
                error: Some(err),
            };
            update_status(app, &status);
            return status;
        }
    };

    let status = match app.global_shortcut().register(parsed) {
        Ok(()) => ShortcutStatus {
            enabled,
            shortcut: trimmed,
            registered: true,
            error: None,
        },
        Err(err) => ShortcutStatus {
            enabled,
            shortcut: trimmed,
            registered: false,
            error: Some(err.to_string()),
        },
    };
    update_status(app, &status);
    status
}

pub fn ensure_quick_capture_window(
    app: &AppHandle,
    visible: bool,
) -> tauri::Result<WebviewWindow> {
    if let Some(window) = app.get_webview_window(QUICK_CAPTURE_WINDOW_LABEL) {
        return Ok(window);
    }

    let url = WebviewUrl::App("index.html".into());
    WebviewWindowBuilder::new(app, QUICK_CAPTURE_WINDOW_LABEL, url)
        .initialization_script("window.__FERRO_WINDOW__ = 'quick-capture';")
        .title("Ferro Board — Quick Capture")
        .inner_size(560.0, 340.0)
        .resizable(false)
        .decorations(false)
        .transparent(true)
        .always_on_top(true)
        .skip_taskbar(true)
        .center()
        .focused(visible)
        .visible(visible)
        .build()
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
