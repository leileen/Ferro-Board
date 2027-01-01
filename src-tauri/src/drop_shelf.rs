use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::commands::images::compress_image_to_webp_with_hash;
use crate::state::AppState;
use crate::window_coordinator;

pub const DROP_SHELF_WINDOW_LABEL: &str = "drop-shelf";
pub const DROP_SHELF_LOGICAL_W: u32 = 460;
pub const DROP_SHELF_LOGICAL_H: u32 = 132;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DropShelfIngestPayload {
    pub mode: String,
    pub kind: String,
    pub content: String,
    pub task_id: Option<String>,
    pub project_id: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DropShelfIngestResult {
    pub ok: bool,
    pub task_id: Option<String>,
    pub message: String,
}

/// Ensures the hidden-by-default Drop Shelf window exists with zero shadow artifacts on Win 10/11.
pub fn ensure_drop_shelf_window(app: &AppHandle, visible: bool) -> tauri::Result<WebviewWindow> {
    if let Some(window) = app.get_webview_window(DROP_SHELF_WINDOW_LABEL) {
        return Ok(window);
    }

    let url = WebviewUrl::App("index.html?mode=drop-shelf".into());
    let window = WebviewWindowBuilder::new(app, DROP_SHELF_WINDOW_LABEL, url)
        .initialization_script("window.__FERRO_WINDOW__ = 'drop-shelf';")
        .title("Ferro Board — Drop Shelf")
        .inner_size(DROP_SHELF_LOGICAL_W as f64, DROP_SHELF_LOGICAL_H as f64)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .focused(visible)
        .visible(visible)
        .build()?;

    window_coordinator::apply_transparent_aux_window_rules(&window);
    let wa = window_coordinator::primary_work_area(app);
    window_coordinator::position_drop_shelf(&window, &wa, DROP_SHELF_LOGICAL_W, DROP_SHELF_LOGICAL_H);
    Ok(window)
}

pub fn show_drop_shelf_at(app: &AppHandle, cursor_pos: Option<(i32, i32)>) -> Result<(), String> {
    let window = ensure_drop_shelf_window(app, false).map_err(|e| e.to_string())?;
    let wa = match cursor_pos {
        Some((cx, cy)) => window_coordinator::monitor_work_area_at(app, cx, cy),
        None => window_coordinator::primary_work_area(app),
    };
    window_coordinator::position_drop_shelf(&window, &wa, DROP_SHELF_LOGICAL_W, DROP_SHELF_LOGICAL_H);
    let _ = window.show();
    let _ = window.set_always_on_top(true);
    Ok(())
}

pub fn hide_drop_shelf_win(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(DROP_SHELF_WINDOW_LABEL) {
        let _ = window.hide();
    }
}

pub fn toggle_drop_shelf_win(app: &AppHandle) -> Result<bool, String> {
    if let Some(window) = app.get_webview_window(DROP_SHELF_WINDOW_LABEL)
        && window.is_visible().unwrap_or(false)
    {
        let _ = window.hide();
        return Ok(false);
    }
    show_drop_shelf_at(app, None)?;
    Ok(true)
}

/// Pure trigger guard: Drop Shelf slides down ONLY when left mouse button is actively held,
/// dragged >= 24px from drag start, and positioned inside the top-center strip so normal
/// tab/titlebar clicks at y = 0 are NEVER intercepted.
pub fn should_trigger_drop_shelf_drag(
    lbutton_down: bool,
    drag_origin: Option<(i32, i32)>,
    cursor: (i32, i32),
    work_x: i32,
    work_y: i32,
    work_w: u32,
    scale_factor: f64,
) -> bool {
    if !lbutton_down {
        return false;
    }
    let Some((ox, oy)) = drag_origin else {
        return false;
    };
    let dx = (cursor.0 - ox).abs();
    let dy = (cursor.1 - oy).abs();
    if dx.hypot(dy) < 24.0 {
        return false;
    }
    let scale = if scale_factor.is_finite() && scale_factor > 0.0 {
        scale_factor
    } else {
        1.0
    };
    let strip_h = (12.0 * scale).round() as i32;
    let half_w = (220.0 * scale).round() as i32;
    let center_x = work_x + (work_w as i32) / 2;

    cursor.1 >= work_y && cursor.1 <= work_y + strip_h && (cursor.0 - center_x).abs() <= half_w
}

trait HypotI32 {
    fn hypot(self, other: i32) -> f64;
}
impl HypotI32 for i32 {
    fn hypot(self, other: i32) -> f64 {
        ((self as f64).powi(2) + (other as f64).powi(2)).sqrt()
    }
}

#[cfg(target_os = "windows")]
fn get_cursor_and_lbutton() -> Option<((i32, i32), bool)> {
    #[repr(C)]
    struct Point {
        x: i32,
        y: i32,
    }
    #[link(name = "user32")]
    unsafe extern "system" {
        fn GetCursorPos(lp_point: *mut Point) -> i32;
        fn GetAsyncKeyState(v_key: i32) -> i16;
    }
    const VK_LBUTTON: i32 = 0x01;
    unsafe {
        let mut pt = Point { x: 0, y: 0 };
        if GetCursorPos(&mut pt) == 0 {
            return None;
        }
        let down = (GetAsyncKeyState(VK_LBUTTON) as u16 & 0x8000) != 0;
        Some(((pt.x, pt.y), down))
    }
}

#[cfg(not(target_os = "windows"))]
fn get_cursor_and_lbutton() -> Option<((i32, i32), bool)> {
    None
}

pub fn spawn_drop_shelf_drag_monitor(app: AppHandle) -> Arc<AtomicBool> {
    let stop = Arc::new(AtomicBool::new(false));
    let stop_flag = Arc::clone(&stop);

    let _ = thread::Builder::new()
        .name("ferro-drop-shelf-monitor".into())
        .spawn(move || {
            let mut drag_origin: Option<(i32, i32)> = None;
            let mut shown_by_drag = false;

            while !stop_flag.load(Ordering::Relaxed) {
                thread::sleep(Duration::from_millis(80));
                if stop_flag.load(Ordering::Relaxed) {
                    break;
                }
                let enabled = app
                    .try_state::<AppState>()
                    .and_then(|s| s.settings.read().ok().map(|g| g.deep_work.drop_shelf_enabled))
                    .unwrap_or(true);
                if !enabled {
                    continue;
                }
                let Some((cursor, down)) = get_cursor_and_lbutton() else {
                    continue;
                };
                if down {
                    if drag_origin.is_none() {
                        drag_origin = Some(cursor);
                    }
                    let wa = window_coordinator::monitor_work_area_at(&app, cursor.0, cursor.1);
                    if !shown_by_drag
                        && should_trigger_drop_shelf_drag(
                            true,
                            drag_origin,
                            cursor,
                            wa.x,
                            wa.y,
                            wa.width,
                            wa.scale_factor,
                        )
                    {
                        shown_by_drag = true;
                        let _ = show_drop_shelf_at(&app, Some(cursor));
                    }
                } else {
                    drag_origin = None;
                    shown_by_drag = false;
                }
            }
        });

    stop
}

fn is_image_path(path: &Path) -> bool {
    let Some(ext) = path.extension().and_then(|e| e.to_str()) else {
        return false;
    };
    matches!(
        ext.to_ascii_lowercase().as_str(),
        "png" | "jpg" | "jpeg" | "webp" | "bmp" | "gif"
    )
}

#[tauri::command]
pub fn toggle_drop_shelf(app: AppHandle) -> Result<bool, String> {
    toggle_drop_shelf_win(&app)
}

#[tauri::command]
pub fn show_drop_shelf(app: AppHandle) -> Result<(), String> {
    show_drop_shelf_at(&app, None)
}

#[tauri::command]
pub fn hide_drop_shelf(app: AppHandle) {
    hide_drop_shelf_win(&app);
}

#[tauri::command]
pub fn drop_shelf_ingest_item(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
    payload: DropShelfIngestPayload,
) -> Result<DropShelfIngestResult, String> {
    let store = state.vault_store();
    let target_task_id = if payload.mode == "attach-focus" {
        payload.task_id.clone()
    } else {
        None
    };

    let task_id = match target_task_id {
        Some(tid) => tid,
        None => {
            let proj_id = match payload.project_id {
                Some(pid) if !pid.trim().is_empty() => pid,
                _ => store
                    .projects(false)
                    .map_err(|e| e.to_string())?
                    .into_iter()
                    .next()
                    .ok_or_else(|| "No active project found.".to_string())?
                    .id,
            };
            let lane_id = store
                .lanes(proj_id)
                .map_err(|e| e.to_string())?
                .into_iter()
                .next()
                .ok_or_else(|| "No lane found in project.".to_string())?
                .id;
            let title = if payload.kind == "file" {
                Path::new(&payload.content)
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or("Dropped item")
                    .to_string()
            } else {
                payload.content.chars().take(80).collect()
            };
            store
                .create_task(lane_id, title, true)
                .map_err(|e| e.to_string())?
                .id
        }
    };

    if payload.kind == "file" {
        let path = Path::new(&payload.content);
        if is_image_path(path)
            && let Ok(raw) = std::fs::read(path)
            && let Ok((webp, storage_key, _, _)) = compress_image_to_webp_with_hash(&raw)
        {
            let name = format!(
                "{}.webp",
                path.file_stem()
                    .and_then(|s| s.to_str())
                    .unwrap_or("drop-image")
            );
            let _ = store.record_attachment_with_key(&task_id, &storage_key, &name, "image/webp", &webp);
        } else {
            let _ = store.add_attachment(task_id.clone(), payload.content.clone(), None);
        }
    } else if let Ok(Some(mut task)) = store.task(task_id.clone()) {
        let line = if payload.kind == "url" {
            format!("\n- [Link]({})", payload.content.trim())
        } else {
            format!("\n- {}", payload.content.trim())
        };
        task.notes.push_str(&line);
        let _ = store.update_task(task);
    }

    crate::util::emit_state_changed(&app, &store, "drop-shelf", "drop_shelf_ingest");
    Ok(DropShelfIngestResult {
        ok: true,
        task_id: Some(task_id),
        message: "Saved to Ferro Board".to_string(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn drag_guard_ignores_normal_tab_clicks_and_triggers_only_on_real_drag() {
        // Normal hover at y = 0 without button held -> false
        assert!(!should_trigger_drop_shelf_drag(false, None, (960, 0), 0, 0, 1920, 1.0));
        // Clicking a browser tab at (960, 4) -> false (distance < 24px)
        assert!(!should_trigger_drop_shelf_drag(true, Some((955, 6)), (960, 4), 0, 0, 1920, 1.0));
        // Real drag starting lower and reaching top-center strip -> true
        assert!(should_trigger_drop_shelf_drag(true, Some((960, 300)), (960, 4), 0, 0, 1920, 1.0));
        // Real drag reaching far corner (outside center strip) -> false
        assert!(!should_trigger_drop_shelf_drag(true, Some((100, 300)), (100, 4), 0, 0, 1920, 1.0));
    }
}
