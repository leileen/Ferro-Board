use std::sync::Arc;
use std::sync::atomic::Ordering;

use tauri::{Emitter, Manager};
use tauri_plugin_global_shortcut::ShortcutState;

mod ai;
mod automation;
mod backup;
mod commands;
mod companion;
mod deep_work;
mod diagnostics;
mod docs_hub;
mod drop_shelf;
mod gantt_cascade;
mod git_binding;
mod lan_sync;
mod mcp_bridge;
mod mcp_telemetry;
mod migration;
mod notifications;
mod platform;
mod quick_capture;
mod safe_cli;
mod settings;
mod state;
mod sync_engine;
mod tray;
mod util;
mod vault;
mod watcher;
mod webhook;
mod widget;
mod window_coordinator;

use state::AppState;

struct StopFlags {
    watcher: Arc<std::sync::atomic::AtomicBool>,
    backups: Arc<std::sync::atomic::AtomicBool>,
    notifications: Arc<std::sync::atomic::AtomicBool>,
    sync: Arc<std::sync::atomic::AtomicBool>,
    context_tracker: Arc<std::sync::atomic::AtomicBool>,
    drop_shelf_monitor: Arc<std::sync::atomic::AtomicBool>,
    git_auto_poller: Arc<std::sync::atomic::AtomicBool>,
}

