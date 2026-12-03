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
    pub fn read_frames_from(&self, path: &Path, from_offset: u64) -> Result<(Vec<OpLogEntry>, u64)> {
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
            let actual_crc = u32::from_le_bytes(blake3::hash(&buf).as_bytes()[0..4].try_into().unwrap());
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

/// Wire message envelope for direct LAN P2P sync (`iroh` QUIC + `mdns-sd` transport).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum LanSyncMessage {
    Hello {
        library_id: String,
        device_id: String,
        watermarks: Vec<(String, u64)>,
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
        bytes: Vec<u8>,
    },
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
}
