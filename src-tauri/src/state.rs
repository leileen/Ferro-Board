use std::path::PathBuf;
use std::sync::Arc;

use ferro_core::ProjectStore;
use ferro_core::connector::app::ConnectorHub;

pub struct AppState {
    pub store: Arc<ProjectStore>,
    pub connectors: Arc<ConnectorHub>,
    pub db_path: PathBuf,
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

        Ok(Self {
            store,
            connectors,
            db_path,
        })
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
        std::env::var_os("FERRO_BOARD_CONFIG")
            .filter(|v| !v.is_empty())
            .map(PathBuf::from)
            .unwrap_or_else(|| self.data_dir().join("settings.json"))
    }
}
