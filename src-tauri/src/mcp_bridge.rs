use std::collections::HashMap;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, RwLock};
use std::time::Duration;

use ferro_core::{DomainEventBus, FerroDomainEvent, Priority, ProjectStore, TaskItem, TaskStatus};
use rand::RngCore;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::oneshot;
use uuid::Uuid;

use crate::util::now_millis;
use crate::vault::{VaultHandle, VaultRegistryFile, snapshot_vault};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PendingPetAskInfo {
    pub ask_id: String,
    pub vault_id: String,
    pub question: String,
    pub choices: Vec<String>,
    pub timeout_secs: u64,
    pub agent_name: String,
    pub created_at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PetAskReply {
    pub status: String, // "answered" | "dismissed" | "timeout" | "cancelled_vault_switched"
    pub answer: Option<String>,
}

struct PendingAskEntry {
    info: PendingPetAskInfo,
    tx: oneshot::Sender<PetAskReply>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpBridgeFile {
    pub port: u16,
    pub token: String,
    pub pid: u32,
    pub vault_id: String,
    pub db_path: String,
}

#[derive(Default)]
pub struct McpBridgeHandle {
    pub port: Mutex<Option<u16>>,
    pub token: Mutex<String>,
    pub bridge_file: Mutex<Option<PathBuf>>,
    pub stop_flag: Arc<AtomicBool>,
    pending_asks: Mutex<HashMap<String, PendingAskEntry>>,
}

impl McpBridgeHandle {
    pub fn new() -> Arc<Self> {
        Arc::new(Self::default())
    }

    pub fn is_running(&self) -> bool {
        self.port.lock().ok().and_then(|g| *g).is_some()
    }

    pub fn active_port(&self) -> Option<u16> {
        self.port.lock().ok().and_then(|g| *g)
    }

    pub fn list_pending_asks(&self) -> Vec<PendingPetAskInfo> {
        let Ok(guard) = self.pending_asks.lock() else {
            return Vec::new();
        };
        let mut out: Vec<_> = guard.values().map(|e| e.info.clone()).collect();
        out.sort_by_key(|a| a.created_at);
        out
    }

    pub fn register_ask(&self, info: PendingPetAskInfo) -> oneshot::Receiver<PetAskReply> {
        let (tx, rx) = oneshot::channel();
        if let Ok(mut guard) = self.pending_asks.lock() {
            guard.insert(info.ask_id.clone(), PendingAskEntry { info, tx });
        }
        rx
    }

    pub fn resolve_ask(&self, ask_id: &str, reply: PetAskReply) -> bool {
        let entry = self
            .pending_asks
            .lock()
            .ok()
            .and_then(|mut g| g.remove(ask_id));
        if let Some(e) = entry {
            let _ = e.tx.send(reply);
            return true;
        }
        false
    }

    pub fn remove_ask_quiet(&self, ask_id: &str) {
        if let Ok(mut guard) = self.pending_asks.lock() {
            guard.remove(ask_id);
        }
    }

    pub fn cancel_all_pending_asks(&self, reason: &str, event_bus: &DomainEventBus) {
        let drained: Vec<(String, PendingAskEntry)> = self
            .pending_asks
            .lock()
            .ok()
            .map(|mut g| g.drain().collect())
            .unwrap_or_default();
        for (ask_id, entry) in drained {
            let _ = entry.tx.send(PetAskReply {
                status: reason.to_string(),
                answer: None,
            });
            event_bus.publish(FerroDomainEvent::PetAskResolved {
                ask_id,
                status: reason.to_string(),
            });
        }
    }

    pub fn update_bridge_metadata(&self, vault_id: &str, db_path: &str) {
        let (port_opt, token, path_opt) = (
            self.port.lock().ok().and_then(|g| *g),
            self.token.lock().ok().map(|g| g.clone()).unwrap_or_default(),
            self.bridge_file.lock().ok().and_then(|g| g.clone()),
        );
        if let (Some(port), Some(path)) = (port_opt, path_opt)
            && !token.is_empty()
        {
            let _ = write_bridge_file(&path, port, &token, vault_id, db_path);
        }
    }

    pub fn shutdown(&self, event_bus: &DomainEventBus) {
        self.stop_flag.store(true, Ordering::SeqCst);
        self.cancel_all_pending_asks("cancelled_shutdown", event_bus);
        if let Ok(mut guard) = self.bridge_file.lock()
            && let Some(path) = guard.take()
        {
            let _ = fs::remove_file(path);
        }
        if let Ok(mut g) = self.port.lock() {
            *g = None;
        }
    }
}

pub fn resolve_bridge_file_path() -> PathBuf {
    if let Some(raw) = std::env::var_os("FERRO_MCP_BRIDGE_FILE")
        && !raw.is_empty()
    {
        return PathBuf::from(raw);
    }
    #[cfg(target_os = "windows")]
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

pub fn generate_bearer_token() -> String {
    let mut bytes = [0u8; 32];
    rand::rngs::OsRng.fill_bytes(&mut bytes);
    let mut out = String::with_capacity(64);
    for b in bytes {
        use std::fmt::Write;
        let _ = write!(&mut out, "{b:02x}");
    }
    out
}

pub fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

fn write_bridge_file(
    path: &Path,
    port: u16,
    token: &str,
    vault_id: &str,
    db_path: &str,
) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed to create bridge dir: {e}"))?;
    }
    let payload = McpBridgeFile {
        port,
        token: token.to_string(),
        pid: std::process::id(),
        vault_id: vault_id.to_string(),
        db_path: db_path.to_string(),
    };
    let text = serde_json::to_string_pretty(&payload).map_err(|e| e.to_string())?;
    let tmp = PathBuf::from(format!("{}.tmp", path.display()));
    fs::write(&tmp, text.as_bytes()).map_err(|e| format!("Failed to write bridge tmp: {e}"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&tmp, fs::Permissions::from_mode(0o600));
    }
    if fs::rename(&tmp, path).is_err() {
        let _ = fs::remove_file(path);
        fs::rename(&tmp, path).map_err(|e| {
            let _ = fs::remove_file(&tmp);
            format!("Failed to commit bridge file: {e}")
        })?;
    }
    Ok(())
}

/// Drains queued offline Pet messages (`ferro_pet_say` / `ferro_pet_status`) and replays them live.
pub fn drain_offline_pet_queue(store: &ProjectStore, vault_id: &str, event_bus: &DomainEventBus) {
    let Ok(items) = store.drain_pet_queue() else {
        return;
    };
    for item in items {
        let Ok(args) = serde_json::from_str::<Value>(&item.payload_json) else {
            continue;
        };
        match item.kind.as_str() {
            "say" => {
                let message = args
                    .get("message")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .to_string();
                if message.trim().is_empty() {
                    continue;
                }
                let mood = args
                    .get("mood")
                    .and_then(Value::as_str)
                    .unwrap_or("normal")
                    .to_string();
                let task_codes = args
                    .get("task_codes")
                    .and_then(Value::as_array)
                    .map(|arr| {
                        arr.iter()
                            .filter_map(Value::as_str)
                            .map(str::to_string)
                            .collect()
                    })
                    .unwrap_or_default();
                event_bus.publish(FerroDomainEvent::PetSay {
                    vault_id: vault_id.to_string(),
                    message,
                    mood,
                    task_codes,
                    source: "mcp-queued".to_string(),
                });
            }
            "status" => {
                let status = args
                    .get("status")
                    .and_then(Value::as_str)
                    .unwrap_or("idle")
                    .to_string();
                let label = args
                    .get("label")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .to_string();
                let progress_pct = args
                    .get("progress_pct")
                    .and_then(Value::as_u64)
                    .map(|v| v.min(100) as u8);
                event_bus.publish(FerroDomainEvent::PetStatusChanged {
                    vault_id: vault_id.to_string(),
                    status,
                    progress_pct,
                    label,
                });
            }
            _ => {}
        }
    }
}

pub struct BridgeContext {
    pub handle: Arc<McpBridgeHandle>,
    pub vault: VaultHandle,
    pub registry: Arc<RwLock<VaultRegistryFile>>,
    pub event_bus: Arc<DomainEventBus>,
}

/// Starts the localhost authenticated TCP bridge on `127.0.0.1:0` for concurrent `ferro-mcp.exe` clients.
pub async fn start_bridge_server(ctx: Arc<BridgeContext>) -> Result<u16, String> {
    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|e| format!("Failed to bind MCP bridge listener: {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("Failed to read bridge port: {e}"))?
        .port();
    let token = generate_bearer_token();
    let bridge_file = resolve_bridge_file_path();
    let snap = snapshot_vault(&ctx.vault);

    write_bridge_file(
        &bridge_file,
        port,
        &token,
        &snap.vault_id,
        &snap.db_path.to_string_lossy(),
    )?;

    if let Ok(mut g) = ctx.handle.port.lock() {
        *g = Some(port);
    }
    if let Ok(mut g) = ctx.handle.token.lock() {
        *g = token.clone();
    }
    if let Ok(mut g) = ctx.handle.bridge_file.lock() {
        *g = Some(bridge_file);
    }

    let stop = Arc::clone(&ctx.handle.stop_flag);
    tokio::spawn(async move {
        while !stop.load(Ordering::Relaxed) {
            let accept_res = tokio::time::timeout(Duration::from_millis(500), listener.accept()).await;
            let Ok(Ok((stream, _addr))) = accept_res else {
                continue;
            };
            let conn_ctx = Arc::clone(&ctx);
            let expected_token = token.clone();
            tokio::spawn(async move {
                let _ = handle_connection(stream, conn_ctx, expected_token).await;
            });
        }
    });

    Ok(port)
}

async fn handle_connection(
    mut stream: TcpStream,
    ctx: Arc<BridgeContext>,
    expected_token: String,
) -> Result<(), String> {
    let mut buf = vec![0u8; 64 * 1024];
    let mut total = 0usize;
    let header_end = loop {
        if total >= buf.len() {
            return write_http_json(&mut stream, 413, &json!({ "ok": false, "error": "Payload too large" })).await;
        }
        let n = stream
            .read(&mut buf[total..])
            .await
            .map_err(|e| format!("bridge read error: {e}"))?;
        if n == 0 {
            return Ok(());
        }
        total += n;
        if let Some(pos) = find_header_end(&buf[..total]) {
            break pos;
        }
    };

    let head = String::from_utf8_lossy(&buf[..header_end]).to_string();
    let mut lines = head.lines();
    let req_line = lines.next().unwrap_or("");
    let mut auth_header: Option<String> = None;
    let mut content_length: usize = 0;

    for line in lines {
        if let Some((k, v)) = line.split_once(':') {
            let key = k.trim().to_ascii_lowercase();
            let val = v.trim();
            if key == "authorization" {
                auth_header = Some(val.to_string());
            } else if key == "content-length" {
                content_length = val.parse().unwrap_or(0);
            }
        }
    }

    // Constant-time Bearer auth check — NEVER log auth_header or token.
    let provided = auth_header
        .as_deref()
        .and_then(|s| s.strip_prefix("Bearer ").or_else(|| s.strip_prefix("bearer ")))
        .map(str::trim)
        .unwrap_or("");
    if !constant_time_eq(provided.as_bytes(), expected_token.as_bytes()) {
        return write_http_json(&mut stream, 401, &json!({ "ok": false, "error": "Unauthorized" })).await;
    }

    if req_line.starts_with("GET /health ") {
        let snap = snapshot_vault(&ctx.vault);
        return write_http_json(
            &mut stream,
            200,
            &json!({ "ok": true, "vaultId": snap.vault_id, "version": "1.3.0" }),
        )
        .await;
    }

    if !req_line.starts_with("POST /mcp/tool ") {
        return write_http_json(&mut stream, 404, &json!({ "ok": false, "error": "Not found" })).await;
    }

    let body_start = header_end + 4;
    let mut body = buf[body_start..total].to_vec();
    if content_length > 2 * 1024 * 1024 {
        return write_http_json(&mut stream, 413, &json!({ "ok": false, "error": "Body exceeds 2 MB" })).await;
    }
    while body.len() < content_length {
        let mut chunk = vec![0u8; (content_length - body.len()).min(32 * 1024)];
        let n = stream.read(&mut chunk).await.map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        body.extend_from_slice(&chunk[..n]);
    }

    let payload: Value = match serde_json::from_slice(&body) {
        Ok(v) => v,
        Err(e) => {
            return write_http_json(
                &mut stream,
                400,
                &json!({ "ok": false, "error": format!("Invalid JSON body: {e}") }),
            )
            .await;
        }
    };

    let tool_name = payload
        .get("name")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let args = payload
        .get("arguments")
        .cloned()
        .unwrap_or_else(|| json!({}));

    match execute_bridge_tool(&ctx, &tool_name, &args).await {
        Ok(result) => write_http_json(&mut stream, 200, &json!({ "ok": true, "result": result })).await,
        Err(err) => write_http_json(&mut stream, 400, &json!({ "ok": false, "error": err })).await,
    }
}

fn find_header_end(buf: &[u8]) -> Option<usize> {
    buf.windows(4).position(|w| w == b"\r\n\r\n")
}

async fn write_http_json(stream: &mut TcpStream, status: u16, body: &Value) -> Result<(), String> {
    let reason = match status {
        200 => "OK",
        400 => "Bad Request",
        401 => "Unauthorized",
        404 => "Not Found",
        413 => "Payload Too Large",
        _ => "Internal Server Error",
    };
    let text = serde_json::to_string(body).unwrap_or_else(|_| "{}".to_string());
    let resp = format!(
        "HTTP/1.1 {status} {reason}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
        text.len(),
        text
    );
    stream
        .write_all(resp.as_bytes())
        .await
        .map_err(|e| e.to_string())?;
    let _ = stream.flush().await;
    Ok(())
}

/// Resolves target vault (`store`, `vault_id`) without holding any lock across `.await`.
fn resolve_target_vault(
    ctx: &BridgeContext,
    requested_vault_id: Option<&str>,
) -> Result<(Arc<ProjectStore>, String, bool), String> {
    let active = snapshot_vault(&ctx.vault);
    let req = requested_vault_id
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let Some(vid) = req else {
        return Ok((active.store, active.vault_id, true));
    };
    if vid == active.vault_id {
        return Ok((active.store, active.vault_id, true));
    }
    let db_path = {
        let reg = ctx.registry.read().unwrap_or_else(|e| e.into_inner());
        reg.vaults
            .iter()
            .find(|v| v.id == vid)
            .map(|v| v.db_path.clone())
    }
    .ok_or_else(|| format!("Unknown vault_id '{vid}'."))?;
    let isolated = ProjectStore::open(db_path).map_err(|e| e.to_string())?;
    isolated.set_actor("ferro-mcp");
    Ok((isolated, vid.to_string(), false))
}

pub async fn execute_bridge_tool(
    ctx: &BridgeContext,
    tool_name: &str,
    args: &Value,
) -> Result<Value, String> {
    let requested_vault = args.get("vault_id").and_then(Value::as_str);

    // Handle async interactive `ferro_pet_ask` with strict timeout & zero held locks across .await.
    if tool_name == "ferro_pet_ask" {
        let active_vault_id = snapshot_vault(&ctx.vault).vault_id;
        let vault_id = requested_vault
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(&active_vault_id)
            .to_string();
        if vault_id != active_vault_id {
            return Err("ferro_pet_ask can only target the currently active Vault.".to_string());
        }
        let question = args
            .get("question")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| "question is required.".to_string())?
            .to_string();
        let choices: Vec<String> = args
            .get("choices")
            .and_then(Value::as_array)
            .map(|arr| {
                arr.iter()
                    .filter_map(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(str::to_string)
                    .take(6)
                    .collect()
            })
            .unwrap_or_default();
        let timeout_secs = args
            .get("timeout_secs")
            .and_then(Value::as_u64)
            .unwrap_or(120)
            .clamp(5, 600);
        let agent_name = args
            .get("agent_name")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("MCP Agent")
            .to_string();

        let ask_id = Uuid::new_v4().to_string();
        let info = PendingPetAskInfo {
            ask_id: ask_id.clone(),
            vault_id: vault_id.clone(),
            question: question.clone(),
            choices: choices.clone(),
            timeout_secs,
            agent_name: agent_name.clone(),
            created_at: now_millis(),
        };
        let rx = ctx.handle.register_ask(info);
        ctx.event_bus.publish(FerroDomainEvent::PetAsk {
            ask_id: ask_id.clone(),
            vault_id,
            question,
            choices,
            timeout_secs,
            agent_name,
        });

        return match tokio::time::timeout(Duration::from_secs(timeout_secs), rx).await {
            Ok(Ok(reply)) => Ok(json!({
                "askId": ask_id,
                "status": reply.status,
                "answer": reply.answer,
            })),
            Ok(Err(_)) => {
                ctx.handle.remove_ask_quiet(&ask_id);
                Ok(json!({
                    "askId": ask_id,
                    "status": "cancelled_vault_switched",
                    "answer": null,
                }))
            }
            Err(_) => {
                ctx.handle.remove_ask_quiet(&ask_id);
                ctx.event_bus.publish(FerroDomainEvent::PetAskResolved {
                    ask_id: ask_id.clone(),
                    status: "timeout".to_string(),
                });
                Ok(json!({
                    "askId": ask_id,
                    "status": "timeout",
                    "answer": null,
                }))
            }
        };
    }

    if tool_name == "ferro_pet_say" {
        let active_vault_id = snapshot_vault(&ctx.vault).vault_id;
        let vault_id = requested_vault
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(&active_vault_id)
            .to_string();
        let message = args
            .get("message")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| "message is required.".to_string())?
            .to_string();
        let mood = args
            .get("mood")
            .and_then(Value::as_str)
            .unwrap_or("normal")
            .to_string();
        let task_codes: Vec<String> = args
            .get("task_codes")
            .and_then(Value::as_array)
            .map(|arr| arr.iter().filter_map(Value::as_str).map(str::to_string).collect())
            .unwrap_or_default();
        ctx.event_bus.publish(FerroDomainEvent::PetSay {
            vault_id,
            message: message.clone(),
            mood: mood.clone(),
            task_codes: task_codes.clone(),
            source: "mcp".to_string(),
        });
        return Ok(json!({ "status": "delivered", "message": message, "mood": mood, "taskCodes": task_codes }));
    }

    if tool_name == "ferro_pet_status" {
        let active_vault_id = snapshot_vault(&ctx.vault).vault_id;
        let vault_id = requested_vault
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(&active_vault_id)
            .to_string();
        let status = args
            .get("status")
            .and_then(Value::as_str)
            .unwrap_or("idle")
            .to_string();
        let label = args
            .get("label")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        let progress_pct = args
            .get("progress_pct")
            .and_then(Value::as_u64)
            .map(|v| v.min(100) as u8);
        ctx.event_bus.publish(FerroDomainEvent::PetStatusChanged {
            vault_id,
            status: status.clone(),
            progress_pct,
            label: label.clone(),
        });
        return Ok(json!({ "status": "delivered", "petStatus": status, "progressPct": progress_pct, "label": label }));
    }

    if tool_name == "ferro_focus_control" {
        let action = args
            .get("action")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| "action is required.".to_string())?
            .to_ascii_lowercase();
        let task_id = args.get("task_id").and_then(Value::as_str).map(str::to_string);
        let minutes = args
            .get("minutes")
            .and_then(Value::as_u64)
            .map(|m| m.clamp(1, 180) as u32);
        ctx.event_bus.publish(FerroDomainEvent::FocusControlRequested {
            action: action.clone(),
            task_id: task_id.clone(),
            minutes,
        });
        return Ok(json!({ "status": "dispatched", "action": action, "taskId": task_id, "minutes": minutes }));
    }

    let (store, vault_id, is_active) = resolve_target_vault(ctx, requested_vault)?;
    let tool = tool_name.to_string();
    let args_clone = args.clone();
    let event_bus = Arc::clone(&ctx.event_bus);
    let vault_id_out = vault_id.clone();

    tokio::task::spawn_blocking(move || {
        let res = run_store_tool(&store, &vault_id, &tool, &args_clone)?;
        if is_active {
            match tool.as_str() {
                "ferro_task_upsert" => {
                    if let Some(tid) = res.pointer("/task/id").and_then(Value::as_str) {
                        event_bus.publish(FerroDomainEvent::TaskUpdated {
                            task_id: tid.to_string(),
                            fields: vec!["mcp".to_string()],
                        });
                    }
                }
                "ferro_agent_claim_task" | "ferro_agent_submit_review" => {
                    if let Some(run_id) = res.pointer("/run/id").and_then(Value::as_str) {
                        let status = res
                            .pointer("/run/status")
                            .and_then(Value::as_str)
                            .unwrap_or("running")
                            .to_string();
                        let task_id = res
                            .pointer("/run/taskId")
                            .and_then(Value::as_str)
                            .map(str::to_string);
                        event_bus.publish(FerroDomainEvent::AgentRunUpdated {
                            vault_id: vault_id_out,
                            run_id: run_id.to_string(),
                            task_id,
                            status,
                        });
                    }
                }
                "ferro_agent_report_step" => {
                    if let Some(run_id) = args_clone.get("run_id").and_then(Value::as_str) {
                        event_bus.publish(FerroDomainEvent::AgentRunUpdated {
                            vault_id: vault_id_out,
                            run_id: run_id.to_string(),
                            task_id: None,
                            status: "running".to_string(),
                        });
                    }
                }
                _ => {}
            }
        }
        Ok(res)
    })
    .await
    .map_err(|e| format!("Bridge worker panicked: {e}"))?
}

