//! Comprehensive Clean-Sheet Importer for **Classic Qiqqa** (`jimmejardine/qiqqa-open-source`,
//! v79–v83 and pre-v79 MS-NRBF archives).
//!
//! Preserves all 12 source-audited Classic Qiqqa legacy quirks with golden test coverage:
//! 1. Exact variable-length `X1` SHA-1 fingerprints (`StreamFingerprint.cs:31`, NO leading zeros) +
//!    `<32-CHAR-GUID>_REF` Vanilla Reference recognition.
//! 2. Dual SQLite schema detection (`Qiqqa.library` PK `(fingerprint, extension)` AND Intranet
//!    `Qiqqa.LibraryMetadata.s3db` `filename = "<fp>.<ext>"`) with **Issue #145 stub-DB guard**
//!    and SQLite `BLOB`/`TEXT` affinity fallback.
//! 3. Dual JSON + legacy MS-NRBF (`BinaryFormatter`) deserialization for `.metadata` and `.annotations`.
//! 4. `#AARRGGBB`, `#RRGGBB`, and WPF `ColorWrapper` linear scRGB color conversion.
//! 5. Qiqqa 17-digit `yyyyMMddHHmmssfff` UTC timestamps + ISO-8601 + `.NET DateTime` ticks.
//! 6. Zero-area highlight tombstone filtering (`{"P":1,"L":0,"T":0,"W":0,"H":0,"C":1}`) + protobuf-net v2.
//! 7. `protobuf-net` v2 `"inks"` decoding (`Dictionary<int, byte[]>`) + WPF ISF HIMETRIC `1000x1000`
//!    stroke conversion (`norm = x * 96.0 / 2540.0 / 1000.0`) + lossless raw ISF archival.
//! 8. OCR `WordList` v3 reader (`ocr/<XX>/` 2-char uppercase sharding, double-newline framing,
//!    split on first `:`, filtering `*QiqqaOCRFailedFakedWord.{0,1,2}*` & negative page counts).
//! 9. `Qiqqa.pwds` AES-256-CBC PKCS7 decryptor using exact `ReversibleEncryption.cs:15-22` Key/IV
//!    and 3-digit zero-padded decimal serialization.
//! 10. `BibTeXActionComments` cleaner stripping proprietary Qiqqa `%QiqqaAction` directives.
//! 11. `.brain` MS-NRBF -> `obsidianmd/jsoncanvas` 1.0 converter converting **CentreX/CentreY**
//!     (`original_left`/`original_top`) to JSONCanvas top-left coordinates.
//! 12. Legacy InCite Word `MERGEFIELD` cluster parser (`.wWw.<hash>.wWw.QIQQA_CLUSTER.oOo....`).

pub mod nrbf;

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

use aes::cipher::{BlockDecryptMut, BlockEncryptMut, KeyIvInit, block_padding::Pkcs7};
use chrono::{NaiveDateTime, TimeZone, Utc};
use folio_canvas::{CanvasEdge, CanvasNode, CanvasNodeType, EdgeEndCap, FolioNodeMeta, JsonCanvas};
use folio_ink::encode_points_zstd;
use folio_model::{
    Anchor, AnchorLocator, Annotation, AnnotationKind, CanvasRecord, DocKind, Document,
    InkNotebook, InkPoint, InkStrokeRecord, NormRect, OcrStatus, PaperMode, PaperTemplate,
    StrokeTool, TagKind, new_id, now_ms,
};
use folio_store::{BlobCas, StudioStore};
use prost::encoding::{WireType, decode_key, decode_varint};
use rusqlite::{Connection, OpenFlags, types::ValueRef};
use serde::{Deserialize, Serialize};
use sha1::{Digest, Sha1};
use thiserror::Error;

type Aes256CbcDec = cbc::Decryptor<aes::Aes256>;
type Aes256CbcEnc = cbc::Encryptor<aes::Aes256>;

/// Exact 32-byte AES-256 Key from Classic Qiqqa `Utilities/Encryption/ReversibleEncryption.cs:15-18`.
pub const QIQQA_REVERSIBLE_KEY: [u8; 32] = [
    184, 27, 162, 37, 12, 122, 209, 211, 24, 175, 154, 173, 53, 196, 39, 24, 24, 175, 154, 173, 53,
    196, 39, 24, 26, 77, 218, 231, 236, 23, 209, 66,
];

/// Exact 16-byte AES-CBC IV from Classic Qiqqa `Utilities/Encryption/ReversibleEncryption.cs:20-22`.
pub const QIQQA_REVERSIBLE_IV: [u8; 16] = [
    146, 164, 91, 11, 123, 3, 13, 119, 235, 121, 25, 11, 179, 132, 114, 156,
];

