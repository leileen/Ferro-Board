use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex, RwLock};
use std::time::Instant;

use ferro_core::connector::app::ConnectorHub;
use ferro_core::{DomainEventBus, ProjectStore};
use tauri_plugin_global_shortcut::Shortcut;

use crate::companion::{self, CompanionPrefs};
use crate::lan_sync::LanSyncHubHandle;
use crate::mcp_bridge::McpBridgeHandle;
use crate::quick_capture::ShortcutStatus;
use crate::safe_cli::ActiveCliProcesses;
use crate::settings::{self, AppSettings};
use crate::vault::{
    self, ACTIVE_VAULT_MARKER_FILENAME, VAULT_REGISTRY_FILENAME, VaultContext, VaultHandle,
    VaultRegistryFile, VaultSnapshot,
};

pub struct AppState {
    pub vault: VaultHandle,
    pub registry: Arc<RwLock<VaultRegistryFile>>,
    pub registry_path: PathBuf,
    pub global_root_dir: PathBuf,
    pub event_bus: Arc<DomainEventBus>,
    pub connectors: Arc<RwLock<Arc<ConnectorHub>>>,
    pub active_mcp_vault_id: Arc<RwLock<String>>,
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
    pub docs_write_guard: Arc<Mutex<std::collections::HashMap<PathBuf, (String, Instant)>>>,
    pub docs_watcher_stop: Arc<Mutex<Option<Arc<AtomicBool>>>>,
    pub mcp_bridge: Arc<McpBridgeHandle>,
    pub active_cli_processes: Arc<ActiveCliProcesses>,
    pub lan_sync: Arc<LanSyncHubHandle>,
}

impl AppState {
    pub fn open_default() -> Result<Self, String> {
        let default_db_path = std::env::var_os("FERRO_BOARD_DB")
            .filter(|v| !v.is_empty())
            .map(PathBuf::from)
            .unwrap_or_else(ferro_core::cli::default_store_path);

        let global_root_dir = default_db_path
            .parent()
            .unwrap_or_else(|| Path::new("."))
            .to_path_buf();
        std::fs::create_dir_all(&global_root_dir).map_err(|e| {
            format!(
                "Failed to create data directory {}: {e}",
                global_root_dir.display()
            )
        })?;

        let registry_path = global_root_dir.join(VAULT_REGISTRY_FILENAME);
        let registry = vault::load_or_init_registry(&registry_path, &default_db_path)?;
        let active_entry = vault::active_vault_entry(&registry);

        let db_path = PathBuf::from(&active_entry.db_path);
        let path_str = db_path
            .to_str()
            .ok_or_else(|| format!("Database path is not valid UTF-8: {}", db_path.display()))?
            .to_string();

        let store = ProjectStore::open(path_str.clone()).map_err(|err| err.to_string())?;
        store.set_actor("ferro-board");
        let connectors = ConnectorHub::new(Arc::clone(&store), path_str);

        let marker_path = global_root_dir.join(ACTIVE_VAULT_MARKER_FILENAME);
        let _ = vault::write_active_vault_marker(&marker_path, &active_entry);

        let settings_path = resolve_settings_path(&default_db_path);
        let initial_settings = settings::load_settings(&settings_path)
            .map(|loaded| loaded.settings)
            .unwrap_or_default();

        let companion_prefs_path = global_root_dir.join("companion-prefs.json");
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
        let vault_ctx = VaultContext::from_entry(&active_entry, store);
        let vault = vault_ctx.into_handle();
        let event_bus = Arc::new(DomainEventBus::new(128));
        let registry_arc = Arc::new(RwLock::new(registry));
        let docs_write_guard = Arc::new(Mutex::new(std::collections::HashMap::new()));
        let lan_sync = LanSyncHubHandle::new(
            global_root_dir.clone(),
            Arc::clone(&vault),
            Arc::clone(&registry_arc),
            Arc::clone(&docs_write_guard),
        )?;

        Ok(Self {
            vault,
            registry: registry_arc,
            registry_path,
            global_root_dir,
            event_bus,
            connectors: Arc::new(RwLock::new(connectors)),
            active_mcp_vault_id: Arc::new(RwLock::new(active_entry.id)),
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
            docs_write_guard,
            docs_watcher_stop: Arc::new(Mutex::new(None)),
            mcp_bridge: McpBridgeHandle::new(),
            active_cli_processes: ActiveCliProcesses::new(),
            lan_sync,
        })
    }

    /// Clones a snapshot of the active vault and immediately drops the read guard.
    pub fn vault_snapshot(&self) -> VaultSnapshot {
        vault::snapshot_vault(&self.vault)
    }

    /// Clones the active `Arc<ProjectStore>` and immediately drops the read guard.
    pub fn store(&self) -> Arc<ProjectStore> {
        vault::clone_vault_store(&self.vault)
    }

    #[allow(dead_code)]
    pub fn vault_store(&self) -> Arc<ProjectStore> {
        self.store()
    }

    pub fn active_vault_id(&self) -> String {
        self.vault_snapshot().vault_id
    }

    pub fn db_path(&self) -> PathBuf {
        self.vault_snapshot().db_path
    }

    pub fn data_dir(&self) -> PathBuf {
        self.vault_snapshot().root_dir
    }

    pub fn attachments_dir(&self) -> PathBuf {
        self.vault_snapshot().attachments_dir
    }

    pub fn backups_dir(&self) -> PathBuf {
        self.vault_snapshot().backups_dir
    }

    pub fn connectors(&self) -> Arc<ConnectorHub> {
        let guard = self.connectors.read().unwrap_or_else(|e| e.into_inner());
        Arc::clone(&guard)
    }

    pub fn swap_connectors(&self, next: Arc<ConnectorHub>) -> Arc<ConnectorHub> {
        let mut guard = self.connectors.write().unwrap_or_else(|e| e.into_inner());
        std::mem::replace(&mut *guard, next)
    }

    pub fn active_vault_marker_path(&self) -> PathBuf {
        self.global_root_dir.join(ACTIVE_VAULT_MARKER_FILENAME)
    }

    pub fn wallpapers_dir(&self) -> PathBuf {
        self.global_root_dir.join("wallpapers")
    }

    pub fn settings_path(&self) -> PathBuf {
        resolve_settings_path(&self.global_root_dir.join(vault::VAULT_DB_FILENAME))
    }

    pub fn companion_prefs_path(&self) -> PathBuf {
        self.global_root_dir.join("companion-prefs.json")
    }

    // Per-vault state files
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

    pub fn project_templates_path(&self) -> PathBuf {
        self.data_dir().join("project-templates.json")
    }

    pub fn notifications_state_path(&self) -> PathBuf {
        self.data_dir().join("notifications-state.json")
    }
}

fn resolve_settings_path(db_path: &Path) -> PathBuf {
    std::env::var_os("FERRO_BOARD_CONFIG")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            db_path
                .parent()
                .unwrap_or_else(|| Path::new("."))
                .join("settings.json")
        })
}
