use serde::Serialize;
use tauri::{
    AppHandle, Manager, PhysicalPosition, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
};

use crate::settings;
use crate::state::AppState;

pub const WIDGET_WINDOW_LABEL: &str = "widget";
pub const WIDGET_MIN_WIDTH: u32 = 260;
pub const WIDGET_MIN_HEIGHT: u32 = 240;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WidgetStatusDto {
    pub visible: bool,
    pub always_on_top: bool,
    pub opacity_percent: u32,
}

pub fn clamp_opacity(percent: u32) -> u32 {
    percent.clamp(50, 100)
}

pub fn clamp_size(width: u32, height: u32) -> (u32, u32) {
    (width.max(WIDGET_MIN_WIDTH), height.max(WIDGET_MIN_HEIGHT))
}

pub fn ensure_widget_window(app: &AppHandle, visible: bool) -> tauri::Result<WebviewWindow> {
    if let Some(window) = app.get_webview_window(WIDGET_WINDOW_LABEL) {
        return Ok(window);
    }

    let (always_on_top, saved_x, saved_y, width, height) = app
        .try_state::<AppState>()
        .and_then(|s| s.settings.read().ok().map(|g| g.widget.clone()))
        .map(|w| {
            let (cw, ch) = clamp_size(w.width, w.height);
            (w.always_on_top, w.x, w.y, cw, ch)
        })
        .unwrap_or((true, None, None, 320, 420));

    let url = WebviewUrl::App("index.html?mode=widget".into());
    let mut builder = WebviewWindowBuilder::new(app, WIDGET_WINDOW_LABEL, url)
        .initialization_script("window.__FERRO_WINDOW__ = 'widget';")
        .title("Ferro Board — Widget")
        .inner_size(width as f64, height as f64)
        .min_inner_size(WIDGET_MIN_WIDTH as f64, WIDGET_MIN_HEIGHT as f64)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(always_on_top)
        .skip_taskbar(true)
        .resizable(true)
        .focused(visible)
        .visible(visible);

    if let (Some(x), Some(y)) = (saved_x, saved_y)
        && x > -10_000
        && y > -10_000
    {
        builder = builder.position(x as f64, y as f64);
    }

    let window = builder.build()?;
    crate::platform::apply_initial_window_background(&window, false, true);

    if let (Some(x), Some(y)) = (saved_x, saved_y)
        && x > -10_000
        && y > -10_000
    {
        let _ = window.set_position(PhysicalPosition::new(x, y));
    }

    Ok(window)
}

pub fn show_widget(app: &AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window(WIDGET_WINDOW_LABEL) {
        let _ = window.show();
        let _ = window.set_focus();
        return Ok(());
    }
    let window = ensure_widget_window(app, true).map_err(|e| e.to_string())?;
    let _ = window.show();
    let _ = window.set_focus();
    Ok(())
}

pub fn hide_widget(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(WIDGET_WINDOW_LABEL) {
        let _ = window.hide();
    }
}

pub fn toggle_widget(app: &AppHandle) -> Result<bool, String> {
    if let Some(window) = app.get_webview_window(WIDGET_WINDOW_LABEL)
        && window.is_visible().unwrap_or(false)
    {
        let _ = window.hide();
        return Ok(false);
    }
    show_widget(app)?;
    Ok(true)
}

pub fn set_always_on_top(app: &AppHandle, enabled: bool) -> Result<(), String> {
    if let Some(state) = app.try_state::<AppState>() {
        let settings_copy = if let Ok(mut guard) = state.settings.write() {
            guard.widget.always_on_top = enabled;
            Some(guard.clone())
        } else {
            None
        };
        if let Some(ref s) = settings_copy {
            let _ = settings::save_settings(&state.settings_path(), s);
        }
    }
    if let Some(window) = app.get_webview_window(WIDGET_WINDOW_LABEL) {
        window
            .set_always_on_top(enabled)
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

pub fn persist_widget_position(app: &AppHandle, x: i32, y: i32) {
    if x <= -10_000 || y <= -10_000 {
        return;
    }
    if let Some(state) = app.try_state::<AppState>() {
        let copy = if let Ok(mut guard) = state.settings.write() {
            guard.widget.x = Some(x);
            guard.widget.y = Some(y);
            Some(guard.clone())
        } else {
            None
        };
        if let Some(ref s) = copy {
            let _ = settings::save_settings(&state.settings_path(), s);
        }
    }
}

pub fn persist_widget_size(app: &AppHandle, width: u32, height: u32) {
    if width < 100 || height < 100 {
        return;
    }
    let (cw, ch) = clamp_size(width, height);
    if let Some(state) = app.try_state::<AppState>() {
        let copy = if let Ok(mut guard) = state.settings.write() {
            guard.widget.width = cw;
            guard.widget.height = ch;
            Some(guard.clone())
        } else {
            None
        };
        if let Some(ref s) = copy {
            let _ = settings::save_settings(&state.settings_path(), s);
        }
    }
}

pub fn status(app: &AppHandle) -> WidgetStatusDto {
    let visible = app
        .get_webview_window(WIDGET_WINDOW_LABEL)
        .and_then(|w| w.is_visible().ok())
        .unwrap_or(false);
    let (always_on_top, opacity_percent) = app
        .try_state::<AppState>()
        .and_then(|s| s.settings.read().ok().map(|g| (g.widget.always_on_top, g.widget.opacity_percent)))
        .unwrap_or((true, 92));
    WidgetStatusDto {
        visible,
        always_on_top,
        opacity_percent: clamp_opacity(opacity_percent),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clamps_widget_opacity_and_minimum_dimensions() {
        assert_eq!(clamp_opacity(20), 50);
        assert_eq!(clamp_opacity(92), 92);
        assert_eq!(clamp_opacity(140), 100);
        assert_eq!(clamp_size(100, 120), (WIDGET_MIN_WIDTH, WIDGET_MIN_HEIGHT));
        assert_eq!(clamp_size(340, 460), (340, 460));
    }
}
