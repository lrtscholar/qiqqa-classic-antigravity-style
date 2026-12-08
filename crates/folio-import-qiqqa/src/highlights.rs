//! Legacy Qiqqa highlights (protobuf-net v2) and the highlight palette.

use super::*;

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

pub(crate) fn skip_proto_field(wire: WireType, buf: &mut &[u8]) -> Result<()> {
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
