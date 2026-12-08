//! Legacy Qiqqa colours, timestamps and BibTeX action-comment cleaning.

use super::*;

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

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn colours_parse_from_hex_argb_objects_and_linear_scrgb() {
        assert_eq!(parse_qiqqa_color(&json!("#80FF0000")), Some(0x80FF_0000));
        assert_eq!(parse_qiqqa_color(&json!("00FF00")), Some(0xFF00_FF00));
        assert_eq!(parse_qiqqa_color(&json!("#123")), None);
        assert_eq!(
            parse_qiqqa_color(&json!({"A": 10, "R": 300, "G": 2, "B": 3})),
            Some(0x0AFF_0203)
        );
        // Linear 0.5 maps to sRGB 188 (0xBC); missing alpha means opaque.
        assert_eq!(
            parse_qiqqa_color(&json!({"ScR": 1.0, "ScG": 0.5, "ScB": 0.0})),
            Some(0xFFFF_BC00)
        );
        assert_eq!(parse_qiqqa_color(&json!(42)), None);
    }

    #[test]
    fn timestamps_parse_qiqqa_digits_iso_and_plain_formats() {
        let expected = 1_700_000_000_123;
        assert_eq!(
            parse_qiqqa_timestamp_ms("20231114221320123"),
            Some(expected)
        );
        assert_eq!(
            parse_qiqqa_timestamp_ms("20231114221320"),
            Some(expected - 123)
        );
        assert_eq!(
            parse_qiqqa_timestamp_ms("2023-11-14T22:13:20.123Z"),
            Some(expected)
        );
        assert_eq!(
            parse_qiqqa_timestamp_ms("2023-11-14 22:13:20"),
            Some(expected - 123)
        );
        assert_eq!(parse_qiqqa_timestamp_ms("  "), None);
        assert_eq!(parse_qiqqa_timestamp_ms("yesterday"), None);
    }

    #[test]
    fn bibtex_cleaner_drops_only_qiqqa_directives() {
        let raw =
            "%QiqqaAction: auto\n@COMMENT{Qiqqa note}\n@article{kim2009,\n  title={Trust}\n}\n";
        assert_eq!(
            clean_qiqqa_bibtex(raw),
            "@article{kim2009,\n  title={Trust}\n}"
        );
    }
}
