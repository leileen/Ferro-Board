use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex, RwLock};
use std::time::Instant;

use ferro_core::{DomainEventBus, ProjectStore};
use ferro_core::connector::app::ConnectorHub;

use crate::companion::{self, CompanionPrefs};
use crate::quick_capture::ShortcutStatus;
use crate::settings::{self, AppSettings};
use crate::vault::{self, VaultContext, VaultHandle, VaultSnapshot};
use tauri_plugin_global_shortcut::Shortcut;

pub struct AppState {
    pub store: Arc<ProjectStore>,
    pub vault: VaultHandle,
    pub event_bus: Arc<DomainEventBus>,
    pub connectors: Arc<ConnectorHub>,
    pub db_path: PathBuf,
    pub settings: Arc<RwLock<AppSettings>>,
    pub companion_prefs: Arc<RwLock<CompanionPrefs>>,
    pub companion_ready: Arc<AtomicBool>,
    pub companion_pending_show: Arc<AtomicBool>,
    pub is_quitting: Arc<AtomicBool>,
    pub is_syncing: Arc<AtomicBool>,
    pub is_importing: Arc<AtomicBool>,
    pub background_paused: Arc<AtomicBool>,
    pub is_focus_active: Arc<AtomicBool>,
    pub shortcut_status: Arc<Mutex<ShortcutStatus>>,
    pub ghost_shortcut_status: Arc<Mutex<ShortcutStatus>>,
    pub widget_shortcut_status: Arc<Mutex<ShortcutStatus>>,
    pub drop_shelf_shortcut_status: Arc<Mutex<ShortcutStatus>>,
    pub qc_shortcut: Arc<Mutex<Option<Shortcut>>>,
    pub ghost_shortcut: Arc<Mutex<Option<Shortcut>>>,
    pub widget_shortcut: Arc<Mutex<Option<Shortcut>>>,
    pub drop_shelf_shortcut: Arc<Mutex<Option<Shortcut>>>,
    pub os_dnd_prev_state: Arc<Mutex<Option<Option<u32>>>>,
    pub quick_capture_last_shown: Arc<Mutex<Option<Instant>>>,
    pub pending_hard_deletes: Arc<Mutex<HashSet<String>>>,
}

