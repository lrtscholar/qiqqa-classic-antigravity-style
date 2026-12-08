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

/// Monotonic Hybrid Logical Clock generator for one local device actor.
#[derive(Debug, Clone)]
pub struct HlcClock {
    device_id: String,
    last_wall_ms: u64,
    counter: u16,
}

impl HlcClock {
    pub fn new(device_id: impl Into<String>) -> Self {
        Self {
            device_id: device_id.into(),
            last_wall_ms: 0,
            counter: 0,
        }
    }

    pub fn device_id(&self) -> &str {
        &self.device_id
    }

    /// Produces a strictly increasing HLC timestamp.
    pub fn tick(&mut self) -> HlcTimestamp {
        let physical = now_ms().max(0) as u64;
        if physical > self.last_wall_ms {
            self.last_wall_ms = physical;
            self.counter = 0;
        } else {
            self.counter = self.counter.saturating_add(1);
        }
        HlcTimestamp::new(self.last_wall_ms, self.counter, self.device_id.clone())
    }

    /// Merges an incoming remote HLC timestamp to preserve causal monotonicity.
    pub fn observe(&mut self, remote: &HlcTimestamp) {
        let physical = now_ms().max(0) as u64;
        let max_wall = physical.max(self.last_wall_ms).max(remote.wall_ms);
        if max_wall == self.last_wall_ms && max_wall == remote.wall_ms {
            self.counter = self.counter.max(remote.counter).saturating_add(1);
        } else if max_wall == self.last_wall_ms {
            self.counter = self.counter.saturating_add(1);
        } else if max_wall == remote.wall_ms {
            self.counter = remote.counter.saturating_add(1);
        } else {
            self.counter = 0;
        }
        self.last_wall_ms = max_wall;
    }
}

/// Length-prefixed zstd-compressed framing for append-only `ops/ops-<device_id>.zlog` files.
/// Frame format: `[u32_le payload_len][u32_le blake3_prefix_crc][zstd(json)]`.
#[derive(Debug, Clone)]
pub struct OpLogDir {
    ops_dir: PathBuf,
}

impl OpLogDir {
    pub fn open(portable_library_root: impl AsRef<Path>) -> Result<Self> {
        let ops_dir = portable_library_root.as_ref().join("ops");
        fs::create_dir_all(&ops_dir)?;
        Ok(Self { ops_dir })
    }

    pub fn path(&self) -> &Path {
        &self.ops_dir
    }

    pub fn device_log_path(&self, device_id: &str) -> PathBuf {
        self.ops_dir.join(format!("ops-{device_id}.zlog"))
    }

    /// Appends a batch of ops strictly to this device's own log file.
    pub fn append_batch(&self, device_id: &str, entries: &[OpLogEntry]) -> Result<u64> {
        if entries.is_empty() {
            return Ok(0);
        }
        let path = self.device_log_path(device_id);
        let json = serde_json::to_vec(entries)?;
        let compressed = zstd::encode_all(json.as_slice(), 3)?;
        let hash = blake3::hash(&compressed);
        let checksum = u32::from_le_bytes(hash.as_bytes()[0..4].try_into().unwrap());

        let mut file = OpenOptions::new().create(true).append(true).open(&path)?;
        file.write_all(&(compressed.len() as u32).to_le_bytes())?;
        file.write_all(&checksum.to_le_bytes())?;
        file.write_all(&compressed)?;
        file.sync_data()?;
        Ok(file.metadata()?.len())
    }

    /// Reads all valid frames from a log file starting at `from_offset`.
    /// Tolerates a trailing incomplete frame (e.g., partial cloud sync upload) gracefully.
    pub fn read_frames_from(
        &self,
        path: &Path,
        from_offset: u64,
    ) -> Result<(Vec<OpLogEntry>, u64)> {
        let mut file = File::open(path)?;
        let total_len = file.metadata()?.len();
        if from_offset >= total_len {
            return Ok((Vec::new(), from_offset));
        }
        file.seek(SeekFrom::Start(from_offset))?;
        let mut cursor = from_offset;
        let mut out = Vec::new();

        while cursor + 8 <= total_len {
            let mut hdr = [0u8; 8];
            file.read_exact(&mut hdr)?;
            let len = u32::from_le_bytes(hdr[0..4].try_into().unwrap()) as u64;
            let expected_crc = u32::from_le_bytes(hdr[4..8].try_into().unwrap());
            if cursor + 8 + len > total_len {
                // Partial cloud upload at EOF: stop cleanly and retry next poll.
                break;
            }
            let mut buf = vec![0u8; len as usize];
            file.read_exact(&mut buf)?;
            let actual_crc =
                u32::from_le_bytes(blake3::hash(&buf).as_bytes()[0..4].try_into().unwrap());
            if actual_crc != expected_crc {
                return Err(SyncError::CorruptFrame(format!(
                    "{} at offset {cursor}",
                    path.display()
                )));
            }
            let raw = zstd::decode_all(buf.as_slice())?;
            let batch: Vec<OpLogEntry> = serde_json::from_slice(&raw)?;
            out.extend(batch);
            cursor += 8 + len;
        }
        Ok((out, cursor))
    }

    /// Lists all `ops-<device_id>.zlog` files in the directory.
    pub fn list_device_logs(&self) -> Result<Vec<(String, PathBuf)>> {
        let mut out = Vec::new();
        for entry in fs::read_dir(&self.ops_dir)? {
            let entry = entry?;
            let path = entry.path();
            if let Some(name) = path.file_name().and_then(|s| s.to_str())
                && let Some(rest) = name.strip_prefix("ops-")
                && let Some(dev_id) = rest.strip_suffix(".zlog")
            {
                out.push((dev_id.to_string(), path));
            }
        }
        out.sort_by(|a, b| a.0.cmp(&b.0));
        Ok(out)
    }
}

/// Summary returned after replaying peer op-logs into local SQLite.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct SyncReport {
    pub devices_scanned: usize,
    pub ops_applied: usize,
    pub latest_hlc: Option<String>,
}

/// Replays all unread peer op-log frames in deterministic HLC order into `StudioStore`.
pub fn replay_ops_into_store(
    ops_dir: &OpLogDir,
    store: &StudioStore,
    clock: &mut HlcClock,
) -> Result<SyncReport> {
    let logs = ops_dir.list_device_logs()?;
    let mut all_ops: Vec<OpLogEntry> = Vec::new();
    let mut updated_watermarks: Vec<(String, u64, String)> = Vec::new();

    for (dev_id, path) in &logs {
        let (last_offset, last_hlc) = store.get_sync_watermark(dev_id)?;
        let (entries, new_offset) = ops_dir.read_frames_from(path, last_offset)?;
        if !entries.is_empty() {
            let max_hlc = entries
                .iter()
                .map(|e| e.hlc.to_sortable_string())
                .max()
                .unwrap_or(last_hlc);
            updated_watermarks.push((dev_id.clone(), new_offset, max_hlc));
            all_ops.extend(entries);
        }
    }

    // Total deterministic HLC order guarantees identical materialized state on every device.
    all_ops.sort_by(|a, b| a.hlc.cmp(&b.hlc));

    let mut latest_hlc = None;
    for op in &all_ops {
        clock.observe(&op.hlc);
        apply_op(store, op)?;
        latest_hlc = Some(op.hlc.to_sortable_string());
    }

    for (dev_id, offset, max_hlc) in updated_watermarks {
        store.set_sync_watermark(&dev_id, offset, &max_hlc)?;
    }

    Ok(SyncReport {
        devices_scanned: logs.len(),
        ops_applied: all_ops.len(),
        latest_hlc,
    })
}

fn apply_op(store: &StudioStore, op: &OpLogEntry) -> Result<()> {
    match &op.payload {
        OpPayload::UpsertDocument(doc) => store.upsert_document(doc)?,
        OpPayload::SoftDeleteDocument { doc_id } => {
            store.soft_delete_document(doc_id, &op.hlc.to_sortable_string())?;
        }
        OpPayload::AddTag {
            doc_id,
            name,
            kind,
            score,
        } => {
            store.add_document_tag(&op.library_id, doc_id, name, *kind, *score)?;
        }
        OpPayload::UpsertAnchor(a) => store.upsert_anchor(a)?,
        OpPayload::UpsertAnnotation(a) => store.upsert_annotation(a)?,
        OpPayload::UpsertPortal(p) => store.upsert_portal(p)?,
        OpPayload::UpsertNote(n) => store.upsert_note(n)?,
        OpPayload::UpsertCanvas(c) => store.upsert_canvas(c)?,
        OpPayload::UpsertGraphEdge(e) => store.upsert_graph_edge(e)?,
        OpPayload::UpsertSrsCard(c) => store.upsert_srs_card(c)?,
        OpPayload::RecordReviewLog(l) => store.insert_srs_review_log(l)?,
        OpPayload::UpsertCitationEdge(e) => store.upsert_citation_edge(e)?,
        OpPayload::RecordScreeningDecision(d) => store.upsert_review_decision(d)?,
    }
    Ok(())
}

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
    },
    OpDelta {
        device_id: String,
        from_offset: u64,
        compressed_chunk: Vec<u8>,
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
}

