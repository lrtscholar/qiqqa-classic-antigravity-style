//! Classic Qiqqa `StreamFingerprint` X1 SHA-1 strings, vanilla-reference ids and folder sharding.

use super::*;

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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn vanilla_references_and_shards_follow_qiqqa_layout() {
        assert!(is_vanilla_reference_fp(
            "0123456789ABCDEF0123456789ABCDEF_REF"
        ));
        assert!(!is_vanilla_reference_fp("A_REF"));
        assert!(!is_vanilla_reference_fp("0123456789ABCDEF0123456789ABCDEF"));
        assert_eq!(qiqqa_doc_shard("abc123"), "A");
        assert_eq!(qiqqa_doc_shard(""), "0");
        assert_eq!(qiqqa_ocr_shard("ab12"), "AB");
        assert_eq!(qiqqa_ocr_shard(""), "00");
    }
}
