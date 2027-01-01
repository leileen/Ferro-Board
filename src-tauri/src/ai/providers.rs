use std::time::{Duration, Instant};

use reqwest::header::{AUTHORIZATION, CONTENT_TYPE, HeaderMap, HeaderName, HeaderValue};
use serde_json::{Value, json};

use super::keyring_store;
use super::{AiConnectionResult, AiMessage, AiProviderId, redact_secrets};

fn http_client(timeout_secs: u64) -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(timeout_secs.clamp(5, 180)))
        .build()
        .map_err(|e| format!("Failed to initialize HTTP client: {e}"))
}

fn normalized_url(base_url: Option<&str>, provider: AiProviderId) -> String {
    let raw = base_url.unwrap_or("").trim().trim_end_matches('/');
    if raw.is_empty() {
        provider.default_base_url().to_string()
    } else {
        raw.to_string()
    }
}

fn resolve_key(provider: AiProviderId) -> Result<String, String> {
    keyring_store::get_api_key(provider)?
        .ok_or_else(|| format!("No API key saved for {}. Add your key in Settings → AI & Providers.", provider.as_str()))
}

fn safe_err(prefix: &str, msg: &str) -> String {
    redact_secrets(&format!("{prefix}: {msg}"))
}

pub async fn test_provider_connection(
    provider: AiProviderId,
    base_url: Option<&str>,
    model: Option<&str>,
    timeout_secs: u64,
) -> Result<AiConnectionResult, String> {
    let start = Instant::now();
    let base = normalized_url(base_url, provider);
    let client = http_client(timeout_secs)?;

    let (models, msg) = match provider {
        AiProviderId::Ollama => {
            let url = format!("{base}/api/tags");
            let resp = client
                .get(&url)
                .send()
                .await
                .map_err(|e| safe_err("Ollama connect failed", &e.to_string()))?;
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            if !status.is_success() {
                return Err(safe_err(&format!("Ollama HTTP {}", status.as_u16()), &text));
            }
            let val: Value = serde_json::from_str(&text)
                .map_err(|e| format!("Invalid Ollama JSON: {e}"))?;
            let list = val
                .get("models")
                .and_then(Value::as_array)
                .map(|arr| {
                    arr.iter()
                        .filter_map(|m| m.get("name").and_then(Value::as_str).map(str::to_string))
                        .collect::<Vec<_>>()
                })
                .unwrap_or_default();
            let count = list.len();
            (list, format!("Connected to Ollama ({count} model(s) ready)"))
        }
        AiProviderId::Lmstudio => {
            let base_no_v1 = base.trim_end_matches("/v1");
            let url = format!("{base_no_v1}/v1/models");
            let resp = client
                .get(&url)
                .send()
                .await
                .map_err(|e| safe_err("LM Studio connect failed", &e.to_string()))?;
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            if !status.is_success() {
                return Err(safe_err(&format!("LM Studio HTTP {}", status.as_u16()), &text));
            }
            let val: Value = serde_json::from_str(&text)
                .map_err(|e| format!("Invalid LM Studio JSON: {e}"))?;
            let list = val
                .get("data")
                .and_then(Value::as_array)
                .map(|arr| {
                    arr.iter()
                        .filter_map(|m| m.get("id").and_then(Value::as_str).map(str::to_string))
                        .collect::<Vec<_>>()
                })
                .unwrap_or_default();
            let count = list.len();
            (list, format!("Connected to LM Studio ({count} model(s) ready)"))
        }
        AiProviderId::Gemini => {
            let key = resolve_key(provider)?;
            let mut headers = HeaderMap::new();
            headers.insert(
                HeaderName::from_static("x-goog-api-key"),
                HeaderValue::from_str(&key).map_err(|_| "Invalid characters in Gemini API key.".to_string())?,
            );
            let url = format!("{base}/v1beta/models");
            let resp = client
                .get(&url)
                .headers(headers)
                .send()
                .await
                .map_err(|e| safe_err("Gemini connect failed", &e.to_string()))?;
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            if !status.is_success() {
                return Err(safe_err(&format!("Gemini HTTP {}", status.as_u16()), &text));
            }
            let val: Value = serde_json::from_str(&text)
                .map_err(|e| format!("Invalid Gemini JSON: {e}"))?;
            let list = val
                .get("models")
                .and_then(Value::as_array)
                .map(|arr| {
                    arr.iter()
                        .filter_map(|m| {
                            m.get("name")
                                .and_then(Value::as_str)
                                .map(|n| n.trim_start_matches("models/").to_string())
                        })
                        .filter(|n| n.contains("gemini"))
                        .take(16)
                        .collect::<Vec<_>>()
                })
                .unwrap_or_default();
            let count = list.len();
            (list, format!("Gemini API key valid ({count} model(s) available)"))
        }
        AiProviderId::Openai => {
            let key = resolve_key(provider)?;
            let mut headers = HeaderMap::new();
            headers.insert(
                AUTHORIZATION,
                HeaderValue::from_str(&format!("Bearer {key}"))
                    .map_err(|_| "Invalid characters in OpenAI API key.".to_string())?,
            );
            let url = format!("{base}/v1/models");
            let resp = client
                .get(&url)
                .headers(headers)
                .send()
                .await
                .map_err(|e| safe_err("OpenAI connect failed", &e.to_string()))?;
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            if !status.is_success() {
                return Err(safe_err(&format!("OpenAI HTTP {}", status.as_u16()), &text));
            }
            let val: Value = serde_json::from_str(&text)
                .map_err(|e| format!("Invalid OpenAI JSON: {e}"))?;
            let list = val
                .get("data")
                .and_then(Value::as_array)
                .map(|arr| {
                    arr.iter()
                        .filter_map(|m| m.get("id").and_then(Value::as_str).map(str::to_string))
                        .filter(|id| id.starts_with("gpt-") || id.starts_with("o3") || id.starts_with("o4"))
                        .take(16)
                        .collect::<Vec<_>>()
                })
                .unwrap_or_default();
            let count = list.len();
            (list, format!("OpenAI API key valid ({count} model(s) available)"))
        }
        AiProviderId::Claude => {
            let key = resolve_key(provider)?;
            let target_model = model
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| provider.default_model());
            let mut headers = HeaderMap::new();
            headers.insert(
                HeaderName::from_static("x-api-key"),
                HeaderValue::from_str(&key).map_err(|_| "Invalid characters in Claude API key.".to_string())?,
            );
            headers.insert(
                HeaderName::from_static("anthropic-version"),
                HeaderValue::from_static("2023-06-01"),
            );
            headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));
            let body = json!({
                "model": target_model,
                "max_tokens": 8,
                "messages": [{ "role": "user", "content": "ping" }]
            });
            let url = format!("{base}/v1/messages");
            let resp = client
                .post(&url)
                .headers(headers)
                .json(&body)
                .send()
                .await
                .map_err(|e| safe_err("Claude connect failed", &e.to_string()))?;
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            if !status.is_success() {
                return Err(safe_err(&format!("Claude HTTP {}", status.as_u16()), &text));
            }
            (
                vec![
                    "claude-sonnet-4-20250514".to_string(),
                    "claude-3-7-sonnet-20250219".to_string(),
                    "claude-3-5-haiku-20241022".to_string(),
                ],
                format!("Claude API key valid ({target_model})"),
            )
        }
    };

    Ok(AiConnectionResult {
        ok: true,
        provider,
        latency_ms: start.elapsed().as_millis() as u64,
        models,
        message: msg,
    })
}

