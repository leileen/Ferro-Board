use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpListener;
use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use ferro_core::ProjectStore;
use serde_json::{Value, json};

fn bin_path() -> &'static str {
    env!("CARGO_BIN_EXE_ferro-mcp")
}

fn assert_no_forbidden_schema_keys(val: &Value, path: &str) {
    match val {
        Value::Object(map) => {
            for (k, v) in map {
                assert!(
                    !matches!(k.as_str(), "oneOf" | "anyOf" | "allOf" | "$ref"),
                    "Forbidden non-flat schema key '{k}' at {path}"
                );
                assert_no_forbidden_schema_keys(v, &format!("{path}.{k}"));
            }
        }
        Value::Array(arr) => {
            for (i, v) in arr.iter().enumerate() {
                assert_no_forbidden_schema_keys(v, &format!("{path}[{i}]"));
            }
        }
        _ => {}
    }
}

fn run_mcp_session(db_path: &Path, bridge_file: &Path, requests: &[Value]) -> Vec<Value> {
    let mut child = Command::new(bin_path())
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .env("FERROBOARD_STORE", db_path)
        .env("FERRO_MCP_BRIDGE_FILE", bridge_file)
        .spawn()
        .expect("spawn ferro-mcp");

    let mut stdin = child.stdin.take().unwrap();
    for req in requests {
        writeln!(stdin, "{req}").unwrap();
    }
    stdin.flush().unwrap();
    drop(stdin);

    let stdout = child.stdout.take().unwrap();
    let mut reader = BufReader::new(stdout);
    let mut responses = Vec::new();
    let mut line = String::new();
    while reader.read_line(&mut line).unwrap() > 0 {
        let trimmed = line.trim();
        if !trimmed.is_empty() {
            // 0-byte garbage rule: EVERY stdout line MUST be valid JSON-RPC 2.0.
            let parsed: Value = serde_json::from_str(trimmed)
                .unwrap_or_else(|e| panic!("Non-JSON garbage on stdout: {trimmed:?} ({e})"));
            assert_eq!(parsed["jsonrpc"], "2.0", "Missing jsonrpc 2.0 field: {parsed}");
            responses.push(parsed);
        }
        line.clear();
    }
    let status = child.wait().unwrap();
    assert!(status.success(), "ferro-mcp exited with {status}");
    responses
}