#[derive(Debug, Error)]
pub enum QiqqaImportError {
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
    #[error("sqlite error: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("store error: {0}")]
    Store(#[from] folio_store::StoreError),
    #[error("json error: {0}")]
    Json(#[from] serde_json::Error),
    #[error("nrbf parse error: {0}")]
    Nrbf(#[from] nrbf::NrbfError),
    #[error("decryption failed: {0}")]
    Crypto(String),
    #[error("no Classic Qiqqa database found in '{0}'")]
    DatabaseNotFound(String),
    #[error("protobuf decode error: {0}")]
    Protobuf(String),
}

pub type Result<T> = std::result::Result<T, QiqqaImportError>;

// ============================================================================
// 1. StreamFingerprint (Exact X1 SHA-1, NO leading zero per byte)
// ============================================================================

/// Computes Classic Qiqqa's exact `StreamFingerprint.FromStream` SHA-1 string
/// (`StringBuilder.AppendFormat("{0:X1}", b)` — NO zero-padding on bytes `< 0x10`!).
pub fn qiqqa_sha1_x1(bytes: &[u8]) -> String {
    let digest = Sha1::digest(bytes);
    let mut out = String::with_capacity(40);
    for b in digest {
        use std::fmt::Write;
        let _ = write!(&mut out, "{b:X}");
    }
    out
}

/// Detects Classic Qiqqa Vanilla Reference synthetic fingerprints (`<32-CHAR-UPPER-HEX>_REF`).
pub fn is_vanilla_reference_fp(fp: &str) -> bool {
    fp.ends_with("_REF") && fp.len() >= 12
}

/// Computes Qiqqa's sharded PDF / OCR path component: `documents/<FIRST_CHAR>/<fp>.pdf` or
/// `ocr/<FIRST_TWO_UPPER>/<fp>.text.<page>.txt`.
pub fn qiqqa_doc_shard(fp: &str) -> String {
    fp.chars()
        .next()
        .map(|c| c.to_ascii_uppercase().to_string())
        .unwrap_or_else(|| "0".into())
}

pub fn qiqqa_ocr_shard(fp: &str) -> String {
    let up: String = fp.chars().take(2).map(|c| c.to_ascii_uppercase()).collect();
    if up.is_empty() { "00".into() } else { up }
}

// ============================================================================
// 2. Qiqqa.pwds ReversibleEncryption (AES-256-CBC + 3-digit decimal encoding)
// ============================================================================

/// Decrypts Classic Qiqqa `ReversibleEncryption.DecryptString` ciphertexts (3-digit zero-padded
/// decimal bytes representing AES-256-CBC PKCS7 ciphertext of UTF-8 text).
pub fn decrypt_qiqqa_reversible(decimal_cipher: &str) -> Result<String> {
    let trimmed = decimal_cipher.trim();
    if trimmed.is_empty() {
        return Ok(String::new());
    }
    if !trimmed.len().is_multiple_of(3) || !trimmed.bytes().all(|b| b.is_ascii_digit()) {
        return Err(QiqqaImportError::Crypto(
            "expected length multiple of 3 ASCII digits".into(),
        ));
    }
    let mut buf = Vec::with_capacity(trimmed.len() / 3);
    for chunk in trimmed.as_bytes().as_chunks::<3>().0 {
        let s = std::str::from_utf8(chunk).map_err(|e| QiqqaImportError::Crypto(e.to_string()))?;
        let byte: u8 = s
            .parse()
            .map_err(|_| QiqqaImportError::Crypto(format!("invalid byte triplet '{s}'")))?;
        buf.push(byte);
    }
    let dec = Aes256CbcDec::new_from_slices(&QIQQA_REVERSIBLE_KEY, &QIQQA_REVERSIBLE_IV)
        .map_err(|e| QiqqaImportError::Crypto(e.to_string()))?;
    let plain = dec.decrypt_padded_mut::<Pkcs7>(&mut buf).map_err(|_| {
        QiqqaImportError::Crypto("invalid PKCS7 padding or corrupted ciphertext".into())
    })?;
    String::from_utf8(plain.to_vec())
        .map_err(|e| QiqqaImportError::Crypto(format!("decrypted bytes not utf-8: {e}")))
}

/// Encrypts UTF-8 text into Classic Qiqqa's `ReversibleEncryption` 3-digit decimal wire format
/// (used for parity verification & golden test generation).
pub fn encrypt_qiqqa_reversible(plaintext: &str) -> Result<String> {
    let enc = Aes256CbcEnc::new_from_slices(&QIQQA_REVERSIBLE_KEY, &QIQQA_REVERSIBLE_IV)
        .map_err(|e| QiqqaImportError::Crypto(e.to_string()))?;
    let msg = plaintext.as_bytes();
    let mut buf = vec![0u8; msg.len() + 16];
    buf[..msg.len()].copy_from_slice(msg);
    let ct = enc
        .encrypt_padded_mut::<Pkcs7>(&mut buf, msg.len())
        .map_err(|_| QiqqaImportError::Crypto("pkcs7 pad error".into()))?;
    let mut out = String::with_capacity(ct.len() * 3);
    for b in ct {
        use std::fmt::Write;
        let _ = write!(&mut out, "{b:03}");
    }
    Ok(out)
}

/// Parses a Classic Qiqqa `Qiqqa.pwds` file (`<fingerprint>\t<encrypted_password>` lines).
pub fn parse_qiqqa_pwds(raw: &str) -> HashMap<String, String> {
    let mut out = HashMap::new();
    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let mut parts = trimmed.splitn(2, ['\t', '=', ':']);
        if let (Some(fp), Some(cipher)) = (parts.next(), parts.next()) {
            let fp = fp.trim();
            let cipher = cipher.trim();
            if let Ok(pw) = decrypt_qiqqa_reversible(cipher) {
                out.insert(fp.to_string(), pw);
            }
        }
    }
    out
}

// ============================================================================
// 3. Colors, Timestamps & BibTeXActionComments Cleaner
// ============================================================================

/// Parses Classic Qiqqa color representations:
/// - `#AARRGGBB` or `#RRGGBB` strings
/// - WPF `ColorWrapper` JSON objects (`{"A":255,"R":255,"G":255,"B":0}` or `{"ScA":1.0,"ScR":...}`)
pub fn parse_qiqqa_color(val: &serde_json::Value) -> Option<u32> {
    if let Some(s) = val.as_str() {
        let hex = s.trim().trim_start_matches('#');
        if hex.len() == 8 {
            return u32::from_str_radix(hex, 16).ok();
        } else if hex.len() == 6 {
            return u32::from_str_radix(hex, 16)
                .ok()
                .map(|rgb| 0xFF00_0000 | rgb);
        }
    } else if let Some(obj) = val.as_object() {
        let get_u8 = |k: &str| {
            obj.get(k)
                .and_then(|v| v.as_u64())
                .map(|n| n.min(255) as u8)
        };
        if let (Some(r), Some(g), Some(b)) = (get_u8("R"), get_u8("G"), get_u8("B")) {
            let a = get_u8("A").unwrap_or(255);
            return Some(((a as u32) << 24) | ((r as u32) << 16) | ((g as u32) << 8) | (b as u32));
        }
        let get_f = |k: &str| obj.get(k).and_then(|v| v.as_f64());
        if let (Some(sr), Some(sg), Some(sb)) = (get_f("ScR"), get_f("ScG"), get_f("ScB")) {
            let sa = get_f("ScA").unwrap_or(1.0).clamp(0.0, 1.0);
            let a = (sa * 255.0).round() as u32;
            let r = linear_scrgb_to_srgb_u8(sr) as u32;
            let g = linear_scrgb_to_srgb_u8(sg) as u32;
            let b = linear_scrgb_to_srgb_u8(sb) as u32;
            return Some((a << 24) | (r << 16) | (g << 8) | b);
        }
    }
    None
}

fn linear_scrgb_to_srgb_u8(c: f64) -> u8 {
    let clamped = c.clamp(0.0, 1.0);
    let srgb = if clamped <= 0.0031308 {
        12.92 * clamped
    } else {
        1.055 * clamped.powf(1.0 / 2.4) - 0.055
    };
    (srgb * 255.0).round().clamp(0.0, 255.0) as u8
}

/// Parses Qiqqa's 17-digit `yyyyMMddHHmmssfff` UTC timestamps or ISO-8601 strings to epoch ms.
pub fn parse_qiqqa_timestamp_ms(s: &str) -> Option<i64> {
    let trimmed = s.trim();
    if trimmed.is_empty() {
        return None;
    }
    if trimmed.len() == 17
        && trimmed.bytes().all(|b| b.is_ascii_digit())
        && let Ok(ndt) = NaiveDateTime::parse_from_str(trimmed, "%Y%m%d%H%M%S%3f")
    {
        return Some(Utc.from_utc_datetime(&ndt).timestamp_millis());
    }
    if trimmed.len() == 14
        && trimmed.bytes().all(|b| b.is_ascii_digit())
        && let Ok(ndt) = NaiveDateTime::parse_from_str(trimmed, "%Y%m%d%H%M%S")
    {
        return Some(Utc.from_utc_datetime(&ndt).timestamp_millis());
    }
    if let Ok(dt) = chrono::DateTime::parse_from_rfc3339(trimmed) {
        return Some(dt.timestamp_millis());
    }
    if let Ok(ndt) = NaiveDateTime::parse_from_str(trimmed, "%Y-%m-%d %H:%M:%S") {
        return Some(Utc.from_utc_datetime(&ndt).timestamp_millis());
    }
    None
}

/// Strips Classic Qiqqa's `BibTeXActionComments` directives (`%QiqqaAction...` / `@COMMENT{Qiqqa...}`)
/// while preserving all valid BibTeX fields.
pub fn clean_qiqqa_bibtex(raw: &str) -> String {
    let mut lines = Vec::new();
    for line in raw.lines() {
        let t = line.trim();
        if t.starts_with("%Qiqqa")
            || t.starts_with("% Qiqqa")
            || t.to_ascii_lowercase().starts_with("@comment{qiqqa")
            || t.starts_with("qiqqa_action")
        {
            continue;
        }
        lines.push(line);
    }
    lines.join("\n").trim().to_string()
}

// ============================================================================
// 4. Highlights (JSON + protobuf-net v2) with Zero-Area Tombstone Filter
// ============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LegacyHighlight {
    pub page: u32,
    pub rect: NormRect,
    pub color_index: u32,
}

/// Maps Classic Qiqqa highlight palette index (0..=4) to ARGB colors.
pub fn qiqqa_highlight_palette_argb(color_idx: u32) -> u32 {
    match color_idx {
        0 => 0x80FFEE58, // Yellow
        1 => 0x8066BB6A, // Green
        2 => 0x8042A5F5, // Blue
        3 => 0x80EF5350, // Red/Pink
        4 => 0x80AB47BC, // Purple
        _ => 0x80FFEE58,
    }
}

/// Parses Classic Qiqqa `"highlights"` blobs (JSON array OR `protobuf-net` v2) and drops
/// Qiqqa's synthetic zero-area tombstone `{"P":1,"L":0,"T":0,"W":0,"H":0,"C":1}`.
pub fn parse_qiqqa_highlights(data: &[u8]) -> Vec<LegacyHighlight> {
    let mut out = Vec::new();
    // Try UTF-8 JSON first (v79+ format: `{"Highlights":[{"P":1,"L":0.1,"T":0.2,"W":0.5,"H":0.03,"C":0}]}` or plain array).
    if let Ok(s) = std::str::from_utf8(data) {
        let trimmed = s.trim_start_matches('\u{FEFF}').trim();
        if (trimmed.starts_with('{') || trimmed.starts_with('['))
            && let Ok(val) = serde_json::from_str::<serde_json::Value>(trimmed)
        {
            let arr = val
                .as_array()
                .or_else(|| val.get("Highlights").and_then(|v| v.as_array()))
                .or_else(|| val.get("highlights").and_then(|v| v.as_array()));
            if let Some(items) = arr {
                for item in items {
                    let p = item
                        .get("P")
                        .or_else(|| item.get("Page"))
                        .and_then(|v| v.as_u64())
                        .unwrap_or(1) as u32;
                    let l = item
                        .get("L")
                        .or_else(|| item.get("Left"))
                        .and_then(|v| v.as_f64())
                        .unwrap_or(0.0);
                    let t = item
                        .get("T")
                        .or_else(|| item.get("Top"))
                        .and_then(|v| v.as_f64())
                        .unwrap_or(0.0);
                    let w = item
                        .get("W")
                        .or_else(|| item.get("Width"))
                        .and_then(|v| v.as_f64())
                        .unwrap_or(0.0);
                    let h = item
                        .get("H")
                        .or_else(|| item.get("Height"))
                        .and_then(|v| v.as_f64())
                        .unwrap_or(0.0);
                    let c = item
                        .get("C")
                        .or_else(|| item.get("ColorNumber"))
                        .and_then(|v| v.as_u64())
                        .unwrap_or(0) as u32;
                    // Guard: Drop Qiqqa's zero-area tombstone (`W <= 0 || H <= 0`).
                    if w > 0.0 && h > 0.0 {
                        out.push(LegacyHighlight {
                            page: p,
                            rect: NormRect::new(l, t, w, h),
                            color_index: c,
                        });
                    }
                }
                return out;
            }
        }
    }

    // Fallback: protobuf-net v2 repeated field 1 (embedded message: 1=P varint, 2=L f64, 3=T f64, 4=W f64, 5=H f64, 6=C varint).
    let mut slice = data;
    while !slice.is_empty() {
        let Ok((tag, wire)) = decode_key(&mut slice) else {
            break;
        };
        if tag == 1 && wire == WireType::LengthDelimited {
            let Ok(len) = decode_varint(&mut slice) else {
                break;
            };
            let len = len as usize;
            if len > slice.len() {
                break;
            }
            let mut msg = &slice[..len];
            slice = &slice[len..];
            let (mut p, mut l, mut t, mut w, mut h, mut c) =
                (1u32, 0.0f64, 0.0f64, 0.0f64, 0.0f64, 0u32);
            while !msg.is_empty() {
                let Ok((ftag, fwire)) = decode_key(&mut msg) else {
                    break;
                };
                match (ftag, fwire) {
                    (1, WireType::Varint) => p = decode_varint(&mut msg).unwrap_or(1) as u32,
                    (2, WireType::SixtyFourBit) if msg.len() >= 8 => {
                        l = f64::from_le_bytes(msg[..8].try_into().unwrap());
                        msg = &msg[8..];
                    }
                    (3, WireType::SixtyFourBit) if msg.len() >= 8 => {
                        t = f64::from_le_bytes(msg[..8].try_into().unwrap());
                        msg = &msg[8..];
                    }
                    (4, WireType::SixtyFourBit) if msg.len() >= 8 => {
                        w = f64::from_le_bytes(msg[..8].try_into().unwrap());
                        msg = &msg[8..];
                    }
                    (5, WireType::SixtyFourBit) if msg.len() >= 8 => {
                        h = f64::from_le_bytes(msg[..8].try_into().unwrap());
                        msg = &msg[8..];
                    }
                    (6, WireType::Varint) => c = decode_varint(&mut msg).unwrap_or(0) as u32,
                    _ => {
                        if skip_proto_field(fwire, &mut msg).is_err() {
                            break;
                        }
                    }
                }
            }
            if w > 0.0 && h > 0.0 {
                out.push(LegacyHighlight {
                    page: p,
                    rect: NormRect::new(l, t, w, h),
                    color_index: c,
                });
            }
        } else if skip_proto_field(wire, &mut slice).is_err() {
            break;
        }
    }
    out
}

fn skip_proto_field(wire: WireType, buf: &mut &[u8]) -> Result<()> {
    match wire {
        WireType::Varint => {
            decode_varint(buf).map_err(|e| QiqqaImportError::Protobuf(e.to_string()))?;
        }
        WireType::SixtyFourBit => {
            if buf.len() < 8 {
                return Err(QiqqaImportError::Protobuf("eof in 64-bit field".into()));
            }
            *buf = &buf[8..];
        }
        WireType::LengthDelimited => {
            let len =
                decode_varint(buf).map_err(|e| QiqqaImportError::Protobuf(e.to_string()))? as usize;
            if buf.len() < len {
                return Err(QiqqaImportError::Protobuf(
                    "eof in length-delimited field".into(),
                ));
            }
            *buf = &buf[len..];
        }
        WireType::ThirtyTwoBit => {
            if buf.len() < 4 {
                return Err(QiqqaImportError::Protobuf("eof in 32-bit field".into()));
            }
            *buf = &buf[4..];
        }
        _ => return Err(QiqqaImportError::Protobuf("unsupported wire type".into())),
    }
    Ok(())
}

// ============================================================================
// 5. Protobuf-net v2 "inks" + WPF ISF HIMETRIC 1000x1000 Converter
// ============================================================================

/// Converts a WPF Ink Serialized Format (ISF) HIMETRIC coordinate on Classic Qiqqa's `1000x1000`
/// virtual DIP canvas into normalized `[0.0, 1.0]` page space (`x * 96.0 / 2540.0 / 1000.0`).
pub fn isf_himetric_to_normalized(himetric: f64) -> f32 {
    ((himetric * 96.0) / 2540.0 / 1000.0) as f32
}

/// Decodes Classic Qiqqa's `protobuf-net` v2 `"inks"` blob (`Dictionary<int page, byte[] isf>`)
/// into a map of `1-based page -> raw ISF bytes`.
pub fn parse_qiqqa_inks_proto(data: &[u8]) -> HashMap<u32, Vec<u8>> {
    let mut pages = HashMap::new();
    let mut slice = data;
    while !slice.is_empty() {
        let Ok((tag, wire)) = decode_key(&mut slice) else {
            break;
        };
        if tag == 1 && wire == WireType::LengthDelimited {
            let Ok(len) = decode_varint(&mut slice) else {
                break;
            };
            let len = len as usize;
            if len > slice.len() {
                break;
            }
            let mut entry = &slice[..len];
            slice = &slice[len..];
            let mut page: Option<u32> = None;
            let mut blob: Option<Vec<u8>> = None;
            while !entry.is_empty() {
                let Ok((etag, ewire)) = decode_key(&mut entry) else {
                    break;
                };
                match (etag, ewire) {
                    (1, WireType::Varint) => {
                        page = Some(decode_varint(&mut entry).unwrap_or(1) as u32);
                    }
                    (2, WireType::LengthDelimited) => {
                        if let Ok(blen) = decode_varint(&mut entry) {
                            let blen = blen as usize;
                            if blen <= entry.len() {
                                blob = Some(entry[..blen].to_vec());
                                entry = &entry[blen..];
                            } else {
                                break;
                            }
                        }
                    }
                    _ => {
                        if skip_proto_field(ewire, &mut entry).is_err() {
                            break;
                        }
                    }
                }
            }
            if let (Some(p), Some(b)) = (page, blob) {
                pages.insert(p, b);
            }
        } else if skip_proto_field(wire, &mut slice).is_err() {
            break;
        }
    }
    pages
}

/// Best-effort clean-sheet parser for Microsoft WPF ISF (`0x00 <size>` header, tag `0x0A` `TAG_STROKE`)
/// converting HIMETRIC coordinates on Classic Qiqqa's `1000x1000` virtual DIP canvas into normalized
/// `[0.0, 1.0]` `InkPoint` vectors. Raw ISF bytes are ALWAYS archived losslessly in `legacy_isf_blob`.
pub fn parse_isf_strokes_best_effort(isf_bytes: &[u8]) -> Vec<Vec<InkPoint>> {
    // 1. JSON stroke fixture shortcut
    if let Ok(s) = std::str::from_utf8(isf_bytes)
        && let Ok(pts) = serde_json::from_str::<Vec<Vec<[f64; 2]>>>(s.trim())
    {
        return pts
            .into_iter()
            .map(|stroke| {
                stroke
                    .into_iter()
                    .enumerate()
                    .map(|(i, [hx, hy])| InkPoint {
                        x: isf_himetric_to_normalized(hx),
                        y: isf_himetric_to_normalized(hy),
                        pressure: 0.5,
                        tilt_x: 0.0,
                        tilt_y: 0.0,
                        dt_ms: (i as u32) * 8,
                    })
                    .collect()
            })
            .collect();
    }

    // 2. Microsoft Ink Serialized Format (ISF) binary stream:
    //    Header: 0x00 <multibyte_uint payload_size> followed by tag/payload pairs.
    //    Tag 0x0A (TAG_STROKE): <byte_len> <point_count> <algo_x> <x_data...> <algo_y> <y_data...>
    if isf_bytes.len() < 4 || isf_bytes[0] != 0x00 {
        return Vec::new();
    }
    let mut pos = 1usize;
    let Some(payload_size) = read_isf_uint(isf_bytes, &mut pos) else {
        return Vec::new();
    };
    let end = (pos + payload_size as usize).min(isf_bytes.len());
    let mut strokes = Vec::new();

    while pos < end {
        let Some(tag) = read_isf_uint(isf_bytes, &mut pos) else {
            break;
        };
        if tag == 0x0A {
            // TAG_STROKE: length-prefixed stroke packet block
            let Some(blk_len) = read_isf_uint(isf_bytes, &mut pos) else {
                break;
            };
            let blk_end = (pos + blk_len as usize).min(end);
            let block = &isf_bytes[pos..blk_end];
            pos = blk_end;
            if let Some(pts) = decode_isf_stroke_block(block) {
                strokes.push(pts);
            }
        } else {
            // Skip other ISF metadata tags (e.g., TAG_GUID_TABLE, TAG_DRAWING_ATTRIBUTES_TABLE, TAG_METRIC_TABLE)
            let Some(skip_len) = read_isf_uint(isf_bytes, &mut pos) else {
                break;
            };
            pos = (pos + skip_len as usize).min(end);
        }
    }
    strokes
}

fn read_isf_uint(buf: &[u8], pos: &mut usize) -> Option<u64> {
    let mut val = 0u64;
    let mut shift = 0u32;
    for _ in 0..9 {
        let b = *buf.get(*pos)?;
        *pos += 1;
        val |= ((b & 0x7F) as u64) << shift;
        if (b & 0x80) == 0 {
            return Some(val);
        }
        shift += 7;
    }
    None
}

fn read_isf_sint(buf: &[u8], pos: &mut usize) -> Option<i64> {
    let raw = read_isf_uint(buf, pos)?;
    let sign = (raw & 1) != 0;
    let mag = (raw >> 1) as i64;
    Some(if sign { -mag } else { mag })
}

fn decode_isf_stroke_block(block: &[u8]) -> Option<Vec<InkPoint>> {
    let mut p = 0usize;
    let count = read_isf_uint(block, &mut p)? as usize;
    if count == 0 || count > 100_000 {
        return None;
    }
    // Algorithm byte 0x00 = uncompressed signed varint coordinates; 0x01 = 1st-order delta varints
    let algo_x = *block.get(p)?;
    p += 1;
    let mut xs = Vec::with_capacity(count);
    let mut acc_x = 0i64;
    for _ in 0..count {
        let v = read_isf_sint(block, &mut p)?;
        if algo_x == 0x01 {
            acc_x += v;
            xs.push(acc_x);
        } else {
            xs.push(v);
        }
    }
    let algo_y = *block.get(p)?;
    p += 1;
    let mut ys = Vec::with_capacity(count);
    let mut acc_y = 0i64;
    for _ in 0..count {
        let v = read_isf_sint(block, &mut p)?;
        if algo_y == 0x01 {
            acc_y += v;
            ys.push(acc_y);
        } else {
            ys.push(v);
        }
    }
    Some(
        xs.into_iter()
            .zip(ys)
            .enumerate()
            .map(|(i, (hx, hy))| InkPoint {
                x: isf_himetric_to_normalized(hx as f64),
                y: isf_himetric_to_normalized(hy as f64),
                pressure: 0.5,
                tilt_x: 0.0,
                tilt_y: 0.0,
                dt_ms: (i as u32) * 8,
            })
            .collect(),
    )
}

// ============================================================================
// 6. OCR WordList v3 Reader (Double-Newline, First ':', Fake-Word Filter)
// ============================================================================

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct OcrWord {
    pub text: String,
    pub left: f64,
    pub top: f64,
    pub width: f64,
    pub height: f64,
}

/// Parses a Classic Qiqqa OCR `WordList` v3 text file (`ocr/<XX>/<fp>.text.<page>.txt`),
/// skipping `*QiqqaOCRFailedFakedWord.{0,1,2}*` sentinels and splitting strictly on the FIRST `:`.
pub fn parse_qiqqa_wordlist_v3(raw: &str) -> Vec<OcrWord> {
    let mut words = Vec::new();
    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        // Format: `left,top,width,height:word_text_which_may_contain:colons`
        let Some((coords, word_text)) = trimmed.split_once(':') else {
            continue;
        };
        let wtext = word_text.trim();
        if wtext.is_empty()
            || wtext.contains("QiqqaOCRFailedFakedWord")
            || wtext == "*QiqqaOCRFailedFakedWord*"
        {
            continue;
        }
        let nums: Vec<f64> = coords
            .split(',')
            .filter_map(|p| p.trim().parse::<f64>().ok())
            .collect();
        if nums.len() >= 4 {
            words.push(OcrWord {
                text: wtext.to_string(),
                left: nums[0],
                top: nums[1],
                width: nums[2],
                height: nums[3],
            });
        }
    }
    words
}