pub async fn complete_chat(
    provider: AiProviderId,
    base_url: Option<&str>,
    model: &str,
    messages: &[AiMessage],
    timeout_secs: u64,
    json_mode: bool,
) -> Result<String, String> {
    let base = normalized_url(base_url, provider);
    let target_model = if model.trim().is_empty() {
        provider.default_model()
    } else {
        model.trim()
    };
    let client = http_client(timeout_secs)?;

    match provider {
        AiProviderId::Ollama => {
            let url = format!("{base}/api/chat");
            let mut body = json!({
                "model": target_model,
                "stream": false,
                "messages": messages,
            });
            if json_mode {
                body["format"] = json!("json");
            }
            let resp = client
                .post(&url)
                .json(&body)
                .send()
                .await
                .map_err(|e| safe_err("Ollama chat failed", &e.to_string()))?;
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            if !status.is_success() {
                return Err(safe_err(&format!("Ollama HTTP {}", status.as_u16()), &text));
            }
            let val: Value = serde_json::from_str(&text)
                .map_err(|e| format!("Invalid Ollama response JSON: {e}"))?;
            val.pointer("/message/content")
                .and_then(Value::as_str)
                .map(str::to_string)
                .ok_or_else(|| "Unexpected Ollama response shape.".to_string())
        }
        AiProviderId::Lmstudio => {
            let base_no_v1 = base.trim_end_matches("/v1");
            let url = format!("{base_no_v1}/v1/chat/completions");
            let mut body = json!({
                "model": target_model,
                "temperature": 0.3,
                "messages": messages,
            });
            if json_mode {
                body["response_format"] = json!({ "type": "json_object" });
            }
            let resp = client
                .post(&url)
                .json(&body)
                .send()
                .await
                .map_err(|e| safe_err("LM Studio chat failed", &e.to_string()))?;
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            if !status.is_success() {
                return Err(safe_err(&format!("LM Studio HTTP {}", status.as_u16()), &text));
            }
            let val: Value = serde_json::from_str(&text)
                .map_err(|e| format!("Invalid LM Studio response JSON: {e}"))?;
            val.pointer("/choices/0/message/content")
                .and_then(Value::as_str)
                .map(str::to_string)
                .ok_or_else(|| "Unexpected LM Studio response shape.".to_string())
        }
        AiProviderId::Openai => {
            let key = resolve_key(provider)?;
            let mut headers = HeaderMap::new();
            headers.insert(
                AUTHORIZATION,
                HeaderValue::from_str(&format!("Bearer {key}"))
                    .map_err(|_| "Invalid OpenAI API key.".to_string())?,
            );
            let url = format!("{base}/v1/chat/completions");
            let mut body = json!({
                "model": target_model,
                "temperature": 0.3,
                "messages": messages,
            });
            if json_mode {
                body["response_format"] = json!({ "type": "json_object" });
            }
            let resp = client
                .post(&url)
                .headers(headers)
                .json(&body)
                .send()
                .await
                .map_err(|e| safe_err("OpenAI chat failed", &e.to_string()))?;
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            if !status.is_success() {
                return Err(safe_err(&format!("OpenAI HTTP {}", status.as_u16()), &text));
            }
            let val: Value = serde_json::from_str(&text)
                .map_err(|e| format!("Invalid OpenAI response JSON: {e}"))?;
            val.pointer("/choices/0/message/content")
                .and_then(Value::as_str)
                .map(str::to_string)
                .ok_or_else(|| "Unexpected OpenAI response shape.".to_string())
        }
        AiProviderId::Gemini => {
            let key = resolve_key(provider)?;
            let mut headers = HeaderMap::new();
            headers.insert(
                HeaderName::from_static("x-goog-api-key"),
                HeaderValue::from_str(&key).map_err(|_| "Invalid Gemini API key.".to_string())?,
            );
            headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));

            let system_text: Vec<&str> = messages
                .iter()
                .filter(|m| m.role == "system")
                .map(|m| m.content.as_str())
                .collect();
            let contents: Vec<Value> = messages
                .iter()
                .filter(|m| m.role != "system")
                .map(|m| {
                    let role = if m.role == "assistant" { "model" } else { "user" };
                    json!({ "role": role, "parts": [{ "text": m.content }] })
                })
                .collect();

            let mut body = json!({
                "contents": contents,
                "generationConfig": { "temperature": 0.3 }
            });
            if json_mode {
                body["generationConfig"]["responseMimeType"] = json!("application/json");
            }
            if !system_text.is_empty() {
                body["systemInstruction"] = json!({ "parts": [{ "text": system_text.join("\n") }] });
            }

            let url = format!("{base}/v1beta/models/{target_model}:generateContent");
            let resp = client
                .post(&url)
                .headers(headers)
                .json(&body)
                .send()
                .await
                .map_err(|e| safe_err("Gemini chat failed", &e.to_string()))?;
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            if !status.is_success() {
                return Err(safe_err(&format!("Gemini HTTP {}", status.as_u16()), &text));
            }
            let val: Value = serde_json::from_str(&text)
                .map_err(|e| format!("Invalid Gemini response JSON: {e}"))?;
            val.pointer("/candidates/0/content/parts/0/text")
                .and_then(Value::as_str)
                .map(str::to_string)
                .ok_or_else(|| "Unexpected Gemini response shape.".to_string())
        }
        AiProviderId::Claude => {
            let key = resolve_key(provider)?;
            let mut headers = HeaderMap::new();
            headers.insert(
                HeaderName::from_static("x-api-key"),
                HeaderValue::from_str(&key).map_err(|_| "Invalid Claude API key.".to_string())?,
            );
            headers.insert(
                HeaderName::from_static("anthropic-version"),
                HeaderValue::from_static("2023-06-01"),
            );
            headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));

            let system_text: Vec<&str> = messages
                .iter()
                .filter(|m| m.role == "system")
                .map(|m| m.content.as_str())
                .collect();
            let chat_msgs: Vec<Value> = messages
                .iter()
                .filter(|m| m.role != "system")
                .map(|m| {
                    let role = if m.role == "assistant" { "assistant" } else { "user" };
                    json!({ "role": role, "content": m.content })
                })
                .collect();

            let mut body = json!({
                "model": target_model,
                "max_tokens": 2048,
                "messages": chat_msgs,
            });
            if !system_text.is_empty() {
                body["system"] = json!(system_text.join("\n"));
            }

            let url = format!("{base}/v1/messages");
            let resp = client
                .post(&url)
                .headers(headers)
                .json(&body)
                .send()
                .await
                .map_err(|e| safe_err("Claude chat failed", &e.to_string()))?;
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            if !status.is_success() {
                return Err(safe_err(&format!("Claude HTTP {}", status.as_u16()), &text));
            }
            let val: Value = serde_json::from_str(&text)
                .map_err(|e| format!("Invalid Claude response JSON: {e}"))?;
            val.pointer("/content/0/text")
                .and_then(Value::as_str)
                .map(str::to_string)
                .ok_or_else(|| "Unexpected Claude response shape.".to_string())
        }
    }
}
