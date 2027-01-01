use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use tauri::State;
use toml_edit::{Array, DocumentMut, Item, Table, value as toml_value};

use crate::platform;
use crate::state::AppState;

const SERVER_KEY: &str = "ferro-board";

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum McpConfigFormat {
    Json,
    Toml,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum McpClient {
    Codex,
    Antigravity,
    Claude,
    ClaudeCode,
    Cursor,
    Windsurf,
    Vscode,
    Cline,
    Zed,
}

impl McpClient {
    pub fn all() -> &'static [McpClient] {
        &[
            McpClient::Codex,
            McpClient::Antigravity,
            McpClient::Claude,
            McpClient::ClaudeCode,
            McpClient::Cursor,
            McpClient::Windsurf,
            McpClient::Vscode,
            McpClient::Cline,
            McpClient::Zed,
        ]
    }

    pub fn id(self) -> &'static str {
        match self {
            McpClient::Codex => "codex",
            McpClient::Antigravity => "antigravity",
            McpClient::Claude => "claude",
            McpClient::ClaudeCode => "claude-code",
            McpClient::Cursor => "cursor",
            McpClient::Windsurf => "windsurf",
            McpClient::Vscode => "vscode",
            McpClient::Cline => "cline",
            McpClient::Zed => "zed",
        }
    }

    pub fn display_name(self) -> &'static str {
        match self {
            McpClient::Codex => "OpenAI Codex CLI",
            McpClient::Antigravity => "Antigravity",
            McpClient::Claude => "Claude Desktop",
            McpClient::ClaudeCode => "Claude Code CLI",
            McpClient::Cursor => "Cursor",
            McpClient::Windsurf => "Windsurf",
            McpClient::Vscode => "VS Code",
            McpClient::Cline => "Cline / Roo Code",
            McpClient::Zed => "Zed",
        }
    }

    pub fn format(self) -> McpConfigFormat {
        match self {
            McpClient::Codex => McpConfigFormat::Toml,
            _ => McpConfigFormat::Json,
        }
    }

    pub fn supports_custom_path(self) -> bool {
        matches!(self, McpClient::Antigravity | McpClient::ClaudeCode | McpClient::Cline)
    }

    pub fn cli_command(self, exe_path: &str) -> Option<String> {
        match self {
            McpClient::ClaudeCode => Some(format!("claude mcp add ferro-board -- \"{exe_path}\"")),
            _ => None,
        }
    }

    pub fn container_key(self) -> &'static str {
        match self {
            McpClient::Vscode => "servers",
            McpClient::Zed => "context_servers",
            McpClient::Codex => "mcp_servers",
            McpClient::Antigravity
            | McpClient::Claude
            | McpClient::ClaudeCode
            | McpClient::Cursor
            | McpClient::Windsurf
            | McpClient::Cline => "mcpServers",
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
                McpClient::Codex => home.join(".codex").join("config.toml"),
                McpClient::Antigravity => home.join(".gemini").join("antigravity").join("mcp_config.json"),
                McpClient::Claude => appdata.join("Claude").join("claude_desktop_config.json"),
                McpClient::ClaudeCode => home.join(".claude.json"),
                McpClient::Cursor => home.join(".cursor").join("mcp.json"),
                McpClient::Windsurf => home.join(".codeium").join("windsurf").join("mcp_config.json"),
                McpClient::Vscode => appdata.join("Code").join("User").join("mcp.json"),
                McpClient::Cline => appdata
                    .join("Code")
                    .join("User")
                    .join("globalStorage")
                    .join("saoudrizwan.claude-dev")
                    .join("settings")
                    .join("cline_mcp_settings.json"),
                McpClient::Zed => appdata.join("Zed").join("settings.json"),
            }
        }
        #[cfg(target_os = "macos")]
        {
            let home = std::env::var_os("HOME")
                .map(PathBuf::from)
                .unwrap_or_else(|| PathBuf::from("."));
            let code_user = home.join("Library").join("Application Support").join("Code").join("User");
            match self {
                McpClient::Codex => home.join(".codex").join("config.toml"),
                McpClient::Antigravity => home.join(".gemini").join("antigravity").join("mcp_config.json"),
                McpClient::Claude => home
                    .join("Library")
                    .join("Application Support")
                    .join("Claude")
                    .join("claude_desktop_config.json"),
                McpClient::ClaudeCode => home.join(".claude.json"),
                McpClient::Cursor => home.join(".cursor").join("mcp.json"),
                McpClient::Windsurf => home.join(".codeium").join("windsurf").join("mcp_config.json"),
                McpClient::Vscode => code_user.join("mcp.json"),
                McpClient::Cline => code_user
                    .join("globalStorage")
                    .join("saoudrizwan.claude-dev")
                    .join("settings")
                    .join("cline_mcp_settings.json"),
                McpClient::Zed => home.join(".config").join("zed").join("settings.json"),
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
            let code_user = xdg.join("Code").join("User");
            match self {
                McpClient::Codex => home.join(".codex").join("config.toml"),
                McpClient::Antigravity => home.join(".gemini").join("antigravity").join("mcp_config.json"),
                McpClient::Claude => xdg.join("Claude").join("claude_desktop_config.json"),
                McpClient::ClaudeCode => home.join(".claude.json"),
                McpClient::Cursor => home.join(".cursor").join("mcp.json"),
                McpClient::Windsurf => home.join(".codeium").join("windsurf").join("mcp_config.json"),
                McpClient::Vscode => code_user.join("mcp.json"),
                McpClient::Cline => code_user
                    .join("globalStorage")
                    .join("saoudrizwan.claude-dev")
                    .join("settings")
                    .join("cline_mcp_settings.json"),
                McpClient::Zed => xdg.join("zed").join("settings.json"),
            }
        }
    }

    pub fn resolve_config_path(self, custom_path: Option<&str>) -> PathBuf {
        if let Some(raw) = custom_path.map(str::trim).filter(|s| !s.is_empty()) {
            PathBuf::from(raw)
        } else {
            self.config_path()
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
    pub format: McpConfigFormat,
    pub supports_custom_path: bool,
    pub cli_command: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpEnvironment {
    pub exe_path: String,
    pub exe_exists: bool,
    pub db_path: String,
    pub bridge_running: bool,
    pub bridge_port: Option<u16>,
    pub clients: Vec<McpClientStatus>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpSelfTestResult {
    pub ok: bool,
    pub latency_ms: u64,
    pub tool_count: usize,
    pub binary_path: String,
    pub bridge_connected: bool,
    pub stdout_clean: bool,
    pub message: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpConfigPreview {
    pub client: McpClient,
    pub config_path: String,
    /// Kept for backward compatibility; mirrors `content` (JSON or TOML text).
    pub json: String,
    pub content: String,
    pub format: McpConfigFormat,
    pub cli_command: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpInstallResult {
    pub client: McpClient,
    pub config_path: String,
    pub backup_path: Option<String>,
    /// Kept for backward compatibility; mirrors `content` (JSON or TOML text).
    pub json: String,
    pub content: String,
    pub format: McpConfigFormat,
    pub already_configured: bool,
}

pub fn build_server_entry(client: McpClient, exe_path: &str, db_path: &str) -> Value {
    if client == McpClient::Zed {
        return json!({
            "command": {
                "path": exe_path,
                "args": [],
                "env": {
                    "FERROBOARD_STORE": db_path
                }
            }
        });
    }

    let mut entry = Map::new();
    if client == McpClient::Vscode {
        entry.insert("type".to_string(), json!("stdio"));
    }
    entry.insert("command".to_string(), json!(exe_path));
    entry.insert("args".to_string(), json!([]));
    entry.insert("env".to_string(), json!({ "FERROBOARD_STORE": db_path }));
    Value::Object(entry)
}

fn build_toml_server_table(exe_path: &str, db_path: &str) -> Table {
    let mut server = Table::new();
    server.insert("command", toml_value(exe_path));

    let args = Array::new();
    server.insert("args", toml_value(args));

    let mut env = Table::new();
    env.insert("FERROBOARD_STORE", toml_value(db_path));
    server.insert("env", Item::Table(env));
    server
}

pub fn generate_config_json(client: McpClient, exe_path: &str, db_path: &str) -> Result<String, String> {
    if client.format() == McpConfigFormat::Toml {
        return generate_config_toml(exe_path, db_path);
    }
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

pub fn generate_config_toml(exe_path: &str, db_path: &str) -> Result<String, String> {
    let mut doc = DocumentMut::new();
    let mut servers = Table::new();
    servers.set_implicit(true);
    servers.insert(SERVER_KEY, Item::Table(build_toml_server_table(exe_path, db_path)));
    doc.insert("mcp_servers", Item::Table(servers));
    Ok(doc.to_string())
}

fn is_client_configured(path: &Path, client: McpClient) -> bool {
    let Ok(raw) = fs::read_to_string(path) else {
        return false;
    };
    let clean = raw.trim_start_matches('\u{feff}');
    match client.format() {
        McpConfigFormat::Toml => {
            let Ok(doc) = clean.parse::<DocumentMut>() else {
                return false;
            };
            doc.get(client.container_key())
                .and_then(Item::as_table)
                .map(|servers| servers.contains_key(SERVER_KEY))
                .unwrap_or(false)
        }
        McpConfigFormat::Json => {
            let Ok(Value::Object(root)) = serde_json::from_str::<Value>(clean) else {
                return false;
            };
            root.get(client.container_key())
                .and_then(Value::as_object)
                .map(|servers| servers.contains_key(SERVER_KEY))
                .unwrap_or(false)
        }
    }
}

fn atomic_write(path: &Path, content: &str) -> Result<(), String> {
    if let Some(parent) = path.parent()
        && !parent.as_os_str().is_empty()
    {
        fs::create_dir_all(parent).map_err(|e| {
            format!("Failed to create config directory {}: {e}", parent.display())
        })?;
    }

    let tmp_path = PathBuf::from(format!("{}.tmp", path.display()));
    fs::write(&tmp_path, content.as_bytes())
        .map_err(|e| format!("Failed to write temporary MCP config: {e}"))?;

    if let Err(err) = fs::rename(&tmp_path, path) {
        let _ = fs::remove_file(path);
        fs::rename(&tmp_path, path).map_err(|_| {
            let _ = fs::remove_file(&tmp_path);
            format!("Failed to commit MCP config {}: {err}", path.display())
        })?;
    }
    Ok(())
}

fn install_toml_mcp_config(
    path: &Path,
    client: McpClient,
    exe_path: &str,
    db_path: &str,
) -> Result<McpInstallResult, String> {
    let container_key = client.container_key();

    let (mut doc, backup_path, already_configured) = if path.exists() {
        let raw = fs::read_to_string(path)
            .map_err(|e| format!("Failed to read existing config {}: {e}", path.display()))?;
        let clean = raw.trim_start_matches('\u{feff}');
        let parsed: DocumentMut = if clean.trim().is_empty() {
            DocumentMut::new()
        } else {
            clean.parse::<DocumentMut>().map_err(|e| {
                format!(
                    "Existing config {} contains invalid TOML ({e}). Original file was left untouched.",
                    path.display()
                )
            })?
        };

        let bak_path = PathBuf::from(format!("{}.bak", path.display()));
        fs::copy(path, &bak_path).map_err(|e| {
            format!(
                "Failed to create backup {} before updating config: {e}",
                bak_path.display()
            )
        })?;

        let had_entry = parsed
            .get(container_key)
            .and_then(Item::as_table)
            .map(|servers| servers.contains_key(SERVER_KEY))
            .unwrap_or(false);

        (parsed, Some(bak_path.to_string_lossy().into_owned()), had_entry)
    } else {
        (DocumentMut::new(), None, false)
    };

    if !doc.contains_key(container_key) {
        let mut servers = Table::new();
        servers.set_implicit(true);
        doc.insert(container_key, Item::Table(servers));
    }

    let Some(servers_table) = doc.get_mut(container_key).and_then(Item::as_table_mut) else {
        return Err(format!(
            "Existing field '{container_key}' in {} is not a TOML table.",
            path.display()
        ));
    };

    servers_table.insert(SERVER_KEY, Item::Table(build_toml_server_table(exe_path, db_path)));
    let serialized = doc.to_string();

    atomic_write(path, &serialized)?;

    Ok(McpInstallResult {
        client,
        config_path: path.to_string_lossy().into_owned(),
        backup_path,
        json: serialized.clone(),
        content: serialized,
        format: McpConfigFormat::Toml,
        already_configured,
    })
}

pub fn install_mcp_config_to_path(
    path: &Path,
    client: McpClient,
    exe_path: &str,
    db_path: &str,
) -> Result<McpInstallResult, String> {
    if client.format() == McpConfigFormat::Toml {
        return install_toml_mcp_config(path, client, exe_path, db_path);
    }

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

    atomic_write(path, &serialized)?;

    Ok(McpInstallResult {
        client,
        config_path: path.to_string_lossy().into_owned(),
        backup_path,
        json: serialized.clone(),
        content: serialized,
        format: McpConfigFormat::Json,
        already_configured,
    })
}

#[tauri::command]
pub fn get_mcp_environment(
    state: State<'_, AppState>,
    custom_paths: Option<HashMap<String, String>>,
) -> McpEnvironment {
    let exe = platform::find_mcp_binary();
    let exe_exists = exe.exists();
    let exe_path = exe.to_string_lossy().into_owned();
    let db_path = state.db_path().to_string_lossy().into_owned();
    let bridge_port = state.mcp_bridge.active_port();

    let clients = McpClient::all()
        .iter()
        .copied()
        .map(|client| {
            let override_path = custom_paths
                .as_ref()
                .and_then(|map| map.get(client.id()))
                .map(String::as_str);
            let path = client.resolve_config_path(override_path);
            let exists = path.exists();
            let configured = exists && is_client_configured(&path, client);
            McpClientStatus {
                client,
                display_name: client.display_name().to_string(),
                config_path: path.to_string_lossy().into_owned(),
                exists,
                configured,
                format: client.format(),
                supports_custom_path: client.supports_custom_path(),
                cli_command: client.cli_command(&exe_path),
            }
        })
        .collect();

    McpEnvironment {
        exe_path,
        exe_exists,
        db_path,
        bridge_running: bridge_port.is_some(),
        bridge_port,
        clients,
    }
}

#[tauri::command]
pub fn generate_mcp_config(
    state: State<'_, AppState>,
    client: McpClient,
    custom_path: Option<String>,
) -> Result<McpConfigPreview, String> {
    let exe_path = platform::find_mcp_binary().to_string_lossy().into_owned();
    let db_path = state.db_path().to_string_lossy().into_owned();
    let config_path = client
        .resolve_config_path(custom_path.as_deref())
        .to_string_lossy()
        .into_owned();
    let content = generate_config_json(client, &exe_path, &db_path)?;
    Ok(McpConfigPreview {
        client,
        config_path,
        json: content.clone(),
        content,
        format: client.format(),
        cli_command: client.cli_command(&exe_path),
    })
}

#[tauri::command]
pub fn install_mcp_config(
    state: State<'_, AppState>,
    client: McpClient,
    custom_path: Option<String>,
) -> Result<McpInstallResult, String> {
    let exe_path = platform::find_mcp_binary().to_string_lossy().into_owned();
    let db_path = state.db_path().to_string_lossy().into_owned();
    let config_path = client.resolve_config_path(custom_path.as_deref());
    install_mcp_config_to_path(&config_path, client, &exe_path, &db_path)
}

#[tauri::command]
pub async fn test_mcp_self_check(
    state: State<'_, AppState>,
    greeting_message: Option<String>,
) -> Result<McpSelfTestResult, String> {
    use std::io::{BufRead, BufReader, Write};
    use std::process::{Command, Stdio};
    use std::time::Instant;

    let exe = platform::find_mcp_binary();
    if !exe.exists() {
        return Ok(McpSelfTestResult {
            ok: false,
            latency_ms: 0,
            tool_count: 0,
            binary_path: exe.to_string_lossy().into_owned(),
            bridge_connected: state.mcp_bridge.is_running(),
            stdout_clean: false,
            message: format!("ferro-mcp binary not found at {}", exe.display()),
        });
    }

    let bridge_file = crate::mcp_bridge::resolve_bridge_file_path();
    let db_path = state.db_path().to_string_lossy().into_owned();
    let bridge_running = state.mcp_bridge.is_running();
    let greeting = greeting_message
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "MCP connected! Hello from ferro-mcp.exe".to_string());

    tauri::async_runtime::spawn_blocking(move || {
        let start = Instant::now();
        let mut cmd = Command::new(&exe);
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x08000000);
        }
        let mut child = cmd
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .env("FERROBOARD_STORE", &db_path)
            .env("FERRO_MCP_BRIDGE_FILE", &bridge_file)
            .spawn()
            .map_err(|e| format!("Failed to spawn ferro-mcp: {e}"))?;

        let mut stdin = child.stdin.take().ok_or("Failed to open stdin")?;
        let stdout = child.stdout.take().ok_or("Failed to open stdout")?;
        let mut reader = BufReader::new(stdout);

        let frames = vec![
            json!({
                "jsonrpc": "2.0",
                "id": 1,
                "method": "initialize",
                "params": { "protocolVersion": "2024-11-05", "capabilities": {}, "clientInfo": { "name": "ferro-self-test", "version": "1.3.0" } }
            }),
            json!({ "jsonrpc": "2.0", "method": "notifications/initialized" }),
            json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": {} }),
            json!({
                "jsonrpc": "2.0",
                "id": 3,
                "method": "tools/call",
                "params": {
                    "name": "ferro_pet_say",
                    "arguments": { "message": greeting, "mood": "celebrating" }
                }
            }),
        ];

        for f in &frames {
            writeln!(stdin, "{f}").map_err(|e| format!("stdin write failed: {e}"))?;
        }
        stdin.flush().map_err(|e| format!("stdin flush failed: {e}"))?;
        drop(stdin);

        let mut stdout_clean = true;
        let mut tool_count = 0usize;
        let mut init_ok = false;
        let mut say_ok = false;
        let mut line = String::new();
        while reader.read_line(&mut line).unwrap_or(0) > 0 {
            let trimmed = line.trim();
            if !trimmed.is_empty() {
                match serde_json::from_str::<Value>(trimmed) {
                    Ok(v) if v.get("jsonrpc") == Some(&json!("2.0")) => {
                        match v.get("id").and_then(Value::as_u64) {
                            Some(1) => init_ok = v.pointer("/result/serverInfo/name").is_some(),
                            Some(2) => {
                                tool_count = v
                                    .pointer("/result/tools")
                                    .and_then(Value::as_array)
                                    .map(|a| a.len())
                                    .unwrap_or(0);
                            }
                            Some(3) => {
                                say_ok = v.pointer("/result/isError") == Some(&json!(false));
                            }
                            _ => {}
                        }
                    }
                    _ => stdout_clean = false,
                }
            }
            line.clear();
        }
        let _ = child.wait();
        let latency_ms = start.elapsed().as_millis() as u64;
        let ok = init_ok && tool_count >= 13 && say_ok && stdout_clean;
        Ok(McpSelfTestResult {
            ok,
            latency_ms,
            tool_count,
            binary_path: exe.to_string_lossy().into_owned(),
            bridge_connected: bridge_running,
            stdout_clean,
            message: if ok {
                format!("Handshake OK · {tool_count} tools · {latency_ms} ms")
            } else {
                format!("Self-test incomplete (init={init_ok}, tools={tool_count}, pet_say={say_ok}, clean={stdout_clean})")
            },
        })
    })
    .await
    .map_err(|e| format!("MCP self-test worker failed: {e}"))?
}

#[tauri::command]
pub fn open_mcp_config_folder(path: String) -> Result<(), String> {
    platform::reveal_or_open_parent_dir(&path)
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
        assert_eq!(merged["mcpServers"]["ferro-board"]["args"], json!([]));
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
        let vscode_json: Value = serde_json::from_str(&vscode_res.content).unwrap();
        assert_eq!(vscode_json["servers"]["ferro-board"]["type"], "stdio");

        // Zed uses "context_servers" with nested command object.
        let zed_path = dir.join("zed-settings.json");
        fs::write(&zed_path, r#"{ "theme": "One Dark" }"#).unwrap();
        let zed_res =
            install_mcp_config_to_path(&zed_path, McpClient::Zed, exe, db).unwrap();
        let zed_json: Value = serde_json::from_str(&zed_res.content).unwrap();
        assert_eq!(zed_json["theme"], "One Dark");
        assert_eq!(zed_json["context_servers"]["ferro-board"]["command"]["path"], exe);
        assert_eq!(
            zed_json["context_servers"]["ferro-board"]["command"]["args"],
            json!([])
        );
        assert_eq!(
            zed_json["context_servers"]["ferro-board"]["command"]["env"]["FERROBOARD_STORE"],
            db
        );

        // Antigravity, Claude Code & Cline use "mcpServers".
        for client in [McpClient::Antigravity, McpClient::ClaudeCode, McpClient::Cline] {
            let p = dir.join(format!("{}.json", client.id()));
            let r = install_mcp_config_to_path(&p, client, exe, db).unwrap();
            let v: Value = serde_json::from_str(&r.content).unwrap();
            assert_eq!(v["mcpServers"]["ferro-board"]["command"], exe);
        }

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn codex_toml_merges_safely_preserves_comments_and_creates_bak() {
        let dir = temp_dir("codex-toml");
        let cfg_path = dir.join("config.toml");
        let original = r#"# User Codex config
model = "gpt-5"

[mcp_servers.other]
command = "npx"
args = ["-y", "other-mcp"]
"#;
        fs::write(&cfg_path, original).unwrap();

        let exe = r"C:\Users\Demo\AppData\Local\Ferro Board\ferroboard.exe";
        let db = r"C:\Users\Demo\AppData\Roaming\FerroBoard\OpenBoard.sqlite";
        let res = install_mcp_config_to_path(&cfg_path, McpClient::Codex, exe, db).unwrap();

        assert_eq!(res.format, McpConfigFormat::Toml);
        assert!(!res.already_configured);
        let bak_path = PathBuf::from(res.backup_path.expect("expected .bak file"));
        assert_eq!(fs::read_to_string(&bak_path).unwrap(), original);

        let text = fs::read_to_string(&cfg_path).unwrap();
        assert!(text.contains("# User Codex config"));
        let parsed: DocumentMut = text.parse().unwrap();
        assert_eq!(parsed["model"].as_str(), Some("gpt-5"));
        assert_eq!(parsed["mcp_servers"]["other"]["command"].as_str(), Some("npx"));
        assert_eq!(
            parsed["mcp_servers"]["ferro-board"]["command"].as_str(),
            Some(exe)
        );
        assert_eq!(
            parsed["mcp_servers"]["ferro-board"]["env"]["FERROBOARD_STORE"].as_str(),
            Some(db)
        );
        assert!(is_client_configured(&cfg_path, McpClient::Codex));

        // Second run reports already_configured = true.
        let second = install_mcp_config_to_path(&cfg_path, McpClient::Codex, exe, db).unwrap();
        assert!(second.already_configured);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn refuses_malformed_json_and_toml_without_overwriting_original() {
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

        let toml_path = dir.join("config.toml");
        let broken_toml = "[mcp_servers\nbroken = ";
        fs::write(&toml_path, broken_toml).unwrap();
        let toml_err = install_mcp_config_to_path(
            &toml_path,
            McpClient::Codex,
            "ferroboard.exe",
            "db.sqlite",
        )
        .unwrap_err();
        assert!(toml_err.contains("invalid TOML"));
        assert_eq!(fs::read_to_string(&toml_path).unwrap(), broken_toml);

        let _ = fs::remove_dir_all(&dir);
    }
}