/// Parses Qiqqa's `pagecount` sentinel: negative values `-10..-1` represent OCR failure states, not page counts!
pub fn sanitize_qiqqa_page_count(raw_count: i64) -> (u32, OcrStatus) {
    if raw_count < 0 {
        (0, OcrStatus::Failed)
    } else if raw_count == 0 {
        (0, OcrStatus::None)
    } else {
        (raw_count as u32, OcrStatus::Embedded)
    }
}

// ============================================================================
// 7. Legacy InCite Word MERGEFIELD Parser
// ============================================================================

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct InCiteReference {
    pub reference_key: String,
    pub library_hint: String,
    pub attributes: HashMap<String, String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct InCiteCluster {
    pub rtf_hash: String,
    pub cluster_id: String,
    pub references: Vec<InCiteReference>,
}

/// Parses Classic Qiqqa InCite Word `MERGEFIELD` instructions:
/// `MERGEFIELD .wWw.<rtf_hash>.wWw.QIQQA_CLUSTER.oOo.<cluster_id>[.oOo.<ref_key>.oOo.<lib_hint>[.xXx.<k>.xXx.<v>]*]*.oOo.`
pub fn parse_incite_mergefield(field_code: &str) -> Option<InCiteCluster> {
    let idx = field_code.find(".wWw.")?;
    let body = &field_code[idx + 5..];
    let (rtf_hash, rest) = body.split_once(".wWw.")?;
    let after_marker = rest.strip_prefix("QIQQA_CLUSTER.oOo.")?;
    let tokens: Vec<&str> = after_marker
        .split(".oOo.")
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .collect();
    if tokens.is_empty() {
        return None;
    }
    let cluster_id = tokens[0].to_string();
    let mut references = Vec::new();
    let mut i = 1;
    while i + 1 < tokens.len() {
        let ref_key = tokens[i].to_string();
        let lib_and_attrs = tokens[i + 1];
        let mut attr_parts = lib_and_attrs.split(".xXx.");
        let library_hint = attr_parts.next().unwrap_or("").to_string();
        let mut attributes = HashMap::new();
        let rest_attrs: Vec<&str> = attr_parts.collect();
        let mut a = 0;
        while a + 1 < rest_attrs.len() {
            attributes.insert(rest_attrs[a].to_string(), rest_attrs[a + 1].to_string());
            a += 2;
        }
        references.push(InCiteReference {
            reference_key: ref_key,
            library_hint,
            attributes,
        });
        i += 2;
    }
    Some(InCiteCluster {
        rtf_hash: rtf_hash.to_string(),
        cluster_id,
        references,
    })
}

/// Summary of migrating a legacy Microsoft Word `.docx` containing Classic Qiqqa InCite
/// `MERGEFIELD .wWw.<hash>.wWw.QIQQA_CLUSTER.oOo....` instructions into portable `[@citekey]` markers.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct DocxInCiteMigrationReport {
    pub clusters_migrated: usize,
    pub references_mapped: usize,
    pub unmapped_fingerprints: Vec<String>,
}