#[test]
fn tier1_lifecycle_cold_start_flat_schemas_and_offline_wal_fallback() {
    let dir = std::env::temp_dir().join(format!("ferro-mcp-tier1-{}", uuid::Uuid::new_v4()));
    fs::create_dir_all(&dir).unwrap();
    let db_path = dir.join("OpenBoard.sqlite");
    let missing_bridge = dir.join("no-bridge.json");

    // Seed DB with 1 project
    let store = ProjectStore::open(db_path.to_string_lossy().into_owned()).unwrap();
    let proj = store.create_project("Alpha".into()).unwrap();
    drop(store);

    let start = Instant::now();
    let responses = run_mcp_session(
        &db_path,
        &missing_bridge,
        &[
            json!({
                "jsonrpc": "2.0", "id": 1, "method": "initialize",
                "params": { "protocolVersion": "2024-11-05", "capabilities": {}, "clientInfo": { "name": "harness", "version": "1.0" } }
            }),
            json!({ "jsonrpc": "2.0", "method": "notifications/initialized" }),
            json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": {} }),
            json!({
                "jsonrpc": "2.0", "id": 3, "method": "tools/call",
                "params": { "name": "ferro_task_upsert", "arguments": { "project_id": proj.id, "title": "Offline Task 1", "priority": "high" } }
            }),
            json!({
                "jsonrpc": "2.0", "id": 4, "method": "tools/call",
                "params": { "name": "ferro_pet_say", "arguments": { "message": "Queued while GUI closed", "mood": "happy" } }
            }),
            json!({
                "jsonrpc": "2.0", "id": 5, "method": "tools/call",
                "params": { "name": "ferro_pet_ask", "arguments": { "question": "Online?" } }
            }),
        ],
    );
    let _elapsed = start.elapsed();

    // notifications/initialized produces NO response => exactly 5 replies
    assert_eq!(responses.len(), 5, "unexpected response count: {responses:?}");
    assert_eq!(responses[0]["result"]["serverInfo"]["name"], "ferro-mcp");

    let tools = responses[1]["result"]["tools"].as_array().unwrap();
    assert_eq!(tools.len(), 13, "expected 13 MCP tools");
    for tool in tools {
        let name = tool["name"].as_str().unwrap();
        assert_no_forbidden_schema_keys(&tool["inputSchema"], name);
    }

    assert_eq!(responses[2]["result"]["isError"], false);
    assert_eq!(responses[3]["result"]["isError"], false);
    assert!(responses[3]["result"]["content"][0]["text"].as_str().unwrap().contains("queued_offline"));
    assert!(responses[4]["result"]["content"][0]["text"].as_str().unwrap().contains("gui_offline"));

    // Verify task persisted and Pet message queued in SQLite WAL.
    let store = ProjectStore::open(db_path.to_string_lossy().into_owned()).unwrap();
    assert_eq!(store.tasks(proj.id).unwrap().len(), 1);
    let queued = store.drain_pet_queue().unwrap();
    assert_eq!(queued.len(), 1);
    assert_eq!(queued[0].kind, "say");

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn tier1_three_concurrent_clients_hit_wal_without_database_locked() {
    let dir = std::env::temp_dir().join(format!("ferro-mcp-concurrent-{}", uuid::Uuid::new_v4()));
    fs::create_dir_all(&dir).unwrap();
    let db_path = dir.join("OpenBoard.sqlite");
    let missing_bridge = dir.join("no-bridge.json");

    let store = ProjectStore::open(db_path.to_string_lossy().into_owned()).unwrap();
    let proj = store.create_project("Concurrent".into()).unwrap();
    drop(store);

    let handles: Vec<_> = (0..3)
        .map(|client_idx| {
            let db = db_path.clone();
            let bf = missing_bridge.clone();
            let pid = proj.id.clone();
            thread::spawn(move || {
                let mut reqs = vec![json!({
                    "jsonrpc": "2.0", "id": 1, "method": "initialize",
                    "params": { "protocolVersion": "2024-11-05", "capabilities": {}, "clientInfo": { "name": format!("c{client_idx}"), "version": "1" } }
                })];
                for i in 0..5 {
                    reqs.push(json!({
                        "jsonrpc": "2.0", "id": 10 + i, "method": "tools/call",
                        "params": { "name": "ferro_task_upsert", "arguments": { "project_id": pid, "title": format!("C{client_idx}-Task-{i}") } }
                    }));
                }
                let res = run_mcp_session(&db, &bf, &reqs);
                for r in &res[1..] {
                    assert_eq!(r["result"]["isError"], false, "client {client_idx} failed: {r}");
                }
            })
        })
        .collect();

    for h in handles {
        h.join().unwrap();
    }

    let store = ProjectStore::open(db_path.to_string_lossy().into_owned()).unwrap();
    assert_eq!(store.tasks(proj.id).unwrap().len(), 15);
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn tier1_authenticated_bridge_handles_pet_ask_and_vault_switch_cancellation() {
    let dir = std::env::temp_dir().join(format!("ferro-mcp-bridge-{}", uuid::Uuid::new_v4()));
    fs::create_dir_all(&dir).unwrap();
    let db_path = dir.join("OpenBoard.sqlite");
    let bridge_file = dir.join("mcp-bridge.json");
    let token = "test-bearer-token-0123456789abcdef";

    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    fs::write(
        &bridge_file,
        serde_json::to_string(&json!({
            "port": port,
            "token": token,
            "pid": 1,
            "vaultId": "v-test",
            "dbPath": db_path.to_string_lossy(),
        }))
        .unwrap(),
    )
    .unwrap();

    let seen_calls = Arc::new(Mutex::new(Vec::<String>::new()));
    let seen_clone = Arc::clone(&seen_calls);
    let expected_auth = format!("Bearer {token}");

    let server = thread::spawn(move || {
        for _ in 0..3 {
            let Ok((mut stream, _)) = listener.accept() else {
                break;
            };
            stream.set_read_timeout(Some(Duration::from_secs(3))).unwrap();
            let mut buf = vec![0u8; 8192];
            let mut total = 0usize;
            let header_end = loop {
                let n = stream.read(&mut buf[total..]).unwrap_or(0);
                if n == 0 {
                    break None;
                }
                total += n;
                if let Some(pos) = buf[..total].windows(4).position(|w| w == b"\r\n\r\n") {
                    break Some(pos);
                }
            }
            .expect("HTTP header end");
            let head = String::from_utf8_lossy(&buf[..header_end]).to_string();
            assert!(
                head.to_ascii_lowercase().contains(&expected_auth.to_ascii_lowercase()),
                "Missing Bearer token in bridge request!"
            );
            let content_len: usize = head
                .lines()
                .find_map(|l| {
                    let (k, v) = l.split_once(':')?;
                    if k.trim().eq_ignore_ascii_case("content-length") {
                        v.trim().parse().ok()
                    } else {
                        None
                    }
                })
                .unwrap_or(0);
            let body_start = header_end + 4;
            while total - body_start < content_len {
                let n = stream.read(&mut buf[total..]).unwrap_or(0);
                if n == 0 {
                    break;
                }
                total += n;
            }
            let val: Value = serde_json::from_slice(&buf[body_start..body_start + content_len]).unwrap();
            let name = val["name"].as_str().unwrap_or("").to_string();
            seen_clone.lock().unwrap().push(name.clone());

            let resp_result = match name.as_str() {
                "ferro_pet_ask" => {
                    let q = val["arguments"]["question"].as_str().unwrap_or("");
                    if q.contains("SWITCH") {
                        json!({ "ok": true, "result": { "status": "cancelled_vault_switched", "answer": null } })
                    } else if q.contains("TIMEOUT") {
                        json!({ "ok": true, "result": { "status": "timeout", "answer": null } })
                    } else {
                        json!({ "ok": true, "result": { "status": "answered", "answer": "Ship v1.3!" } })
                    }
                }
                _ => json!({ "ok": true, "result": { "status": "ok" } }),
            };
            let text = serde_json::to_string(&resp_result).unwrap();
            let http = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                text.len(),
                text
            );
            stream.write_all(http.as_bytes()).unwrap();
        }
    });

    let responses = run_mcp_session(
        &db_path,
        &bridge_file,
        &[
            json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": { "name": "ferro_pet_ask", "arguments": { "question": "Ready?" } } }),
            json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": { "name": "ferro_pet_ask", "arguments": { "question": "SWITCH" } } }),
            json!({ "jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": { "name": "ferro_pet_ask", "arguments": { "question": "TIMEOUT" } } }),
        ],
    );
    server.join().unwrap();

    assert!(responses[0]["result"]["content"][0]["text"].as_str().unwrap().contains("Ship v1.3!"));
    assert!(responses[1]["result"]["content"][0]["text"].as_str().unwrap().contains("cancelled_vault_switched"));
    assert!(responses[2]["result"]["content"][0]["text"].as_str().unwrap().contains("timeout"));
    assert_eq!(seen_calls.lock().unwrap().len(), 3);

    let _ = fs::remove_dir_all(&dir);
}
