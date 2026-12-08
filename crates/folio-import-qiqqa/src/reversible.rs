//! `Qiqqa.pwds` AES-256-CBC reversible encryption (`ReversibleEncryption.cs`).

use super::*;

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
