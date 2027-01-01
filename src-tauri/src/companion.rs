use std::path::Path;

use serde::{Deserialize, Serialize};
use tauri::{
    AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
};

use crate::quick_capture::ShortcutStatus;
use crate::state::AppState;
use crate::util;

pub const COMPANION_WINDOW_LABEL: &str = "companion";
pub const COMPACT_WIDTH: u32 = 224;
pub const COMPACT_HEIGHT: u32 = 116;
pub const SLEEP_WIDTH: u32 = 140;
pub const SLEEP_HEIGHT: u32 = 68;
const CORNER_MARGIN_LOGICAL: f64 = 18.0;

fn default_true() -> bool {
    true
}
fn default_skin() -> String {
    "orb".to_string()
}
fn default_persona() -> String {
    "friendly".to_string()
}
fn default_ghost_shortcut() -> String {
    "Alt+Shift+P".to_string()
}
fn default_corner() -> String {
    "br".to_string()
}
fn default_desktop_mode() -> String {
    "pet".to_string()
}
fn default_timer_display() -> String {
    "remaining".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(default, rename_all = "camelCase")]
pub struct CompanionPrefs {
    pub enabled: bool,
    pub skin: String,
    pub persona: String,
    pub auto_pop_on_focus: bool,
    pub ghost_mode: bool,
    pub ghost_shortcut: String,
    pub sleep_mode: bool,
    pub local_ai_briefing: bool,
    pub corner: String,
    pub last_position: Option<(i32, i32)>,
    pub desktop_mode: String,
    pub timer_display: String,
}

