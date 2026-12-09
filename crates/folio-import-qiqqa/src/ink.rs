//! Legacy Qiqqa ink: protobuf-net `inks` dictionaries and best-effort WPF ISF stroke decoding.

use super::*;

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
