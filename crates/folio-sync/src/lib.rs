//! Cloud-folder-safe CRDT op-log & LAN P2P sync foundation.
//!
//! Architecture invariants:
//! 1. Live SQLite WAL files NEVER reside inside Dropbox/iCloud Drive/OneDrive/Syncthing.
//! 2. Each device appends exclusively to its own `ops/ops-<device_id>.zlog` file inside
//!    a non-dotted `ops/` directory (critical: iCloud Drive skips `.dotfiles`).
//! 3. All peers materialize the union of all `ops-*.zlog` files in deterministic
//!    Hybrid Logical Clock (HLC) total order -> zero write races, zero DB corruption.

use std::fs::{self, File, OpenOptions};
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};

use chacha20poly1305::aead::Aead;
use chacha20poly1305::{ChaCha20Poly1305, KeyInit, Nonce};
use folio_model::{HlcTimestamp, OpLogEntry, OpPayload, now_ms};
use folio_store::{StoreError, StudioStore};
use serde::{Deserialize, Serialize};
use thiserror::Error;

mod lan_secure;
mod lan_sync;
mod oplog;

pub use lan_secure::*;
pub use lan_sync::*;
pub use oplog::*;

#[derive(Debug, Error)]
pub enum SyncError {
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
    #[error("json error: {0}")]
    Json(#[from] serde_json::Error),
    #[error("store error: {0}")]
    Store(#[from] StoreError),
    #[error("corrupt op-log frame: {0}")]
    CorruptFrame(String),
}

pub type Result<T> = std::result::Result<T, SyncError>;

/// Wire message envelope for direct LAN P2P sync (TCP / `iroh` QUIC + `mdns-sd` transport).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum LanSyncMessage {
    /// First frame from the listener: a fresh nonce the peer must answer with its pairing proof.
    Challenge {
        nonce: String,
        /// The listener's one-time X25519 public key (hex), for the session's encryption keys.
        #[serde(default)]
        key: String,
        /// The listener's SPAKE2 message (hex), keyed by the pairing code.
        #[serde(default)]
        spake: String,
    },
    Hello {
        library_id: String,
        device_id: String,
        watermarks: Vec<(String, u64)>,
        /// Keyed BLAKE3 over the whole handshake with the key from SPAKE2, so it shows the
        /// sender typed the same pairing code without giving an eavesdropper a way to test
        /// guesses offline.
        #[serde(default)]
        proof: String,
        /// The puller's one-time X25519 public key (hex). Empty in the listener's reply.
        #[serde(default)]
        key: String,
        /// The puller's SPAKE2 message (hex). Empty in the listener's reply.
        #[serde(default)]
        spake: String,
        /// The puller's extension-log offsets. Present only from builds that read `opsx-`
        /// logs; a listener sends extension logs only to such a puller.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        ext_watermarks: Option<Vec<(String, u64)>>,
    },
    OpDelta {
        device_id: String,
        from_offset: u64,
        compressed_chunk: Vec<u8>,
        /// The chunk belongs to the device's extension log (`opsx-`), not its core log.
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        ext: bool,
    },
    BlobRequest {
        blake3: String,
        ext: String,
    },
    BlobResponse {
        blake3: String,
        ext: String,
        bytes: Vec<u8>,
    },
    /// The listener does not have the requested blob (or the request was not a valid blob key).
    BlobMissing {
        blake3: String,
    },
    Done,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct LanSyncSummary {
    pub remote_device_id: String,
    pub op_chunks_received: usize,
    pub ops_applied: usize,
    pub blobs_transferred: usize,
    /// Devices whose newer changes wait for a paper that hasn't synced here yet.
    #[serde(default)]
    pub held_logs: Vec<String>,
    /// Changes skipped because their paper still hadn't arrived after the hold limit.
    #[serde(default)]
    pub skipped_ops: usize,
}

/// Creates a pairing code (12 characters from a 32-letter alphabet, 60 bits) from the OS
/// random source. The listening device shows it; the desktop app clears it after one pairing.
///
/// The code never crosses the network in any form that can be checked offline: pairing runs
/// SPAKE2 (a password-authenticated key exchange), so each connection allows exactly one
/// online guess, and the desktop listener stops after five wrong ones.
pub fn new_pairing_code() -> String {
    const ALPHABET: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let mut bytes = [0u8; 12];
    getrandom::fill(&mut bytes).expect("OS random source unavailable");
    bytes
        .iter()
        .map(|b| ALPHABET[(*b as usize) % ALPHABET.len()] as char)
        .collect()
}

/// Creates a 24-character secret (120 bits) from the OS random source, for the browser
/// connector token that the user pastes into the extension once.
pub fn new_connector_token() -> String {
    const ALPHABET: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let mut bytes = [0u8; 24];
    getrandom::fill(&mut bytes).expect("OS random source unavailable");
    bytes
        .iter()
        .map(|b| ALPHABET[(*b as usize) % ALPHABET.len()] as char)
        .collect()
}

fn new_nonce() -> String {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).expect("OS random source unavailable");
    blake3::Hash::from(bytes).to_hex().to_string()
}

/// True for device ids that are safe to use in an op-log file name: 1 to 128 ASCII letters,
/// digits, `_`, `-` or `.`, not starting with `.`. Peers send device ids over the network, so
/// anything else (such as `../`) is refused before it reaches the file system.
pub fn is_valid_device_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 128
        && !id.starts_with('.')
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-' | b'.'))
}

/// True for a BLAKE3 blob key: 64 lowercase hex digits and a 1 to 8 character lowercase
/// alphanumeric extension.
pub fn is_valid_blob_key(hash: &str, ext: &str) -> bool {
    hash.len() == 64
        && hash.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
        && (1..=8).contains(&ext.len())
        && ext
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit())
}

fn denied(msg: &str) -> SyncError {
    SyncError::Io(std::io::Error::new(
        std::io::ErrorKind::PermissionDenied,
        msg.to_string(),
    ))
}

fn invalid(msg: &str) -> SyncError {
    SyncError::Io(std::io::Error::new(
        std::io::ErrorKind::InvalidData,
        msg.to_string(),
    ))
}

/// True when a LAN handshake failed because the peer gave a wrong pairing code or asked for
/// another library. Timeouts, dropped connections and garbage are not pairing attempts.
pub fn is_pairing_refusal(err: &SyncError) -> bool {
    matches!(err, SyncError::Io(e) if e.kind() == std::io::ErrorKind::PermissionDenied)
}

#[cfg(test)]
mod tests;
#[cfg(test)]
mod tests_ext;
#[cfg(test)]
mod tests_op_skip;
#[cfg(test)]
mod tests_purge;
#[cfg(test)]
mod tests_replay_lww;