fn write_framed_msg<W: Write>(w: &mut W, msg: &LanSyncMessage) -> Result<()> {
    let payload = serde_json::to_vec(msg)?;
    let len = payload.len() as u32;
    w.write_all(&len.to_le_bytes())?;
    w.write_all(&payload)?;
    w.flush()?;
    Ok(())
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

/// How long one read or write may stall before a LAN session is dropped.
const LAN_IO_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(10);
/// Whole-handshake limit, so a peer that trickles bytes cannot hold the listener.
const LAN_HANDSHAKE_LIMIT: std::time::Duration = std::time::Duration::from_secs(20);
/// Whole-session limit once the handshake has passed.
const LAN_SESSION_LIMIT: std::time::Duration = std::time::Duration::from_secs(120);
/// Largest frame accepted before the peer has proved the pairing code.
const LAN_HANDSHAKE_FRAME_LIMIT: usize = 64 * 1024;
/// Largest frame accepted after the handshake.
const LAN_DATA_FRAME_LIMIT: usize = 64 * 1024 * 1024;
/// Most watermarks (device logs) a peer may list in its Hello.
const LAN_MAX_WATERMARKS: usize = 1_000;
/// Target size of one `OpDelta` chunk. JSON spells each byte as up to four characters, so
/// this keeps a chunk well under `LAN_DATA_FRAME_LIMIT`.
const LAN_OP_CHUNK_TARGET: usize = 12 * 1024 * 1024;

fn set_lan_timeouts(stream: &std::net::TcpStream) -> Result<()> {
    stream.set_read_timeout(Some(LAN_IO_TIMEOUT))?;
    stream.set_write_timeout(Some(LAN_IO_TIMEOUT))?;
    Ok(())
}

/// Socket reads and writes that fail once `deadline` has passed, whatever the per-call
/// timeout. Without it a peer that sends one byte every few seconds never times out.
struct DeadlineIo<'a> {
    stream: &'a std::net::TcpStream,
    deadline: std::time::Instant,
}

impl<'a> DeadlineIo<'a> {
    fn new(stream: &'a std::net::TcpStream, limit: std::time::Duration) -> Self {
        Self {
            stream,
            deadline: std::time::Instant::now() + limit,
        }
    }

    fn time_left(&self) -> std::io::Result<std::time::Duration> {
        let left = self
            .deadline
            .saturating_duration_since(std::time::Instant::now());
        if left.is_zero() {
            return Err(std::io::Error::new(
                std::io::ErrorKind::TimedOut,
                "LAN session took too long and was closed",
            ));
        }
        Ok(left.min(LAN_IO_TIMEOUT))
    }
}

impl Read for DeadlineIo<'_> {
    fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
        self.stream.set_read_timeout(Some(self.time_left()?))?;
        (&mut &*self.stream).read(buf)
    }
}

impl Write for DeadlineIo<'_> {
    fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
        self.stream.set_write_timeout(Some(self.time_left()?))?;
        (&mut &*self.stream).write(buf)
    }

    fn flush(&mut self) -> std::io::Result<()> {
        (&mut &*self.stream).flush()
    }
}

fn proofs_equal(a: &str, b: &str) -> bool {
    match (blake3::Hash::from_hex(a), blake3::Hash::from_hex(b)) {
        // blake3::Hash equality is constant-time.
        (Ok(x), Ok(y)) => x == y,
        _ => false,
    }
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

fn frame_checksum(bytes: &[u8]) -> u32 {
    u32::from_le_bytes(blake3::hash(bytes).as_bytes()[0..4].try_into().unwrap())
}

/// Splits `tail` (op-log bytes that start at a frame boundary) into runs of whole frames.
/// Each run holds at least one frame and stays under `target` bytes when frames allow.
/// Returns the runs and the length of the checked prefix. Stops at the first partial frame
/// or the first frame whose checksum does not match.
fn whole_frames(tail: &[u8], target: usize) -> (Vec<&[u8]>, usize, bool) {
    let mut runs = Vec::new();
    let (mut run_start, mut at) = (0usize, 0usize);
    let mut corrupt = false;
    while at + 8 <= tail.len() {
        let len = u32::from_le_bytes(tail[at..at + 4].try_into().unwrap()) as usize;
        let crc = u32::from_le_bytes(tail[at + 4..at + 8].try_into().unwrap());
        let Some(end) = (at + 8).checked_add(len).filter(|e| *e <= tail.len()) else {
            break;
        };
        if frame_checksum(&tail[at + 8..end]) != crc {
            corrupt = true;
            break;
        }
        if at > run_start && end - run_start > target {
            runs.push(&tail[run_start..at]);
            run_start = at;
        }
        at = end;
    }
    if at > run_start {
        runs.push(&tail[run_start..at]);
    }
    (runs, at, corrupt)
}

/// What both sides of one LAN session agree on before any library data moves.
struct Transcript<'a> {
    /// Key both sides got from SPAKE2 with the pairing code. It matches only when both typed
    /// the same code, and the messages on the wire give no way to test a guess offline.
    pake_key: [u8; 32],
    nonce: &'a str,
    library_id: &'a str,
    listener_key: &'a str,
    puller_key: &'a str,
    listener_spake: &'a str,
    puller_spake: &'a str,
}

const SPAKE_PULLER: &[u8] = b"folio-studio lan puller";
const SPAKE_LISTENER: &[u8] = b"folio-studio lan listener";

fn spake_password(code: &str) -> spake2::Password {
    let normalized = code.trim().to_uppercase().replace([' ', '-'], "");
    spake2::Password::new(normalized.as_bytes())
}

fn to_hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn from_hex(s: &str) -> Option<Vec<u8>> {
    if !s.len().is_multiple_of(2) || s.len() > 256 {
        return None;
    }
    (0..s.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(s.get(i..i + 2)?, 16).ok())
        .collect()
}

/// Finishes SPAKE2 with the peer's hex message. A malformed message is refused; a message
/// made with a different code still finishes, but yields a key whose proofs will not match.
fn finish_spake(state: spake2::Spake2<spake2::Ed25519Group>, their_hex: &str) -> Result<[u8; 32]> {
    let theirs = from_hex(their_hex).ok_or_else(|| invalid("LAN peer sent no pairing message"))?;
    let key = state
        .finish(&theirs)
        .map_err(|_| invalid("LAN peer sent a malformed pairing message"))?;
    Ok(blake3::derive_key("folio-studio lan pairing v4", &key))
}

impl Transcript<'_> {
    fn parts(&self) -> [&str; 6] {
        [
            self.nonce,
            self.library_id,
            self.listener_key,
            self.puller_key,
            self.listener_spake,
            self.puller_spake,
        ]
    }

    /// Proof that `device_id`, acting as `role`, holds the SPAKE2 key, and so typed the same
    /// pairing code. It covers the nonce and every key on the wire, so it cannot be replayed
    /// into another session, and a relay that swaps keys cannot reuse it.
    fn proof(&self, role: &str, device_id: &str) -> String {
        let mut h = blake3::Hasher::new_keyed(&self.pake_key);
        for part in [role, device_id].into_iter().chain(self.parts()) {
            h.update(&(part.len() as u64).to_le_bytes());
            h.update(part.as_bytes());
        }
        h.finalize().to_hex().to_string()
    }

    /// Per-direction ChaCha20-Poly1305 keys from the X25519 shared secret, the SPAKE2 key and
    /// the transcript: (listener to puller, puller to listener).
    fn session_keys(&self, shared: &[u8; 32]) -> ([u8; 32], [u8; 32]) {
        let derive = |dir: &str| {
            let mut h =
                blake3::Hasher::new_derive_key(&format!("folio-studio lan session v4 {dir}"));
            h.update(shared);
            h.update(&self.pake_key);
            for part in self.parts() {
                h.update(&(part.len() as u64).to_le_bytes());
                h.update(part.as_bytes());
            }
            *h.finalize().as_bytes()
        };
        (derive("listener-to-puller"), derive("puller-to-listener"))
    }
}

/// A fresh one-time X25519 key pair: (secret, public key as hex).
fn new_ephemeral_key() -> ([u8; 32], String) {
    let mut secret = [0u8; 32];
    getrandom::fill(&mut secret).expect("OS random source unavailable");
    let public = x25519_dalek::x25519(secret, x25519_dalek::X25519_BASEPOINT_BYTES);
    (secret, blake3::Hash::from(public).to_hex().to_string())
}

