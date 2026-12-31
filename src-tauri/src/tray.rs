use std::sync::atomic::Ordering;

use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager};

use crate::state::AppState;

pub const TRAY_ID: &str = "ferro-board-tray";

struct MenuLabels {
    show: String,
    widget: String,
    companion: String,
    companion_sleep: String,
    companion_ghost: String,
    quick_capture: String,
    quit: String,
}

fn menu_labels(locale: &str, shortcut: &str, ghost_shortcut: &str) -> MenuLabels {
    let trimmed = shortcut.trim();
    let g_trimmed = ghost_shortcut.trim();
    if locale == "vi" {
        let quick_capture = if trimmed.is_empty() {
            "Thêm nhanh công việc".to_string()
        } else {
            format!("Thêm nhanh công việc ({trimmed})")
        };
        let companion_ghost = if g_trimmed.is_empty() {
            "Bật/Tắt Ghost Mode".to_string()
        } else {
            format!("Bật/Tắt Ghost Mode ({g_trimmed})")
        };
        MenuLabels {
            show: "Mở Ferro Board".to_string(),
            widget: "Hiện/Ẩn Desktop Widget".to_string(),
            companion: "Hiện/Ẩn Ferro Companion".to_string(),
            companion_sleep: "Chế độ Ngủ / Peek (Pet)".to_string(),
            companion_ghost,
            quick_capture,
            quit: "Thoát hoàn toàn".to_string(),
        }
    } else {
        let quick_capture = if trimmed.is_empty() {
            "Quick Capture".to_string()
        } else {
            format!("Quick Capture ({trimmed})")
        };
        let companion_ghost = if g_trimmed.is_empty() {
            "Toggle Ghost Mode".to_string()
        } else {
            format!("Toggle Ghost Mode ({g_trimmed})")
        };
        MenuLabels {
            show: "Show Ferro Board".to_string(),
            widget: "Show/Hide Desktop Widget".to_string(),
            companion: "Show/Hide Ferro Companion".to_string(),
            companion_sleep: "Companion Sleep / Peek".to_string(),
            companion_ghost,
            quick_capture,
            quit: "Quit".to_string(),
        }
    }
}

pub fn build_tray_menu(
    app: &AppHandle,
    locale: &str,
    shortcut: &str,
) -> tauri::Result<Menu<tauri::Wry>> {
    let ghost_shortcut = app
        .try_state::<AppState>()
        .and_then(|s| s.companion_prefs.read().ok().map(|g| g.ghost_shortcut.clone()))
        .unwrap_or_else(|| "Alt+Shift+P".to_string());
    let labels = menu_labels(locale, shortcut, &ghost_shortcut);
    let show_item = MenuItem::with_id(app, "tray_show", labels.show, true, None::<&str>)?;
    let companion_item =
        MenuItem::with_id(app, "tray_companion", labels.companion, true, None::<&str>)?;
    let companion_sleep_item = MenuItem::with_id(
        app,
        "tray_companion_sleep",
        labels.companion_sleep,
        true,
        None::<&str>,
    )?;
    let companion_ghost_item = MenuItem::with_id(
        app,
        "tray_companion_ghost",
        labels.companion_ghost,
        true,
        None::<&str>,
    )?;
    let widget_item = MenuItem::with_id(app, "tray_widget", labels.widget, true, None::<&str>)?;
    let qc_item =
        MenuItem::with_id(app, "tray_quick_capture", labels.quick_capture, true, None::<&str>)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(app, "tray_quit", labels.quit, true, None::<&str>)?;
    Menu::with_items(
        app,
        &[
            &show_item,
            &companion_item,
            &companion_sleep_item,
            &companion_ghost_item,
            &widget_item,
            &qc_item,
            &separator,
            &quit_item,
        ],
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
            "tray_companion" => {
                let app_clone = app.clone();
                tauri::async_runtime::spawn(async move {
                    let _ = crate::companion::toggle_companion(&app_clone);
                });
            }
            "tray_companion_sleep" => {
                let _ = crate::companion::toggle_sleep_mode(app);
            }
            "tray_companion_ghost" => {
                let _ = crate::companion::toggle_ghost_mode(app);
            }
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
                // Close main and all auxiliary windows cleanly so no background process lingers
                for label in [
                    crate::companion::COMPANION_WINDOW_LABEL,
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
