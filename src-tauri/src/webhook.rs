use std::time::Duration;

use keyring::Entry;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::ai::redact_secrets;

const WEBHOOK_SERVICE: &str = "ferro-board-webhook";

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum WebhookPreset {
    Telegram,
    Discord,
    Slack,
    CustomJson,
}

fn entry_for(secret_id: &str) -> Result<Entry, String> {
    Entry::new(WEBHOOK_SERVICE, secret_id.trim())
        .map_err(|e| format!("Keyring unavailable for webhook: {e}"))
}

pub fn save_webhook_secret(secret_id: &str, secret_value: &str) -> Result<(), String> {
    let clean_id = secret_id.trim();
    let clean_val = secret_value.trim();
    if clean_id.is_empty() {
        return Err("secret_id cannot be empty.".to_string());
    }
    if clean_val.is_empty() {
        return delete_webhook_secret(clean_id);
    }
    entry_for(clean_id)?
        .set_password(clean_val)
        .map_err(|e| format!("Failed to save webhook secret in keyring: {e}"))
}

pub fn get_webhook_secret(secret_id: &str) -> Result<Option<String>, String> {
    match entry_for(secret_id)?.get_password() {
        Ok(v) if !v.trim().is_empty() => Ok(Some(v)),
        Ok(_) | Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(format!("Failed to read webhook secret: {e}")),
    }
}

pub fn delete_webhook_secret(secret_id: &str) -> Result<(), String> {
    match entry_for(secret_id)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(format!("Failed to delete webhook secret: {e}")),
    }
}

pub fn build_webhook_request(
    preset: WebhookPreset,
    secret: &str,
    chat_id: Option<&str>,
    message_text: &str,
    custom_json_template: Option<&str>,
) -> Result<(String, Value), String> {
    match preset {
        WebhookPreset::Telegram => {
            let cid = chat_id
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| "Telegram preset requires chat_id.".to_string())?;
            let url = format!("https://api.telegram.org/bot{}/sendMessage", secret.trim());
            Ok((url, json!({ "chat_id": cid, "text": message_text })))
        }
        WebhookPreset::Discord => Ok((secret.trim().to_string(), json!({ "content": message_text }))),
        WebhookPreset::Slack => Ok((secret.trim().to_string(), json!({ "text": message_text }))),
        WebhookPreset::CustomJson => {
            let url = secret.trim().to_string();
            let body = if let Some(tpl) = custom_json_template.filter(|s| !s.trim().is_empty()) {
                let escaped = serde_json::to_string(message_text).unwrap_or_else(|_| "\"\"".to_string());
                let inner_escaped = escaped.trim_matches('"');
                let rendered = tpl.replace("{message}", inner_escaped);
                serde_json::from_str::<Value>(&rendered)
                    .unwrap_or_else(|_| json!({ "message": message_text }))
            } else {
                json!({ "message": message_text })
            };
            Ok((url, body))
        }
    }
}

/// Dispatches a webhook with bounded retry (max 3 attempts, exponential backoff)
/// and strict secret redaction on every error string.
pub async fn dispatch_webhook(
    preset: WebhookPreset,
    secret_id: &str,
    chat_id: Option<&str>,
    message_text: &str,
    custom_json_template: Option<&str>,
) -> Result<String, String> {
    let secret = get_webhook_secret(secret_id)?
        .ok_or_else(|| format!("Webhook secret '{secret_id}' is not configured in OS keyring."))?;
    let (url, body) = build_webhook_request(preset, &secret, chat_id, message_text, custom_json_template)?;

    if !url.starts_with("https://") && !url.starts_with("http://127.0.0.1") && !url.starts_with("http://localhost") {
        return Err("Webhook URL must use HTTPS (or localhost for local testing).".to_string());
    }

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(|e| format!("Failed to create HTTP client: {e}"))?;

    let delays = [500u64, 1500u64];
    let mut last_err = String::new();
    for attempt in 0..3 {
        match client.post(&url).json(&body).send().await {
            Ok(resp) => {
                let status = resp.status();
                if status.is_success() {
                    return Ok(format!("HTTP {} (attempt {})", status.as_u16(), attempt + 1));
                }
                let text = resp.text().await.unwrap_or_default();
                last_err = redact_secrets(&format!("HTTP {}: {}", status.as_u16(), text.chars().take(160).collect::<String>()));
            }
            Err(err) => {
                last_err = redact_secrets(&err.to_string());
            }
        }
        if attempt < delays.len() {
            tokio::time::sleep(Duration::from_millis(delays[attempt])).await;
        }
    }

    Err(format!("Webhook failed after 3 attempts: {last_err}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_preset_payloads_and_redacts_telegram_bot_token() {
        let (url, body) = build_webhook_request(
            WebhookPreset::Telegram,
            "123456:AAH_SECRET_BOT_TOKEN_1234567",
            Some("-100123"),
            "Task FB-42 Done!",
            None,
        )
        .unwrap();
        assert!(url.contains("/sendMessage"));
        assert_eq!(body["chat_id"], "-100123");
        assert_eq!(body["text"], "Task FB-42 Done!");
        let scrubbed = redact_secrets(&format!("error calling {url}"));
        assert!(!scrubbed.contains("AAH_SECRET_BOT_TOKEN_1234567"));

        let (_, discord_body) = build_webhook_request(
            WebhookPreset::Discord,
            "https://discord.com/api/webhooks/1/x",
            None,
            "Hello Discord",
            None,
        )
        .unwrap();
        assert_eq!(discord_body["content"], "Hello Discord");

        let (_, slack_body) = build_webhook_request(
            WebhookPreset::Slack,
            "https://hooks.slack.com/services/T/B/X",
            None,
            "Hello Slack",
            None,
        )
        .unwrap();
        assert_eq!(slack_body["text"], "Hello Slack");
    }
}