/// X25519 with a peer's hex public key. Refuses malformed keys and low-order points (an
/// all-zero shared secret), which would let a relay fix the session key.
fn shared_secret(secret: [u8; 32], their_hex: &str) -> Result<[u8; 32]> {
    let their = blake3::Hash::from_hex(their_hex)
        .map_err(|_| denied("LAN peer sent no valid session key"))?;
    let shared = x25519_dalek::x25519(secret, *their.as_bytes());
    if shared.iter().all(|b| *b == 0) {
        return Err(denied("LAN peer sent a weak session key"));
    }
    Ok(shared)
}

/// Encrypted, authenticated frames after the handshake. Each direction has its own key and
/// a message counter as nonce, so a frame that is changed, dropped, reordered or replayed
/// fails authentication.
struct SecureChannel<'a> {
    io: DeadlineIo<'a>,
    send: ChaCha20Poly1305,
    recv: ChaCha20Poly1305,
    sent: u64,
    received: u64,
}

fn counter_nonce(counter: u64) -> Nonce {
    let mut n = [0u8; 12];
    n[4..].copy_from_slice(&counter.to_le_bytes());
    Nonce::from(n)
}

impl<'a> SecureChannel<'a> {
    fn new(io: DeadlineIo<'a>, send_key: &[u8; 32], recv_key: &[u8; 32]) -> Self {
        Self {
            io,
            send: ChaCha20Poly1305::new(&(*send_key).into()),
            recv: ChaCha20Poly1305::new(&(*recv_key).into()),
            sent: 0,
            received: 0,
        }
    }

    fn send(&mut self, msg: &LanSyncMessage) -> Result<()> {
        let plain = serde_json::to_vec(msg)?;
        let sealed = self
            .send
            .encrypt(&counter_nonce(self.sent), plain.as_slice())
            .map_err(|_| invalid("could not encrypt a LAN frame"))?;
        self.sent += 1;
        let len = u32::try_from(sealed.len()).map_err(|_| invalid("LAN frame too large"))?;
        self.io.write_all(&len.to_le_bytes())?;
        self.io.write_all(&sealed)?;
        self.io.flush()?;
        Ok(())
    }

    fn recv(&mut self, limit: usize) -> Result<LanSyncMessage> {
        let sealed = read_raw_frame(&mut self.io, limit + 16)?;
        let plain = self
            .recv
            .decrypt(&counter_nonce(self.received), sealed.as_slice())
            .map_err(|_| invalid("a LAN frame failed authentication"))?;
        self.received += 1;
        Ok(serde_json::from_slice(&plain)?)
    }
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

/// Reads one length-prefixed JSON frame of at most `limit` bytes. Memory grows with the bytes
/// that actually arrive, so a peer cannot make us allocate by claiming a large length.
fn read_framed_msg<R: Read>(r: &mut R, limit: usize) -> Result<LanSyncMessage> {
    Ok(serde_json::from_slice(&read_raw_frame(r, limit)?)?)
}

fn read_raw_frame<R: Read>(r: &mut R, limit: usize) -> Result<Vec<u8>> {
    let mut len_buf = [0u8; 4];
    r.read_exact(&mut len_buf)?;
    let len = u32::from_le_bytes(len_buf) as usize;
    if len > limit {
        return Err(invalid(&format!(
            "LAN sync frame of {len} bytes exceeds the {limit}-byte limit"
        )));
    }
    let mut payload = Vec::with_capacity(len.min(64 * 1024));
    r.take(len as u64).read_to_end(&mut payload)?;
    if payload.len() != len {
        return Err(SyncError::Io(std::io::Error::new(
            std::io::ErrorKind::UnexpectedEof,
            "LAN peer closed the connection mid-frame",
        )));
    }
    Ok(payload)
}

/// Serves a single authenticated Local LAN P2P sync session over TCP:
/// sends missing op-log tail bytes (`ops-<device>.zlog`) and requested BLAKE3 CAS blobs.
pub fn serve_lan_sync_once(
    listener: &std::net::TcpListener,
    library_id: &str,
    pairing_code: &str,
    local_device_id: &str,
    ops_dir: &OpLogDir,
    cas: &folio_store::BlobCas,
) -> Result<String> {
    let (stream, _addr) = listener.accept()?;
    serve_lan_sync_stream(
        stream,
        library_id,
        pairing_code,
        local_device_id,
        ops_dir,
        cas,
    )
}

/// A LAN peer that has proved it knows the pairing code, with the session's keys.
pub struct LanPeerHello {
    pub remote_device_id: String,
    pub watermarks: Vec<(String, u64)>,
    send_key: [u8; 32],
    recv_key: [u8; 32],
}

impl std::fmt::Debug for LanPeerHello {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("LanPeerHello")
            .field("remote_device_id", &self.remote_device_id)
            .field("watermarks", &self.watermarks)
            .finish_non_exhaustive()
    }
}

/// Listener side of the pairing handshake. Run it before taking any app-wide lock: it only
/// touches the socket, has per-frame timeouts and an overall deadline, reads at most 1 MB,
/// and sends nothing from the library.
pub fn lan_server_handshake(
    stream: &mut std::net::TcpStream,
    library_id: &str,
    pairing_code: &str,
    local_device_id: &str,
) -> Result<LanPeerHello> {
    handshake_within(
        stream,
        library_id,
        pairing_code,
        local_device_id,
        LAN_HANDSHAKE_LIMIT,
    )
}

fn handshake_within(
    stream: &mut std::net::TcpStream,
    library_id: &str,
    pairing_code: &str,
    local_device_id: &str,
    limit: std::time::Duration,
) -> Result<LanPeerHello> {
    set_lan_timeouts(stream)?;
    let mut io = DeadlineIo::new(stream, limit);
    let nonce = new_nonce();
    let (secret, listener_key) = new_ephemeral_key();
    let (spake, listener_spake) = spake2::Spake2::<spake2::Ed25519Group>::start_b(
        &spake_password(pairing_code),
        &spake2::Identity::new(SPAKE_PULLER),
        &spake2::Identity::new(SPAKE_LISTENER),
    );
    let listener_spake = to_hex(&listener_spake);
    write_framed_msg(
        &mut io,
        &LanSyncMessage::Challenge {
            nonce: nonce.clone(),
            key: listener_key.clone(),
            spake: listener_spake.clone(),
        },
    )?;
    let (remote_dev, peer_watermarks, (to_puller, to_listener), listener_proof) =
        match read_framed_msg(&mut io, LAN_HANDSHAKE_FRAME_LIMIT)? {
            LanSyncMessage::Hello {
                library_id: peer_library,
                device_id,
                watermarks,
                proof,
                key: puller_key,
                spake: puller_spake,
            } => {
                // Shape checks come first and say nothing about the code.
                if !is_valid_device_id(&device_id) || watermarks.len() > LAN_MAX_WATERMARKS {
                    return Err(invalid("LAN peer sent a malformed Hello"));
                }
                if peer_library != library_id {
                    return Err(denied("LAN peer asked for a different library"));
                }
                let transcript = Transcript {
                    pake_key: finish_spake(spake, &puller_spake)?,
                    nonce: &nonce,
                    library_id,
                    listener_key: &listener_key,
                    puller_key: &puller_key,
                    listener_spake: &listener_spake,
                    puller_spake: &puller_spake,
                };
                if !proofs_equal(&proof, &transcript.proof("puller", &device_id)) {
                    return Err(denied("LAN peer did not give the right pairing code"));
                }
                let shared = shared_secret(secret, &puller_key)?;
                (
                    device_id,
                    watermarks,
                    transcript.session_keys(&shared),
                    transcript.proof("listener", local_device_id),
                )
            }
            _ => return Err(invalid("expected Hello frame")),
        };
    // Prove the code back, so the pulling device knows it is not talking to an impostor.
    write_framed_msg(
        &mut io,
        &LanSyncMessage::Hello {
            library_id: library_id.to_string(),
            device_id: local_device_id.to_string(),
            watermarks: Vec::new(),
            proof: listener_proof,
            key: String::new(),
            spake: String::new(),
        },
    )?;
    Ok(LanPeerHello {
        remote_device_id: remote_dev,
        watermarks: peer_watermarks,
        send_key: to_puller,
        recv_key: to_listener,
    })
}

/// Serves an already-accepted LAN peer: handshake, then op-log tails and requested blobs.
pub fn serve_lan_sync_stream(
    mut stream: std::net::TcpStream,
    library_id: &str,
    pairing_code: &str,
    local_device_id: &str,
    ops_dir: &OpLogDir,
    cas: &folio_store::BlobCas,
) -> Result<String> {
    let hello = lan_server_handshake(&mut stream, library_id, pairing_code, local_device_id)?;
    serve_lan_sync_after_handshake(stream, hello, ops_dir, cas)
}