fn parse_status(raw: &str) -> Option<TaskStatus> {
    match raw.trim().to_ascii_lowercase().as_str() {
        "backlog" => Some(TaskStatus::Backlog),
        "todo" | "to_do" => Some(TaskStatus::Todo),
        "doing" | "in_progress" | "in-progress" => Some(TaskStatus::Doing),
        "done" | "completed" => Some(TaskStatus::Done),
        _ => None,
    }
}

fn parse_priority(raw: &str) -> Priority {
    match raw.trim().to_ascii_lowercase().as_str() {
        "urgent" | "p0" => Priority::Urgent,
        "high" | "p1" => Priority::High,
        "low" | "p3" => Priority::Low,
        "none" | "no_priority" => Priority::NoPriority,
        _ => Priority::Medium,
    }
}

fn status_name(s: TaskStatus) -> &'static str {
    match s {
        TaskStatus::Backlog => "backlog",
        TaskStatus::Todo => "todo",
        TaskStatus::Doing => "doing",
        TaskStatus::Done => "done",
    }
}

fn priority_name(p: Priority) -> &'static str {
    match p {
        Priority::NoPriority => "none",
        Priority::Low => "low",
        Priority::Medium => "medium",
        Priority::High => "high",
        Priority::Urgent => "urgent",
    }
}