impl Default for CompanionPrefs {
    fn default() -> Self {
        Self {
            enabled: default_true(),
            skin: default_skin(),
            persona: default_persona(),
            auto_pop_on_focus: default_true(),
            ghost_mode: false,
            ghost_shortcut: default_ghost_shortcut(),
            sleep_mode: false,
            local_ai_briefing: false,
            corner: default_corner(),
            last_position: None,
            desktop_mode: default_desktop_mode(),
            timer_display: default_timer_display(),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompanionStatusDto {
    pub visible: bool,
    pub ready: bool,
    pub ghost_mode: bool,
    pub sleep_mode: bool,
    pub corner: String,
    pub ghost_shortcut_status: ShortcutStatus,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct MonitorRect {
    pub work_x: i32,
    pub work_y: i32,
    pub work_w: u32,
    pub work_h: u32,
    pub scale_factor: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TimerSyncPayload {
    pub source: String,
    pub reason: String,
    pub task_id: Option<String>,
    pub task_title: Option<String>,
    pub phase: String,
    pub status: String,
    pub remaining_seconds: i64,
    pub elapsed_work_seconds: i64,
    pub work_minutes: i64,
    pub break_minutes: i64,
    pub started_at_ms: Option<u64>,
    pub timestamp: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompanionNudgeEvent {
    pub title: String,
    pub body: String,
    pub kind: String,
}

pub fn normalize_corner(corner: &str) -> &'static str {
    match corner.trim().to_ascii_lowercase().as_str() {
        "tl" => "tl",
        "tr" => "tr",
        "bl" => "bl",
        _ => "br",
    }
}

pub fn normalize_prefs(prefs: &mut CompanionPrefs) {
    prefs.skin = match prefs.skin.trim().to_ascii_lowercase().as_str() {
        "bot" => "bot".to_string(),
        "cat" => "cat".to_string(),
        _ => "orb".to_string(),
    };
    prefs.persona = match prefs.persona.trim().to_ascii_lowercase().as_str() {
        "zen" => "zen".to_string(),
        "coach" => "coach".to_string(),
        _ => "friendly".to_string(),
    };
    prefs.corner = normalize_corner(&prefs.corner).to_string();
    prefs.desktop_mode = match prefs.desktop_mode.trim().to_ascii_lowercase().as_str() {
        "widget" => "widget".to_string(),
        "both" => "both".to_string(),
        _ => "pet".to_string(),
    };
    prefs.timer_display = match prefs.timer_display.trim().to_ascii_lowercase().as_str() {
        "elapsed" => "elapsed".to_string(),
        _ => "remaining".to_string(),
    };
    let sc = prefs.ghost_shortcut.trim();
    prefs.ghost_shortcut = if sc.is_empty() {
        default_ghost_shortcut()
    } else {
        sc.to_string()
    };
}

pub fn load_prefs(path: &Path) -> CompanionPrefs {
    let mut prefs: CompanionPrefs = util::read_json_or_default(path).unwrap_or_default();
    normalize_prefs(&mut prefs);
    prefs
}

pub fn save_prefs(path: &Path, prefs: &CompanionPrefs) -> Result<(), String> {
    let mut clean = prefs.clone();
    normalize_prefs(&mut clean);
    util::write_json_atomic(path, &clean)
}

fn physical_dims(logical_w: u32, logical_h: u32, scale_factor: f64) -> (i32, i32) {
    let scale = if scale_factor.is_finite() && scale_factor > 0.0 {
        scale_factor
    } else {
        1.0
    };
    (
        ((logical_w as f64) * scale).round() as i32,
        ((logical_h as f64) * scale).round() as i32,
    )
}

pub fn compute_corner_position(
    monitor: &MonitorRect,
    corner: &str,
    logical_w: u32,
    logical_h: u32,
    sleep_mode: bool,
) -> (i32, i32) {
    let scale = if monitor.scale_factor.is_finite() && monitor.scale_factor > 0.0 {
        monitor.scale_factor
    } else {
        1.0
    };
    let (win_w, win_h) = physical_dims(logical_w, logical_h, scale);
    let margin = (CORNER_MARGIN_LOGICAL * scale).round() as i32;
    let bottom_margin = if sleep_mode { 0 } else { margin };

    let min_x = monitor.work_x;
    let min_y = monitor.work_y;
    let max_x = (monitor.work_x + monitor.work_w as i32 - win_w).max(min_x);
    let max_y = (monitor.work_y + monitor.work_h as i32 - win_h).max(min_y);

    let (raw_x, raw_y) = match normalize_corner(corner) {
        "tl" => (min_x + margin, min_y + margin),
        "tr" => (max_x - margin, min_y + margin),
        "bl" => (min_x + margin, max_y - bottom_margin),
        _ => (max_x - margin, max_y - bottom_margin),
    };

    (raw_x.clamp(min_x, max_x), raw_y.clamp(min_y, max_y))
}

pub fn nearest_corner_for_position(
    pos: (i32, i32),
    logical_w: u32,
    logical_h: u32,
    monitor: &MonitorRect,
) -> &'static str {
    let (win_w, win_h) = physical_dims(logical_w, logical_h, monitor.scale_factor);
    let cx = pos.0 + win_w / 2;
    let cy = pos.1 + win_h / 2;
    let mid_x = monitor.work_x + (monitor.work_w as i32) / 2;
    let mid_y = monitor.work_y + (monitor.work_h as i32) / 2;

    match (cx < mid_x, cy < mid_y) {
        (true, true) => "tl",
        (false, true) => "tr",
        (true, false) => "bl",
        (false, false) => "br",
    }
}

fn find_containing_monitor<'a>(
    pos: (i32, i32),
    logical_w: u32,
    logical_h: u32,
    monitors: &'a [MonitorRect],
) -> Option<&'a MonitorRect> {
    // Check window center against each monitor's work_area first
    for m in monitors {
        let (win_w, win_h) = physical_dims(logical_w, logical_h, m.scale_factor);
        let cx = pos.0 + win_w / 2;
        let cy = pos.1 + win_h / 2;
        if cx >= m.work_x
            && cx < m.work_x + m.work_w as i32
            && cy >= m.work_y
            && cy < m.work_y + m.work_h as i32
        {
            return Some(m);
        }
    }
    None
}

pub fn clamp_position_to_monitors(
    pos: Option<(i32, i32)>,
    logical_w: u32,
    logical_h: u32,
    monitors: &[MonitorRect],
    fallback_corner: &str,
    sleep_mode: bool,
) -> (i32, i32, String) {
    let corner = normalize_corner(fallback_corner);
    if monitors.is_empty() {
        return (100, 100, corner.to_string());
    }

    if let Some(p) = pos
        && let Some(m) = find_containing_monitor(p, logical_w, logical_h, monitors)
    {
        let (win_w, win_h) = physical_dims(logical_w, logical_h, m.scale_factor);
        let min_x = m.work_x;
        let min_y = m.work_y;
        let max_x = (m.work_x + m.work_w as i32 - win_w).max(min_x);
        let max_y = (m.work_y + m.work_h as i32 - win_h).max(min_y);
        let clamped_x = p.0.clamp(min_x, max_x);
        let clamped_y = p.1.clamp(min_y, max_y);
        let snapped_corner = nearest_corner_for_position((clamped_x, clamped_y), logical_w, logical_h, m);
        return (clamped_x, clamped_y, snapped_corner.to_string());
    }

    // Disconnected monitor or no saved position -> fall back to primary monitor corner
    let primary = &monitors[0];
    let (x, y) = compute_corner_position(primary, corner, logical_w, logical_h, sleep_mode);
    (x, y, corner.to_string())
}

pub fn compute_anchored_resize_position(
    current_pos: (i32, i32),
    old_logical: (u32, u32),
    new_logical: (u32, u32),
    corner: &str,
    monitor: &MonitorRect,
) -> (i32, i32) {
    let (old_w, old_h) = physical_dims(old_logical.0, old_logical.1, monitor.scale_factor);
    let (new_w, new_h) = physical_dims(new_logical.0, new_logical.1, monitor.scale_factor);
    let dw = new_w - old_w;
    let dh = new_h - old_h;

    let c = normalize_corner(corner);
    let raw_x = if c == "tr" || c == "br" {
        current_pos.0 - dw
    } else {
        current_pos.0
    };
    let raw_y = if c == "bl" || c == "br" {
        current_pos.1 - dh
    } else {
        current_pos.1
    };

    let min_x = monitor.work_x;
    let min_y = monitor.work_y;
    let max_x = (monitor.work_x + monitor.work_w as i32 - new_w).max(min_x);
    let max_y = (monitor.work_y + monitor.work_h as i32 - new_h).max(min_y);

    (raw_x.clamp(min_x, max_x), raw_y.clamp(min_y, max_y))
}

#[allow(clippy::too_many_arguments)]
pub fn evaluate_contextual_dialogue(
    persona: &str,
    locale: &str,
    hour: u32,
    overdue_count: usize,
    due_today_count: usize,
    top_task_title: Option<&str>,
    focus_elapsed_mins: u32,
    mcp_active_count: usize,
    state: &str,
) -> String {
    let is_vi = locale == "vi";
    let p = match persona.trim().to_ascii_lowercase().as_str() {
        "zen" => "zen",
        "coach" => "coach",
        _ => "friendly",
    };
    let task_label = top_task_title
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(if is_vi { "việc quan trọng nhất" } else { "your top task" });

    match state {
        "focus" => match (p, is_vi) {
            ("zen", true) => format!("Tập trung sâu: {task_label} ({focus_elapsed_mins}p)."),
            ("zen", false) => format!("Deep focus: {task_label} ({focus_elapsed_mins}m)."),
            ("coach", true) => format!("Khoá mục tiêu '{task_label}'! Đã chạy {focus_elapsed_mins}p, giữ nhịp nhé."),
            ("coach", false) => format!("Locked in on '{task_label}'! {focus_elapsed_mins}m in — hold the line."),
            (_, true) => format!("Đang đồng hành cùng bạn với '{task_label}' ({focus_elapsed_mins}p) ✨"),
            (_, false) => format!("Focusing with you on '{task_label}' ({focus_elapsed_mins}m) ✨"),
        },
        "break" => match (p, is_vi) {
            ("zen", true) => "Nghỉ ngắn, thả lỏng vai và uống chút nước.".to_string(),
            ("zen", false) => "Short pause. Relax your shoulders and sip water.".to_string(),
            ("coach", true) => "Nạp lại năng lượng nhanh rồi quay lại bứt tốc!".to_string(),
            ("coach", false) => "Recharge fast, then let's come back sharp!".to_string(),
            (_, true) => "Làm một ngụm cà phê ấm và nghỉ mắt chút nhé ☕".to_string(),
            (_, false) => "Grab a warm sip and rest your eyes for a bit ☕".to_string(),
        },
        "overdue" => match (p, is_vi) {
            ("zen", true) => format!("{overdue_count} việc đã quá hạn. Chọn 1 việc để xử lý trước."),
            ("zen", false) => format!("{overdue_count} overdue task(s). Pick one to clear first."),
            ("coach", true) => format!("{overdue_count} việc đang trễ hạn rồi! Dọn dứt điểm ngay thôi."),
            ("coach", false) => format!("{overdue_count} overdue! Time to knock them out now."),
            (_, true) => format!("Ơ, có {overdue_count} việc quá hạn rồi. Mình xử lý từng cái nhé!"),
            (_, false) => format!("Heads up, {overdue_count} task(s) are overdue. Let's clear them together!"),
        },
        "celebrate" => match (p, is_vi) {
            ("zen", true) => "Hoàn tất. Một bước tiến rõ ràng.".to_string(),
            ("zen", false) => "Complete. One clear step forward.".to_string(),
            ("coach", true) => "Chuẩn bài! Tiếp tục giữ đà chiến thắng nào!".to_string(),
            ("coach", false) => "Boom! Keep that winning streak rolling!".to_string(),
            (_, true) => "Tuyệt vời quá! Bạn vừa hoàn thành xong một việc 🎉".to_string(),
            (_, false) => "Awesome job! You just knocked another task out 🎉".to_string(),
        },
        "mcp" => match (p, is_vi) {
            ("zen", true) => format!("{mcp_active_count} AI agent đang xử lý tác vụ."),
            ("zen", false) => format!("{mcp_active_count} AI agent(s) active."),
            ("coach", true) => format!("{mcp_active_count} agent đang chạy hết công suất!"),
            ("coach", false) => format!("{mcp_active_count} agent(s) pushing at full speed!"),
            (_, true) => format!("Tia sét MCP! Có {mcp_active_count} agent đang hỗ trợ bạn ⚡"),
            (_, false) => format!("MCP spark! {mcp_active_count} agent(s) helping you right now ⚡"),
        },
        "sleep" => match (p, is_vi) {
            ("zen", true) => "Đang ngủ yên… bấm để đánh thức.".to_string(),
            ("zen", false) => "Resting quietly… click to wake.".to_string(),
            ("coach", true) => "Chờ hiệu lệnh! Bấm để bật lại chế độ chiến đấu.".to_string(),
            ("coach", false) => "Standing by! Click to get back in action.".to_string(),
            (_, true) => "Khò khò… khi nào cần thì gọi mình nhé 💤".to_string(),
            (_, false) => "Zzz… tap me whenever you need me 💤".to_string(),
        },
        "ghost" => match (p, is_vi) {
            ("zen", true) => "Chế độ bóng ma đang bật.".to_string(),
            ("zen", false) => "Ghost mode active.".to_string(),
            ("coach", true) => "Tàng hình! Nhấn phím tắt để triệu hồi lại.".to_string(),
            ("coach", false) => "Stealth on! Hit your shortcut to summon back.".to_string(),
            (_, true) => "Mình đang mờ đi cho đỡ vướng màn hình nhé 👻".to_string(),
            (_, false) => "Fading out so I stay out of your way 👻".to_string(),
        },
        _ => {
            let greeting = if is_vi {
                if hour < 12 {
                    "Chào buổi sáng"
                } else if hour < 18 {
                    "Chào buổi chiều"
                } else {
                    "Chào buổi tối"
                }
            } else if hour < 12 {
                "Good morning"
            } else if hour < 18 {
                "Good afternoon"
            } else {
                "Good evening"
            };
            match (p, is_vi) {
                ("zen", true) => format!("{greeting}. {due_today_count} việc hôm nay · trọng tâm: {task_label}."),
                ("zen", false) => format!("{greeting}. {due_today_count} due today · focus: {task_label}."),
                ("coach", true) => format!("{greeting}! {due_today_count} mục tiêu hôm nay — mở màn với '{task_label}' ngay!"),
                ("coach", false) => format!("{greeting}! {due_today_count} targets today — open with '{task_label}'!"),
                (_, true) => format!("{greeting}! Hôm nay có {due_today_count} việc, bắt đầu với '{task_label}' nhé?"),
                (_, false) => format!("{greeting}! You have {due_today_count} task(s) today — start with '{task_label}'?"),
            }
        }
    }
}

fn current_dimensions(prefs: &CompanionPrefs) -> (u32, u32) {
    if prefs.sleep_mode {
        (SLEEP_WIDTH, SLEEP_HEIGHT)
    } else {
        (COMPACT_WIDTH, COMPACT_HEIGHT)
    }
}

fn collect_monitor_rects(app: &AppHandle) -> Vec<MonitorRect> {
    let source = app
        .get_webview_window(COMPANION_WINDOW_LABEL)
        .or_else(|| app.get_webview_window("main"));

    let mut rects = Vec::new();
    if let Some(win) = source {
        if let Ok(monitors) = win.available_monitors() {
            for m in monitors {
                let wa = m.work_area();
                rects.push(MonitorRect {
                    work_x: wa.position.x,
                    work_y: wa.position.y,
                    work_w: wa.size.width,
                    work_h: wa.size.height,
                    scale_factor: m.scale_factor(),
                });
            }
        }
        if rects.is_empty()
            && let Ok(Some(primary)) = win.primary_monitor()
        {
            let wa = primary.work_area();
            rects.push(MonitorRect {
                work_x: wa.position.x,
                work_y: wa.position.y,
                work_w: wa.size.width,
                work_h: wa.size.height,
                scale_factor: primary.scale_factor(),
            });
        }
    }
    rects
}

fn current_monitor_for_window(app: &AppHandle, win: &WebviewWindow) -> Option<MonitorRect> {
    if let Ok(Some(m)) = win.current_monitor() {
        let wa = m.work_area();
        return Some(MonitorRect {
            work_x: wa.position.x,
            work_y: wa.position.y,
            work_w: wa.size.width,
            work_h: wa.size.height,
            scale_factor: m.scale_factor(),
        });
    }
    collect_monitor_rects(app).into_iter().next()
}

pub fn ensure_companion_window(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    if let Some(window) = app.get_webview_window(COMPANION_WINDOW_LABEL) {
        return Ok(window);
    }

    let url = WebviewUrl::App("index.html?mode=companion".into());
    WebviewWindowBuilder::new(app, COMPANION_WINDOW_LABEL, url)
        .initialization_script("window.__FERRO_WINDOW__ = 'companion';")
        .title("Ferro Companion")
        .inner_size(COMPACT_WIDTH as f64, COMPACT_HEIGHT as f64)
        .decorations(false)
        .transparent(true)
        .always_on_top(true)
        .skip_taskbar(true)
        .shadow(false)
        .resizable(false)
        .focused(false)
        .visible(false)
        .build()
}

pub fn read_prefs_state(app: &AppHandle) -> CompanionPrefs {
    app.try_state::<AppState>()
        .and_then(|s| s.companion_prefs.read().ok().map(|g| g.clone()))
        .unwrap_or_default()
}

fn write_prefs_state(app: &AppHandle, mut next: CompanionPrefs) -> CompanionPrefs {
    normalize_prefs(&mut next);
    if let Some(state) = app.try_state::<AppState>() {
        if let Ok(mut guard) = state.companion_prefs.write() {
            *guard = next.clone();
        }
        let _ = save_prefs(&state.companion_prefs_path(), &next);
    }
    let _ = app.emit("companion:prefs-changed", &next);
    next
}

pub fn is_companion_visible(app: &AppHandle) -> bool {
    app.get_webview_window(COMPANION_WINDOW_LABEL)
        .and_then(|w| w.is_visible().ok())
        .unwrap_or(false)
}

pub fn mark_ready(app: &AppHandle) {
    let should_show = if let Some(state) = app.try_state::<AppState>() {
        state
            .companion_ready
            .store(true, std::sync::atomic::Ordering::SeqCst);
        state
            .companion_pending_show
            .swap(false, std::sync::atomic::Ordering::SeqCst)
    } else {
        false
    };

    if should_show {
        let _ = apply_show_now(app);
    }
}

fn apply_show_now(app: &AppHandle) -> Result<(), String> {
    let window = ensure_companion_window(app).map_err(|e| e.to_string())?;
    let mut prefs = read_prefs_state(app);
    let (lw, lh) = current_dimensions(&prefs);

    let _ = window.set_size(LogicalSize::new(lw as f64, lh as f64));
    let _ = window.set_always_on_top(true);
    let _ = window.set_ignore_cursor_events(prefs.ghost_mode);

    let monitors = collect_monitor_rects(app);
    let (x, y, corner) = clamp_position_to_monitors(
        prefs.last_position,
        lw,
        lh,
        &monitors,
        &prefs.corner,
        prefs.sleep_mode,
    );
    let _ = window.set_position(PhysicalPosition::new(x, y));

    if prefs.last_position != Some((x, y)) || prefs.corner != corner {
        prefs.last_position = Some((x, y));
        prefs.corner = corner;
        write_prefs_state(app, prefs);
    }

    let _ = window.show();
    let _ = app.emit("companion:visibility-changed", true);
    Ok(())
}

pub fn show_companion(app: &AppHandle) -> Result<(), String> {
    let prefs = read_prefs_state(app);
    if !prefs.enabled {
        return Ok(());
    }

    // Coordinate coexistence with Floating Widget
    if prefs.desktop_mode == "pet" {
        crate::widget::hide_widget(app);
    } else if prefs.desktop_mode == "widget" {
        let _ = crate::widget::show_widget(app);
        return Ok(());
    }

    let window = ensure_companion_window(app).map_err(|e| e.to_string())?;
    let ready = app
        .try_state::<AppState>()
        .map(|s| s.companion_ready.load(std::sync::atomic::Ordering::SeqCst))
        .unwrap_or(false);

    if !ready {
        if let Some(state) = app.try_state::<AppState>() {
            state
                .companion_pending_show
                .store(true, std::sync::atomic::Ordering::SeqCst);
        }
        // Keep hidden until React mounts and invokes companion_mark_ready (prevents white flash)
        let _ = window.hide();
        return Ok(());
    }

    apply_show_now(app)
}

pub fn hide_companion(app: &AppHandle) {
    if let Some(state) = app.try_state::<AppState>() {
        state
            .companion_pending_show
            .store(false, std::sync::atomic::Ordering::SeqCst);
    }
    if let Some(window) = app.get_webview_window(COMPANION_WINDOW_LABEL) {
        let _ = window.hide();
    }
    let _ = app.emit("companion:visibility-changed", false);
}

pub fn toggle_companion(app: &AppHandle) -> Result<bool, String> {
    if is_companion_visible(app) {
        hide_companion(app);
        return Ok(false);
    }
    show_companion(app)?;
    Ok(true)
}

pub fn set_ignore_cursor(app: &AppHandle, ignore: bool) -> Result<(), String> {
    if let Some(window) = app.get_webview_window(COMPANION_WINDOW_LABEL) {
        window
            .set_ignore_cursor_events(ignore)
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

pub fn toggle_ghost_mode(app: &AppHandle) -> Result<bool, String> {
    let mut prefs = read_prefs_state(app);
    prefs.ghost_mode = !prefs.ghost_mode;
    let next = prefs.ghost_mode;
    let _ = set_ignore_cursor(app, next);
    write_prefs_state(app, prefs);
    Ok(next)
}

pub fn toggle_sleep_mode(app: &AppHandle) -> Result<bool, String> {
    let mut prefs = read_prefs_state(app);
    prefs.sleep_mode = !prefs.sleep_mode;
    let next = prefs.sleep_mode;
    let (lw, lh) = current_dimensions(&prefs);

    if let Some(window) = app.get_webview_window(COMPANION_WINDOW_LABEL) {
        let _ = window.set_size(LogicalSize::new(lw as f64, lh as f64));
        if let Some(m) = current_monitor_for_window(app, &window) {
            let corner = if next {
                match prefs.corner.as_str() {
                    "tl" => "bl",
                    "tr" => "br",
                    other => other,
                }
            } else {
                prefs.corner.as_str()
            };
            let (x, y) = compute_corner_position(&m, corner, lw, lh, next);
            let _ = window.set_position(PhysicalPosition::new(x, y));
            prefs.corner = corner.to_string();
            prefs.last_position = Some((x, y));
        }
    }

    write_prefs_state(app, prefs);
    Ok(next)
}

pub fn snap_to_corner(app: &AppHandle, corner: &str) -> Result<(i32, i32, String), String> {
    let mut prefs = read_prefs_state(app);
    let normalized = normalize_corner(corner).to_string();
    let (lw, lh) = current_dimensions(&prefs);
    let monitors = collect_monitor_rects(app);

    let monitor = app
        .get_webview_window(COMPANION_WINDOW_LABEL)
        .and_then(|w| current_monitor_for_window(app, &w))
        .or_else(|| monitors.into_iter().next())
        .ok_or_else(|| "No monitors available.".to_string())?;

    let (x, y) = compute_corner_position(&monitor, &normalized, lw, lh, prefs.sleep_mode);
    if let Some(window) = app.get_webview_window(COMPANION_WINDOW_LABEL) {
        let _ = window.set_position(PhysicalPosition::new(x, y));
    }

    prefs.corner = normalized.clone();
    prefs.last_position = Some((x, y));
    write_prefs_state(app, prefs);
    Ok((x, y, normalized))
}

pub fn snap_to_nearest_corner(app: &AppHandle) -> Result<(i32, i32, String), String> {
    let mut prefs = read_prefs_state(app);
    let (lw, lh) = current_dimensions(&prefs);

    let window = app
        .get_webview_window(COMPANION_WINDOW_LABEL)
        .ok_or_else(|| "Companion window is not initialized.".to_string())?;
    let pos = window.outer_position().map_err(|e| e.to_string())?;
    let monitor = current_monitor_for_window(app, &window)
        .ok_or_else(|| "No monitors available.".to_string())?;

    let corner = nearest_corner_for_position((pos.x, pos.y), lw, lh, &monitor).to_string();
    let (x, y) = compute_corner_position(&monitor, &corner, lw, lh, prefs.sleep_mode);
    let _ = window.set_position(PhysicalPosition::new(x, y));

    prefs.corner = corner.clone();
    prefs.last_position = Some((x, y));
    write_prefs_state(app, prefs);
    Ok((x, y, corner))
}

pub fn resize_anchored(app: &AppHandle, width: u32, height: u32) -> Result<(), String> {
    let window = app
        .get_webview_window(COMPANION_WINDOW_LABEL)
        .ok_or_else(|| "Companion window is not initialized.".to_string())?;
    let prefs = read_prefs_state(app);
    let new_w = width.clamp(120, 420);
    let new_h = height.clamp(60, 520);

    let monitor = current_monitor_for_window(app, &window)
        .ok_or_else(|| "No monitors available.".to_string())?;
    let pos = window.outer_position().map_err(|e| e.to_string())?;
    let old_size = window.inner_size().map_err(|e| e.to_string())?;
    let scale = if monitor.scale_factor.is_finite() && monitor.scale_factor > 0.0 {
        monitor.scale_factor
    } else {
        1.0
    };
    let old_lw = ((old_size.width as f64) / scale).round().max(1.0) as u32;
    let old_lh = ((old_size.height as f64) / scale).round().max(1.0) as u32;

    if old_lw == new_w && old_lh == new_h {
        return Ok(());
    }

    let (nx, ny) = compute_anchored_resize_position(
        (pos.x, pos.y),
        (old_lw, old_lh),
        (new_w, new_h),
        &prefs.corner,
        &monitor,
    );

    let _ = window.set_size(LogicalSize::new(new_w as f64, new_h as f64));
    let _ = window.set_position(PhysicalPosition::new(nx, ny));
    Ok(())
}

/// Expands the companion window anchored to its corner and calls `set_focus()` so
/// Windows 10/11 routes keyboard + Vietnamese IME (UniKey/EVKey) smoothly into Pet Chat;
/// collapses back to compact/sleep dimensions when closed.
pub fn set_chat_open(
    app: &AppHandle,
    open: bool,
    width: Option<u32>,
    height: Option<u32>,
) -> Result<(), String> {
    if open {
        let w = width.unwrap_or(360).clamp(320, 460);
        let h = height.unwrap_or(480).clamp(360, 620);
        let _ = resize_anchored(app, w, h);
        if let Some(window) = app.get_webview_window(COMPANION_WINDOW_LABEL) {
            let _ = window.set_focus();
        }
    } else {
        let prefs = read_prefs_state(app);
        let (lw, lh) = current_dimensions(&prefs);
        let _ = resize_anchored(app, lw, lh);
    }
    Ok(())
}

pub fn status(app: &AppHandle) -> CompanionStatusDto {
    let prefs = read_prefs_state(app);
    let ready = app
        .try_state::<AppState>()
        .map(|s| s.companion_ready.load(std::sync::atomic::Ordering::SeqCst))
        .unwrap_or(false);
    let ghost_shortcut_status = app
        .try_state::<AppState>()
        .and_then(|s| s.ghost_shortcut_status.lock().ok().map(|g| g.clone()))
        .unwrap_or(ShortcutStatus {
            enabled: true,
            shortcut: prefs.ghost_shortcut.clone(),
            registered: false,
            error: None,
        });

    CompanionStatusDto {
        visible: is_companion_visible(app),
        ready,
        ghost_mode: prefs.ghost_mode,
        sleep_mode: prefs.sleep_mode,
        corner: prefs.corner,
        ghost_shortcut_status,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn mon_1080(scale: f64) -> MonitorRect {
        MonitorRect {
            work_x: 0,
            work_y: 0,
            work_w: 1920,
            work_h: 1032, // 48px Windows taskbar excluded
            scale_factor: scale,
        }
    }

    #[test]
    fn corner_snap_respects_dpi_scaling_and_taskbar_work_area() {
        for scale in [1.0_f64, 1.25_f64, 1.5_f64] {
            let m = mon_1080(scale);
            let (win_w, win_h) = physical_dims(COMPACT_WIDTH, COMPACT_HEIGHT, scale);
            let margin = (CORNER_MARGIN_LOGICAL * scale).round() as i32;

            let tl = compute_corner_position(&m, "tl", COMPACT_WIDTH, COMPACT_HEIGHT, false);
            assert_eq!(tl, (margin, margin));

            let tr = compute_corner_position(&m, "tr", COMPACT_WIDTH, COMPACT_HEIGHT, false);
            assert_eq!(tr, (m.work_w as i32 - win_w - margin, margin));

            let bl = compute_corner_position(&m, "bl", COMPACT_WIDTH, COMPACT_HEIGHT, false);
            assert_eq!(bl, (margin, m.work_h as i32 - win_h - margin));

            let br = compute_corner_position(&m, "br", COMPACT_WIDTH, COMPACT_HEIGHT, false);
            assert_eq!(
                br,
                (
                    m.work_w as i32 - win_w - margin,
                    m.work_h as i32 - win_h - margin
                )
            );
            // Must never overlap taskbar (y + height <= work_y + work_h)
            assert!(br.1 + win_h <= m.work_y + m.work_h as i32);
        }
    }

    #[test]
    fn sleep_mode_snaps_flush_to_bottom_work_area_edge() {
        let m = mon_1080(1.25);
        let (_, win_h) = physical_dims(SLEEP_WIDTH, SLEEP_HEIGHT, 1.25);
        let br = compute_corner_position(&m, "br", SLEEP_WIDTH, SLEEP_HEIGHT, true);
        assert_eq!(br.1 + win_h, m.work_h as i32);
    }

    #[test]
    fn multi_monitor_clamp_handles_negative_x_and_disconnected_display() {
        let primary = MonitorRect {
            work_x: 0,
            work_y: 0,
            work_w: 1920,
            work_h: 1032,
            scale_factor: 1.0,
        };
        let left_secondary = MonitorRect {
            work_x: -1920,
            work_y: 0,
            work_w: 1920,
            work_h: 1032,
            scale_factor: 1.0,
        };
        let monitors = vec![primary, left_secondary];

        // Valid coordinate on left monitor stays on left monitor
        let (x, y, corner) = clamp_position_to_monitors(
            Some((-1800, 900)),
            COMPACT_WIDTH,
            COMPACT_HEIGHT,
            &monitors,
            "br",
            false,
        );
        assert!(x >= -1920 && x < 0);
        assert!(y + COMPACT_HEIGHT as i32 <= 1032);
        assert_eq!(corner, "bl");

        // After unplugging left monitor, falls back to primary monitor corner
        let (fx, fy, fcorner) = clamp_position_to_monitors(
            Some((-1800, 900)),
            COMPACT_WIDTH,
            COMPACT_HEIGHT,
            &[primary],
            "br",
            false,
        );
        assert!(fx >= 0 && fx + COMPACT_WIDTH as i32 <= 1920);
        assert!(fy >= 0 && fy + COMPACT_HEIGHT as i32 <= 1032);
        assert_eq!(fcorner, "br");
    }

    #[test]
    fn anchored_resize_keeps_corner_edge_pinned_without_jumping() {
        let m = mon_1080(1.25);
        let (old_w, old_h) = physical_dims(COMPACT_WIDTH, COMPACT_HEIGHT, 1.25);
        let (new_w, new_h) = physical_dims(336, 410, 1.25);

        // Bottom-right: right and bottom edges stay pinned
        let start_br = compute_corner_position(&m, "br", COMPACT_WIDTH, COMPACT_HEIGHT, false);
        let next_br = compute_anchored_resize_position(
            start_br,
            (COMPACT_WIDTH, COMPACT_HEIGHT),
            (336, 410),
            "br",
            &m,
        );
        assert_eq!(next_br.0 + new_w, start_br.0 + old_w);
        assert_eq!(next_br.1 + new_h, start_br.1 + old_h);

        // Top-left: left and top edges stay pinned
        let start_tl = compute_corner_position(&m, "tl", COMPACT_WIDTH, COMPACT_HEIGHT, false);
        let next_tl = compute_anchored_resize_position(
            start_tl,
            (COMPACT_WIDTH, COMPACT_HEIGHT),
            (336, 410),
            "tl",
            &m,
        );
        assert_eq!(next_tl, start_tl);
    }

    #[test]
    fn companion_prefs_round_trip_and_partial_defaults() {
        let dir = std::env::temp_dir().join(format!(
            "ferro-companion-test-{}-{}",
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0)
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("companion-prefs.json");

        let mut prefs = CompanionPrefs::default();
        prefs.skin = "cat".into();
        prefs.persona = "coach".into();
        prefs.corner = "tr".into();
        prefs.ghost_shortcut = "Ctrl+Alt+P".into();
        prefs.last_position = Some((1200, 48));
        save_prefs(&path, &prefs).unwrap();

        let loaded = load_prefs(&path);
        assert_eq!(loaded, prefs);

        // Invalid values normalize safely
        std::fs::write(&path, r#"{"skin":"invalid","persona":"weird","corner":"zz"}"#).unwrap();
        let normalized = load_prefs(&path);
        assert_eq!(normalized.skin, "orb");
        assert_eq!(normalized.persona, "friendly");
        assert_eq!(normalized.corner, "br");
        assert!(normalized.enabled);
        assert_eq!(normalized.ghost_shortcut, "Alt+Shift+P");

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn contextual_rule_engine_covers_all_personas_states_and_locales() {
        let personas = ["zen", "friendly", "coach"];
        let states = [
            "normal",
            "focus",
            "break",
            "overdue",
            "celebrate",
            "mcp",
            "sleep",
            "ghost",
        ];
        let locales = ["vi", "en"];

        for locale in locales {
            for state in states {
                let mut outputs = Vec::new();
                for persona in personas {
                    let msg = evaluate_contextual_dialogue(
                        persona,
                        locale,
                        9,
                        2,
                        4,
                        Some("Ship v0.1.9"),
                        25,
                        1,
                        state,
                    );
                    assert!(
                        !msg.trim().is_empty(),
                        "empty dialogue for {persona}/{locale}/{state}"
                    );
                    outputs.push(msg);
                }
                // All 3 personas must have distinct voices
                assert_ne!(outputs[0], outputs[1], "zen == friendly for {locale}/{state}");
                assert_ne!(outputs[1], outputs[2], "friendly == coach for {locale}/{state}");
                assert_ne!(outputs[0], outputs[2], "zen == coach for {locale}/{state}");
            }
        }
    }
}