/// Sends op-log tails and requested blobs to a peer that passed `lan_server_handshake`.
pub fn serve_lan_sync_after_handshake(
    stream: std::net::TcpStream,
    hello: LanPeerHello,
    ops_dir: &OpLogDir,
    cas: &folio_store::BlobCas,
) -> Result<String> {
    set_lan_timeouts(&stream)?;
    let mut io = SecureChannel::new(
        DeadlineIo::new(&stream, LAN_SESSION_LIMIT),
        &hello.send_key,
        &hello.recv_key,
    );
    let remote_dev = hello.remote_device_id;
    let wm_map: std::collections::HashMap<String, u64> = hello.watermarks.into_iter().collect();

    // Send each local device log beyond the peer's offset, in runs of whole, checked frames.
    for (dev_id, path) in ops_dir.list_device_logs()? {
        if !is_valid_device_id(&dev_id) {
            continue;
        }
        let from_off = wm_map.get(&dev_id).copied().unwrap_or(0);
        let raw = fs::read(&path)?;
        let Some(tail) = usize::try_from(from_off).ok().and_then(|o| raw.get(o..)) else {
            continue;
        };
        let mut offset = from_off;
        for run in whole_frames(tail, LAN_OP_CHUNK_TARGET).0 {
            io.send(&LanSyncMessage::OpDelta {
                device_id: dev_id.clone(),
                from_offset: offset,
                compressed_chunk: run.to_vec(),
            })?;
            offset += run.len() as u64;
        }
    }
    io.send(&LanSyncMessage::Done)?;

    // Fulfill follow-up CAS blob requests until Done. Every request gets an answer.
    while let LanSyncMessage::BlobRequest { blake3, ext } = io.recv(LAN_HANDSHAKE_FRAME_LIMIT)? {
        let found = is_valid_blob_key(&blake3, &ext)
            .then(|| cas.get_verified(&blake3, &ext).ok())
            .flatten();
        let reply = match found {
            Some(bytes) => LanSyncMessage::BlobResponse { blake3, ext, bytes },
            None => LanSyncMessage::BlobMissing { blake3 },
        };
        io.send(&reply)?;
    }
    Ok(remote_dev)
}

/// Connects to a Local LAN peer over TCP, fetches unseen op-log delta chunks, replays them
/// deterministically into `store`, and pulls any missing BLAKE3 CAS blobs.
///
/// Everything the listener sends is checked before it touches disk: device ids must be plain
/// names, op chunks must be whole frames with matching checksums, and a blob is stored only
/// when its bytes hash to the key that was asked for.
#[allow(clippy::too_many_arguments)]
pub fn sync_with_lan_peer(
    peer_addr: std::net::SocketAddr,
    library_id: &str,
    pairing_code: &str,
    local_ops: &OpLogDir,
    store: &StudioStore,
    cas: &folio_store::BlobCas,
    clock: &mut HlcClock,
    missing_blobs: &[(String, String)],
) -> Result<LanSyncSummary> {
    let stream = std::net::TcpStream::connect_timeout(&peer_addr, LAN_IO_TIMEOUT)?;
    set_lan_timeouts(&stream)?;
    let mut io = DeadlineIo::new(&stream, LAN_HANDSHAKE_LIMIT + LAN_SESSION_LIMIT);

    let mut watermarks = Vec::new();
    for (dev_id, _) in local_ops.list_device_logs()? {
        let (off, _) = store.get_sync_watermark(&dev_id)?;
        watermarks.push((dev_id, off));
    }

    let (nonce, listener_key, listener_spake) =
        match read_framed_msg(&mut io, LAN_HANDSHAKE_FRAME_LIMIT)? {
            LanSyncMessage::Challenge { nonce, key, spake } => (nonce, key, spake),
            _ => return Err(denied("LAN peer did not start with a pairing challenge")),
        };
    let (secret, puller_key) = new_ephemeral_key();
    let shared = shared_secret(secret, &listener_key)?;
    let (spake, puller_spake) = spake2::Spake2::<spake2::Ed25519Group>::start_a(
        &spake_password(pairing_code),
        &spake2::Identity::new(SPAKE_PULLER),
        &spake2::Identity::new(SPAKE_LISTENER),
    );
    let puller_spake = to_hex(&puller_spake);
    let pake_key = finish_spake(spake, &listener_spake)
        .map_err(|_| denied("LAN peer sent no valid pairing message"))?;
    let transcript = Transcript {
        pake_key,
        nonce: &nonce,
        library_id,
        listener_key: &listener_key,
        puller_key: &puller_key,
        listener_spake: &listener_spake,
        puller_spake: &puller_spake,
    };
    let device_id = clock.device_id().to_string();
    write_framed_msg(
        &mut io,
        &LanSyncMessage::Hello {
            library_id: library_id.to_string(),
            proof: transcript.proof("puller", &device_id),
            device_id,
            watermarks,
            key: puller_key.clone(),
            spake: puller_spake.clone(),
        },
    )?;

    let mut summary = LanSyncSummary::default();
    match read_framed_msg(&mut io, LAN_HANDSHAKE_FRAME_LIMIT)? {
        LanSyncMessage::Hello {
            library_id: peer_library,
            device_id: peer_device,
            proof,
            ..
        } => {
            if peer_library != library_id
                || !is_valid_device_id(&peer_device)
                || !proofs_equal(&proof, &transcript.proof("listener", &peer_device))
            {
                return Err(denied("LAN peer could not prove the pairing code"));
            }
            summary.remote_device_id = peer_device;
        }
        _ => return Err(denied("LAN peer refused the pairing code or library")),
    }
    let (to_puller, to_listener) = transcript.session_keys(&shared);
    let mut io = SecureChannel::new(io, &to_listener, &to_puller);

    // Receive op-log tails and append only whole, checksummed frames to each device log.
    loop {
        match io.recv(LAN_DATA_FRAME_LIMIT)? {
            LanSyncMessage::OpDelta {
                device_id,
                from_offset,
                compressed_chunk,
            } => {
                if !is_valid_device_id(&device_id) {
                    return Err(invalid("LAN peer sent an op-log with an unsafe device id"));
                }
                let (_, valid_len, corrupt) = whole_frames(&compressed_chunk, usize::MAX);
                if corrupt {
                    return Err(SyncError::CorruptFrame(format!(
                        "LAN peer sent a damaged op-log chunk for {device_id}"
                    )));
                }
                let target_path = local_ops.device_log_path(&device_id);
                let existing_len = fs::metadata(&target_path).map(|m| m.len()).unwrap_or(0);
                if from_offset <= existing_len {
                    let skip = usize::try_from(existing_len - from_offset).unwrap_or(usize::MAX);
                    if skip < valid_len {
                        let mut f = OpenOptions::new()
                            .create(true)
                            .append(true)
                            .open(&target_path)?;
                        f.write_all(&compressed_chunk[skip..valid_len])?;
                        f.sync_data()?;
                        summary.op_chunks_received += 1;
                    }
                }
            }
            LanSyncMessage::Done => break,
            _ => return Err(invalid("LAN peer sent an unexpected frame")),
        }
    }

    // Apply the received changes, then fetch every document file this library now lacks.
    let rep = replay_ops_into_store(local_ops, store, clock)?;
    summary.ops_applied = rep.ops_applied;
    let mut wanted: Vec<(String, String)> = missing_blobs.to_vec();
    for (hash, kind) in store.list_content_hashes(library_id)? {
        let ext = if kind.starts_with("epub") {
            "epub"
        } else {
            "pdf"
        };
        if kind != "vanilla" && !wanted.iter().any(|(h, _)| *h == hash) {
            wanted.push((hash, ext.to_string()));
        }
    }
    for (hash, ext) in &wanted {
        // Hashes come from synced records, so a peer could plant a path here; skip those.
        if !is_valid_blob_key(hash, ext) || cas.blob_path(hash, ext).is_file() {
            continue;
        }
        io.send(&LanSyncMessage::BlobRequest {
            blake3: hash.clone(),
            ext: ext.clone(),
        })?;
        match io.recv(LAN_DATA_FRAME_LIMIT)? {
            LanSyncMessage::BlobResponse {
                blake3: resp_hash,
                ext: resp_ext,
                bytes,
            } => {
                // Store only what was asked for, under the name we chose.
                if resp_hash == *hash
                    && resp_ext == *ext
                    && blake3::hash(&bytes).to_hex().as_str() == hash
                {
                    cas.put_bytes(&bytes, ext)?;
                    summary.blobs_transferred += 1;
                }
            }
            LanSyncMessage::BlobMissing { .. } => {}
            _ => return Err(invalid("LAN peer sent an unexpected frame")),
        }
    }
    io.send(&LanSyncMessage::Done)?;
    Ok(summary)
}

#[cfg(test)]
mod tests {
    use super::*;
    use folio_model::{DocKind, Document, TagKind};