fn task_to_json(t: &TaskItem, key: &str) -> Value {
    json!({
        "id": t.id,
        "code": format!("{}-{}", key, t.number),
        "projectId": t.project_id,
        "laneId": t.lane_id,
        "title": t.title,
        "notes": t.notes,
        "status": status_name(t.status),
        "priority": priority_name(t.priority),
        "dueDate": t.due_date,
        "parentId": t.parent_id,
        "completedAt": t.completed_at,
    })
}

fn find_task(
    store: &ProjectStore,
    task_id: Option<&str>,
    task_code: Option<&str>,
) -> Result<Option<(TaskItem, String)>, String> {
    if let Some(id) = task_id.map(str::trim).filter(|s| !s.is_empty())
        && let Some(t) = store.task(id.to_string()).map_err(|e| e.to_string())?
    {
        let key = store
            .projects(true)
            .map_err(|e| e.to_string())?
            .into_iter()
            .find(|p| p.id == t.project_id)
            .map(|p| p.key)
            .unwrap_or_default();
        return Ok(Some((t, key)));
    }
    if let Some(code) = task_code.map(str::trim).filter(|s| !s.is_empty()) {
        let target = code.to_ascii_uppercase();
        for p in store.projects(true).map_err(|e| e.to_string())? {
            for t in store.tasks(p.id.clone()).map_err(|e| e.to_string())? {
                if format!("{}-{}", p.key, t.number).to_ascii_uppercase() == target {
                    return Ok(Some((t, p.key)));
                }
            }
        }
    }
    Ok(None)
}