pub(crate) fn shutdown_background_services(app: &tauri::AppHandle) {
    deep_work::restore_windows_dnd_on_exit(app);
    if let Some(flags) = app.try_state::<StopFlags>() {
        flags.watcher.store(true, Ordering::Relaxed);
        flags.backups.store(true, Ordering::Relaxed);
        flags.notifications.store(true, Ordering::Relaxed);
        flags.sync.store(true, Ordering::Relaxed);
        flags.context_tracker.store(true, Ordering::Relaxed);
        flags.drop_shelf_monitor.store(true, Ordering::Relaxed);
        flags.git_auto_poller.store(true, Ordering::Relaxed);
    }
    if let Some(state) = app.try_state::<AppState>() {
        state.lan_sync.stop();
        state.active_cli_processes.kill_all();
        state.mcp_bridge.shutdown(&state.event_bus);
        state.connectors().stop();
        if let Ok(mut stop_opt) = state.docs_watcher_stop.lock()
            && let Some(flag) = stop_opt.take()
        {
            flag.store(true, Ordering::Relaxed);
        }
        let store = state.store();
        if let Ok(mut pending) = state.pending_hard_deletes.lock() {
            for id in pending.drain() {
                let _ = store.delete_task(id);
            }
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app_state = AppState::open_default().expect("failed to open Ferro Board database");
    let watcher_vault = Arc::clone(&app_state.vault);
    let backup_vault = Arc::clone(&app_state.vault);
    let notif_vault = Arc::clone(&app_state.vault);
    let notif_settings = Arc::clone(&app_state.settings);
    let sync_vault = Arc::clone(&app_state.vault);
    let context_tracker_vault = Arc::clone(&app_state.vault);
    let context_tracker_settings = Arc::clone(&app_state.settings);
    let context_tracker_focus = Arc::clone(&app_state.is_focus_active);
    let sync_flag_ref = Arc::clone(&app_state.is_syncing);
    let paused_watcher = Arc::clone(&app_state.background_paused);
    let paused_backup = Arc::clone(&app_state.background_paused);
    let paused_notif = Arc::clone(&app_state.background_paused);
    let paused_sync = Arc::clone(&app_state.background_paused);
    let git_poller_vault = Arc::clone(&app_state.vault);
    let git_poller_bus = Arc::clone(&app_state.event_bus);
    let git_poller_sync = Arc::clone(&app_state.is_syncing);
    let git_poller_paused = Arc::clone(&app_state.background_paused);
    let importing_notif = Arc::clone(&app_state.is_importing);
    let importing_sync = Arc::clone(&app_state.is_importing);
    let focus_active_notif = Arc::clone(&app_state.is_focus_active);
    let connectors_setup = app_state.connectors();
    let event_bus_bridge = Arc::clone(&app_state.event_bus);
    let mcp_bridge_ctx = Arc::new(mcp_bridge::BridgeContext {
        handle: Arc::clone(&app_state.mcp_bridge),
        vault: Arc::clone(&app_state.vault),
        registry: Arc::clone(&app_state.registry),
        event_bus: Arc::clone(&app_state.event_bus),
    });
    let lan_sync_setup = Arc::clone(&app_state.lan_sync);
    let startup_drain_vault = Arc::clone(&app_state.vault);
    let startup_drain_bus = Arc::clone(&app_state.event_bus);
    let initial_settings = app_state
        .settings
        .read()
        .map(|g| g.clone())
        .unwrap_or_default();
    let lan_sync_enabled = initial_settings.lan_sync.enabled;
    let lan_sync_port = initial_settings.lan_sync.port;

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_process::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    if event.state == ShortcutState::Pressed {
                        let (is_ghost, is_widget, is_drop_shelf) = app
                            .try_state::<AppState>()
                            .map(|s| {
                                let g = s
                                    .ghost_shortcut
                                    .lock()
                                    .ok()
                                    .and_then(|x| *x)
                                    .is_some_and(|sc| sc == *shortcut);
                                let w = s
                                    .widget_shortcut
                                    .lock()
                                    .ok()
                                    .and_then(|x| *x)
                                    .is_some_and(|sc| sc == *shortcut);
                                let d = s
                                    .drop_shelf_shortcut
                                    .lock()
                                    .ok()
                                    .and_then(|x| *x)
                                    .is_some_and(|sc| sc == *shortcut);
                                (g, w, d)
                            })
                            .unwrap_or((false, false, false));
                        if is_ghost {
                            let _ = companion::toggle_ghost_mode(app);
                        } else if is_widget {
                            let _ = widget::toggle_widget(app);
                        } else if is_drop_shelf {
                            let _ = drop_shelf::toggle_drop_shelf_win(app);
                        } else {
                            quick_capture::toggle_quick_capture(app);
                        }
                    }
                })
                .build(),
        )
        .manage(app_state)
        .setup(move |app| {
            let watcher_flag = watcher::spawn_db_watcher(
                app.handle().clone(),
                watcher_vault,
                paused_watcher,
            );
            let backup_flag = backup::spawn_backup_scheduler(
                backup_vault,
                paused_backup,
            );
            let notif_flag = notifications::spawn_notification_scheduler(
                app.handle().clone(),
                notif_vault,
                notif_settings,
                paused_notif,
                importing_notif,
                focus_active_notif,
            );
            let sync_flag = sync_engine::spawn_sync_worker(
                app.handle().clone(),
                sync_vault,
                sync_flag_ref,
                paused_sync,
                importing_sync,
            );
            connectors_setup.start();
            // Wire LAN Sync Hub callbacks -> Tauri UI events and optionally auto-start.
            {
                let app_act = app.handle().clone();
                let app_pair = app.handle().clone();
                let app_chg = app.handle().clone();
                let vault_chg = app.state::<AppState>().vault.clone();
                lan_sync_setup.set_callbacks(lan_sync::HubCallbacks {
                    on_activity: Some(Arc::new(move |ev| {
                        let _ = app_act.emit("ferro:lan-sync-activity", &ev);
                    })),
                    on_paired: Some(Arc::new(move |dev| {
                        let _ = app_pair.emit("ferro:lan-sync-device-paired", &dev);
                    })),
                    on_vault_changed: Some(Arc::new(move |_vid, reason| {
                        let snap = vault::snapshot_vault(&vault_chg);
                        util::emit_state_changed(&app_chg, &snap.store, "lan_sync", reason);
                    })),
                });
                if lan_sync_enabled {
                    let hub = Arc::clone(&lan_sync_setup);
                    tauri::async_runtime::spawn(async move {
                        if let Err(err) = hub.start(lan_sync_port, true).await {
                            eprintln!("[lan-sync] failed to auto-start: {err}");
                        }
                    });
                }
            }
            // Start Local Authenticated MCP Bridge (127.0.0.1:<random_port> + random Bearer token).
            {
                let bridge_ctx = Arc::clone(&mcp_bridge_ctx);
                tauri::async_runtime::spawn(async move {
                    if let Err(err) = mcp_bridge::start_bridge_server(bridge_ctx).await {
                        eprintln!("[mcp-bridge] failed to start: {err}");
                    }
                });
                let drain_vault = Arc::clone(&startup_drain_vault);
                let drain_bus = Arc::clone(&startup_drain_bus);
                std::thread::spawn(move || {
                    std::thread::sleep(std::time::Duration::from_millis(1200));
                    let snap = vault::snapshot_vault(&drain_vault);
                    mcp_bridge::drain_offline_pet_queue(&snap.store, &snap.vault_id, &drain_bus);
                });
            }
            // Bridge internal DomainEventBus -> Tauri event stream for live UI views.
            {
                let mut rx = event_bus_bridge.subscribe();
                let bridge_app = app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    loop {
                        match rx.recv().await {
                            Ok(event) => {
                                let _ = bridge_app.emit("ferro:domain-event", &event);
                            }
                            Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => continue,
                            Err(tokio::sync::broadcast::error::RecvError::Closed) => break,
                        }
                    }
                });
            }
            let context_tracker_flag = deep_work::spawn_context_tracker(
                app.handle().clone(),
                context_tracker_vault,
                context_tracker_settings,
                context_tracker_focus,
            );
            let drop_shelf_monitor_flag = drop_shelf::spawn_drop_shelf_drag_monitor(app.handle().clone());
            let git_auto_poller_flag = git_binding::spawn_git_automation_poller(
                git_poller_vault,
                git_poller_bus,
                git_poller_sync,
                git_poller_paused,
            );
            app.manage(StopFlags {
                watcher: watcher_flag,
                backups: backup_flag,
                notifications: notif_flag,
                sync: sync_flag,
                context_tracker: context_tracker_flag,
                drop_shelf_monitor: drop_shelf_monitor_flag,
                git_auto_poller: git_auto_poller_flag,
            });

            tray::setup_tray(
                app.handle(),
                &initial_settings.locale,
                &initial_settings.quick_capture.shortcut,
            )?;

            let _ = quick_capture::sync_global_shortcuts(app.handle());

            let _ = quick_capture::ensure_quick_capture_window(app.handle(), false);
            let _ = companion::ensure_companion_window(app.handle());
            let _ = drop_shelf::ensure_drop_shelf_window(app.handle(), false);

            if initial_settings.widget.open_on_startup {
                let _ = widget::ensure_widget_window(app.handle(), true);
            }

            if let Some(window) = app.get_webview_window("main") {
                let is_dark = initial_settings.color_mode == "dark";
                platform::apply_initial_window_background(&window, is_dark, false);
                platform::configure_win10_frameless_snap(&window);
                let _ = platform::apply_window_effect(
                    &window,
                    &initial_settings.design_system,
                    is_dark,
                );
                let win_clone = window.clone();
                std::thread::spawn(move || {
                    std::thread::sleep(std::time::Duration::from_millis(500));
                    if !win_clone.is_visible().unwrap_or(true) {
                        let _ = win_clone.show();
                    }
                });
            }

            let updater_configured = app
                .config()
                .plugins
                .0
                .get("updater")
                .and_then(|v| v.get("pubkey"))
                .and_then(|v| v.as_str())
                .map(|k| {
                    let trimmed = k.trim();
                    !trimmed.is_empty() && !trimmed.starts_with("REPLACE_WITH_")
                })
                .unwrap_or(false);
            if updater_configured {
                if let Err(err) = app.handle().plugin(tauri_plugin_updater::Builder::new().build()) {
                    eprintln!("Updater plugin initialization skipped: {err}");
                }
            }
            Ok(())
        })
        .on_window_event(move |window, event| {
            let label = window.label();
            let app_handle = window.app_handle();

            if label == companion::COMPANION_WINDOW_LABEL {
                if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                    let is_quitting = app_handle
                        .try_state::<AppState>()
                        .map(|s| s.is_quitting.load(Ordering::SeqCst))
                        .unwrap_or(false);
                    if !is_quitting {
                        api.prevent_close();
                        companion::hide_companion(app_handle);
                    }
                }
                return;
            }

            if label == widget::WIDGET_WINDOW_LABEL {
                match event {
                    tauri::WindowEvent::CloseRequested { api, .. } => {
                        let is_quitting = app_handle
                            .try_state::<AppState>()
                            .map(|s| s.is_quitting.load(Ordering::SeqCst))
                            .unwrap_or(false);
                        if !is_quitting {
                            api.prevent_close();
                            let _ = window.hide();
                        }
                    }
                    tauri::WindowEvent::Moved(pos) => {
                        widget::persist_widget_position(app_handle, pos.x, pos.y);
                    }
                    tauri::WindowEvent::Resized(size) => {
                        widget::persist_widget_size(app_handle, size.width, size.height);
                    }
                    _ => {}
                }
                return;
            }

            if label == quick_capture::QUICK_CAPTURE_WINDOW_LABEL {
                match event {
                    tauri::WindowEvent::CloseRequested { api, .. } => {
                        let is_quitting = app_handle
                            .try_state::<AppState>()
                            .map(|s| s.is_quitting.load(Ordering::SeqCst))
                            .unwrap_or(false);
                        if !is_quitting {
                            api.prevent_close();
                            let _ = window.hide();
                        }
                    }
                    tauri::WindowEvent::Focused(false) => {
                        if let Some(state) = app_handle.try_state::<AppState>()
                            && quick_capture::should_hide_on_blur(&state)
                        {
                            let _ = window.hide();
                        }
                    }
                    _ => {}
                }
                return;
            }

            if label == "main" {
                match event {
                    tauri::WindowEvent::CloseRequested { api, .. } => {
                        if let Some(state) = app_handle.try_state::<AppState>() {
                            let is_quitting = state.is_quitting.load(Ordering::SeqCst);
                            let minimize_to_tray = state
                                .settings
                                .read()
                                .map(|g| g.tray.minimize_to_tray_on_close)
                                .unwrap_or(true);
                            if !is_quitting && minimize_to_tray {
                                api.prevent_close();
                                let _ = window.hide();
                            } else if !minimize_to_tray {
                                state.is_quitting.store(true, Ordering::SeqCst);
                                shutdown_background_services(app_handle);
                                window_coordinator::destroy_all_aux_windows(app_handle);
                                app_handle.exit(0);
                            }
                        }
                    }
                    tauri::WindowEvent::Destroyed => {
                        shutdown_background_services(app_handle);
                    }
                    _ => {}
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            // System
            commands::system::health_check,
            commands::system::get_os_platform_info,
            commands::system::import_sample_data,
            commands::system::get_sample_data_status,
            commands::system::clear_sample_data,
            commands::system::prepare_for_update,
            commands::system::set_window_effect,
            commands::system::load_app_settings,
            commands::system::save_app_settings,
            commands::system::import_custom_wallpaper,
            commands::system::read_custom_wallpaper,
            commands::system::delete_custom_wallpaper,
            commands::system::get_autostart_status,
            commands::system::set_autostart_enabled,
            commands::system::get_quick_capture_status,
            commands::system::get_widget_shortcut_status,
            commands::system::suspend_global_shortcuts,
            commands::system::resume_global_shortcuts,
            commands::system::open_quick_capture,
            commands::system::show_main_window,
            commands::system::hide_quick_capture,
            commands::system::send_test_notification,
            commands::system::send_desktop_notification,
            commands::system::list_notifications,
            commands::system::mark_notification_read,
            commands::system::mark_all_notifications_read,
            commands::system::snooze_notification,
            commands::system::dismiss_notification,
            commands::system::set_focus_dnd_active,
            commands::system::get_updater_status,
            // Projects, Lanes, Labels, Modules, Pins
            commands::projects::list_projects,
            commands::projects::create_project,
            commands::projects::update_project,
            commands::projects::set_project_archived,
            commands::projects::delete_project,
            commands::projects::move_project,
            commands::projects::list_lanes,
            commands::projects::create_lane,
            commands::projects::rename_lane,
            commands::projects::set_lane_status,
            commands::projects::move_lane,
            commands::projects::delete_lane,
            commands::projects::list_labels,
            commands::projects::create_label,
            commands::projects::update_label,
            commands::projects::delete_label,
            commands::projects::list_modules,
            commands::projects::create_module,
            commands::projects::update_module,
            commands::projects::set_module_archived,
            commands::projects::delete_module,
            commands::projects::list_pins,
            commands::projects::pin_item,
            commands::projects::unpin_item,
            commands::projects::move_pin,
            commands::projects::list_cycles,
            // Tasks, Subtasks, History, Links, Attachments, Search
            commands::tasks::list_tasks,
            commands::tasks::list_all_tasks,
            commands::tasks::get_task,
            commands::tasks::archived_tasks,
            commands::tasks::create_task,
            commands::tasks::quick_capture_create_task,
            commands::tasks::create_task_with_parent,
            commands::tasks::update_task,
            commands::tasks::move_task,
            commands::tasks::move_task_to_swimlane,
            commands::tasks::set_task_status,
            commands::tasks::set_task_labels,
            commands::tasks::archive_task,
            commands::tasks::restore_task,
            commands::tasks::delete_task,
            commands::tasks::schedule_task_delete,
            commands::tasks::cancel_scheduled_task_delete,
            commands::tasks::flush_scheduled_task_delete,
            commands::tasks::release_task,
            commands::tasks::subtasks,
            commands::tasks::task_history,
            commands::tasks::restore_change,
            commands::tasks::list_item_links,
            commands::tasks::create_item_link,
            commands::tasks::delete_item_link,
            commands::tasks::blocked_task_ids,
            commands::tasks::list_attachments,
            commands::tasks::add_attachment,
            commands::tasks::remove_attachment,
            commands::tasks::attachment_path,
            commands::tasks::open_attachment,
            commands::tasks::reveal_path,
            commands::tasks::search_items,
            // v0.1.7 Stage 1: Saved Views & Spotlight Weighted Search
            commands::saved_views::list_saved_views,
            commands::saved_views::upsert_saved_view,
            commands::saved_views::delete_saved_view,
            commands::search::spotlight_search,
            // Cycles
            commands::cycles::create_cycle,
            commands::cycles::update_cycle,
            commands::cycles::delete_cycle,
            // Time Tracking
            commands::time::start_timer,
            commands::time::stop_timer,
            commands::time::log_time,
            commands::time::list_time_entries,
            commands::time::list_project_time_entries,
            commands::time::delete_time_entry,
            // Git
            commands::git::project_repository,
            commands::git::set_project_repository,
            commands::git::resolve_commit,
            commands::git::commit_details,
            // Connectors
            commands::connectors::list_connectors,
            commands::connectors::inspect_connector,
            commands::connectors::add_connector,
            commands::connectors::remove_connector,
            commands::connectors::reset_connector,
            commands::connectors::set_connector_enabled,
            commands::connectors::set_connector_value,
            commands::connectors::set_connector_every,
            commands::connectors::connector_project_info,
            commands::connectors::run_connector_now,
            commands::connectors::stop_connector_run,
            commands::connectors::check_connector,
            commands::connectors::run_connector_action,
            commands::connectors::connector_log,
            // Transfer, Backups & CLI PATH
            commands::transfer::list_backups,
            commands::transfer::run_backup_now,
            commands::transfer::restore_backup,
            commands::transfer::get_storage_diagnostics,
            commands::transfer::run_integrity_check,
            commands::transfer::run_db_vacuum,
            commands::transfer::scan_orphan_attachments,
            commands::transfer::cleanup_orphan_attachments,
            commands::transfer::export_project_report,
            commands::transfer::open_backups_folder,
            commands::transfer::export_json_to_file,
            commands::transfer::export_project_json_to_file,
            commands::transfer::import_json_from_file,
            commands::transfer::import_external_from_file,
            commands::transfer::preview_external_import,
            commands::transfer::execute_external_import,
            commands::transfer::get_cli_path_status,
            commands::transfer::set_cli_path_installed,
            // Stage 1: MCP Hub, Agent Feed & Local AI
            commands::mcp::get_mcp_environment,
            commands::mcp::generate_mcp_config,
            commands::mcp::install_mcp_config,
            commands::mcp::open_mcp_config_folder,
            commands::mcp::test_mcp_self_check,
            commands::mission_control::list_agent_runs,
            commands::mission_control::get_agent_run_detail,
            commands::mission_control::approve_agent_run,
            commands::mission_control::request_agent_changes,
            commands::mission_control::list_pending_pet_asks,
            commands::mission_control::answer_pet_ask,
            commands::agent_feed::list_active_agent_claims,
            commands::agent_feed::list_agent_activity,
            commands::agent_feed::release_agent_claim,
            commands::local_ai::test_local_ai_connection,
            commands::local_ai::ai_breakdown_task,
            commands::local_ai::ai_weekly_summary,
            // v1.3.0 Stage 2: Unified AI Providers, Pet Chat & AI Architect
            commands::ai::get_ai_provider_status,
            commands::ai::save_ai_api_key,
            commands::ai::delete_ai_api_key,
            commands::ai::test_ai_provider,
            commands::ai::pet_chat_history,
            commands::ai::pet_chat_clear,
            commands::ai::pet_chat_send,
            commands::ai::pet_chat_execute_action,
            commands::ai::ai_architect_generate_plan,
            commands::ai::ai_architect_commit_plan,
            commands::ai::ai_architect_undo_commit,
            // Stage 2: Task Dependencies & Folder Bundle
            commands::links::list_task_links,
            commands::links::add_task_link,
            commands::links::remove_task_link,
            commands::links::list_task_blockers,
            commands::transfer::export_folder_bundle,
            commands::transfer::import_folder_bundle,
            // Stage 3: Task Templates & Recurring Tasks
            commands::templates::list_task_templates,
            commands::templates::save_task_template,
            commands::templates::delete_task_template,
            commands::templates::create_task_from_template,
            commands::templates::list_project_templates,
            commands::templates::save_project_template,
            commands::templates::delete_project_template,
            commands::templates::create_project_from_template,
            commands::images::paste_clipboard_image,
            commands::images::read_attachment_image_data,
            commands::recurrence::list_recurrence_rules,
            commands::recurrence::get_task_recurrence,
            commands::recurrence::set_task_recurrence,
            commands::recurrence::undo_recurring_spawn,
            // Stage 4: Insights & Analytics Dashboard
            commands::insights::get_cycle_burndown,
            commands::insights::get_time_analytics,
            commands::insights::get_activity_heatmap,
            commands::insights::get_insights_bundle,
            // v0.1.5 Stage 1: Spatial Dependency Graph
            commands::graph::get_project_graph,
            commands::graph::save_graph_layout,
            commands::graph::compute_critical_path,
            // v0.1.5 Stage 2: Local Workflow Automations
            commands::automations::list_automation_rules,
            commands::automations::upsert_automation_rule,
            commands::automations::delete_automation_rule,
            commands::automations::toggle_automation_rule,
            commands::automations::list_automation_logs,
            commands::automations::clear_automation_logs,
            commands::automations::get_cli_hook_trust_statuses,
            commands::automations::trust_cli_hook_rule,
            commands::automations::revoke_cli_hook_trust,
            commands::automations::save_webhook_secret,
            commands::automations::delete_webhook_secret,
            commands::automations::test_webhook_action,
            // v0.1.5 Stage 3: Time-Blocking Timeline
            commands::timeblocks::list_time_blocks,
            commands::timeblocks::upsert_time_block,
            commands::timeblocks::delete_time_block,
            commands::timeblocks::get_planned_vs_actual,
            // v0.1.5 Stage 4: Zero-Server Sync
            commands::sync::get_sync_status,
            commands::sync::configure_sync,
            commands::sync::set_sync_passphrase,
            commands::sync::clear_sync_passphrase,
            commands::sync::sync_now,
            // v0.1.5 Stage 5: Floating Desktop Widget
            commands::widget::get_widget_status,
            commands::widget::show_widget_window,
            commands::widget::hide_widget_window,
            commands::widget::toggle_widget_window,
            commands::widget::set_widget_always_on_top,
            commands::widget::broadcast_state_change,
            commands::widget::broadcast_focus_state,
            // v0.1.9: Ferro Companion (Desktop Pet)
            commands::companion::get_companion_prefs,
            commands::companion::save_companion_prefs,
            commands::companion::get_companion_status,
            commands::companion::companion_mark_ready,
            commands::companion::show_companion,
            commands::companion::hide_companion,
            commands::companion::toggle_companion,
            commands::companion::toggle_companion_sleep,
            commands::companion::toggle_companion_ghost,
            commands::companion::set_companion_ignore_cursor,
            commands::companion::snap_companion_to_corner,
            commands::companion::snap_companion_nearest_corner,
            commands::companion::resize_companion_anchored,
            commands::companion::set_companion_chat_open,
            commands::companion::broadcast_timer_sync,
            commands::companion::request_timer_sync,
            commands::companion::companion_open_daily_review,
            commands::companion::companion_open_settings,
            commands::companion::ai_companion_briefing,
            // v1.1.0 Stage 3: Custom Fields Core & Gantt Auto-Cascade
            commands::custom_fields::list_custom_field_defs,
            commands::custom_fields::upsert_custom_field_def,
            commands::custom_fields::delete_custom_field_def,
            commands::custom_fields::get_custom_fields_for_tasks,
            commands::custom_fields::set_custom_field_value,
            commands::custom_fields::delete_custom_field_value,
            commands::gantt::get_project_gantt_data,
            commands::gantt::list_task_schedules,
            commands::gantt::upsert_task_schedule,
            commands::gantt::preview_gantt_cascade,
            commands::gantt::apply_gantt_cascade,
            // v1.1.0 Stage 4: Local Git Live-Binding & Agent Live Telemetry
            commands::git::get_git_link_config,
            commands::git::upsert_git_link_config,
            commands::git::get_task_git_activity,
            commands::git::create_task_git_branch,
            commands::git::open_project_repo_in_ide,
            mcp_telemetry::report_agent_telemetry,
            mcp_telemetry::list_live_agent_telemetry,
            mcp_telemetry::clear_agent_telemetry,
            // v1.1.0 Stage 5: Windows Native Deep Work Engine
            drop_shelf::toggle_drop_shelf,
            drop_shelf::show_drop_shelf,
            drop_shelf::hide_drop_shelf,
            drop_shelf::drop_shelf_ingest_item,
            deep_work::get_deep_work_summary,
            deep_work::get_focus_assist_status,
            // v1.2.0 Stage 1: Multi-Vaults Engine
            commands::vaults::list_vaults,
            commands::vaults::get_active_vault,
            commands::vaults::create_vault,
            commands::vaults::open_existing_vault,
            commands::vaults::update_vault,
            commands::vaults::remove_vault,
            commands::vaults::switch_vault,
            // v1.2.0 Stage 2: Virtual Table View
            commands::table::get_table_view_config,
            commands::table::save_table_view_config,
            // v1.2.0 Stage 3: Local Markdown Docs Hub
            commands::docs::get_project_docs_root,
            commands::docs::set_project_docs_root,
            commands::docs::list_project_docs,
            commands::docs::read_doc,
            commands::docs::save_doc,
            commands::docs::create_doc,
            commands::docs::create_doc_folder,
            commands::docs::rename_doc,
            commands::docs::delete_doc,
            commands::docs::extract_task_from_doc,
            commands::docs::paste_doc_image,
            commands::docs::get_project_doc_index,
            // v1.2.0 Stage 4: Spatial Whiteboard
            commands::whiteboard::get_whiteboard_data,
            commands::whiteboard::upsert_canvas_item,
            commands::whiteboard::delete_canvas_items,
            commands::whiteboard::commit_whiteboard_move,
            commands::whiteboard::upsert_canvas_edge,
            commands::whiteboard::delete_canvas_edge,
            commands::whiteboard::paste_whiteboard_image,
            // v1.4.0: LAN Sync Hub & Pairing
            commands::lan_sync::get_lan_sync_status,
            commands::lan_sync::start_lan_sync_hub,
            commands::lan_sync::stop_lan_sync_hub,
            commands::lan_sync::create_lan_pairing_qr,
            commands::lan_sync::list_lan_paired_devices,
            commands::lan_sync::update_lan_device_vaults,
            commands::lan_sync::revoke_lan_device,
            commands::lan_sync::get_lan_diagnostics,
        ])
        .build(tauri::generate_context!())
        .expect("error while building Ferro Board");

    app.run(|app_handle, event| match event {
        tauri::RunEvent::ExitRequested { api, code, .. } => {
            let is_quitting = app_handle
                .try_state::<AppState>()
                .map(|s| s.is_quitting.load(Ordering::SeqCst))
                .unwrap_or(false);
            let minimize_to_tray = app_handle
                .try_state::<AppState>()
                .and_then(|s| {
                    s.settings
                        .read()
                        .ok()
                        .map(|g| g.tray.minimize_to_tray_on_close)
                })
                .unwrap_or(true);
            if code.is_none() && !is_quitting && minimize_to_tray {
                api.prevent_exit();
            }
        }
        tauri::RunEvent::Exit => {
            shutdown_background_services(app_handle);
        }
        _ => {}
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use ferro_core::{ImportMode, ProjectStore};

    #[test]
    fn ferroboard_v17_sample_round_trip_cycles_time_and_backup_prune() {
        let root = std::env::temp_dir().join(format!("ferro-board-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();

        let db_path = root.join("FerroBoard.sqlite");
        let backups_dir = root.join("Backups");
        let store = ProjectStore::open(db_path.to_string_lossy().into_owned()).unwrap();
        store.set_actor("ferro-test");

        let sample = include_str!("../resources/sample-data.json");
        let summary = store.import_json(sample.to_string(), ImportMode::Merge).unwrap();
        assert!(summary.projects > 0);
        assert!(summary.tasks > 0);

        let projects = store.projects(false).unwrap();
        let first_project = &projects[0];
        let lanes = store.lanes(first_project.id.clone()).unwrap();
        let tasks = store.tasks(first_project.id.clone()).unwrap();
        assert!(!lanes.is_empty());
        assert!(!tasks.is_empty());

        // Cycle CRUD
        let cycle = store
            .create_cycle(
                first_project.id.clone(),
                "Sprint Test".into(),
                "2026-12-01".into(),
                "2026-12-14".into(),
            )
            .unwrap();
        assert_eq!(cycle.name, "Sprint Test");
        store.delete_cycle(cycle.id).unwrap();

        // Time tracking start / stop / manual log
        let task_id = tasks[0].id.clone();
        let running = store.start_timer(task_id.clone(), "focus".into()).unwrap();
        assert!(running.ended_at.is_none());
        let stopped = store.stop_timer(task_id.clone()).unwrap();
        assert!(stopped.is_some());
        let logged = store.log_time(task_id.clone(), 1800, "deep work".into()).unwrap();
        assert_eq!(logged.seconds, 1800);
        let entries = store.time_entries(task_id).unwrap();
        assert!(entries.len() >= 2);

        // Daily backup pruning keeps at most 14 JSON files
        for _ in 0..16 {
            backup::run_backup_now(&store, &backups_dir, false).unwrap();
        }
        let backups = backup::list_backups(&backups_dir).unwrap();
        assert_eq!(backups.len(), backup::MAX_BACKUPS);

        let _ = std::fs::remove_dir_all(&root);
    }
}
