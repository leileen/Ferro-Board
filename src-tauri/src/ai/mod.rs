pub mod architect;
pub mod keyring_store;
pub mod pet_chat;
pub mod providers;

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "lowercase")]
pub enum AiProviderId {
    Ollama,
    Lmstudio,
    Gemini,
    Claude,
    Openai,
}

impl AiProviderId {
    pub fn all() -> &'static [AiProviderId] {
        &[
            AiProviderId::Ollama,
            AiProviderId::Lmstudio,
            AiProviderId::Gemini,
            AiProviderId::Claude,
            AiProviderId::Openai,
        ]
    }

    pub fn as_str(self) -> &'static str {
        match self {
            AiProviderId::Ollama => "ollama",
            AiProviderId::Lmstudio => "lmstudio",
            AiProviderId::Gemini => "gemini",
            AiProviderId::Claude => "claude",
            AiProviderId::Openai => "openai",
        }
    }

    pub fn is_cloud(self) -> bool {
        matches!(self, AiProviderId::Gemini | AiProviderId::Claude | AiProviderId::Openai)
    }

    pub fn default_base_url(self) -> &'static str {
        match self {
            AiProviderId::Ollama => "http://127.0.0.1:11434",
            AiProviderId::Lmstudio => "http://127.0.0.1:1234",
            AiProviderId::Gemini => "https://generativelanguage.googleapis.com",
            AiProviderId::Claude => "https://api.anthropic.com",
            AiProviderId::Openai => "https://api.openai.com",
        }
    }

    pub fn default_model(self) -> &'static str {
        match self {
            AiProviderId::Ollama => "qwen2.5:7b",
            AiProviderId::Lmstudio => "local-model",
            AiProviderId::Gemini => "gemini-2.5-flash",
            AiProviderId::Claude => "claude-sonnet-4-20250514",
            AiProviderId::Openai => "gpt-4o-mini",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "ollama" => Some(AiProviderId::Ollama),
            "lmstudio" | "lm-studio" | "lm_studio" => Some(AiProviderId::Lmstudio),
            "gemini" | "google" => Some(AiProviderId::Gemini),
            "claude" | "anthropic" => Some(AiProviderId::Claude),
            "openai" | "chatgpt" => Some(AiProviderId::Openai),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiKeyStatus {
    pub provider: AiProviderId,
    pub configured: bool,
    pub masked_hint: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiConnectionResult {
    pub ok: bool,
    pub provider: AiProviderId,
    pub latency_ms: u64,
    pub models: Vec<String>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiMessage {
    pub role: String, // "system" | "user" | "assistant"
    pub content: String,
}

fn is_token_char(b: u8) -> bool {
    b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b':' | b'+' | b'/' | b'=')
}

fn scrub_after_prefix(input: &str, prefix_ci: &str, replacement: &str) -> String {
    let lower = input.to_ascii_lowercase();
    let mut out = String::with_capacity(input.len());
    let mut pos = 0usize;
    while let Some(rel) = lower[pos..].find(prefix_ci) {
        let start = pos + rel;
        out.push_str(&input[pos..start]);
        out.push_str(&input[start..start + prefix_ci.len()]);
        out.push_str(replacement);
        let mut end = start + prefix_ci.len();
        let bytes = input.as_bytes();
        while end < bytes.len() && is_token_char(bytes[end]) {
            end += 1;
        }
        pos = end;
    }
    out.push_str(&input[pos..]);
    out
}

fn scrub_key_pattern(input: &str, prefix: &str, min_tail_len: usize) -> String {
    let mut out = String::with_capacity(input.len());
    let mut pos = 0usize;
    let bytes = input.as_bytes();
    while let Some(rel) = input[pos..].find(prefix) {
        let start = pos + rel;
        let tail_start = start + prefix.len();
        let mut end = tail_start;
        while end < bytes.len()
            && (bytes[end].is_ascii_alphanumeric() || matches!(bytes[end], b'-' | b'_' | b':'))
        {
            end += 1;
        }
        if end - tail_start >= min_tail_len {
            out.push_str(&input[pos..start]);
            out.push_str("[REDACTED]");
            pos = end;
        } else {
            out.push_str(&input[pos..tail_start]);
            pos = tail_start;
        }
    }
    out.push_str(&input[pos..]);
    out
}

/// Redacts all API keys, Bearer tokens, auth headers, query `?key=`, and Telegram bot tokens
/// before any error or HTTP diagnostic can reach logs or UI.
pub fn redact_secrets(raw: &str) -> String {
    let mut s = raw.to_string();
    for (prefix, repl) in [
        ("authorization: bearer ", "[REDACTED]"),
        ("authorization: ", "[REDACTED]"),
        ("bearer ", "[REDACTED]"),
        ("x-api-key: ", "[REDACTED]"),
        ("x-api-key=", "[REDACTED]"),
        ("x-goog-api-key: ", "[REDACTED]"),
        ("x-goog-api-key=", "[REDACTED]"),
        ("?key=", "[REDACTED]"),
        ("&key=", "[REDACTED]"),
        ("api_key=", "[REDACTED]"),
    ] {
        s = scrub_after_prefix(&s, prefix, repl);
    }
    s = scrub_key_pattern(&s, "AIza", 20);
    s = scrub_key_pattern(&s, "sk-ant-", 16);
    s = scrub_key_pattern(&s, "sk-", 16);
    s = scrub_key_pattern(&s, "/bot", 20);
    s
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn redacts_all_secret_headers_queries_and_provider_keys() {
        let sample = concat!(
            "Failed request Authorization: Bearer my-super-secret-jwt-token ",
            "x-api-key: sk-ant-api03-abcdefghijklmnopqrst ",
            "x-goog-api-key: AIzaSyDUMMYKEY123456789012345 ",
            "url=https://example.com/v1?key=secret123456 ",
            "openai=sk-proj-1234567890abcdef1234 ",
            "tg=https://api.telegram.org/bot123456789:AAHxyzABCdefGHIjklMNOpqr/sendMessage"
        );
        let cleaned = redact_secrets(sample);
        for leaked in [
            "my-super-secret-jwt-token",
            "sk-ant-api03-abcdefghijklmnopqrst",
            "AIzaSyDUMMYKEY123456789012345",
            "secret123456",
            "sk-proj-1234567890abcdef1234",
            "123456789:AAHxyzABCdefGHIjklMNOpqr",
        ] {
            assert!(!cleaned.contains(leaked), "leaked secret '{leaked}' in: {cleaned}");
        }
        assert!(cleaned.contains("[REDACTED]"));
    }
}
