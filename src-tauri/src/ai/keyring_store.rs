use keyring::Entry;

use super::{AiKeyStatus, AiProviderId};

const SERVICE_NAME: &str = "ferro-board-ai";

fn entry_for(provider: AiProviderId) -> Result<Entry, String> {
    Entry::new(SERVICE_NAME, provider.as_str())
        .map_err(|e| format!("Keyring unavailable for {}: {e}", provider.as_str()))
}

pub fn mask_key_hint(raw: &str) -> Option<String> {
    let clean = raw.trim();
    if clean.is_empty() {
        return None;
    }
    let tail: String = clean
        .chars()
        .rev()
        .take(4)
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .collect();
    Some(format!("••••{tail}"))
}

pub fn set_api_key(provider: AiProviderId, raw_key: &str) -> Result<AiKeyStatus, String> {
    let clean = raw_key.trim();
    if clean.is_empty() {
        delete_api_key(provider)?;
        return Ok(AiKeyStatus {
            provider,
            configured: false,
            masked_hint: None,
        });
    }
    let entry = entry_for(provider)?;
    entry
        .set_password(clean)
        .map_err(|e| format!("Failed to store API key in OS keyring: {e}"))?;
    Ok(AiKeyStatus {
        provider,
        configured: true,
        masked_hint: mask_key_hint(clean),
    })
}

pub fn get_api_key(provider: AiProviderId) -> Result<Option<String>, String> {
    let entry = entry_for(provider)?;
    match entry.get_password() {
        Ok(pw) if !pw.trim().is_empty() => Ok(Some(pw)),
        Ok(_) | Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(format!("Failed to read API key from OS keyring: {e}")),
    }
}

pub fn delete_api_key(provider: AiProviderId) -> Result<(), String> {
    let entry = entry_for(provider)?;
    match entry.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(format!("Failed to delete API key from OS keyring: {e}")),
    }
}

pub fn get_api_key_status(provider: AiProviderId) -> AiKeyStatus {
    match get_api_key(provider) {
        Ok(Some(pw)) => AiKeyStatus {
            provider,
            configured: true,
            masked_hint: mask_key_hint(&pw),
        },
        _ => AiKeyStatus {
            provider,
            configured: false,
            masked_hint: None,
        },
    }
}
