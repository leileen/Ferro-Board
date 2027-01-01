use std::io::Cursor;
use std::path::{Path, PathBuf};

use image::imageops::FilterType;
use image::{GenericImageView, ImageFormat};
use serde::Serialize;
use sha2::{Digest, Sha256};
use tauri::State;

use crate::commands::map_err;
use crate::settings::base64_encode;
use crate::state::AppState;

pub const MAX_IMAGE_INPUT_BYTES: usize = 20 * 1024 * 1024; // 20 MB
pub const MAX_IMAGE_EDGE: u32 = 2560;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PasteImageResult {
    pub storage_key: String,
    pub filename: String,
    pub size_bytes: usize,
    pub width: u32,
    pub height: u32,
    pub deduplicated: bool,
    pub markdown_snippet: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AttachmentImageData {
    pub exists: bool,
    pub storage_key: String,
    pub data_url: Option<String>,
    pub size_bytes: Option<u64>,
}

/// Pure image normalization worker: caps input at 20 MB, resizes max edge to 2560 px,
/// encodes to WebP, and derives a deterministic 32-hex SHA-256 storage key (`<hex32>.webp`).
pub fn compress_image_to_webp_with_hash(bytes: &[u8]) -> Result<(Vec<u8>, String, u32, u32), String> {
    if bytes.is_empty() {
        return Err("Clipboard image data is empty.".to_string());
    }
    if bytes.len() > MAX_IMAGE_INPUT_BYTES {
        return Err("Image exceeds the 20 MB limit.".to_string());
    }

    let decoded = image::load_from_memory(bytes)
        .map_err(|e| format!("Could not decode clipboard image: {e}"))?;
    let (w, h) = decoded.dimensions();
    let resized = if w > MAX_IMAGE_EDGE || h > MAX_IMAGE_EDGE {
        decoded.resize(MAX_IMAGE_EDGE, MAX_IMAGE_EDGE, FilterType::Triangle)
    } else {
        decoded
    };
    let (out_w, out_h) = resized.dimensions();

    let mut out = Vec::new();
    let mut cursor = Cursor::new(&mut out);
    resized
        .write_to(&mut cursor, ImageFormat::WebP)
        .map_err(|e| format!("Failed to encode WebP image: {e}"))?;

    let mut hasher = Sha256::new();
    hasher.update(&out);
    let digest = hasher.finalize();
    let mut hex32 = String::with_capacity(32);
    for byte in &digest[..16] {
        use std::fmt::Write;
        let _ = write!(&mut hex32, "{byte:02x}");
    }
    let storage_key = format!("{hex32}.webp");

    Ok((out, storage_key, out_w, out_h))
}

fn validate_key_strict(key: &str) -> Result<(), String> {
    if key.contains('/') || key.contains('\\') || key.contains("..") {
        return Err("Invalid storage key.".to_string());
    }
    let (stem, ext) = key
        .split_once('.')
        .ok_or_else(|| "Invalid storage key extension.".to_string())?;
    let stem_ok = stem.len() == 32
        && stem
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b));
    let ext_ok = !ext.is_empty()
        && ext.len() <= 16
        && ext
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit());
    if stem_ok && ext_ok {
        Ok(())
    } else {
        Err("Invalid attachment storage key format.".to_string())
    }
}

fn attachments_dir_from_db(db_path: &Path) -> PathBuf {
    db_path
        .parent()
        .unwrap_or_else(|| Path::new("."))
        .join("attachments")
}

#[tauri::command]
pub async fn paste_clipboard_image(
    state: State<'_, AppState>,
    task_id: String,
    image_bytes: Vec<u8>,
    filename_hint: Option<String>,
) -> Result<PasteImageResult, String> {
    // Run decoding + resizing + WebP encoding + SHA-256 on a blocking worker thread.
    let (webp_bytes, storage_key, width, height) =
        tauri::async_runtime::spawn_blocking(move || compress_image_to_webp_with_hash(&image_bytes))
            .await
            .map_err(|e| format!("Image worker failed: {e}"))??;

    let display_name = filename_hint
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .map(|s| {
            let base = Path::new(&s)
                .file_stem()
                .and_then(|x| x.to_str())
                .unwrap_or("pasted-image");
            format!("{base}.webp")
        })
        .unwrap_or_else(|| format!("paste-{}.webp", &storage_key[..8]));

    let size_bytes = webp_bytes.len();
    let (_att, deduplicated) = state
        .store()
        .record_attachment_with_key(&task_id, &storage_key, &display_name, "image/webp", &webp_bytes)
        .map_err(map_err)?;

    Ok(PasteImageResult {
        markdown_snippet: format!("![{display_name}](ferro-att://{storage_key})"),
        storage_key,
        filename: display_name,
        size_bytes,
        width,
        height,
        deduplicated,
    })
}

#[tauri::command]
pub fn read_attachment_image_data(
    state: State<'_, AppState>,
    storage_key: String,
) -> Result<AttachmentImageData, String> {
    validate_key_strict(&storage_key)?;
    let path = attachments_dir_from_db(&state.db_path()).join(&storage_key);
    if !path.exists() || !path.is_file() {
        return Ok(AttachmentImageData {
            exists: false,
            storage_key,
            data_url: None,
            size_bytes: None,
        });
    }
    let bytes = std::fs::read(&path).map_err(|e| format!("Failed to read image: {e}"))?;
    let size = bytes.len() as u64;
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("webp")
        .to_ascii_lowercase();
    let mime = match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "bmp" => "image/bmp",
        _ => "image/webp",
    };
    let data_url = format!("data:{mime};base64,{}", base64_encode(&bytes));
    Ok(AttachmentImageData {
        exists: true,
        storage_key,
        data_url: Some(data_url),
        size_bytes: Some(size),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{ImageBuffer, Rgba};

    #[test]
    fn webp_compression_resizes_deduplicates_sha256_and_rejects_oversize() {
        // 1. Oversize input > 20MB MUST be rejected
        let huge = vec![0u8; MAX_IMAGE_INPUT_BYTES + 1];
        assert!(compress_image_to_webp_with_hash(&huge).is_err());

        // 2. Empty input rejected
        assert!(compress_image_to_webp_with_hash(&[]).is_err());

        // 3. Large 3000x1500 PNG is resized down to <= 2560px max edge and encoded as WebP
        let img: ImageBuffer<Rgba<u8>, Vec<u8>> = ImageBuffer::from_fn(3000, 1500, |x, y| {
            Rgba([(x % 256) as u8, (y % 256) as u8, 128, 255])
        });
        let mut png_bytes = Vec::new();
        img.write_to(&mut Cursor::new(&mut png_bytes), ImageFormat::Png)
            .unwrap();

        let (webp1, key1, w1, h1) = compress_image_to_webp_with_hash(&png_bytes).unwrap();
        assert!(w1 <= MAX_IMAGE_EDGE && h1 <= MAX_IMAGE_EDGE);
        assert_eq!(w1, 2560);
        assert_eq!(h1, 1280);
        assert!(key1.ends_with(".webp"));
        assert!(validate_key_strict(&key1).is_ok());
        assert!(!webp1.is_empty());

        // 4. Repeat compression produces identical SHA-256 key (deduplication)
        let (_webp2, key2, _w2, _h2) = compress_image_to_webp_with_hash(&png_bytes).unwrap();
        assert_eq!(key1, key2);
    }
}
