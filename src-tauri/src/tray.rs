use std::sync::atomic::Ordering;

use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager};

use crate::state::AppState;

pub const TRAY_ID: &str = "ferro-board-tray";

fn menu_labels(locale: &str, shortcut: &str) -> (String, String, String, String) {
    let trimmed = shortcut.trim();
    if locale == "vi" {
        let quick_capture = if trimmed.is_empty() {
            "Thêm nhanh công việc".to_string()
        } else {
            format!("Thêm nhanh công việc ({trimmed})")
        };
        (
            "Mở Ferro Board".to_string(),
            "Hiện/Ẩn Desktop Widget".to_string(),
            quick_capture,
            "Thoát hoàn toàn".to_string(),
        )
    } else {
        let quick_capture = if trimmed.is_empty() {
            "Quick Capture".to_string()
        } else {
            format!("Quick Capture ({trimmed})")
        };
        (
            "Show Ferro Board".to_string(),
            "Show/Hide Desktop Widget".to_string(),
            quick_capture,
            "Quit".to_string(),
        )
    }
}

pub fn build_tray_menu(
    app: &AppHandle,
    locale: &str,
    shortcut: &str,
) -> tauri::Result<Menu<tauri::Wry>> {
    let (show_label, widget_label, qc_label, quit_label) = menu_labels(locale, shortcut);
    let show_item = MenuItem::with_id(app, "tray_show", show_label, true, None::<&str>)?;
    let widget_item = MenuItem::with_id(app, "tray_widget", widget_label, true, None::<&str>)?;
    let qc_item = MenuItem::with_id(app, "tray_quick_capture", qc_label, true, None::<&str>)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(app, "tray_quit", quit_label, true, None::<&str>)?;
    Menu::with_items(
        app,
        &[&show_item, &widget_item, &qc_item, &separator, &quit_item],
    )
}

pub fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

pub fn setup_tray(app: &AppHandle, locale: &str, shortcut: &str) -> tauri::Result<()> {
    let menu = build_tray_menu(app, locale, shortcut)?;
    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip("Ferro Board")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "tray_show" => show_main_window(app),
            "tray_widget" => {
                let app_clone = app.clone();
                tauri::async_runtime::spawn(async move {
                    let _ = crate::widget::toggle_widget(&app_clone);
                });
            }
            "tray_quick_capture" => crate::quick_capture::show_quick_capture(app),
            "tray_quit" => {
                if let Some(state) = app.try_state::<AppState>() {
                    state.is_quitting.store(true, Ordering::SeqCst);
                }
                crate::shutdown_background_services(app);
                // Close both main and auxiliary windows cleanly so no background process lingers
                for label in [
                    crate::widget::WIDGET_WINDOW_LABEL,
                    crate::quick_capture::QUICK_CAPTURE_WINDOW_LABEL,
                    "main",
                ] {
                    if let Some(win) = app.get_webview_window(label) {
                        let _ = win.close();
                    }
                }
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| match event {
            TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            }
            | TrayIconEvent::DoubleClick {
                button: MouseButton::Left,
                ..
            } => {
                show_main_window(tray.app_handle());
            }
            _ => {}
        });

    if let Some(icon) = app.default_window_icon().cloned() {
        builder = builder.icon(icon);
    }

    builder.build(app)?;
    Ok(())
}

pub fn refresh_tray_menu(app: &AppHandle, locale: &str, shortcut: &str) {
    if let Some(tray) = app.tray_by_id(TRAY_ID)
        && let Ok(menu) = build_tray_menu(app, locale, shortcut)
    {
        let _ = tray.set_menu(Some(menu));
    }
}
