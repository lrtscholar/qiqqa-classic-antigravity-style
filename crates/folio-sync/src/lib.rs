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
    },
    Hello {
        library_id: String,
        device_id: String,
        watermarks: Vec<(String, u64)>,
        /// keyed BLAKE3 over (nonce, library, device) with a key derived from the pairing code.
        #[serde(default)]
        proof: String,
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

/// How long one frame may take before a LAN session is dropped, and the whole-session limit.
const LAN_IO_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(10);
const LAN_SESSION_LIMIT: std::time::Duration = std::time::Duration::from_secs(120);

fn set_lan_timeouts(stream: &std::net::TcpStream) -> Result<()> {
    stream.set_read_timeout(Some(LAN_IO_TIMEOUT))?;
    stream.set_write_timeout(Some(LAN_IO_TIMEOUT))?;
    Ok(())
}

fn proofs_equal(a: &str, b: &str) -> bool {
    match (blake3::Hash::from_hex(a), blake3::Hash::from_hex(b)) {
        // blake3::Hash equality is constant-time.
        (Ok(x), Ok(y)) => x == y,
        _ => false,
    }
}

/// Proof that a peer knows the pairing code, bound to this session's nonce, library and device.
pub fn pairing_proof(code: &str, nonce: &str, library_id: &str, device_id: &str) -> String {
    role_proof("client", code, nonce, library_id, device_id)
}

fn role_proof(role: &str, code: &str, nonce: &str, library_id: &str, device_id: &str) -> String {
    let normalized = code.trim().to_uppercase().replace([' ', '-'], "");
    let key = blake3::derive_key("folio-studio lan pairing v2", normalized.as_bytes());
    blake3::keyed_hash(
        &key,
        format!("{role}\n{nonce}\n{library_id}\n{device_id}").as_bytes(),
    )
    .to_hex()
    .to_string()
}

fn denied(msg: &str) -> SyncError {
    SyncError::Io(std::io::Error::new(
        std::io::ErrorKind::PermissionDenied,
        msg.to_string(),
    ))
}

/// True when a LAN handshake failed because the peer gave a wrong pairing code or asked for
/// another library. Timeouts, dropped connections and garbage are not pairing attempts.
pub fn is_pairing_refusal(err: &SyncError) -> bool {
    matches!(err, SyncError::Io(e) if e.kind() == std::io::ErrorKind::PermissionDenied)
}

fn read_framed_msg<R: Read>(r: &mut R) -> Result<LanSyncMessage> {
    let mut len_buf = [0u8; 4];
    r.read_exact(&mut len_buf)?;
    let len = u32::from_le_bytes(len_buf) as usize;
    if len > 64 * 1024 * 1024 {
        return Err(SyncError::Io(std::io::Error::new(
            std::io::ErrorKind::InvalidData,
            "LAN sync frame exceeds 64 MB limit",
        )));
    }
    let mut payload = vec![0u8; len];
    r.read_exact(&mut payload)?;
    Ok(serde_json::from_slice(&payload)?)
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

/// A LAN peer that has proved it knows the pairing code.
#[derive(Debug)]
pub struct LanPeerHello {
    pub remote_device_id: String,
    pub watermarks: Vec<(String, u64)>,
}

/// Listener side of the pairing handshake. Run it before taking any app-wide lock: it only
/// touches the socket, has per-frame timeouts, and sends nothing from the library.
pub fn lan_server_handshake(
    stream: &mut std::net::TcpStream,
    library_id: &str,
    pairing_code: &str,
    local_device_id: &str,
) -> Result<LanPeerHello> {
    set_lan_timeouts(stream)?;
    let nonce = new_nonce();
    write_framed_msg(
        stream,
        &LanSyncMessage::Challenge {
            nonce: nonce.clone(),
        },
    )?;
    let (remote_dev, peer_watermarks) = match read_framed_msg(stream)? {
        LanSyncMessage::Hello {
            library_id: peer_library,
            device_id,
            watermarks,
            proof,
        } => {
            if peer_library != library_id {
                return Err(denied("LAN peer asked for a different library"));
            }
            let expected = role_proof("client", pairing_code, &nonce, library_id, &device_id);
            if !proofs_equal(&proof, &expected) {
                return Err(denied("LAN peer did not give the right pairing code"));
            }
            (device_id, watermarks)
        }
        _ => {
            return Err(SyncError::Io(std::io::Error::new(
                std::io::ErrorKind::InvalidData,
                "expected Hello frame",
            )));
        }
    };
    // Prove the code back, so the pulling device knows it is not talking to an impostor.
    write_framed_msg(
        stream,
        &LanSyncMessage::Hello {
            library_id: library_id.to_string(),
            device_id: local_device_id.to_string(),
            watermarks: Vec::new(),
            proof: role_proof("server", pairing_code, &nonce, library_id, local_device_id),
        },
    )?;
    Ok(LanPeerHello {
        remote_device_id: remote_dev,
        watermarks: peer_watermarks,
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
    mut stream: std::net::TcpStream,
    hello: LanPeerHello,
    ops_dir: &OpLogDir,
    cas: &folio_store::BlobCas,
) -> Result<String> {
    set_lan_timeouts(&stream)?;
    let started = std::time::Instant::now();
    let remote_dev = hello.remote_device_id;
    let peer_watermarks = hello.watermarks;
    let wm_map: std::collections::HashMap<String, u64> = peer_watermarks.into_iter().collect();

    // Stream raw tail bytes of every local device log beyond peer's known offset
    for (dev_id, path) in ops_dir.list_device_logs()? {
        if started.elapsed() > LAN_SESSION_LIMIT {
            return Err(denied("LAN session took too long and was closed"));
        }
        let from_off = wm_map.get(&dev_id).copied().unwrap_or(0);
        let raw = fs::read(&path)?;
        if (raw.len() as u64) > from_off {
            write_framed_msg(
                &mut stream,
                &LanSyncMessage::OpDelta {
                    device_id: dev_id,
                    from_offset: from_off,
                    compressed_chunk: raw[from_off as usize..].to_vec(),
                },
            )?;
        }
    }
    write_framed_msg(&mut stream, &LanSyncMessage::Done)?;

    // Fulfill any follow-up CAS blob requests from the peer until Done
    loop {
        if started.elapsed() > LAN_SESSION_LIMIT {
            return Err(denied("LAN session took too long and was closed"));
        }
        match read_framed_msg(&mut stream)? {
            LanSyncMessage::BlobRequest { blake3, ext } => {
                if let Ok(bytes) = cas.get_verified(&blake3, &ext) {
                    write_framed_msg(
                        &mut stream,
                        &LanSyncMessage::BlobResponse { blake3, ext, bytes },
                    )?;
                }
            }
            LanSyncMessage::Done => break,
            _ => break,
        }
    }
    Ok(remote_dev)
}

/// Connects to a Local LAN peer over TCP, fetches unseen op-log delta chunks, replays them
/// deterministically into `store`, and pulls any missing BLAKE3 CAS blobs.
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
    let mut stream = std::net::TcpStream::connect_timeout(&peer_addr, LAN_IO_TIMEOUT)?;
    set_lan_timeouts(&stream)?;

    let mut watermarks = Vec::new();
    for (dev_id, _) in local_ops.list_device_logs()? {
        let (off, _) = store.get_sync_watermark(&dev_id)?;
        watermarks.push((dev_id, off));
    }

    let nonce = match read_framed_msg(&mut stream)? {
        LanSyncMessage::Challenge { nonce } => nonce,
        _ => return Err(denied("LAN peer did not start with a pairing challenge")),
    };
    let device_id = clock.device_id().to_string();
    write_framed_msg(
        &mut stream,
        &LanSyncMessage::Hello {
            library_id: library_id.to_string(),
            proof: pairing_proof(pairing_code, &nonce, library_id, &device_id),
            device_id,
            watermarks,
        },
    )?;

    let mut summary = LanSyncSummary::default();
    match read_framed_msg(&mut stream)? {
        LanSyncMessage::Hello {
            library_id: peer_library,
            device_id: peer_device,
            proof,
            ..
        } => {
            let expected = role_proof("server", pairing_code, &nonce, library_id, &peer_device);
            if peer_library != library_id || !proofs_equal(&proof, &expected) {
                return Err(denied("LAN peer could not prove the pairing code"));
            }
            summary.remote_device_id = peer_device;
        }
        _ => return Err(denied("LAN peer refused the pairing code or library")),
    }

    // Receive op-log delta tails and append atomically to corresponding remote device log file
    loop {
        match read_framed_msg(&mut stream)? {
            LanSyncMessage::OpDelta {
                device_id,
                from_offset,
                compressed_chunk,
            } => {
                let target_path = local_ops.device_log_path(&device_id);
                let existing_len = fs::metadata(&target_path).map(|m| m.len()).unwrap_or(0);
                if from_offset <= existing_len {
                    let mut f = OpenOptions::new()
                        .create(true)
                        .append(true)
                        .open(&target_path)?;
                    let skip = (existing_len - from_offset) as usize;
                    if skip < compressed_chunk.len() {
                        f.write_all(&compressed_chunk[skip..])?;
                        f.sync_data()?;
                        summary.op_chunks_received += 1;
                    }
                }
            }
            LanSyncMessage::Done => break,
            _ => break,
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
        if cas.blob_path(hash, ext).is_file() {
            continue;
        }
        write_framed_msg(
            &mut stream,
            &LanSyncMessage::BlobRequest {
                blake3: hash.clone(),
                ext: ext.clone(),
            },
        )?;
        if let LanSyncMessage::BlobResponse {
            blake3: resp_hash,
            ext: resp_ext,
            bytes,
        } = read_framed_msg(&mut stream)?
        {
            let (stored_hash, _) = cas.put_bytes(&bytes, &resp_ext)?;
            if stored_hash == resp_hash {
                summary.blobs_transferred += 1;
            }
        }
    }
    write_framed_msg(&mut stream, &LanSyncMessage::Done)?;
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
                },
            )
            .unwrap();
            let _ = read_framed_msg(&mut s);
            let _ = write_framed_msg(
                &mut s,
                &LanSyncMessage::Hello {
                    library_id: "lib-lan".into(),
                    device_id: "IMPOSTOR".into(),
                    watermarks: Vec::new(),
                    proof: String::new(),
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
}