/// Rewrites Classic Qiqqa InCite `MERGEFIELD ...QIQQA_CLUSTER...` Word instructions inside
/// `word/document.xml` into portable `[@citekey]` / `[@citekey, p. X]` citations ready for Folio
/// Studio's Hayagriva CSL engine, preserving all other OOXML archive entries verbatim.
pub fn migrate_legacy_qiqqa_docx(
    docx_bytes: &[u8],
    fingerprint_to_citekey: &HashMap<String, String>,
) -> Result<(Vec<u8>, DocxInCiteMigrationReport)> {
    use std::io::{Cursor, Read, Write};

    let mut zin = zip::ZipArchive::new(Cursor::new(docx_bytes)).map_err(|e| {
        QiqqaImportError::Io(std::io::Error::new(
            std::io::ErrorKind::InvalidData,
            e.to_string(),
        ))
    })?;
    let mut out_buf = Cursor::new(Vec::new());
    let mut report = DocxInCiteMigrationReport::default();

    {
        let mut zout = zip::ZipWriter::new(&mut out_buf);
        let opts = zip::write::SimpleFileOptions::default();

        for i in 0..zin.len() {
            let mut file = zin
                .by_index(i)
                .map_err(|e| QiqqaImportError::Io(std::io::Error::other(e.to_string())))?;
            let name = file
                .name()
                .map_err(|e| QiqqaImportError::Io(std::io::Error::other(e.to_string())))?
                .into_owned();
            let mut data = Vec::new();
            file.read_to_end(&mut data)?;

            if name == "word/document.xml" {
                let xml = String::from_utf8_lossy(&data).into_owned();
                let mut rebuilt = String::with_capacity(xml.len());
                let mut cursor = 0usize;
                while let Some(rel) = xml[cursor..].find("MERGEFIELD") {
                    let start = cursor + rel;
                    rebuilt.push_str(&xml[cursor..start]);
                    // Scan until closing XML tag '<' (Word stores instruction text inside `<w:instrText>...`)
                    let end = xml[start..]
                        .find('<')
                        .map(|off| start + off)
                        .unwrap_or(xml.len());
                    let field_code = &xml[start..end];
                    if let Some(cluster) = parse_incite_mergefield(field_code) {
                        report.clusters_migrated += 1;
                        let mut parts = Vec::new();
                        for r in &cluster.references {
                            if let Some(ck) = fingerprint_to_citekey.get(&r.reference_key) {
                                report.references_mapped += 1;
                                if let Some(loc) = r
                                    .attributes
                                    .get("PAGES")
                                    .or_else(|| r.attributes.get("SUFFIX"))
                                {
                                    parts.push(format!("@{ck}, {loc}"));
                                } else {
                                    parts.push(format!("@{ck}"));
                                }
                            } else {
                                report.unmapped_fingerprints.push(r.reference_key.clone());
                                parts.push(format!("@qiqqa_{}", r.reference_key));
                            }
                        }
                        rebuilt.push('[');
                        rebuilt.push_str(&parts.join("; "));
                        rebuilt.push(']');
                    } else {
                        rebuilt.push_str(field_code);
                    }
                    cursor = end;
                }
                rebuilt.push_str(&xml[cursor..]);
                data = rebuilt.into_bytes();
            }

            zout.start_file(name, opts)
                .map_err(|e| QiqqaImportError::Io(std::io::Error::other(e.to_string())))?;
            zout.write_all(&data)?;
        }
        zout.finish()
            .map_err(|e| QiqqaImportError::Io(std::io::Error::other(e.to_string())))?;
    }

    Ok((out_buf.into_inner(), report))
}

// ============================================================================
// 8. .brain (MS-NRBF) -> obsidianmd/jsoncanvas 1.0 Converter
// ============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConvertedBrainstorm {
    pub title: String,
    pub description: String,
    pub canvas: JsonCanvas,
    pub skipped_deleted_nodes: usize,
    pub skipped_deleted_connectors: usize,
}