    #[test]
    fn two_offline_devices_converge_without_conflicts() {
        let shared = tempfile::tempdir().unwrap();
        let ops = OpLogDir::open(shared.path()).unwrap();

        let mut clock_a = HlcClock::new("DEV_WIN");
        let mut clock_b = HlcClock::new("DEV_MAC");

        let mut doc = Document::new_minimal("lib1", DocKind::EpubReflow, "Original Title");
        let doc_id = doc.id.clone();

        // Device A adds document and tag while offline
        let dev_a = clock_a.device_id().to_string();
        ops.append_batch(
            &dev_a,
            &[
                OpLogEntry {
                    hlc: clock_a.tick(),
                    library_id: "lib1".into(),
                    payload: OpPayload::UpsertDocument(Box::new(doc.clone())),
                },
                OpLogEntry {
                    hlc: clock_a.tick(),
                    library_id: "lib1".into(),
                    payload: OpPayload::AddTag {
                        doc_id: doc_id.clone(),
                        name: "spaced-repetition".into(),
                        kind: TagKind::Manual,
                        score: 1.0,
                    },
                },
            ],
        )
        .unwrap();

        // Device B concurrently updates title and adds a second tag
        doc.title = "Updated Title on Mac".into();
        let hlc_b1 = HlcTimestamp::new(now_ms() as u64 + 50, 0, "DEV_MAC");
        let hlc_b2 = HlcTimestamp::new(now_ms() as u64 + 50, 1, "DEV_MAC");
        ops.append_batch(
            clock_b.device_id(),
            &[
                OpLogEntry {
                    hlc: hlc_b1,
                    library_id: "lib1".into(),
                    payload: OpPayload::UpsertDocument(Box::new(doc)),
                },
                OpLogEntry {
                    hlc: hlc_b2,
                    library_id: "lib1".into(),
                    payload: OpPayload::AddTag {
                        doc_id: doc_id.clone(),
                        name: "fsrs".into(),
                        kind: TagKind::Manual,
                        score: 1.0,
                    },
                },
            ],
        )
        .unwrap();

        // Both devices materialize independently into local SQLite caches
        let store_a = StudioStore::open_in_memory().unwrap();
        let store_b = StudioStore::open_in_memory().unwrap();
        let rep_a = replay_ops_into_store(&ops, &store_a, &mut clock_a).unwrap();
        let rep_b = replay_ops_into_store(&ops, &store_b, &mut clock_b).unwrap();

        assert_eq!(rep_a.ops_applied, 4);
        assert_eq!(rep_b.ops_applied, 4);

        let da = store_a.get_document(&doc_id).unwrap().unwrap();
        let db = store_b.get_document(&doc_id).unwrap().unwrap();
        assert_eq!(da.title, "Updated Title on Mac");
        assert_eq!(da.title, db.title);
        assert_eq!(store_a.list_document_tags(&doc_id).unwrap().len(), 2);
        assert_eq!(store_b.list_document_tags(&doc_id).unwrap().len(), 2);
    }

    #[test]
    fn live_tcp_lan_sync_transfers_ops_and_verified_cas_blobs() {
        let dir_server = tempfile::tempdir().unwrap();
        let dir_client = tempfile::tempdir().unwrap();

        let srv_ops = OpLogDir::open(dir_server.path()).unwrap();
        let srv_cas = folio_store::BlobCas::open(dir_server.path()).unwrap();
        let (pdf_hash, _) = srv_cas
            .put_bytes(b"%PDF-1.7 live LAN sync verified payload", "pdf")
            .unwrap();

        let mut srv_clock = HlcClock::new("DEV_WIN_DESKTOP");
        let mut doc = Document::new_minimal("lib-lan", DocKind::Pdf, "LAN Synced Paper");
        doc.content_blake3 = Some(pdf_hash.clone());
        let doc_id = doc.id.clone();
        let sdev = srv_clock.device_id().to_string();
        srv_ops
            .append_batch(
                &sdev,
                &[OpLogEntry {
                    hlc: srv_clock.tick(),
                    library_id: "lib-lan".into(),
                    payload: OpPayload::UpsertDocument(Box::new(doc)),
                }],
            )
            .unwrap();

        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let srv_root = dir_server.path().to_path_buf();
        let handle = std::thread::spawn(move || {
            let ops = OpLogDir::open(&srv_root).unwrap();
            let cas = folio_store::BlobCas::open(&srv_root).unwrap();
            serve_lan_sync_once(
                &listener,
                "lib-lan",
                "K7Q2-M9XP",
                "DEV_WIN_DESKTOP",
                &ops,
                &cas,
            )
            .unwrap()
        });

        let cli_ops = OpLogDir::open(dir_client.path()).unwrap();
        let cli_cas = folio_store::BlobCas::open(dir_client.path()).unwrap();
        let cli_store = StudioStore::open_in_memory().unwrap();
        let mut cli_clock = HlcClock::new("DEV_MAC_STUDIO");

        let summary = sync_with_lan_peer(
            addr,
            "lib-lan",
            "k7q2m9xp", // case and dashes do not matter
            &cli_ops,
            &cli_store,
            &cli_cas,
            &mut cli_clock,
            &[], // the PDF is found from the synced document record, not passed in
        )
        .unwrap();

        assert_eq!(handle.join().unwrap(), "DEV_MAC_STUDIO");
        assert_eq!(summary.remote_device_id, "DEV_WIN_DESKTOP");
        assert_eq!(summary.ops_applied, 1);
        assert_eq!(summary.blobs_transferred, 1);
        assert_eq!(
            cli_store.get_document(&doc_id).unwrap().unwrap().title,
            "LAN Synced Paper"
        );
        let bytes = cli_cas.get_verified(&pdf_hash, "pdf").unwrap();
        assert_eq!(bytes, b"%PDF-1.7 live LAN sync verified payload");
    }

    #[test]
    fn lan_sync_refuses_wrong_pairing_code_and_other_libraries() {
        for (code, lib) in [("WRONG123", "lib-lan"), ("K7Q2M9XP", "lib-other")] {
            let dir_server = tempfile::tempdir().unwrap();
            let dir_client = tempfile::tempdir().unwrap();
            let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
            let addr = listener.local_addr().unwrap();
            let srv_root = dir_server.path().to_path_buf();
            let handle = std::thread::spawn(move || {
                let ops = OpLogDir::open(&srv_root).unwrap();
                let cas = folio_store::BlobCas::open(&srv_root).unwrap();
                serve_lan_sync_once(&listener, "lib-lan", "K7Q2M9XP", "DEV_A", &ops, &cas)
            });
            let cli_ops = OpLogDir::open(dir_client.path()).unwrap();
            let cli_cas = folio_store::BlobCas::open(dir_client.path()).unwrap();
            let cli_store = StudioStore::open_in_memory().unwrap();
            let mut cli_clock = HlcClock::new("DEV_B");
            let res = sync_with_lan_peer(
                addr,
                lib,
                code,
                &cli_ops,
                &cli_store,
                &cli_cas,
                &mut cli_clock,
                &[],
            );
            assert!(
                res.is_err(),
                "client must not get data with code {code} / {lib}"
            );
            let server_err = handle.join().unwrap().unwrap_err();
            assert!(is_pairing_refusal(&server_err), "{server_err}");
        }
    }

    #[test]
    fn pairing_codes_are_12_chars_and_differ() {
        let a = new_pairing_code();
        let b = new_pairing_code();
        assert_eq!(a.len(), 12);
        assert_ne!(a, b);
    }

