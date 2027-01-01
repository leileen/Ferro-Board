use std::fs;
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::PathBuf;
use std::time::Duration;

use serde::Deserialize;
use serde_json::{Value, json};

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BridgeDescriptor {
    pub port: u16,
    pub token: String,
    #[allow(dead_code)]
    pub vault_id: Option<String>,
    #[allow(dead_code)]
    pub db_path: Option<String>,
}

pub fn default_bridge_file_path() -> PathBuf {
    if let Some(raw) = std::env::var_os("FERRO_MCP_BRIDGE_FILE")
        && !raw.is_empty()
    {
        return PathBuf::from(raw);
    }
    #[cfg(windows)]
    {
        if let Some(local) = std::env::var_os("LOCALAPPDATA") {
            return PathBuf::from(local).join("FerroBoard").join("mcp-bridge.json");
        }
    }
    #[cfg(target_os = "macos")]
    {
        if let Some(home) = std::env::var_os("HOME") {
            return PathBuf::from(home)
                .join("Library")
                .join("Application Support")
                .join("FerroBoard")
                .join("mcp-bridge.json");
        }
    }
    if let Some(xdg) = std::env::var_os("XDG_DATA_HOME") {
        return PathBuf::from(xdg).join("ferro-board").join("mcp-bridge.json");
    }
    if let Some(home) = std::env::var_os("HOME") {
        return PathBuf::from(home)
            .join(".local")
            .join("share")
            .join("ferro-board")
            .join("mcp-bridge.json");
    }
    PathBuf::from("mcp-bridge.json")
}

pub fn load_bridge_descriptor() -> Option<BridgeDescriptor> {
    let path = default_bridge_file_path();
    let raw = fs::read_to_string(path).ok()?;
    let desc: BridgeDescriptor = serde_json::from_str(&raw).ok()?;
    if desc.port == 0 || desc.token.trim().is_empty() {
        return None;
    }
    Some(desc)
}

pub enum BridgeOutcome {
    Responded(Result<Value, String>),
    Offline,
}

/// Synchronous HTTP/1.1 POST to `127.0.0.1:<port>/mcp/tool` with Bearer token auth.
/// Zero Tokio overhead for <5ms MCP startup.
pub fn call_bridge(tool_name: &str, arguments: &Value, read_timeout_secs: u64) -> BridgeOutcome {
    let Some(desc) = load_bridge_descriptor() else {
        return BridgeOutcome::Offline;
    };

    let addr = SocketAddr::from(([127, 0, 0, 1], desc.port));
    let mut stream = match TcpStream::connect_timeout(&addr, Duration::from_millis(250)) {
        Ok(s) => s,
        Err(_) => return BridgeOutcome::Offline,
    };

    let _ = stream.set_read_timeout(Some(Duration::from_secs(read_timeout_secs.clamp(5, 620))));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(5)));

    let body = serde_json::to_vec(&json!({
        "name": tool_name,
        "arguments": arguments,
    }))
    .unwrap_or_default();

    let request = format!(
        "POST /mcp/tool HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nAuthorization: Bearer {}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        desc.port,
        desc.token,
        body.len()
    );

    let mut packet = request.into_bytes();
    packet.extend_from_slice(&body);
    if stream.write_all(&packet).is_err() {
        return BridgeOutcome::Offline;
    }
    let _ = stream.flush();

    let mut raw_resp = Vec::new();
    if let Err(err) = stream.read_to_end(&mut raw_resp) {
        return BridgeOutcome::Responded(Err(format!("Bridge read failed: {err}")));
    }
    if raw_resp.is_empty() {
        return BridgeOutcome::Offline;
    }

    let text = String::from_utf8_lossy(&raw_resp);
    let Some((head, resp_body)) = text.split_once("\r\n\r\n") else {
        return BridgeOutcome::Responded(Err("Malformed bridge HTTP response.".to_string()));
    };
    let status_line = head.lines().next().unwrap_or("");
    let status_code: u16 = status_line
        .split_whitespace()
        .nth(1)
        .and_then(|s| s.parse().ok())
        .unwrap_or(500);

    let parsed: Value = match serde_json::from_str(resp_body.trim()) {
        Ok(v) => v,
        Err(e) => {
            return BridgeOutcome::Responded(Err(format!(
                "Invalid JSON from bridge (HTTP {status_code}): {e}"
            )));
        }
    };

    if status_code >= 400 || parsed.get("ok") == Some(&Value::Bool(false)) {
        let msg = parsed
            .get("error")
            .and_then(Value::as_str)
            .unwrap_or("Bridge tool execution failed.");
        return BridgeOutcome::Responded(Err(msg.to_string()));
    }

    let data = parsed.get("result").cloned().unwrap_or(parsed);
    BridgeOutcome::Responded(Ok(data))
}