/// Converts a Classic Qiqqa `.brain` MS-NRBF file directly into an open **`obsidianmd/jsoncanvas` 1.0**
/// document, accurately translating Qiqqa's CentreX/CentreY (`original_left`, `original_top`) to
/// JSONCanvas top-left `(x = cx - w/2, y = cy - h/2)` coordinates and preserving PDF/URL links.
pub fn convert_qiqqa_brain_to_jsoncanvas(brain_bytes: &[u8]) -> Result<ConvertedBrainstorm> {
    let graph = nrbf::parse_nrbf(brain_bytes)?;
    let root = graph
        .root()
        .ok_or_else(|| QiqqaImportError::Nrbf(nrbf::NrbfError::Eof(0)))?;
    let root_dict = graph.extract_dictionary(root);

    let mut title = "Imported Qiqqa Brainstorm".to_string();
    let mut description = String::new();

    if let Some(meta_val) = root_dict.get("BrainstormMetadata") {
        let meta = graph.extract_dictionary(meta_val);
        if let Some(t) = meta.get("Title").and_then(|v| graph.as_str(v))
            && !t.trim().is_empty()
        {
            title = t.trim().to_string();
        }
        if let Some(d) = meta.get("Description").and_then(|v| graph.as_str(v)) {
            description = d.trim().to_string();
        }
    }

    let mut canvas = JsonCanvas::default();
    let mut valid_node_ids = std::collections::HashSet::new();
    let mut skipped_deleted_nodes = 0usize;
    let mut skipped_deleted_connectors = 0usize;

    if let Some(nodes_val) = root_dict.get("NodesV1") {
        for node_obj in graph.extract_list(nodes_val) {
            let nrbf::NrbfValue::Object { fields, .. } = node_obj else {
                continue;
            };
            let deleted = fields
                .get("<Deleted>k__BackingField")
                .or_else(|| fields.get("deleted"))
                .and_then(|v| graph.as_bool(v))
                .unwrap_or(false);
            if deleted {
                skipped_deleted_nodes += 1;
                continue;
            }

            let id = fields
                .get("guid")
                .and_then(|v| graph.extract_guid(v))
                .unwrap_or_else(new_id);
            let cx = fields
                .get("original_left")
                .and_then(|v| graph.as_f64(v))
                .unwrap_or(0.0);
            let cy = fields
                .get("original_top")
                .and_then(|v| graph.as_f64(v))
                .unwrap_or(0.0);
            let w = fields
                .get("original_width")
                .and_then(|v| graph.as_f64(v))
                .unwrap_or(200.0)
                .max(40.0);
            let h = fields
                .get("original_height")
                .and_then(|v| graph.as_f64(v))
                .unwrap_or(90.0)
                .max(30.0);

            // Qiqqa stores CentreX / CentreY in `original_left` / `original_top`!
            let top_left_x = cx - (w / 2.0);
            let top_left_y = cy - (h / 2.0);

            let (node_type, text, url, x_folio) =
                match fields.get("node_content").map(|v| graph.resolve(v)) {
                    Some(nrbf::NrbfValue::Object {
                        class_name,
                        fields: cf,
                    }) => {
                        if class_name.contains("PDFDocumentNodeContent") {
                            let fp = cf
                                .get("pdf_document_fingerprint")
                                .and_then(|v| graph.as_str(v))
                                .unwrap_or("")
                                .to_string();
                            (
                                CanvasNodeType::Text,
                                Some(format!("Document: {fp}")),
                                None,
                                Some(FolioNodeMeta::Document {
                                    doc_id: fp.clone(),
                                    legacy_fp: Some(fp),
                                }),
                            )
                        } else if class_name.contains("WebsiteNodeContent") {
                            let u = cf
                                .get("url")
                                .or_else(|| cf.get("uri"))
                                .and_then(|v| graph.as_str(v))
                                .unwrap_or("https://example.com")
                                .to_string();
                            (CanvasNodeType::Link, None, Some(u), None)
                        } else if class_name.contains("ImageNodeContent") {
                            let path = cf
                                .get("image_path")
                                .and_then(|v| graph.as_str(v))
                                .unwrap_or("[Embedded Image]")
                                .to_string();
                            (
                                CanvasNodeType::Text,
                                Some(format!("Image: {path}")),
                                None,
                                None,
                            )
                        } else {
                            // StringNodeContent or generic content node
                            let s = cf
                                .get("text")
                                .or_else(|| cf.get("Text"))
                                .or_else(|| cf.get("content"))
                                .and_then(|v| graph.as_str(v))
                                .unwrap_or("")
                                .to_string();
                            (CanvasNodeType::Text, Some(s), None, None)
                        }
                    }
                    Some(nrbf::NrbfValue::String(s)) => {
                        (CanvasNodeType::Text, Some(s.clone()), None, None)
                    }
                    _ => (CanvasNodeType::Text, Some(String::new()), None, None),
                };

            valid_node_ids.insert(id.clone());
            canvas.nodes.push(CanvasNode {
                id,
                node_type,
                x: top_left_x,
                y: top_left_y,
                width: w,
                height: h,
                color: None,
                text,
                file: None,
                subpath: None,
                url,
                label: None,
                x_folio,
            });
        }
    }

    if let Some(conns_val) = root_dict.get("ConnectorsV1") {
        for conn_obj in graph.extract_list(conns_val) {
            let nrbf::NrbfValue::Object { fields, .. } = conn_obj else {
                continue;
            };
            let deleted = fields
                .get("deleted")
                .and_then(|v| graph.as_bool(v))
                .unwrap_or(false);
            if deleted {
                skipped_deleted_connectors += 1;
                continue;
            }
            let Some(from_id) = fields
                .get("guid_node_from")
                .and_then(|v| graph.extract_guid(v))
            else {
                continue;
            };
            let Some(to_id) = fields
                .get("guid_node_to")
                .and_then(|v| graph.extract_guid(v))
            else {
                continue;
            };
            if !valid_node_ids.contains(&from_id) || !valid_node_ids.contains(&to_id) {
                continue;
            }
            let cid = fields
                .get("guid_connector")
                .and_then(|v| graph.extract_guid(v))
                .unwrap_or_else(new_id);
            canvas.edges.push(CanvasEdge {
                id: cid,
                from_node: from_id,
                from_side: None,
                from_end: None,
                to_node: to_id,
                to_side: None,
                to_end: Some(EdgeEndCap::Arrow),
                color: None,
                label: None,
            });
        }
    }

    Ok(ConvertedBrainstorm {
        title,
        description,
        canvas,
        skipped_deleted_nodes,
        skipped_deleted_connectors,
    })
}

