use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use tauri::State;

use crate::platform;
use crate::state::AppState;

const SERVER_KEY: &str = "ferro-board";

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum McpClient {
    Cursor,
    Claude,
    Windsurf,
    Vscode,
}

impl McpClient {
    pub fn all() -> &'static [McpClient] {
        &[
            McpClient::Cursor,
            McpClient::Claude,
            McpClient::Windsurf,
            McpClient::Vscode,
        ]
    }

    pub fn display_name(self) -> &'static str {
        match self {
            McpClient::Cursor => "Cursor",
            McpClient::Claude => "Claude Desktop",
            McpClient::Windsurf => "Windsurf",
            McpClient::Vscode => "VS Code",
        }
    }

    pub fn container_key(self) -> &'static str {
        match self {
            McpClient::Vscode => "servers",
            McpClient::Cursor | McpClient::Claude | McpClient::Windsurf => "mcpServers",
        }
    }

    pub fn config_path(self) -> PathBuf {
        #[cfg(target_os = "windows")]
        {
            let home = std::env::var_os("USERPROFILE")
                .map(PathBuf::from)
                .unwrap_or_else(|| PathBuf::from("."));
            let appdata = std::env::var_os("APPDATA")
                .map(PathBuf::from)
                .unwrap_or_else(|| home.join("AppData").join("Roaming"));
            match self {
                McpClient::Cursor => home.join(".cursor").join("mcp.json"),
                McpClient::Claude => appdata.join("Claude").join("claude_desktop_config.json"),
                McpClient::Windsurf => home.join(".codeium").join("windsurf").join("mcp_config.json"),
                McpClient::Vscode => appdata.join("Code").join("User").join("mcp.json"),
            }
        }
        #[cfg(target_os = "macos")]
        {
            let home = std::env::var_os("HOME")
                .map(PathBuf::from)
                .unwrap_or_else(|| PathBuf::from("."));
            match self {
                McpClient::Cursor => home.join(".cursor").join("mcp.json"),
                McpClient::Claude => home
                    .join("Library")
                    .join("Application Support")
                    .join("Claude")
                    .join("claude_desktop_config.json"),
                McpClient::Windsurf => home.join(".codeium").join("windsurf").join("mcp_config.json"),
                McpClient::Vscode => home
                    .join("Library")
                    .join("Application Support")
                    .join("Code")
                    .join("User")
                    .join("mcp.json"),
            }
        }
        #[cfg(all(unix, not(target_os = "macos")))]
        {
            let home = std::env::var_os("HOME")
                .map(PathBuf::from)
                .unwrap_or_else(|| PathBuf::from("."));
            let xdg = std::env::var_os("XDG_CONFIG_HOME")
                .map(PathBuf::from)
                .unwrap_or_else(|| home.join(".config"));
            match self {
                McpClient::Cursor => home.join(".cursor").join("mcp.json"),
                McpClient::Claude => xdg.join("Claude").join("claude_desktop_config.json"),
                McpClient::Windsurf => home.join(".codeium").join("windsurf").join("mcp_config.json"),
                McpClient::Vscode => xdg.join("Code").join("User").join("mcp.json"),
            }
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpClientStatus {
    pub client: McpClient,
    pub display_name: String,
    pub config_path: String,
    pub exists: bool,
    pub configured: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpEnvironment {
    pub exe_path: String,
    pub exe_exists: bool,
    pub db_path: String,
    pub clients: Vec<McpClientStatus>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpConfigPreview {
    pub client: McpClient,
    pub config_path: String,
    pub json: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpInstallResult {
    pub client: McpClient,
    pub config_path: String,
    pub backup_path: Option<String>,
    pub json: String,
    pub already_configured: bool,
}

pub fn build_server_entry(client: McpClient, exe_path: &str, db_path: &str) -> Value {
    let mut entry = Map::new();
    if client == McpClient::Vscode {
        entry.insert("type".to_string(), json!("stdio"));
    }
    entry.insert("command".to_string(), json!(exe_path));
    entry.insert("args".to_string(), json!(["mcp"]));
    entry.insert("env".to_string(), json!({ "FERROBOARD_STORE": db_path }));
    Value::Object(entry)
}

pub fn generate_config_json(client: McpClient, exe_path: &str, db_path: &str) -> Result<String, String> {
    let mut servers = Map::new();
    servers.insert(
        SERVER_KEY.to_string(),
        build_server_entry(client, exe_path, db_path),
    );
    let mut root = Map::new();
    root.insert(client.container_key().to_string(), Value::Object(servers));
    serde_json::to_string_pretty(&Value::Object(root))
        .map_err(|e| format!("Failed to serialize MCP configuration: {e}"))
}

fn is_client_configured(path: &Path, client: McpClient) -> bool {
    let Ok(raw) = fs::read_to_string(path) else {
        return false;
    };
    let clean = raw.trim_start_matches('\u{feff}');
    let Ok(Value::Object(root)) = serde_json::from_str::<Value>(clean) else {
        return false;
    };
    root.get(client.container_key())
        .and_then(Value::as_object)
        .map(|servers| servers.contains_key(SERVER_KEY))
        .unwrap_or(false)
}

pub fn install_mcp_config_to_path(
    path: &Path,
    client: McpClient,
    exe_path: &str,
    db_path: &str,
) -> Result<McpInstallResult, String> {
    let container_key = client.container_key();
    let new_entry = build_server_entry(client, exe_path, db_path);

    let (mut root_obj, backup_path, already_configured) = if path.exists() {
        let raw = fs::read_to_string(path)
            .map_err(|e| format!("Failed to read existing config {}: {e}", path.display()))?;
        let clean = raw.trim_start_matches('\u{feff}');
        let parsed: Value = if clean.trim().is_empty() {
            Value::Object(Map::new())
        } else {
            serde_json::from_str(clean).map_err(|e| {
                format!(
                    "Existing config {} contains invalid JSON ({e}). Original file was left untouched.",
                    path.display()
                )
            })?
        };
        let Value::Object(obj) = parsed else {
            return Err(format!(
                "Existing config {} is not a JSON object. Original file was left untouched.",
                path.display()
            ));
        };

        // Always create a .bak copy before modifying an existing IDE config file.
        let bak_path = PathBuf::from(format!("{}.bak", path.display()));
        fs::copy(path, &bak_path).map_err(|e| {
            format!(
                "Failed to create backup {} before updating config: {e}",
                bak_path.display()
            )
        })?;

        let had_entry = obj
            .get(container_key)
            .and_then(Value::as_object)
            .map(|servers| servers.contains_key(SERVER_KEY))
            .unwrap_or(false);

        (obj, Some(bak_path.to_string_lossy().into_owned()), had_entry)
    } else {
        (Map::new(), None, false)
    };

    let mut servers_obj = match root_obj.remove(container_key) {
        Some(Value::Object(existing)) => existing,
        Some(_) => {
            return Err(format!(
                "Existing field '{container_key}' in {} is not a JSON object.",
                path.display()
            ));
        }
        None => Map::new(),
    };

    servers_obj.insert(SERVER_KEY.to_string(), new_entry);
    root_obj.insert(container_key.to_string(), Value::Object(servers_obj));

    let serialized = serde_json::to_string_pretty(&Value::Object(root_obj))
        .map_err(|e| format!("Failed to serialize merged MCP config: {e}"))?;

    if let Some(parent) = path.parent()
        && !parent.as_os_str().is_empty()
    {
        fs::create_dir_all(parent).map_err(|e| {
            format!("Failed to create config directory {}: {e}", parent.display())
        })?;
    }

    let tmp_path = PathBuf::from(format!("{}.tmp", path.display()));
    fs::write(&tmp_path, serialized.as_bytes())
        .map_err(|e| format!("Failed to write temporary MCP config: {e}"))?;

    if let Err(err) = fs::rename(&tmp_path, path) {
        let _ = fs::remove_file(path);
        fs::rename(&tmp_path, path).map_err(|_| {
            let _ = fs::remove_file(&tmp_path);
            format!("Failed to commit MCP config {}: {err}", path.display())
        })?;
    }

    Ok(McpInstallResult {
        client,
        config_path: path.to_string_lossy().into_owned(),
        backup_path,
        json: serialized,
        already_configured,
    })
}

#[tauri::command]
pub fn get_mcp_environment(state: State<'_, AppState>) -> McpEnvironment {
    let exe = platform::find_cli_binary();
    let exe_exists = exe.exists();
    let exe_path = exe.to_string_lossy().into_owned();
    let db_path = state.db_path.to_string_lossy().into_owned();

    let clients = McpClient::all()
        .iter()
        .copied()
        .map(|client| {
            let path = client.config_path();
            let exists = path.exists();
            let configured = exists && is_client_configured(&path, client);
            McpClientStatus {
                client,
                display_name: client.display_name().to_string(),
                config_path: path.to_string_lossy().into_owned(),
                exists,
                configured,
            }
        })
        .collect();

    McpEnvironment {
        exe_path,
        exe_exists,
        db_path,
        clients,
    }
}

#[tauri::command]
pub fn generate_mcp_config(
    state: State<'_, AppState>,
    client: McpClient,
) -> Result<McpConfigPreview, String> {
    let exe_path = platform::find_cli_binary().to_string_lossy().into_owned();
    let db_path = state.db_path.to_string_lossy().into_owned();
    let config_path = client.config_path().to_string_lossy().into_owned();
    let json = generate_config_json(client, &exe_path, &db_path)?;
    Ok(McpConfigPreview {
        client,
        config_path,
        json,
    })
}

#[tauri::command]
pub fn install_mcp_config(
    state: State<'_, AppState>,
    client: McpClient,
) -> Result<McpInstallResult, String> {
    let exe_path = platform::find_cli_binary().to_string_lossy().into_owned();
    let db_path = state.db_path.to_string_lossy().into_owned();
    let config_path = client.config_path();
    install_mcp_config_to_path(&config_path, client, &exe_path, &db_path)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "ferro-mcp-test-{name}-{}-{}",
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0)
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn merges_only_ferro_board_key_creates_bak_and_escapes_windows_paths() {
        let dir = temp_dir("merge");
        let cfg_path = dir.join("claude_desktop_config.json");
        let original = r#"{
  "globalShortcut": "Ctrl+Space",
  "mcpServers": {
    "other-server": {
      "command": "node",
      "args": ["index.js"]
    }
  }
}"#;
        fs::write(&cfg_path, original).unwrap();

        let exe = r"C:\Program Files\Ferro Board\ferroboard.exe";
        let db = r"C:\Users\Demo\AppData\Roaming\FerroBoard\OpenBoard.sqlite";
        let result =
            install_mcp_config_to_path(&cfg_path, McpClient::Claude, exe, db).unwrap();

        assert!(!result.already_configured);
        let bak_path = PathBuf::from(result.backup_path.expect("expected .bak file"));
        assert!(bak_path.exists());
        assert_eq!(fs::read_to_string(&bak_path).unwrap(), original);

        let merged: Value = serde_json::from_str(&fs::read_to_string(&cfg_path).unwrap()).unwrap();
        assert_eq!(merged["globalShortcut"], "Ctrl+Space");
        assert_eq!(merged["mcpServers"]["other-server"]["command"], "node");
        assert_eq!(merged["mcpServers"]["ferro-board"]["command"], exe);
        assert_eq!(merged["mcpServers"]["ferro-board"]["args"], json!(["mcp"]));
        assert_eq!(
            merged["mcpServers"]["ferro-board"]["env"]["FERROBOARD_STORE"],
            db
        );

        // Re-running reports already_configured = true and keeps other servers intact.
        let second =
            install_mcp_config_to_path(&cfg_path, McpClient::Claude, exe, db).unwrap();
        assert!(second.already_configured);

        // VS Code uses "servers" container with "type": "stdio".
        let vscode_path = dir.join("vscode-mcp.json");
        let vscode_res =
            install_mcp_config_to_path(&vscode_path, McpClient::Vscode, exe, db).unwrap();
        assert!(vscode_res.backup_path.is_none());
        let vscode_json: Value = serde_json::from_str(&vscode_res.json).unwrap();
        assert_eq!(vscode_json["servers"]["ferro-board"]["type"], "stdio");

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn refuses_malformed_json_without_overwriting_original() {
        let dir = temp_dir("malformed");
        let cfg_path = dir.join("mcp.json");
        let broken = "{ not valid json";
        fs::write(&cfg_path, broken).unwrap();

        let err = install_mcp_config_to_path(
            &cfg_path,
            McpClient::Cursor,
            "ferroboard.exe",
            "db.sqlite",
        )
        .unwrap_err();
        assert!(err.contains("invalid JSON"));
        assert_eq!(fs::read_to_string(&cfg_path).unwrap(), broken);

        let _ = fs::remove_dir_all(&dir);
    }
}
