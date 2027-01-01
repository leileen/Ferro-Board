use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, WebviewWindow};

use crate::platform;

pub const ALL_AUX_WINDOWS: &[&str] = &["companion", "widget", "quick-capture", "drop-shelf"];

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct WorkArea {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub scale_factor: f64,
}

impl WorkArea {
    pub fn safe_scale(&self) -> f64 {
        if self.scale_factor.is_finite() && self.scale_factor > 0.0 {
            self.scale_factor
        } else {
            1.0
        }
    }
}

/// Returns true when transparent auxiliary windows must explicitly disable DWM drop shadows
/// (always required on Windows 10 builds < 22000 to prevent square border/shadow artifacts).
pub fn should_disable_transparent_shadow(os_build: u32, forced_os: Option<&str>) -> bool {
    if let Some(forced) = forced_os
        && forced.trim().eq_ignore_ascii_case("win10")
    {
        return true;
    }
    if os_build > 0 && os_build < 22_000 {
        return true;
    }
    // Safe default for frameless transparent auxiliary windows across Win10/Win11.
    true
}

/// Computes physical `(x, y, width, height)` for the top-center Liquid Glass Drop Shelf
/// respecting per-monitor DPI scaling and negative coordinates on secondary displays.
pub fn compute_drop_shelf_rect(
    work_area: &WorkArea,
    logical_w: u32,
    logical_h: u32,
    top_margin_logical: i32,
) -> (i32, i32, u32, u32) {
    let scale = work_area.safe_scale();
    let phys_w = ((logical_w as f64) * scale).round().max(1.0) as u32;
    let phys_h = ((logical_h as f64) * scale).round().max(1.0) as u32;
    let top_margin = ((top_margin_logical as f64) * scale).round() as i32;

    let max_x = work_area.x + work_area.width.saturating_sub(phys_w) as i32;
    let max_y = work_area.y + work_area.height.saturating_sub(phys_h) as i32;
    let centered_x = work_area.x + ((work_area.width as i32) - (phys_w as i32)) / 2;
    let target_y = work_area.y + top_margin;

    (
        centered_x.clamp(work_area.x, max_x.max(work_area.x)),
        target_y.clamp(work_area.y, max_y.max(work_area.y)),
        phys_w,
        phys_h,
    )
}

pub fn primary_work_area(app: &AppHandle) -> WorkArea {
    let monitor = app
        .primary_monitor()
        .ok()
        .flatten()
        .or_else(|| app.available_monitors().ok().and_then(|m| m.into_iter().next()));
    if let Some(mon) = monitor {
        let wa = mon.work_area();
        WorkArea {
            x: wa.position.x,
            y: wa.position.y,
            width: wa.size.width,
            height: wa.size.height,
            scale_factor: mon.scale_factor(),
        }
    } else {
        WorkArea {
            x: 0,
            y: 0,
            width: 1920,
            height: 1040,
            scale_factor: 1.0,
        }
    }
}

pub fn monitor_work_area_at(app: &AppHandle, cursor_x: i32, cursor_y: i32) -> WorkArea {
    if let Ok(monitors) = app.available_monitors() {
        for mon in monitors {
            let wa = mon.work_area();
            if cursor_x >= wa.position.x
                && cursor_x < wa.position.x + wa.size.width as i32
                && cursor_y >= wa.position.y
                && cursor_y < wa.position.y + wa.size.height as i32
            {
                return WorkArea {
                    x: wa.position.x,
                    y: wa.position.y,
                    width: wa.size.width,
                    height: wa.size.height,
                    scale_factor: mon.scale_factor(),
                };
            }
        }
    }
    primary_work_area(app)
}

pub fn apply_transparent_aux_window_rules(window: &WebviewWindow) {
    let forced = std::env::var("FERRO_FORCE_OS").ok();
    let build = platform::get_windows_build_number();
    if should_disable_transparent_shadow(build, forced.as_deref()) {
        let _ = window.set_shadow(false);
    }
    platform::apply_initial_window_background(window, false, true);
}

pub fn position_drop_shelf(window: &WebviewWindow, work_area: &WorkArea, logical_w: u32, logical_h: u32) {
    let (x, y, phys_w, phys_h) = compute_drop_shelf_rect(work_area, logical_w, logical_h, 8);
    let _ = window.set_size(PhysicalSize::new(phys_w, phys_h));
    let _ = window.set_position(PhysicalPosition::new(x, y));
}

pub fn destroy_all_aux_windows(app: &AppHandle) {
    for label in ALL_AUX_WINDOWS {
        if let Some(win) = app.get_webview_window(label) {
            let _ = win.destroy();
        }
    }
}

pub fn close_all_windows_for_quit(app: &AppHandle) {
    for label in ALL_AUX_WINDOWS {
        if let Some(win) = app.get_webview_window(label) {
            let _ = win.destroy();
        }
    }
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.destroy();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn computes_drop_shelf_rect_across_dpi_scales_and_multi_monitor() {
        // 100% DPI primary monitor
        let m100 = WorkArea { x: 0, y: 0, width: 1920, height: 1040, scale_factor: 1.0 };
        assert_eq!(compute_drop_shelf_rect(&m100, 460, 132, 8), (730, 8, 460, 132));

        // 125% DPI primary monitor: phys_w=575, (1920-575)/2=672
        let m125 = WorkArea { x: 0, y: 0, width: 1920, height: 1032, scale_factor: 1.25 };
        assert_eq!(compute_drop_shelf_rect(&m125, 460, 132, 8), (672, 10, 575, 165));

        // 150% DPI primary monitor
        let m150 = WorkArea { x: 0, y: 0, width: 2560, height: 1380, scale_factor: 1.5 };
        assert_eq!(compute_drop_shelf_rect(&m150, 460, 132, 8), (935, 12, 690, 198));

        // Secondary monitor to the left (negative x) at 125% DPI: -1920+672=-1248
        let left = WorkArea { x: -1920, y: 40, width: 1920, height: 1040, scale_factor: 1.25 };
        assert_eq!(compute_drop_shelf_rect(&left, 460, 132, 8), (-1248, 50, 575, 165));
    }

    #[test]
    fn disables_shadow_on_win10_builds_and_transparent_aux_windows() {
        assert!(should_disable_transparent_shadow(19_045, None));
        assert!(should_disable_transparent_shadow(22_631, Some("win10")));
        assert!(should_disable_transparent_shadow(22_631, None));
    }
}