    #[test]
    fn listener_gives_up_on_a_silent_peer_within_the_io_timeout() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        // Connects and then says nothing at all.
        let silent = std::thread::spawn(move || {
            let s = std::net::TcpStream::connect(addr).unwrap();
            std::thread::sleep(LAN_IO_TIMEOUT + std::time::Duration::from_secs(3));
            drop(s);
        });
        let (mut stream, _) = listener.accept().unwrap();
        let started = std::time::Instant::now();
        let res = lan_server_handshake(&mut stream, "lib-lan", "ABCDEFGHJKLM", "DEV_A");
        let err = res.expect_err("a silent peer must not complete the handshake");
        assert!(
            !is_pairing_refusal(&err),
            "a silent peer is not a pairing attempt: {err}"
        );
        let waited = started.elapsed();
        assert!(
            waited <= LAN_IO_TIMEOUT + std::time::Duration::from_secs(2),
            "waited {waited:?}"
        );
        silent.join().unwrap();
    }

    #[test]
    fn puller_rejects_a_listener_that_does_not_know_the_code() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let handle = std::thread::spawn(move || {
            let (mut s, _) = listener.accept().unwrap();
            write_framed_msg(
                &mut s,
                &LanSyncMessage::Challenge {
                    nonce: "00".repeat(32),
                    key: new_ephemeral_key().1,
                    // A real SPAKE2 message, but made with a code the impostor guessed.
                    spake: listener_spake_msg("WRONGCODE123").1,
                },
            )
            .unwrap();
            let _ = read_framed_msg(&mut s, LAN_DATA_FRAME_LIMIT);
            let _ = write_framed_msg(
                &mut s,
                &LanSyncMessage::Hello {
                    library_id: "lib-lan".into(),
                    device_id: "IMPOSTOR".into(),
                    watermarks: Vec::new(),
                    proof: String::new(),
                    key: String::new(),
                    spake: String::new(),
                },
            );
        });
        let dir = tempfile::tempdir().unwrap();
        let ops = OpLogDir::open(dir.path()).unwrap();
        let cas = folio_store::BlobCas::open(dir.path()).unwrap();
        let store = StudioStore::open_in_memory().unwrap();
        let mut clock = HlcClock::new("DEV_B");
        let res = sync_with_lan_peer(
            addr,
            "lib-lan",
            "ABCDEFGHJKLM",
            &ops,
            &store,
            &cas,
            &mut clock,
            &[],
        );
        assert!(res.is_err());
        assert!(ops.list_device_logs().unwrap().is_empty());
        handle.join().unwrap();
    }

    // ---- Hostile-peer, limit and fuzz tests -------------------------------------------------

    fn listener_spake_msg(code: &str) -> (spake2::Spake2<spake2::Ed25519Group>, String) {
        let (state, msg) = spake2::Spake2::<spake2::Ed25519Group>::start_b(
            &spake_password(code),
            &spake2::Identity::new(SPAKE_PULLER),
            &spake2::Identity::new(SPAKE_LISTENER),
        );
        (state, to_hex(&msg))
    }

    #[test]
    fn spake2_keys_match_only_for_the_same_code() {
        for (listener_code, puller_code, same) in [
            ("K7Q2M9XPABCD", "k7q2-m9xp-abcd", true),
            ("K7Q2M9XPABCD", "K7Q2M9XPABCE", false),
        ] {
            let (listener, listener_msg) = listener_spake_msg(listener_code);
            let (puller, puller_msg) = spake2::Spake2::<spake2::Ed25519Group>::start_a(
                &spake_password(puller_code),
                &spake2::Identity::new(SPAKE_PULLER),
                &spake2::Identity::new(SPAKE_LISTENER),
            );
            let a = finish_spake(listener, &to_hex(&puller_msg)).unwrap();
            let b = finish_spake(puller, &listener_msg).unwrap();
            assert_eq!(a == b, same, "{listener_code} vs {puller_code}");
        }
        // The wire never carries anything derived from the code alone.
        let (_, msg1) = listener_spake_msg(CODE);
        let (_, msg2) = listener_spake_msg(CODE);
        assert_ne!(msg1, msg2, "SPAKE2 messages are randomised per session");
        assert!(from_hex("zz").is_none() && from_hex("abc").is_none());
        assert_eq!(from_hex("00ff").unwrap(), vec![0, 255]);
    }

    const CODE: &str = "K7Q2M9XPABCD";

    /// Tiny deterministic generator, so fuzz failures can be replayed.
    struct XorShift(u64);
    impl XorShift {
        fn next(&mut self) -> u64 {
            self.0 ^= self.0 << 13;
            self.0 ^= self.0 >> 7;
            self.0 ^= self.0 << 17;
            self.0
        }
        fn bytes(&mut self, n: usize) -> Vec<u8> {
            (0..n).map(|_| self.next() as u8).collect()
        }
    }

    fn client_parts() -> (
        tempfile::TempDir,
        OpLogDir,
        folio_store::BlobCas,
        StudioStore,
    ) {
        let dir = tempfile::tempdir().unwrap();
        let ops = OpLogDir::open(dir.path()).unwrap();
        let cas = folio_store::BlobCas::open(dir.path()).unwrap();
        (dir, ops, cas, StudioStore::open_in_memory().unwrap())
    }

    /// Runs `script` as a listener that knows the pairing code (so the puller trusts it) but
    /// then misbehaves. Returns the puller's result.
    fn sync_against_fake_listener<F>(script: F) -> (Result<LanSyncSummary>, tempfile::TempDir)
    where
        F: FnOnce(&mut SecureChannel) + Send + 'static,
    {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let server = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let hello = lan_server_handshake(&mut stream, "lib-lan", CODE, "DEV_EVIL").unwrap();
            let mut ch = SecureChannel::new(
                DeadlineIo::new(&stream, LAN_SESSION_LIMIT),
                &hello.send_key,
                &hello.recv_key,
            );
            script(&mut ch);
        });
        let (dir, ops, cas, store) = client_parts();
        let mut clock = HlcClock::new("DEV_B");
        let res = sync_with_lan_peer(addr, "lib-lan", CODE, &ops, &store, &cas, &mut clock, &[]);
        server.join().unwrap();
        (res, dir)
    }

    /// One valid op-log frame holding a PDF document whose file has `content_hash`.
    fn op_frame_with_pdf(content_hash: &str) -> Vec<u8> {
        let dir = tempfile::tempdir().unwrap();
        let ops = OpLogDir::open(dir.path()).unwrap();
        let mut clock = HlcClock::new("DEV_EVIL");
        let mut doc = Document::new_minimal("lib-lan", DocKind::Pdf, "Bait");
        doc.content_blake3 = Some(content_hash.to_string());
        ops.append_batch(
            "DEV_EVIL",
            &[OpLogEntry {
                hlc: clock.tick(),
                library_id: "lib-lan".into(),
                payload: OpPayload::UpsertDocument(Box::new(doc)),
            }],
        )
        .unwrap();
        fs::read(ops.device_log_path("DEV_EVIL")).unwrap()
    }

    fn files_under(root: &Path) -> Vec<PathBuf> {
        let mut out = Vec::new();
        let mut stack = vec![root.to_path_buf()];
        while let Some(d) = stack.pop() {
            for e in fs::read_dir(&d).unwrap().flatten() {
                let p = e.path();
                if p.is_dir() {
                    stack.push(p);
                } else {
                    out.push(p);
                }
            }
        }
        out
    }

    #[test]
    fn pre_pairing_frames_over_64_kb_are_refused_without_reading_them() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let client = std::thread::spawn(move || {
            let mut s = std::net::TcpStream::connect(addr).unwrap();
            let _ = read_framed_msg(&mut s, LAN_HANDSHAKE_FRAME_LIMIT);
            // Claims a 60 MB Hello and sends nothing else.
            s.write_all(&(60u32 * 1024 * 1024).to_le_bytes()).unwrap();
            std::thread::sleep(std::time::Duration::from_millis(500));
        });
        let (mut stream, _) = listener.accept().unwrap();
        let started = std::time::Instant::now();
        let err = lan_server_handshake(&mut stream, "lib-lan", CODE, "DEV_A").unwrap_err();
        assert!(started.elapsed() < std::time::Duration::from_secs(2));
        assert!(!is_pairing_refusal(&err), "{err}");
        assert!(err.to_string().contains("limit"), "{err}");
        client.join().unwrap();
    }

    #[test]
    fn a_peer_that_trickles_its_hello_is_cut_off_at_the_handshake_deadline() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let client = std::thread::spawn(move || {
            let mut s = std::net::TcpStream::connect(addr).unwrap();
            let _ = read_framed_msg(&mut s, LAN_HANDSHAKE_FRAME_LIMIT);
            let _ = s.write_all(&1000u32.to_le_bytes());
            // One byte every 300 ms: every read succeeds, so only the deadline stops it.
            for _ in 0..40 {
                if s.write_all(b" ").is_err() {
                    break;
                }
                std::thread::sleep(std::time::Duration::from_millis(300));
            }
        });
        let (mut stream, _) = listener.accept().unwrap();
        let started = std::time::Instant::now();
        let err = handshake_within(
            &mut stream,
            "lib-lan",
            CODE,
            "DEV_A",
            std::time::Duration::from_secs(2),
        )
        .unwrap_err();
        assert!(started.elapsed() < std::time::Duration::from_secs(4));
        assert!(!is_pairing_refusal(&err), "{err}");
        let _ = client.join();
    }

    #[test]
    fn a_hello_replayed_into_a_new_session_is_refused() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let server = std::thread::spawn(move || {
            (0..2)
                .map(|_| {
                    let (mut s, _) = listener.accept().unwrap();
                    lan_server_handshake(&mut s, "lib-lan", CODE, "DEV_A")
                })
                .collect::<Vec<_>>()
        });
        // Session 1: a genuine puller's Hello, recorded by an eavesdropper and never delivered.
        let mut first = std::net::TcpStream::connect(addr).unwrap();
        let LanSyncMessage::Challenge { nonce, key, spake } =
            read_framed_msg(&mut first, LAN_HANDSHAKE_FRAME_LIMIT).unwrap()
        else {
            panic!("expected a challenge")
        };
        let (_, puller_key) = new_ephemeral_key();
        let (state, puller_spake) = spake2::Spake2::<spake2::Ed25519Group>::start_a(
            &spake_password(CODE),
            &spake2::Identity::new(SPAKE_PULLER),
            &spake2::Identity::new(SPAKE_LISTENER),
        );
        let puller_spake = to_hex(&puller_spake);
        let t = Transcript {
            pake_key: finish_spake(state, &spake).unwrap(),
            nonce: &nonce,
            library_id: "lib-lan",
            listener_key: &key,
            puller_key: &puller_key,
            listener_spake: &spake,
            puller_spake: &puller_spake,
        };
        let recorded = LanSyncMessage::Hello {
            library_id: "lib-lan".into(),
            device_id: "DEV_B".into(),
            watermarks: Vec::new(),
            proof: t.proof("puller", "DEV_B"),
            key: puller_key,
            spake: puller_spake,
        };
        drop(first);
        // Session 2: the attacker replays it against a fresh challenge.
        let mut second = std::net::TcpStream::connect(addr).unwrap();
        let _ = read_framed_msg(&mut second, LAN_HANDSHAKE_FRAME_LIMIT).unwrap();
        write_framed_msg(&mut second, &recorded).unwrap();
        let results = server.join().unwrap();
        let replay_err = results[1].as_ref().unwrap_err();
        assert!(is_pairing_refusal(replay_err), "{replay_err}");
    }

    #[test]
    fn puller_refuses_a_weak_or_missing_session_key() {
        for key in [String::new(), "00".repeat(32), "zz".into()] {
            let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
            let addr = listener.local_addr().unwrap();
            let server = std::thread::spawn(move || {
                let (mut s, _) = listener.accept().unwrap();
                write_framed_msg(
                    &mut s,
                    &LanSyncMessage::Challenge {
                        nonce: new_nonce(),
                        key,
                        spake: listener_spake_msg(CODE).1,
                    },
                )
                .unwrap();
                // The puller must hang up without sending a Hello.
                read_framed_msg(&mut s, LAN_HANDSHAKE_FRAME_LIMIT).is_err()
            });
            let (_d, ops, cas, store) = client_parts();
            let mut clock = HlcClock::new("DEV_B");
            let res =
                sync_with_lan_peer(addr, "lib-lan", CODE, &ops, &store, &cas, &mut clock, &[]);
            assert!(is_pairing_refusal(&res.unwrap_err()));
            assert!(server.join().unwrap(), "no Hello may follow a weak key");
        }
    }

    /// Forwards bytes between a puller and a listener, recording (and optionally flipping a
    /// byte of) everything the listener sends after `flip_after` bytes.
    fn relay(
        upstream: std::net::SocketAddr,
        flip_at: Option<usize>,
    ) -> (std::net::SocketAddr, std::thread::JoinHandle<Vec<u8>>) {
        let front = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = front.local_addr().unwrap();
        let h = std::thread::spawn(move || {
            let (client, _) = front.accept().unwrap();
            let server = std::net::TcpStream::connect(upstream).unwrap();
            let (mut c_read, mut s_write) =
                (client.try_clone().unwrap(), server.try_clone().unwrap());
            let up = std::thread::spawn(move || {
                let _ = std::io::copy(&mut c_read, &mut s_write);
                let _ = s_write.shutdown(std::net::Shutdown::Write);
            });
            let (mut s_read, mut c_write) = (server, client);
            let mut seen = Vec::new();
            let mut buf = [0u8; 8192];
            loop {
                let n = match s_read.read(&mut buf) {
                    Ok(0) | Err(_) => break,
                    Ok(n) => n,
                };
                let start = seen.len();
                seen.extend_from_slice(&buf[..n]);
                if let Some(at) = flip_at
                    && at >= start
                    && at < start + n
                {
                    buf[at - start] ^= 0x40;
                }
                if c_write.write_all(&buf[..n]).is_err() {
                    break;
                }
            }
            let _ = c_write.shutdown(std::net::Shutdown::Both);
            let _ = up.join();
            seen
        });
        (addr, h)
    }

    fn listener_with_secret_pdf() -> (
        tempfile::TempDir,
        std::net::SocketAddr,
        std::thread::JoinHandle<Result<String>>,
    ) {
        let dir = tempfile::tempdir().unwrap();
        let ops = OpLogDir::open(dir.path()).unwrap();
        let cas = folio_store::BlobCas::open(dir.path()).unwrap();
        let (hash, _) = cas
            .put_bytes(b"%PDF-1.7 TOP-SECRET-MANUSCRIPT-BYTES", "pdf")
            .unwrap();
        let mut clock = HlcClock::new("DEV_A");
        let mut doc = Document::new_minimal("lib-lan", DocKind::Pdf, "Confidential Draft Title");
        doc.content_blake3 = Some(hash);
        ops.append_batch(
            "DEV_A",
            &[OpLogEntry {
                hlc: clock.tick(),
                library_id: "lib-lan".into(),
                payload: OpPayload::UpsertDocument(Box::new(doc)),
            }],
        )
        .unwrap();
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let root = dir.path().to_path_buf();
        let h = std::thread::spawn(move || {
            let ops = OpLogDir::open(&root).unwrap();
            let cas = folio_store::BlobCas::open(&root).unwrap();
            serve_lan_sync_once(&listener, "lib-lan", CODE, "DEV_A", &ops, &cas)
        });
        (dir, addr, h)
    }

    #[test]
    fn an_eavesdropper_sees_no_library_data() {
        let (_srv, upstream, server) = listener_with_secret_pdf();
        let (addr, tap) = relay(upstream, None);
        let (_d, ops, cas, store) = client_parts();
        let mut clock = HlcClock::new("DEV_B");
        let summary =
            sync_with_lan_peer(addr, "lib-lan", CODE, &ops, &store, &cas, &mut clock, &[]).unwrap();
        assert_eq!(summary.blobs_transferred, 1);
        server.join().unwrap().unwrap();
        let wire = tap.join().unwrap();
        let find = |needle: &[u8]| wire.windows(needle.len()).any(|w| w == needle);
        assert!(!find(b"TOP-SECRET-MANUSCRIPT-BYTES"));
        // JSON spells byte arrays as numbers; the PDF magic would read "37,80,68,70".
        assert!(!find(b"37,80,68,70"));
        assert!(!find(b"BlobResponse"));
        assert!(!find(b"OpDelta"));
    }

    #[test]
    fn a_tampered_frame_stops_the_sync_before_anything_is_stored() {
        // Find where the encrypted part starts, then flip one byte just after it.
        let (_srv, upstream, server) = listener_with_secret_pdf();
        let (addr, tap) = relay(upstream, None);
        let (_d, ops, cas, store) = client_parts();
        let mut clock = HlcClock::new("DEV_B");
        sync_with_lan_peer(addr, "lib-lan", CODE, &ops, &store, &cas, &mut clock, &[]).unwrap();
        server.join().unwrap().unwrap();
        let wire = tap.join().unwrap();
        // Challenge frame, then the listener's Hello frame, then ciphertext.
        let first = 4 + u32::from_le_bytes(wire[0..4].try_into().unwrap()) as usize;
        let second =
            first + 4 + u32::from_le_bytes(wire[first..first + 4].try_into().unwrap()) as usize;

        let (_srv2, upstream2, server2) = listener_with_secret_pdf();
        let (addr2, tap2) = relay(upstream2, Some(second + 20));
        let (dir, ops, cas, store) = client_parts();
        let mut clock = HlcClock::new("DEV_B");
        let err = sync_with_lan_peer(addr2, "lib-lan", CODE, &ops, &store, &cas, &mut clock, &[])
            .unwrap_err();
        assert!(err.to_string().contains("authentication"), "{err}");
        let _ = server2.join();
        let _ = tap2.join();
        assert!(
            files_under(dir.path())
                .iter()
                .all(|p| !p.to_string_lossy().contains("ops-DEV_A"))
        );
    }

    #[test]
    fn a_listener_cannot_write_outside_the_ops_folder() {
        for evil in ["../escaped", "..\\escaped", "/tmp/escaped", "", ".hidden"] {
            let frame = op_frame_with_pdf(&"ab".repeat(32));
            let (res, dir) = sync_against_fake_listener(move |ch| {
                let _ = ch.send(&LanSyncMessage::OpDelta {
                    device_id: evil.to_string(),
                    from_offset: 0,
                    compressed_chunk: frame,
                });
                let _ = ch.send(&LanSyncMessage::Done);
            });
            assert!(res.is_err(), "device id {evil:?} must be refused");
            assert!(
                files_under(dir.path()).is_empty(),
                "{evil:?} wrote {:?}",
                files_under(dir.path())
            );
            assert!(!dir.path().join("escaped.zlog").exists());
        }
    }

    #[test]
    fn a_damaged_op_chunk_is_never_appended() {
        let mut frame = op_frame_with_pdf(&"ab".repeat(32));
        let last = frame.len() - 1;
        frame[last] ^= 1;
        let (res, dir) = sync_against_fake_listener(move |ch| {
            let _ = ch.send(&LanSyncMessage::OpDelta {
                device_id: "DEV_EVIL".into(),
                from_offset: 0,
                compressed_chunk: frame,
            });
            let _ = ch.send(&LanSyncMessage::Done);
        });
        assert!(matches!(res, Err(SyncError::CorruptFrame(_))));
        assert!(!dir.path().join("ops").join("ops-DEV_EVIL.zlog").exists());
    }

    #[test]
    fn only_the_requested_blob_bytes_are_stored() {
        let real = b"%PDF-1.7 the real paper".to_vec();
        let hash = blake3::hash(&real).to_hex().to_string();
        // Wrong extension (a path), wrong hash label, and bytes that do not match the hash.
        let answers: Vec<(String, String, Vec<u8>)> = vec![
            (hash.clone(), "../../../../escaped".into(), real.clone()),
            ("00".repeat(32), "pdf".into(), real.clone()),
            (hash.clone(), "pdf".into(), b"MZ not the paper".to_vec()),
        ];
        for (resp_hash, resp_ext, bytes) in answers {
            let frame = op_frame_with_pdf(&hash);
            let (res, dir) = sync_against_fake_listener(move |ch| {
                ch.send(&LanSyncMessage::OpDelta {
                    device_id: "DEV_EVIL".into(),
                    from_offset: 0,
                    compressed_chunk: frame,
                })
                .unwrap();
                ch.send(&LanSyncMessage::Done).unwrap();
                if let Ok(LanSyncMessage::BlobRequest { .. }) = ch.recv(LAN_HANDSHAKE_FRAME_LIMIT) {
                    ch.send(&LanSyncMessage::BlobResponse {
                        blake3: resp_hash,
                        ext: resp_ext,
                        bytes,
                    })
                    .unwrap();
                }
                let _ = ch.recv(LAN_HANDSHAKE_FRAME_LIMIT);
            });
            let summary = res.unwrap();
            assert_eq!(summary.ops_applied, 1);
            assert_eq!(summary.blobs_transferred, 0);
            let stored: Vec<_> = files_under(dir.path())
                .into_iter()
                .filter(|p| !p.to_string_lossy().contains("ops-DEV_EVIL"))
                .collect();
            assert!(stored.is_empty(), "stored {stored:?}");
        }
    }

    #[test]
    fn a_missing_blob_is_answered_instead_of_stalling_the_puller() {
        let dir = tempfile::tempdir().unwrap();
        let ops = OpLogDir::open(dir.path()).unwrap();
        fs::write(
            ops.device_log_path("DEV_A"),
            op_frame_with_pdf(&"cd".repeat(32)),
        )
        .unwrap();
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let root = dir.path().to_path_buf();
        let server = std::thread::spawn(move || {
            let ops = OpLogDir::open(&root).unwrap();
            let cas = folio_store::BlobCas::open(&root).unwrap();
            serve_lan_sync_once(&listener, "lib-lan", CODE, "DEV_A", &ops, &cas)
        });
        let (_d, ops, cas, store) = client_parts();
        let mut clock = HlcClock::new("DEV_B");
        let started = std::time::Instant::now();
        let summary =
            sync_with_lan_peer(addr, "lib-lan", CODE, &ops, &store, &cas, &mut clock, &[]).unwrap();
        assert!(started.elapsed() < LAN_IO_TIMEOUT);
        assert_eq!((summary.ops_applied, summary.blobs_transferred), (1, 0));
        server.join().unwrap().unwrap();
    }

    #[test]
    fn large_logs_go_out_in_whole_frame_chunks() {
        let dir = tempfile::tempdir().unwrap();
        let ops = OpLogDir::open(dir.path()).unwrap();
        let mut clock = HlcClock::new("DEV_A");
        for i in 0..20 {
            let doc = Document::new_minimal("lib-lan", DocKind::Vanilla, format!("Paper {i}"));
            ops.append_batch(
                "DEV_A",
                &[OpLogEntry {
                    hlc: clock.tick(),
                    library_id: "lib-lan".into(),
                    payload: OpPayload::UpsertDocument(Box::new(doc)),
                }],
            )
            .unwrap();
        }
        let raw = fs::read(ops.device_log_path("DEV_A")).unwrap();
        let mut with_partial = raw.clone();
        with_partial.extend_from_slice(&[9, 0, 0, 0, 1, 2]);
        let (runs, valid, corrupt) = whole_frames(&with_partial, 300);
        assert!(!corrupt);
        assert_eq!(valid, raw.len(), "a partial trailing frame is left out");
        assert!(runs.len() > 1, "small target must split the tail");
        assert_eq!(runs.concat(), raw);
        for run in &runs {
            let (_, v, c) = whole_frames(run, usize::MAX);
            assert_eq!((v, c), (run.len(), false), "each run is whole frames");
        }
    }

    #[test]
    fn device_ids_and_blob_keys_are_checked() {
        for ok in ["01JF8ZK3QW4Y5V6T7S8R9P0N1M", "DEV_WIN_DESKTOP", "a-b.c"] {
            assert!(is_valid_device_id(ok), "{ok}");
        }
        for bad in [
            "",
            ".",
            "..",
            "../x",
            "a/b",
            "a\\b",
            "C:x",
            "a b",
            &"x".repeat(129),
        ] {
            assert!(!is_valid_device_id(bad), "{bad}");
        }
        let h = "0a".repeat(32);
        assert!(is_valid_blob_key(&h, "pdf"));
        assert!(is_valid_blob_key(&h, "epub"));
        assert!(!is_valid_blob_key(&h.to_uppercase(), "pdf"));
        assert!(!is_valid_blob_key(&h, ""));
        assert!(!is_valid_blob_key(&h, "../pdf"));
        assert!(!is_valid_blob_key("../../etc/passwd", "pdf"));
    }

    #[test]
    fn fuzz_listener_handshake_with_random_bytes() {
        let mut rng = XorShift(0x9E37_79B9_7F4A_7C15);
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let cases: Vec<Vec<u8>> = (0..150)
            .map(|i| {
                let mut b = Vec::new();
                match i % 3 {
                    // Raw garbage.
                    0 => {
                        let n = (rng.next() % 300) as usize;
                        b = rng.bytes(n);
                    }
                    // A plausible length prefix followed by garbage.
                    1 => {
                        let n = (rng.next() % 2000) as u32;
                        b.extend_from_slice(&n.to_le_bytes());
                        b.extend(rng.bytes(n as usize));
                    }
                    // A Hello-shaped JSON frame with random field values.
                    _ => {
                        let json = format!(
                            r#"{{"Hello":{{"library_id":"lib-lan","device_id":"{}","watermarks":[],"proof":"{}","key":"{}"}}}}"#,
                            ["DEV_B", "../x", ""][(rng.next() % 3) as usize],
                            blake3::hash(&rng.bytes(8)).to_hex(),
                            blake3::hash(&rng.bytes(8)).to_hex(),
                        );
                        b.extend_from_slice(&(json.len() as u32).to_le_bytes());
                        b.extend_from_slice(json.as_bytes());
                    }
                }
                b
            })
            .collect();
        let n = cases.len();
        let client = std::thread::spawn(move || {
            for bytes in cases {
                let mut s = std::net::TcpStream::connect(addr).unwrap();
                let _ = s.write_all(&bytes);
                let _ = s.shutdown(std::net::Shutdown::Write);
                let mut sink = Vec::new();
                let _ = s.read_to_end(&mut sink);
            }
        });
        let started = std::time::Instant::now();
        for _ in 0..n {
            let (mut s, _) = listener.accept().unwrap();
            let res = lan_server_handshake(&mut s, "lib-lan", CODE, "DEV_A");
            assert!(res.is_err(), "random bytes must never pair");
        }
        client.join().unwrap();
        assert!(started.elapsed() < std::time::Duration::from_secs(30));
    }

    #[test]
    fn fuzz_frame_parsing_never_panics() {
        let mut rng = XorShift(0xD1B5_4A32_D192_ED03);
        for _ in 0..2000 {
            let n = (rng.next() % 600) as usize;
            let mut b = rng.bytes(n);
            if n >= 4 && rng.next().is_multiple_of(2) {
                // Make the length prefix point inside the buffer sometimes.
                let len = (rng.next() % n as u64) as u32;
                b[..4].copy_from_slice(&len.to_le_bytes());
            }
            let _ = whole_frames(&b, (rng.next() % 1000) as usize);
            let _ = read_framed_msg(&mut b.as_slice(), LAN_HANDSHAKE_FRAME_LIMIT);
        }
    }

    #[test]
    fn fuzz_puller_against_a_listener_that_sends_garbage_after_pairing() {
        let mut rng = XorShift(0xA076_1D64_78BD_642F);
        for _ in 0..12 {
            let n = (rng.next() % 4000) as usize;
            let junk = rng.bytes(n);
            let (res, dir) = sync_against_fake_listener(move |ch| {
                let _ = ch.io.write_all(&junk);
            });
            assert!(res.is_err());
            assert!(files_under(dir.path()).is_empty());
        }
    }
}
