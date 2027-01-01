mod bridge_client;
mod fallback;
mod tools;

use std::io::{self, BufRead, BufReader, Write};

use serde_json::{Value, json};

const PROTOCOL_VERSION: &str = "2024-11-05";

#[derive(Clone, Copy, PartialEq, Eq)]
enum Framing {
    Line,
    ContentLength,
}

fn read_message<R: BufRead>(reader: &mut R) -> io::Result<Option<(Value, Framing)>> {
    let mut line = String::new();
    loop {
        line.clear();
        let n = reader.read_line(&mut line)?;
        if n == 0 {
            return Ok(None);
        }
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        if let Some(len_str) = trimmed
            .strip_prefix("Content-Length:")
            .or_else(|| trimmed.strip_prefix("content-length:"))
        {
            let content_len: usize = len_str.trim().parse().unwrap_or(0);
            // Consume remaining headers until blank line.
            loop {
                line.clear();
                let h = reader.read_line(&mut line)?;
                if h == 0 || line.trim().is_empty() {
                    break;
                }
            }
            let mut buf = vec![0u8; content_len];
            reader.read_exact(&mut buf)?;
            let parsed: Value = serde_json::from_slice(&buf)
                .map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e))?;
            return Ok(Some((parsed, Framing::ContentLength)));
        }
        let parsed: Value = serde_json::from_str(trimmed)
            .map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e))?;
        return Ok(Some((parsed, Framing::Line)));
    }
}

/// Strictly the ONLY function allowed to write to `stdout`.
/// Zero logs or debug bytes may ever touch stdout.
fn write_message<W: Write>(writer: &mut W, payload: &Value, framing: Framing) -> io::Result<()> {
    let encoded = serde_json::to_string(payload)
        .map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e))?;
    match framing {
        Framing::Line => {
            writer.write_all(encoded.as_bytes())?;
            writer.write_all(b"\n")?;
        }
        Framing::ContentLength => {
            let header = format!("Content-Length: {}\r\n\r\n", encoded.len());
            writer.write_all(header.as_bytes())?;
            writer.write_all(encoded.as_bytes())?;
        }
    }
    writer.flush()
}

fn dispatch_tool(name: &str, args: &Value) -> Result<Value, String> {
    let timeout_secs = if name == "ferro_pet_ask" {
        args.get("timeout_secs")
            .and_then(Value::as_u64)
            .unwrap_or(120)
            .clamp(5, 600)
            + 5
    } else {
        15
    };
    match bridge_client::call_bridge(name, args, timeout_secs) {
        bridge_client::BridgeOutcome::Responded(res) => res,
        bridge_client::BridgeOutcome::Offline => fallback::execute_offline(name, args),
    }
}

fn handle_request(req: &Value) -> Option<Value> {
    let method = req.get("method").and_then(Value::as_str).unwrap_or("");
    let id = req.get("id").cloned();

    // Notifications (no id) must never emit a response frame.
    if id.is_none() || method.starts_with("notifications/") {
        return None;
    }

    let reply_id = id.unwrap();
    match method {
        "initialize" => Some(json!({
            "jsonrpc": "2.0",
            "id": reply_id,
            "result": {
                "protocolVersion": PROTOCOL_VERSION,
                "capabilities": { "tools": {} },
                "serverInfo": {
                    "name": "ferro-mcp",
                    "version": "1.3.0"
                }
            }
        })),
        "ping" => Some(json!({
            "jsonrpc": "2.0",
            "id": reply_id,
            "result": {}
        })),
        "tools/list" => Some(json!({
            "jsonrpc": "2.0",
            "id": reply_id,
            "result": {
                "tools": tools::list_tools()
            }
        })),
        "tools/call" => {
            let params = req.get("params").unwrap_or(&Value::Null);
            let tool_name = params.get("name").and_then(Value::as_str).unwrap_or("");
            let args = params.get("arguments").cloned().unwrap_or_else(|| json!({}));
            match dispatch_tool(tool_name, &args) {
                Ok(data) => Some(json!({
                    "jsonrpc": "2.0",
                    "id": reply_id,
                    "result": {
                        "content": [{
                            "type": "text",
                            "text": serde_json::to_string_pretty(&data).unwrap_or_default()
                        }],
                        "isError": false
                    }
                })),
                Err(err) => Some(json!({
                    "jsonrpc": "2.0",
                    "id": reply_id,
                    "result": {
                        "content": [{
                            "type": "text",
                            "text": err
                        }],
                        "isError": true
                    }
                })),
            }
        }
        other => Some(json!({
            "jsonrpc": "2.0",
            "id": reply_id,
            "error": {
                "code": -32601,
                "message": format!("Method not found: {other}")
            }
        })),
    }
}

fn main() {
    // Accept optional legacy `mcp` argument cleanly; never print to stdout.
    let _args: Vec<String> = std::env::args().skip(1).collect();

    let stdin = io::stdin();
    let stdout = io::stdout();
    let mut reader = BufReader::new(stdin.lock());
    let mut writer = stdout.lock();

    loop {
        match read_message(&mut reader) {
            Ok(Some((msg, framing))) => {
                if let Some(resp) = handle_request(&msg)
                    && let Err(err) = write_message(&mut writer, &resp, framing)
                {
                    eprintln!("[ferro-mcp] stdout write error: {err}");
                    break;
                }
            }
            Ok(None) => break,
            Err(err) => {
                eprintln!("[ferro-mcp] protocol read error: {err}");
                let err_frame = json!({
                    "jsonrpc": "2.0",
                    "id": Value::Null,
                    "error": {
                        "code": -32700,
                        "message": format!("Parse error: {err}")
                    }
                });
                let _ = write_message(&mut writer, &err_frame, Framing::Line);
            }
        }
    }
}