impl AppState {
    pub fn open_default() -> Result<Self, String> {
        let db_path = std::env::var_os("FERRO_BOARD_DB")
            .filter(|v| !v.is_empty())
            .map(PathBuf::from)
            .unwrap_or_else(ferro_core::cli::default_store_path);

        let path_str = db_path
            .to_str()
            .ok_or_else(|| format!("Database path is not valid UTF-8: {}", db_path.display()))?
            .to_string();

        let store = ProjectStore::open(path_str.clone()).map_err(|err| err.to_string())?;
        store.set_actor("ferro-board");
        let connectors = ConnectorHub::new(Arc::clone(&store), path_str);

        let settings_path = resolve_settings_path(&db_path);
        let initial_settings = settings::load_settings(&settings_path)
            .map(|loaded| loaded.settings)
            .unwrap_or_default();

        let companion_prefs_path = db_path
            .parent()
            .unwrap_or_else(|| std::path::Path::new("."))
            .join("companion-prefs.json");
        let initial_companion_prefs = companion::load_prefs(&companion_prefs_path);

        let initial_shortcut_status = ShortcutStatus {
            enabled: initial_settings.quick_capture.enabled,
            shortcut: initial_settings.quick_capture.shortcut.clone(),
            registered: false,
            error: None,
        };
        let initial_ghost_status = ShortcutStatus {
            enabled: true,
            shortcut: initial_companion_prefs.ghost_shortcut.clone(),
            registered: false,
            error: None,
        };
        let initial_widget_status = ShortcutStatus {
            enabled: initial_settings.widget.shortcut_enabled,
            shortcut: initial_settings.widget.shortcut.clone(),
            registered: false,
            error: None,
        };
        let initial_drop_shelf_status = ShortcutStatus {
            enabled: true,
            shortcut: "Alt+Shift+D".to_string(),
            registered: false,
            error: None,
        };
        let vault = VaultContext::new("default", db_path.clone(), Arc::clone(&store)).into_handle();
        let event_bus = Arc::new(DomainEventBus::new(128));

        Ok(Self {
            store,
            vault,
            event_bus,
            connectors,
            db_path,
            settings: Arc::new(RwLock::new(initial_settings)),
            companion_prefs: Arc::new(RwLock::new(initial_companion_prefs)),
            companion_ready: Arc::new(AtomicBool::new(false)),
            companion_pending_show: Arc::new(AtomicBool::new(false)),
            is_quitting: Arc::new(AtomicBool::new(false)),
            is_syncing: Arc::new(AtomicBool::new(false)),
            is_importing: Arc::new(AtomicBool::new(false)),
            background_paused: Arc::new(AtomicBool::new(false)),
            is_focus_active: Arc::new(AtomicBool::new(false)),
            shortcut_status: Arc::new(Mutex::new(initial_shortcut_status)),
            ghost_shortcut_status: Arc::new(Mutex::new(initial_ghost_status)),
            widget_shortcut_status: Arc::new(Mutex::new(initial_widget_status)),
            drop_shelf_shortcut_status: Arc::new(Mutex::new(initial_drop_shelf_status)),
            qc_shortcut: Arc::new(Mutex::new(None)),
            ghost_shortcut: Arc::new(Mutex::new(None)),
            widget_shortcut: Arc::new(Mutex::new(None)),
            drop_shelf_shortcut: Arc::new(Mutex::new(None)),
            os_dnd_prev_state: Arc::new(Mutex::new(None)),
            quick_capture_last_shown: Arc::new(Mutex::new(None)),
            pending_hard_deletes: Arc::new(Mutex::new(HashSet::new())),
        })
    }

    pub fn vault_snapshot(&self) -> VaultSnapshot {
        vault::snapshot_vault(&self.vault)
    }

    pub fn vault_store(&self) -> Arc<ProjectStore> {
        vault::clone_vault_store(&self.vault)
    }

    pub fn data_dir(&self) -> PathBuf {
        self.db_path
            .parent()
            .unwrap_or_else(|| std::path::Path::new("."))
            .to_path_buf()
    }

    pub fn backups_dir(&self) -> PathBuf {
        self.data_dir().join("Backups")
    }

    pub fn wallpapers_dir(&self) -> PathBuf {
        self.data_dir().join("wallpapers")
    }

    pub fn settings_path(&self) -> PathBuf {
        resolve_settings_path(&self.db_path)
    }

    pub fn templates_path(&self) -> PathBuf {
        self.data_dir().join("templates.json")
    }

    pub fn recurrence_path(&self) -> PathBuf {
        self.data_dir().join("recurrence.json")
    }

    pub fn graph_layout_path(&self) -> PathBuf {
        self.data_dir().join("graph-layout.json")
    }

    pub fn automations_path(&self) -> PathBuf {
        self.data_dir().join("automations.json")
    }

    pub fn timeblocks_path(&self) -> PathBuf {
        self.data_dir().join("timeblocks.json")
    }

    pub fn sync_state_path(&self) -> PathBuf {
        self.data_dir().join("sync-state.json")
    }

    pub fn saved_views_path(&self) -> PathBuf {
        self.data_dir().join("saved-views.json")
    }

    pub fn companion_prefs_path(&self) -> PathBuf {
        self.data_dir().join("companion-prefs.json")
    }

    pub fn project_templates_path(&self) -> PathBuf {
        self.data_dir().join("project-templates.json")
    }

    pub fn notifications_state_path(&self) -> PathBuf {
        self.data_dir().join("notifications-state.json")
    }
}

fn resolve_settings_path(db_path: &std::path::Path) -> PathBuf {
    std::env::var_os("FERRO_BOARD_CONFIG")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            db_path
                .parent()
                .unwrap_or_else(|| std::path::Path::new("."))
                .join("settings.json")
        })
}