fn safe_read_doc(docs_dir: &Path, rel_path: &str) -> Result<String, String> {
    let normalized = rel_path.replace('\\', "/");
    let rel = Path::new(&normalized);
    if rel.is_absolute() || normalized.contains('\0') {
        return Err("Invalid document path.".to_string());
    }
    for comp in rel.components() {
        match comp {
            Component::Normal(_) | Component::CurDir => {}
            _ => return Err("Path traversal is not allowed.".to_string()),
        }
    }
    let root = fs::canonicalize(docs_dir).map_err(|e| format!("Docs root unavailable: {e}"))?;
    let target = fs::canonicalize(root.join(rel)).map_err(|e| format!("Doc not found: {e}"))?;
    if !target.starts_with(&root) {
        return Err("Document path escapes docs root.".to_string());
    }
    fs::read_to_string(target).map_err(|e| format!("Failed to read doc: {e}"))
}

fn run_store_tool(
    store: &ProjectStore,
    vault_id: &str,
    tool_name: &str,
    args: &Value,
) -> Result<Value, String> {
    match tool_name {
        "ferro_workspace_briefing" => {
            let project_filter = args.get("project_id").and_then(Value::as_str);
            let include_docs = args.get("include_docs").and_then(Value::as_bool).unwrap_or(false);
            let projects = store.projects(false).map_err(|e| e.to_string())?;
            let mut summary_projects = Vec::new();
            let mut top_tasks = Vec::new();
            let mut doing = 0usize;
            let mut done = 0usize;
            let mut docs = Vec::new();
            for p in &projects {
                if project_filter.is_some_and(|pf| pf != p.id) {
                    continue;
                }
                let tasks = store.tasks(p.id.clone()).map_err(|e| e.to_string())?;
                for t in &tasks {
                    if t.archived_at.is_some() {
                        continue;
                    }
                    match t.status {
                        TaskStatus::Done => done += 1,
                        TaskStatus::Doing => {
                            doing += 1;
                            if top_tasks.len() < 15 {
                                top_tasks.push(task_to_json(t, &p.key));
                            }
                        }
                        _ => {
                            if top_tasks.len() < 15 {
                                top_tasks.push(task_to_json(t, &p.key));
                            }
                        }
                    }
                }
                summary_projects.push(json!({ "id": p.id, "key": p.key, "name": p.name, "taskCount": tasks.len() }));
                if include_docs && let Ok(idx) = store.list_doc_index(&p.id) {
                    for d in idx.into_iter().take(10) {
                        docs.push(json!({ "projectId": p.id, "title": d.title, "path": d.doc_path }));
                    }
                }
            }
            let active_runs = store.list_agent_runs(Some("running")).unwrap_or_default().len();
            Ok(json!({
                "mode": "live_bridge",
                "vaultId": vault_id,
                "projects": summary_projects,
                "doingCount": doing,
                "doneCount": done,
                "activeAgentRuns": active_runs,
                "topTasks": top_tasks,
                "docs": docs,
            }))
        }
        "ferro_task_list" => {
            let project_filter = args.get("project_id").and_then(Value::as_str);
            let status_filter = args.get("status").and_then(Value::as_str).and_then(parse_status);
            let query = args.get("query").and_then(Value::as_str).map(|s| s.to_ascii_lowercase());
            let limit = args.get("limit").and_then(Value::as_u64).unwrap_or(50).clamp(1, 200) as usize;
            let mut results = Vec::new();
            for p in store.projects(false).map_err(|e| e.to_string())? {
                if project_filter.is_some_and(|pf| pf != p.id) {
                    continue;
                }
                for t in store.tasks(p.id.clone()).map_err(|e| e.to_string())? {
                    if t.archived_at.is_some() {
                        continue;
                    }
                    if status_filter.is_some_and(|sf| sf != t.status) {
                        continue;
                    }
                    if let Some(ref q) = query
                        && !t.title.to_ascii_lowercase().contains(q)
                        && !t.notes.to_ascii_lowercase().contains(q)
                    {
                        continue;
                    }
                    results.push(task_to_json(&t, &p.key));
                    if results.len() >= limit {
                        return Ok(json!({ "mode": "live_bridge", "vaultId": vault_id, "tasks": results }));
                    }
                }
            }
            Ok(json!({ "mode": "live_bridge", "vaultId": vault_id, "tasks": results }))
        }
        "ferro_task_get" => {
            match find_task(
                store,
                args.get("task_id").and_then(Value::as_str),
                args.get("task_code").and_then(Value::as_str),
            )? {
                Some((t, key)) => Ok(json!({ "mode": "live_bridge", "vaultId": vault_id, "task": task_to_json(&t, &key) })),
                None => Err("Task not found.".to_string()),
            }
        }
        "ferro_task_upsert" => {
            if let Some(id) = args.get("task_id").and_then(Value::as_str).filter(|s| !s.trim().is_empty()) {
                let mut existing = store
                    .task(id.to_string())
                    .map_err(|e| e.to_string())?
                    .ok_or_else(|| "Task not found.".to_string())?;
                if let Some(title) = args.get("title").and_then(Value::as_str)
                    && !title.trim().is_empty()
                {
                    existing.title = title.trim().to_string();
                }
                if let Some(notes) = args.get("notes").and_then(Value::as_str) {
                    existing.notes = notes.to_string();
                }
                if let Some(prio) = args.get("priority").and_then(Value::as_str) {
                    existing.priority = parse_priority(prio);
                }
                if let Some(due) = args.get("due_date").and_then(Value::as_str) {
                    existing.due_date = if due.trim().is_empty() { None } else { Some(due.trim().to_string()) };
                }
                let mut saved = store.update_task(existing).map_err(|e| e.to_string())?;
                if let Some(st) = args.get("status").and_then(Value::as_str).and_then(parse_status) {
                    saved = store.set_task_status(saved.id.clone(), st).map_err(|e| e.to_string())?;
                }
                let key = store
                    .projects(true)
                    .map_err(|e| e.to_string())?
                    .into_iter()
                    .find(|p| p.id == saved.project_id)
                    .map(|p| p.key)
                    .unwrap_or_default();
                Ok(json!({ "mode": "live_bridge", "vaultId": vault_id, "updated": true, "task": task_to_json(&saved, &key) }))
            } else {
                let title = args
                    .get("title")
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .ok_or_else(|| "title is required when creating a task.".to_string())?;
                let projects = store.projects(false).map_err(|e| e.to_string())?;
                let project = if let Some(pid) = args.get("project_id").and_then(Value::as_str) {
                    projects.into_iter().find(|p| p.id == pid)
                } else {
                    projects.into_iter().next()
                }
                .ok_or_else(|| "No project found.".to_string())?;
                let lanes = store.lanes(project.id.clone()).map_err(|e| e.to_string())?;
                let status = args
                    .get("status")
                    .and_then(Value::as_str)
                    .and_then(parse_status)
                    .unwrap_or(TaskStatus::Todo);
                let lane = lanes
                    .iter()
                    .find(|l| l.status == status)
                    .or_else(|| lanes.first())
                    .ok_or_else(|| "Project has no lanes.".to_string())?;
                let mut created = store
                    .create_task_with_parent(
                        lane.id.clone(),
                        title.to_string(),
                        false,
                        args.get("parent_id").and_then(Value::as_str).map(str::to_string),
                    )
                    .map_err(|e| e.to_string())?;
                if let Some(notes) = args.get("notes").and_then(Value::as_str) {
                    created.notes = notes.to_string();
                }
                if let Some(prio) = args.get("priority").and_then(Value::as_str) {
                    created.priority = parse_priority(prio);
                }
                if let Some(due) = args.get("due_date").and_then(Value::as_str)
                    && !due.trim().is_empty()
                {
                    created.due_date = Some(due.trim().to_string());
                }
                let saved = store.update_task(created).map_err(|e| e.to_string())?;
                Ok(json!({ "mode": "live_bridge", "vaultId": vault_id, "created": true, "task": task_to_json(&saved, &project.key) }))
            }
        }
        "ferro_docs_read" => {
            let projects = store.projects(false).map_err(|e| e.to_string())?;
            let project = if let Some(pid) = args.get("project_id").and_then(Value::as_str) {
                projects.into_iter().find(|p| p.id == pid)
            } else {
                projects.into_iter().next()
            }
            .ok_or_else(|| "Project not found.".to_string())?;
            if let Some(rel) = args.get("rel_path").and_then(Value::as_str).filter(|s| !s.trim().is_empty()) {
                let link = store
                    .get_doc_link(&project.id)
                    .map_err(|e| e.to_string())?
                    .ok_or_else(|| "Project has no linked docs directory.".to_string())?;
                let content = safe_read_doc(Path::new(&link.docs_dir), rel)?;
                Ok(json!({ "mode": "live_bridge", "vaultId": vault_id, "projectId": project.id, "relPath": rel, "content": content }))
            } else {
                let docs = store.list_doc_index(&project.id).map_err(|e| e.to_string())?;
                Ok(json!({ "mode": "live_bridge", "vaultId": vault_id, "projectId": project.id, "docs": docs }))
            }
        }
        "ferro_agent_claim_task" => {
            let agent_name = args
                .get("agent_name")
                .and_then(Value::as_str)
                .ok_or_else(|| "agent_name is required.".to_string())?;
            let resolved = find_task(
                store,
                args.get("task_id").and_then(Value::as_str),
                args.get("task_code").and_then(Value::as_str),
            )?;
            let tid = resolved.as_ref().map(|(t, _)| t.id.as_str());
            let run = store
                .create_agent_run(
                    vault_id,
                    agent_name,
                    tid,
                    args.get("branch_name").and_then(Value::as_str),
                    args.get("repo_path").and_then(Value::as_str),
                    args.get("summary").and_then(Value::as_str).unwrap_or(""),
                )
                .map_err(|e| e.to_string())?;
            Ok(json!({ "mode": "live_bridge", "vaultId": vault_id, "run": run }))
        }
        "ferro_agent_report_step" => {
            let run_id = args.get("run_id").and_then(Value::as_str).ok_or("run_id is required.")?;
            let title = args.get("title").and_then(Value::as_str).ok_or("title is required.")?;
            let step = store
                .add_agent_step(
                    run_id,
                    title,
                    args.get("detail").and_then(Value::as_str).unwrap_or(""),
                    args.get("status").and_then(Value::as_str).unwrap_or("done"),
                    args.get("progress_pct").and_then(Value::as_i64),
                )
                .map_err(|e| e.to_string())?;
            Ok(json!({ "mode": "live_bridge", "vaultId": vault_id, "step": step }))
        }
        "ferro_agent_submit_review" => {
            let run_id = args.get("run_id").and_then(Value::as_str).ok_or("run_id is required.")?;
            let summary = args.get("summary").and_then(Value::as_str).ok_or("summary is required.")?;
            let run = store
                .update_agent_run_review(
                    run_id,
                    "needs_review",
                    Some(summary),
                    args.get("diff_snapshot").and_then(Value::as_str),
                    args.get("branch_name").and_then(Value::as_str),
                    None,
                    Some(100),
                )
                .map_err(|e| e.to_string())?;
            Ok(json!({ "mode": "live_bridge", "vaultId": vault_id, "run": run }))
        }
        "ferro_agent_get_feedback" => {
            let run_id = args.get("run_id").and_then(Value::as_str).ok_or("run_id is required.")?;
            let run = store
                .get_agent_run(run_id)
                .map_err(|e| e.to_string())?
                .ok_or("Agent run not found.")?;
            let steps = store.list_agent_steps(run_id).map_err(|e| e.to_string())?;
            Ok(json!({ "mode": "live_bridge", "vaultId": vault_id, "run": run, "steps": steps }))
        }
        other => Err(format!("Unknown MCP tool: {other}")),
    }
}