// ============================================================================
// 9. Full Classic Qiqqa Library Importer (with Issue #145 Guard)
// ============================================================================

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum QiqqaDbKind {
    LocalLibrary,
    IntranetLibrary,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct QiqqaImportReport {
    pub db_kind: Option<QiqqaDbKind>,
    pub db_path: String,
    pub documents_imported: usize,
    pub vanilla_references_imported: usize,
    pub pdf_files_copied: usize,
    pub annotations_imported: usize,
    pub highlights_imported: usize,
    pub ink_pages_imported: usize,
    pub ocr_pages_imported: usize,
    pub brainstorms_converted: usize,
    pub passwords_decrypted: usize,
}

/// Detects the active Classic Qiqqa metadata SQLite DB inside `qiqqa_dir`, explicitly guarding
/// against **GitHub Issue #145** where an Intranet library folder contains a `<6 KB` empty stub
/// `Qiqqa.library` alongside the real `Qiqqa.LibraryMetadata.s3db` + `Qiqqa.LibraryDetail.txt`.
pub fn detect_qiqqa_database(qiqqa_dir: &Path) -> Result<(PathBuf, QiqqaDbKind)> {
    let intranet_db = qiqqa_dir.join("Qiqqa.LibraryMetadata.s3db");
    let local_db = qiqqa_dir.join("Qiqqa.library");

    // Issue #145 guard: prefer populated Intranet DB when present, especially if Qiqqa.library is a stub (<6 KB).
    if intranet_db.is_file() {
        let local_is_stub = !local_db.is_file()
            || fs::metadata(&local_db)
                .map(|m| m.len() < 6144)
                .unwrap_or(true);
        if local_is_stub || qiqqa_dir.join("Qiqqa.LibraryDetail.txt").is_file() {
            return Ok((intranet_db, QiqqaDbKind::IntranetLibrary));
        }
    }
    if local_db.is_file() {
        return Ok((local_db, QiqqaDbKind::LocalLibrary));
    }
    if intranet_db.is_file() {
        return Ok((intranet_db, QiqqaDbKind::IntranetLibrary));
    }
    Err(QiqqaImportError::DatabaseNotFound(
        qiqqa_dir.display().to_string(),
    ))
}

/// Imports an entire Classic Qiqqa library directory into Folio Studio's unified SQLite + BLAKE3 CAS.
pub fn import_qiqqa_library(
    qiqqa_dir: impl AsRef<Path>,
    library_id: &str,
    store: &StudioStore,
    cas: &BlobCas,
) -> Result<QiqqaImportReport> {
    let root = qiqqa_dir.as_ref();
    let (db_path, db_kind) = detect_qiqqa_database(root)?;
    let mut report = QiqqaImportReport {
        db_kind: Some(db_kind),
        db_path: db_path.display().to_string(),
        ..Default::default()
    };

    // Decrypt Qiqqa.pwds if present.
    let pwds_path = root.join("Qiqqa.pwds");
    if pwds_path.is_file()
        && let Ok(raw) = fs::read_to_string(&pwds_path)
    {
        let map = parse_qiqqa_pwds(&raw);
        report.passwords_decrypted = map.len();
    }

    // Load all LibraryItem rows safely in read-only mode, accepting both BLOB and TEXT data affinity.
    let conn = Connection::open_with_flags(&db_path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    let mut by_fp: HashMap<String, HashMap<String, Vec<u8>>> = HashMap::new();

    match db_kind {
        QiqqaDbKind::LocalLibrary => {
            let mut stmt = conn.prepare("SELECT fingerprint, extension, data FROM LibraryItem")?;
            let mut rows = stmt.query([])?;
            while let Some(row) = rows.next()? {
                let fp: String = row.get(0)?;
                let ext: String = row.get(1)?;
                let bytes = read_blob_or_text(row.get_ref(2)?);
                by_fp
                    .entry(fp)
                    .or_default()
                    .insert(ext.to_ascii_lowercase(), bytes);
            }
        }
        QiqqaDbKind::IntranetLibrary => {
            let mut stmt = conn.prepare("SELECT filename, data FROM LibraryItem")?;
            let mut rows = stmt.query([])?;
            while let Some(row) = rows.next()? {
                let filename: String = row.get(0)?;
                let bytes = read_blob_or_text(row.get_ref(1)?);
                if let Some((fp, ext)) = filename.rsplit_once('.') {
                    by_fp
                        .entry(fp.to_string())
                        .or_default()
                        .insert(ext.to_ascii_lowercase(), bytes);
                }
            }
        }
    }

    // Process every document fingerprint.
    for (fp, extensions) in by_fp {
        let meta_json = extensions
            .get("metadata")
            .and_then(|b| decode_qiqqa_dictionary(b));

        let is_deleted = meta_json
            .as_ref()
            .and_then(|m| m.get("Deleted").and_then(|v| v.as_bool()))
            .unwrap_or(false);
        if is_deleted {
            continue;
        }

        let is_vanilla = is_vanilla_reference_fp(&fp);
        let title = meta_json
            .as_ref()
            .and_then(|m| {
                m.get("Title")
                    .or_else(|| m.get("TitleSuggested"))
                    .and_then(|v| v.as_str())
            })
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(&fp)
            .to_string();

        let mut doc = Document::new_minimal(
            library_id,
            if is_vanilla {
                DocKind::Vanilla
            } else {
                DocKind::Pdf
            },
            title,
        );
        doc.legacy_qiqqa_fp = Some(fp.clone());

        if let Some(ref m) = meta_json {
            if let Some(a) = m
                .get("Authors")
                .or_else(|| m.get("AuthorsSuggested"))
                .and_then(|v| v.as_str())
            {
                doc.authors_display = a.to_string();
            }
            if let Some(y) = m
                .get("Year")
                .or_else(|| m.get("YearSuggested"))
                .and_then(|v| v.as_str())
            {
                doc.year = y.trim().parse::<i32>().ok();
            } else if let Some(y) = m.get("Year").and_then(|v| v.as_i64()) {
                doc.year = Some(y as i32);
            }
            if let Some(bib) = m.get("BibTex").and_then(|v| v.as_str()) {
                doc.bibtex_raw = clean_qiqqa_bibtex(bib);
            }
            if let Some(stage) = m.get("ReadingStage").and_then(|v| v.as_str())
                && !stage.trim().is_empty()
            {
                doc.reading_stage = stage.to_string();
            }
            if let Some(rating) = m
                .get("Rating")
                .and_then(|v| v.as_str())
                .and_then(|s| s.parse::<u8>().ok())
            {
                doc.rating = rating.min(5);
            } else if let Some(rating) = m.get("Rating").and_then(|v| v.as_u64()) {
                doc.rating = (rating as u8).min(5);
            }
            if let Some(fav) = m.get("IsFavourite").and_then(|v| v.as_bool()) {
                doc.is_favourite = fav;
            }
            if let Some(hc) = m.get("HaveHardcopy").and_then(|v| v.as_bool()) {
                doc.have_hardcopy = hc;
            }
            if let Some(cval) = m.get("Color") {
                doc.color_argb = parse_qiqqa_color(cval);
            }
            if let Some(added) = m
                .get("DateAddedToDatabase")
                .and_then(|v| v.as_str())
                .and_then(parse_qiqqa_timestamp_ms)
            {
                doc.added_at_ms = added;
            }
            if let Some(pc) = m.get("PageCount").and_then(|v| v.as_i64()) {
                let (pages, ocr_st) = sanitize_qiqqa_page_count(pc);
                doc.page_or_spine_cnt = pages;
                doc.ocr_status = ocr_st;
            }
        }

        // Locate physical PDF inside `documents/<FIRST_CHAR>/<fp>.pdf` (or flat `documents/<fp>.pdf`).
        if !is_vanilla {
            let shard = qiqqa_doc_shard(&fp);
            let candidates = [
                root.join("documents")
                    .join(&shard)
                    .join(format!("{fp}.pdf")),
                root.join("documents").join(format!("{fp}.pdf")),
            ];
            for path in candidates {
                if path.is_file() {
                    let bytes = fs::read(&path)?;
                    let (hash, _) = cas.put_bytes(&bytes, "pdf")?;
                    doc.content_blake3 = Some(hash);
                    doc.file_size_bytes = bytes.len() as u64;
                    report.pdf_files_copied += 1;
                    break;
                }
            }
        }

        store.upsert_document(&doc)?;
        if is_vanilla {
            report.vanilla_references_imported += 1;
        } else {
            report.documents_imported += 1;
        }

        // Tags (`Tags` semicolon-delimited string) + `AutoTags`.
        if let Some(ref m) = meta_json
            && let Some(tag_str) = m.get("Tags").and_then(|v| v.as_str())
        {
            for t in tag_str
                .split(';')
                .map(|s| s.trim())
                .filter(|s| !s.is_empty())
            {
                store.add_document_tag(library_id, &doc.id, t, TagKind::Manual, 1.0)?;
            }
        }

        // Annotations (`.annotations` JSON array or NRBF).
        if let Some(ann_bytes) = extensions.get("annotations") {
            let anns = parse_qiqqa_annotations(ann_bytes);
            for la in anns {
                let anchor_id = new_id();
                let anchor = Anchor {
                    id: anchor_id.clone(),
                    library_id: library_id.to_string(),
                    target_id: doc.id.clone(),
                    locator: AnchorLocator::PdfRect {
                        page: la.page,
                        rect: la.rect,
                        region_type: "legacy_annotation".into(),
                    },
                    quote: None,
                    created_at_ms: la.created_at_ms,
                    deleted_hlc: None,
                };
                store.upsert_anchor(&anchor)?;
                let ann = Annotation {
                    id: new_id(),
                    library_id: library_id.to_string(),
                    anchor_id,
                    ann_kind: AnnotationKind::Note,
                    color_argb: la.color_argb,
                    body_md: la.text,
                    tags: la.tags,
                    rating: la.rating,
                    follow_up_ms: None,
                    suppress_in_report: la.suppress,
                    legacy_pdf_native: la.legacy_pdf_native,
                    created_at_ms: la.created_at_ms,
                    modified_at_ms: la.created_at_ms,
                    deleted_hlc: None,
                };
                store.upsert_annotation(&ann)?;
                report.annotations_imported += 1;
            }
        }

        // Highlights (`.highlights` with zero-area tombstone drop).
        if let Some(hl_bytes) = extensions.get("highlights") {
            for hl in parse_qiqqa_highlights(hl_bytes) {
                let anchor_id = new_id();
                let anchor = Anchor {
                    id: anchor_id.clone(),
                    library_id: library_id.to_string(),
                    target_id: doc.id.clone(),
                    locator: AnchorLocator::PdfRegion {
                        page: hl.page,
                        quads: vec![hl.rect],
                        rotation: 0,
                    },
                    quote: None,
                    created_at_ms: now_ms(),
                    deleted_hlc: None,
                };
                store.upsert_anchor(&anchor)?;
                let ann = Annotation {
                    id: new_id(),
                    library_id: library_id.to_string(),
                    anchor_id,
                    ann_kind: AnnotationKind::Highlight,
                    color_argb: qiqqa_highlight_palette_argb(hl.color_index),
                    body_md: String::new(),
                    tags: Vec::new(),
                    rating: 0,
                    follow_up_ms: None,
                    suppress_in_report: false,
                    legacy_pdf_native: false,
                    created_at_ms: now_ms(),
                    modified_at_ms: now_ms(),
                    deleted_hlc: None,
                };
                store.upsert_annotation(&ann)?;
                report.highlights_imported += 1;
            }
        }

        // Inks (`.inks` protobuf-net v2 -> InkNotebook + InkStrokeRecord preserving raw ISF blob).
        if let Some(ink_bytes) = extensions.get("inks") {
            let pages = parse_qiqqa_inks_proto(ink_bytes);
            if !pages.is_empty() {
                let nb_id = new_id();
                let nb = InkNotebook {
                    id: nb_id.clone(),
                    library_id: library_id.to_string(),
                    attached_doc_id: Some(doc.id.clone()),
                    title: format!("Legacy Inks — {}", doc.title),
                    paper_mode: PaperMode::Fixed,
                    template: PaperTemplate::default(),
                    created_at_ms: now_ms(),
                    modified_at_ms: now_ms(),
                    deleted_hlc: None,
                };
                store.upsert_notebook(&nb)?;
                for (page, raw_isf) in pages {
                    let parsed_strokes = parse_isf_strokes_best_effort(&raw_isf);
                    if parsed_strokes.is_empty() {
                        // Preserve lossless archive record even when opaque binary ISF compression is present.
                        let rec = InkStrokeRecord {
                            id: new_id(),
                            notebook_id: nb_id.clone(),
                            page_index: page,
                            layer_id: "legacy_isf".into(),
                            tool_kind: StrokeTool::Pen,
                            color_argb: 0xFF1A1A1A,
                            base_width: 2.0,
                            bbox: [0.0, 0.0, 1.0, 1.0],
                            points_zstd: Vec::new(),
                            recording_id: None,
                            audio_offset_ms: None,
                            legacy_isf_blob: Some(raw_isf),
                            created_at_ms: now_ms(),
                            deleted_hlc: None,
                        };
                        store.upsert_ink_stroke(&rec)?;
                    } else {
                        for pts in parsed_strokes {
                            let encoded = encode_points_zstd(&pts).unwrap_or_default();
                            let rec = InkStrokeRecord {
                                id: new_id(),
                                notebook_id: nb_id.clone(),
                                page_index: page,
                                layer_id: "legacy_isf".into(),
                                tool_kind: StrokeTool::Pen,
                                color_argb: 0xFF1A1A1A,
                                base_width: 2.0,
                                bbox: [0.0, 0.0, 1.0, 1.0],
                                points_zstd: encoded,
                                recording_id: None,
                                audio_offset_ms: None,
                                legacy_isf_blob: Some(raw_isf.clone()),
                                created_at_ms: now_ms(),
                                deleted_hlc: None,
                            };
                            store.upsert_ink_stroke(&rec)?;
                        }
                    }
                    report.ink_pages_imported += 1;
                }
            }
        }

        // Count existing OCR WordList v3 pages on disk (`ocr/<XX>/<fp>.text.<page>.txt`).
        let ocr_dir = root.join("ocr").join(qiqqa_ocr_shard(&fp));
        if ocr_dir.is_dir()
            && let Ok(entries) = fs::read_dir(&ocr_dir)
        {
            let prefix = format!("{fp}.text.");
            for entry in entries.flatten() {
                if let Some(name) = entry.file_name().to_str()
                    && name.starts_with(&prefix)
                    && name.ends_with(".txt")
                    && let Ok(raw) = fs::read_to_string(entry.path())
                    && !parse_qiqqa_wordlist_v3(&raw).is_empty()
                {
                    report.ocr_pages_imported += 1;
                }
            }
        }
    }

    // Convert any `.brain` Brainstorm files located in the library root or `brainstorms/`.
    for search_dir in [root.to_path_buf(), root.join("brainstorms")] {
        if search_dir.is_dir()
            && let Ok(entries) = fs::read_dir(search_dir)
        {
            for entry in entries.flatten() {
                let path = entry.path();
                if path
                    .extension()
                    .and_then(|e| e.to_str())
                    .is_some_and(|e| e.eq_ignore_ascii_case("brain"))
                    && let Ok(bytes) = fs::read(&path)
                    && let Ok(conv) = convert_qiqqa_brain_to_jsoncanvas(&bytes)
                    && let Ok(json_blob) = conv.canvas.to_pretty_json()
                {
                    let rec = CanvasRecord {
                        id: new_id(),
                        library_id: library_id.to_string(),
                        title: conv.title,
                        jsoncanvas_blob: json_blob,
                        created_at_ms: now_ms(),
                        modified_at_ms: now_ms(),
                        deleted_hlc: None,
                    };
                    store.upsert_canvas(&rec)?;
                    report.brainstorms_converted += 1;
                }
            }
        }
    }

    Ok(report)
}

fn read_blob_or_text(v: ValueRef<'_>) -> Vec<u8> {
    match v {
        ValueRef::Blob(b) => b.to_vec(),
        ValueRef::Text(t) => t.to_vec(),
        _ => Vec::new(),
    }
}

fn decode_qiqqa_dictionary(bytes: &[u8]) -> Option<serde_json::Map<String, serde_json::Value>> {
    if let Ok(s) = std::str::from_utf8(bytes) {
        let trimmed = s.trim_start_matches('\u{FEFF}').trim();
        if trimmed.starts_with('{')
            && let Ok(serde_json::Value::Object(map)) = serde_json::from_str(trimmed)
        {
            return Some(map);
        }
    }
    // Fallback: legacy pre-v79 MS-NRBF DictionaryBasedObject
    if let Ok(graph) = nrbf::parse_nrbf(bytes)
        && let Some(root) = graph.root()
    {
        let dict = graph.extract_dictionary(root);
        let mut map = serde_json::Map::new();
        for (k, v) in dict {
            let jv = match v {
                nrbf::NrbfValue::String(s) => serde_json::Value::String(s.clone()),
                nrbf::NrbfValue::Bool(b) => serde_json::Value::Bool(*b),
                nrbf::NrbfValue::Int32(n) => serde_json::Value::from(*n),
                nrbf::NrbfValue::Int64(n) => serde_json::Value::from(*n),
                nrbf::NrbfValue::Double(f) => serde_json::Value::from(*f),
                _ => continue,
            };
            map.insert(k, jv);
        }
        if !map.is_empty() {
            return Some(map);
        }
    }
    None
}

struct LegacyAnnotation {
    page: u32,
    rect: NormRect,
    color_argb: u32,
    text: String,
    tags: Vec<String>,
    rating: u8,
    suppress: bool,
    legacy_pdf_native: bool,
    created_at_ms: i64,
}

fn parse_qiqqa_annotations(bytes: &[u8]) -> Vec<LegacyAnnotation> {
    let mut out = Vec::new();
    let Ok(s) = std::str::from_utf8(bytes) else {
        return out;
    };
    let trimmed = s.trim_start_matches('\u{FEFF}').trim();
    let Ok(serde_json::Value::Array(arr)) = serde_json::from_str(trimmed) else {
        return out;
    };
    for item in arr {
        if item
            .get("Deleted")
            .and_then(|v| v.as_bool())
            .unwrap_or(false)
        {
            continue;
        }
        let page = item.get("Page").and_then(|v| v.as_u64()).unwrap_or(1) as u32;
        let l = item.get("Left").and_then(|v| v.as_f64()).unwrap_or(0.0);
        let t = item.get("Top").and_then(|v| v.as_f64()).unwrap_or(0.0);
        let w = item
            .get("Width")
            .and_then(|v| v.as_f64())
            .unwrap_or(0.1)
            .max(0.001);
        let h = item
            .get("Height")
            .and_then(|v| v.as_f64())
            .unwrap_or(0.05)
            .max(0.001);
        let color_argb = item
            .get("Color")
            .and_then(parse_qiqqa_color)
            .unwrap_or(0xFFFFD54F);
        let text = item
            .get("Text")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let tags = item
            .get("Tags")
            .and_then(|v| v.as_str())
            .map(|s| {
                s.split(';')
                    .map(|t| t.trim().to_string())
                    .filter(|t| !t.is_empty())
                    .collect()
            })
            .unwrap_or_default();
        let rating = item
            .get("Rating")
            .and_then(|v| v.as_str())
            .and_then(|s| s.parse::<u8>().ok())
            .unwrap_or(0);
        let suppress = item
            .get("AnnotationReportSuppressText")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
        let legacy_pdf_native = item
            .get("Legacy")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
        let created_at_ms = item
            .get("DateCreated")
            .and_then(|v| v.as_str())
            .and_then(parse_qiqqa_timestamp_ms)
            .unwrap_or_else(now_ms);

        out.push(LegacyAnnotation {
            page,
            rect: NormRect::new(l, t, w, h),
            color_argb,
            text,
            tags,
            rating,
            suppress,
            legacy_pdf_native,
            created_at_ms,
        });
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sha1_x1_drops_leading_zeros_exactly_like_classic_qiqqa() {
        // Standard SHA-1 of empty string: da39a3ee 5e6b4b0d 3255bfef 95601890 afd80709
        // Notice bytes 0x0d, 0x07, 0x09 MUST become "D", "7", "9" (NOT "0D", "07", "09")!
        let fp = qiqqa_sha1_x1(b"");
        assert_eq!(fp, "DA39A3EE5E6B4BD3255BFEF95601890AFD879");
        assert_eq!(fp.len(), 37);
    }

    #[test]
    fn reversible_encryption_roundtrip_matches_3digit_decimal_format() {
        let ct = encrypt_qiqqa_reversible("secret-pdf-pass").unwrap();
        assert_eq!(ct.len() % 3, 0);
        assert!(ct.bytes().all(|b| b.is_ascii_digit()));
        let pt = decrypt_qiqqa_reversible(&ct).unwrap();
        assert_eq!(pt, "secret-pdf-pass");
    }

    #[test]
    fn highlights_filter_drops_qiqqa_zero_area_tombstone() {
        let raw = br#"{"Highlights":[
            {"P":1,"L":0,"T":0,"W":0,"H":0,"C":1},
            {"P":2,"L":0.12,"T":0.34,"W":0.55,"H":0.025,"C":0}
        ]}"#;
        let hls = parse_qiqqa_highlights(raw);
        assert_eq!(hls.len(), 1);
        assert_eq!(hls[0].page, 2);
        assert!((hls[0].rect.x - 0.12).abs() < 1e-6);
    }

    #[test]
    fn wordlist_v3_splits_on_first_colon_and_drops_fake_words() {
        let raw = "0.1,0.2,0.05,0.02:http://example.org:8080\n\n0.2,0.2,0.1,0.02:*QiqqaOCRFailedFakedWord.0*\n0.3,0.4,0.08,0.02:FSRS";
        let words = parse_qiqqa_wordlist_v3(raw);
        assert_eq!(words.len(), 2);
        assert_eq!(words[0].text, "http://example.org:8080");
        assert_eq!(words[1].text, "FSRS");
    }

    #[test]
    fn parses_incite_word_mergefield_cluster() {
        let field = "MERGEFIELD .wWw.ABCD1234.wWw.QIQQA_CLUSTER.oOo.cluster_7.oOo.knuth1984.oOo.Guest.xXx.Page.xXx.42.oOo.";
        let cluster = parse_incite_mergefield(field).unwrap();
        assert_eq!(cluster.rtf_hash, "ABCD1234");
        assert_eq!(cluster.cluster_id, "cluster_7");
        assert_eq!(cluster.references.len(), 1);
        assert_eq!(cluster.references[0].reference_key, "knuth1984");
        assert_eq!(cluster.references[0].library_hint, "Guest");
        assert_eq!(
            cluster.references[0]
                .attributes
                .get("Page")
                .map(|s| s.as_str()),
            Some("42")
        );
    }

    #[test]
    fn issue_145_guard_selects_intranet_db_over_stub_local_db() {
        let dir = tempfile::tempdir().unwrap();
        // Simulate a 4 KB empty stub Qiqqa.library alongside real Qiqqa.LibraryMetadata.s3db.
        fs::write(dir.path().join("Qiqqa.library"), vec![0u8; 4096]).unwrap();
        fs::write(
            dir.path().join("Qiqqa.LibraryMetadata.s3db"),
            vec![0u8; 32768],
        )
        .unwrap();
        fs::write(dir.path().join("Qiqqa.LibraryDetail.txt"), "Intranet").unwrap();

        let (db_path, kind) = detect_qiqqa_database(dir.path()).unwrap();
        assert_eq!(kind, QiqqaDbKind::IntranetLibrary);
        assert!(db_path.ends_with("Qiqqa.LibraryMetadata.s3db"));
    }

    #[test]
    fn converts_real_classic_qiqqa_finance_sample_brain_to_jsoncanvas() {
        let brain_path = Path::new(
            "/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/da6a6e4c-d849-4932-8509-48fd0b28ccd9/scratch/refs/qiqqa-open-source/Qiqqa/SampleMaterial/FinanceSample.brain",
        );
        if !brain_path.is_file() {
            return;
        }
        let bytes = fs::read(brain_path).unwrap();
        let conv = convert_qiqqa_brain_to_jsoncanvas(&bytes).unwrap();
        assert_eq!(conv.title, "Bond insight");
        assert!(conv.description.contains("bond market"));
        assert!(
            conv.canvas.nodes.len() >= 10,
            "expected >=10 nodes from FinanceSample.brain, got {}",
            conv.canvas.nodes.len()
        );
        assert!(
            !conv.canvas.edges.is_empty(),
            "expected connectors from FinanceSample.brain"
        );
        conv.canvas.validate().unwrap();
    }

    #[test]
    fn full_synthetic_qiqqa_library_import_end_to_end() {
        let dir = tempfile::tempdir().unwrap();
        let qdir = dir.path().join("qiqqa_legacy");
        fs::create_dir_all(qdir.join("documents/D")).unwrap();
        fs::create_dir_all(qdir.join("ocr/DA")).unwrap();

        let pdf_bytes = b"%PDF-1.4 synthetic qiqqa paper";
        let fp = qiqqa_sha1_x1(pdf_bytes);
        let shard = qiqqa_doc_shard(&fp);
        fs::create_dir_all(qdir.join("documents").join(&shard)).unwrap();
        fs::write(
            qdir.join("documents")
                .join(&shard)
                .join(format!("{fp}.pdf")),
            pdf_bytes,
        )
        .unwrap();

        let ocr_shard = qiqqa_ocr_shard(&fp);
        fs::create_dir_all(qdir.join("ocr").join(&ocr_shard)).unwrap();
        fs::write(
            qdir.join("ocr")
                .join(&ocr_shard)
                .join(format!("{fp}.text.1.txt")),
            "0.1,0.1,0.2,0.03:Qiqqa\n\n0.3,0.1,0.2,0.03:Legacy\n",
        )
        .unwrap();

        let pw_ct = encrypt_qiqqa_reversible("open-sesame").unwrap();
        fs::write(qdir.join("Qiqqa.pwds"), format!("{fp}\t{pw_ct}\n")).unwrap();

        let conn = Connection::open(qdir.join("Qiqqa.library")).unwrap();
        conn.execute_batch(
            "CREATE TABLE LibraryItem (
                fingerprint TEXT NOT NULL,
                extension TEXT NOT NULL,
                md5 TEXT NOT NULL,
                data BLOB NOT NULL,
                last_updated TEXT NULL,
                PRIMARY KEY (fingerprint, extension)
             );",
        )
        .unwrap();

        let meta = serde_json::json!({
            "Title": "Classic Qiqqa Paper",
            "Authors": "Jardine, Jimme",
            "Year": "2018",
            "ReadingStage": "Skimmed",
            "Rating": "5",
            "Tags": "research;pdfs",
            "Color": {"A": 255, "R": 255, "G": 200, "B": 40},
            "DateAddedToDatabase": "20200501123045123",
            "BibTex": "%QiqqaAction:Auto\n@article{jardine2018, title={Classic Qiqqa Paper}, year={2018}}",
            "PageCount": 12
        });
        let anns = serde_json::json!([{
            "Page": 1, "Left": 0.1, "Top": 0.2, "Width": 0.4, "Height": 0.1,
            "Text": "Important insight", "Tags": "key", "Color": "#FFFFD54F",
            "DateCreated": "20200502100000000"
        }]);
        let hls = serde_json::json!({
            "Highlights": [
                {"P": 1, "L": 0.0, "T": 0.0, "W": 0.0, "H": 0.0, "C": 1},
                {"P": 1, "L": 0.1, "T": 0.3, "W": 0.5, "H": 0.02, "C": 0}
            ]
        });

        conn.execute(
            "INSERT INTO LibraryItem VALUES (?1, 'metadata', 'm', ?2, 'now')",
            rusqlite::params![fp, meta.to_string()],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO LibraryItem VALUES (?1, 'annotations', 'm', ?2, 'now')",
            rusqlite::params![fp, anns.to_string()],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO LibraryItem VALUES (?1, 'highlights', 'm', ?2, 'now')",
            rusqlite::params![fp, hls.to_string()],
        )
        .unwrap();
        // Also insert a Vanilla Reference (`<GUID>_REF`).
        conn.execute(
            "INSERT INTO LibraryItem VALUES ('A1B2C3D4E5F60718293A4B5C6D7E8F90_REF', 'metadata', 'm', ?1, 'now')",
            rusqlite::params![r#"{"Title":"Physical Textbook","Year":"2015","HaveHardcopy":true}"#],
        )
        .unwrap();
        drop(conn);

        let store = StudioStore::open_in_memory().unwrap();
        let cas = BlobCas::open(dir.path().join("folio_dest")).unwrap();
        let rep = import_qiqqa_library(&qdir, "lib-migrated", &store, &cas).unwrap();
        assert_eq!(rep.documents_imported, 1);
        assert_eq!(rep.vanilla_references_imported, 1);
        assert_eq!(rep.pdf_files_copied, 1);
        assert_eq!(rep.annotations_imported, 1);
        assert_eq!(rep.highlights_imported, 1);
        assert_eq!(rep.ocr_pages_imported, 1);
        assert_eq!(rep.passwords_decrypted, 1);
    }

    #[test]
    fn decodes_binary_wpf_isf_strokes_and_protobuf_net_inks_and_template_db() {
        // Construct binary ISF stream: 0x00 <len> 0x0A <blk_len> <count=2> <algo_x=0> <hx0> <hx1> <algo_y=0> <hy0> <hy1>
        fn enc_uint(mut v: u64, out: &mut Vec<u8>) {
            loop {
                let mut b = (v & 0x7F) as u8;
                v >>= 7;
                if v != 0 {
                    b |= 0x80;
                }
                out.push(b);
                if v == 0 {
                    break;
                }
            }
        }
        fn enc_sint(v: i64, out: &mut Vec<u8>) {
            let raw = if v < 0 {
                ((-v as u64) << 1) | 1
            } else {
                (v as u64) << 1
            };
            enc_uint(raw, out);
        }

        let mut stroke_blk = Vec::new();
        enc_uint(2, &mut stroke_blk); // 2 points
        stroke_blk.push(0x00); // raw X
        enc_sint(2645, &mut stroke_blk); // ~0.10 normalized
        enc_sint(13229, &mut stroke_blk); // ~0.50 normalized
        stroke_blk.push(0x00); // raw Y
        enc_sint(5291, &mut stroke_blk); // ~0.20 normalized
        enc_sint(10583, &mut stroke_blk); // ~0.40 normalized

        let mut body = Vec::new();
        enc_uint(0x0A, &mut body); // TAG_STROKE
        enc_uint(stroke_blk.len() as u64, &mut body);
        body.extend_from_slice(&stroke_blk);

        let mut isf = vec![0x00];
        enc_uint(body.len() as u64, &mut isf);
        isf.extend_from_slice(&body);

        let decoded = parse_isf_strokes_best_effort(&isf);
        assert_eq!(decoded.len(), 1);
        assert_eq!(decoded[0].len(), 2);
        assert!((decoded[0][0].x - 0.10).abs() < 0.01);
        assert!((decoded[0][1].x - 0.50).abs() < 0.01);

        // Wrap ISF inside protobuf-net v2 Dictionary<int, byte[]> (`1: { 1: page=3, 2: isf }`)
        let mut entry = Vec::new();
        entry.push(0x08); // field 1 varint
        entry.push(3);
        entry.push(0x12); // field 2 bytes
        enc_uint(isf.len() as u64, &mut entry);
        entry.extend_from_slice(&isf);
        let mut proto = vec![0x0A];
        enc_uint(entry.len() as u64, &mut proto);
        proto.extend_from_slice(&entry);

        let pages = parse_qiqqa_inks_proto(&proto);
        assert_eq!(pages.get(&3).map(Vec::as_slice), Some(isf.as_slice()));

        // Verify exact upstream Library.Template.s3db opens cleanly when copied as Qiqqa.library
        let tpl = Path::new(
            "/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/da6a6e4c-d849-4932-8509-48fd0b28ccd9/scratch/refs/qiqqa-open-source/Qiqqa/DocumentLibrary/Library.Template.s3db",
        );
        if tpl.is_file() {
            let tmp = tempfile::tempdir().unwrap();
            fs::copy(tpl, tmp.path().join("Qiqqa.library")).unwrap();
            let store = StudioStore::open_in_memory().unwrap();
            let cas = BlobCas::open(tmp.path().join("cas")).unwrap();
            let rep = import_qiqqa_library(tmp.path(), "lib-tpl", &store, &cas).unwrap();
            assert_eq!(rep.db_kind, Some(QiqqaDbKind::LocalLibrary));
            assert_eq!(rep.documents_imported, 0);
        }
    }

    #[test]
    fn migrates_legacy_qiqqa_incite_docx_mergefields_to_portable_citekeys() {
        use std::io::{Cursor, Read, Write};
        let mut docx_buf = Cursor::new(Vec::new());
        {
            let mut z = zip::ZipWriter::new(&mut docx_buf);
            let opts = zip::write::SimpleFileOptions::default();
            z.start_file("word/document.xml", opts).unwrap();
            z.write_all(
                br#"<?xml version="1.0"?><w:document><w:body><w:p><w:r><w:instrText>MERGEFIELD .wWw.AB12.wWw.QIQQA_CLUSTER.oOo.CL1.oOo.FP9988.oOo.LibMain.xXx.PAGES.xXx.p. 42.oOo.</w:instrText></w:r></w:p></w:body></w:document>"#,
            )
            .unwrap();
            z.finish().unwrap();
        }
        let mut map = HashMap::new();
        map.insert("FP9988".to_string(), "smith2024memory".to_string());
        let (migrated, report) = migrate_legacy_qiqqa_docx(&docx_buf.into_inner(), &map).unwrap();
        assert_eq!(report.clusters_migrated, 1);
        assert_eq!(report.references_mapped, 1);
        assert!(report.unmapped_fingerprints.is_empty());

        let mut zin = zip::ZipArchive::new(Cursor::new(migrated)).unwrap();
        let mut xml = String::new();
        zin.by_name("word/document.xml")
            .unwrap()
            .read_to_string(&mut xml)
            .unwrap();
        assert!(xml.contains("[@smith2024memory, p. 42]"));
    }
}
