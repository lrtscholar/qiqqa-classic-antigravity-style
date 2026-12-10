//! Hybrid logical clock, append-only op-log files and replay of peer op-logs into the local store.

use super::*;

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

    /// This device's log of extension ops (`opsx-<device_id>.zlog`), which builds up to v1.1
    /// never list, so ops they can't decode never stall their replay.
    pub fn ext_log_path(&self, device_id: &str) -> PathBuf {
        self.ops_dir.join(format!("opsx-{device_id}.zlog"))
    }

    /// Appends a batch of ops strictly to this device's own log files: core ops to `ops-`,
    /// extension ops to `opsx-`. `Unknown` ops are never written. Returns the core log length.
    pub fn append_batch(&self, device_id: &str, entries: &[OpLogEntry]) -> Result<u64> {
        let (ext, core): (Vec<OpLogEntry>, Vec<OpLogEntry>) = entries
            .iter()
            .filter(|e| !matches!(e.payload, OpPayload::Unknown))
            .cloned()
            .partition(|e| e.payload.is_extension());
        if !ext.is_empty() {
            Self::append_frame(&self.ext_log_path(device_id), &ext)?;
        }
        if core.is_empty() {
            return Ok(fs::metadata(self.device_log_path(device_id))
                .map(|m| m.len())
                .unwrap_or(0));
        }
        Self::append_frame(&self.device_log_path(device_id), &core)
    }

    fn append_frame(path: &Path, entries: &[OpLogEntry]) -> Result<u64> {
        let json = serde_json::to_vec(entries)?;
        let compressed = zstd::encode_all(json.as_slice(), 3)?;
        let hash = blake3::hash(&compressed);
        let checksum = u32::from_le_bytes(hash.as_bytes()[0..4].try_into().unwrap());

        let mut file = OpenOptions::new().create(true).append(true).open(path)?;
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

    /// Lists all `opsx-<device_id>.zlog` extension logs in the directory.
    pub fn list_ext_logs(&self) -> Result<Vec<(String, PathBuf)>> {
        let mut out = Vec::new();
        for entry in fs::read_dir(&self.ops_dir)? {
            let path = entry?.path();
            if let Some(name) = path.file_name().and_then(|s| s.to_str())
                && let Some(rest) = name.strip_prefix("opsx-")
                && let Some(dev_id) = rest.strip_suffix(".zlog")
            {
                out.push((dev_id.to_string(), path));
            }
        }
        out.sort_by(|a, b| a.0.cmp(&b.0));
        Ok(out)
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
    /// Ops applied for the first time (ops re-applied after a hold are not counted again).
    pub ops_applied: usize,
    pub latest_hlc: Option<String>,
    /// Devices whose newer changes are waiting for a paper that hasn't synced here yet.
    #[serde(default)]
    pub held_logs: Vec<String>,
    /// Ops skipped because their paper still hadn't arrived after the hold limit.
    #[serde(default)]
    pub skipped_ops: usize,
    /// Ops this build's database rejected (for example a value a newer build allows). They are
    /// skipped so one op from a newer peer cannot stop sync forever.
    #[serde(default)]
    pub ops_skipped: usize,
    /// "Delete permanently" ops waiting for their record's move to the trash to sync here. Each
    /// waits by itself; the rest of its device's log is applied.
    #[serde(default)]
    pub waiting_purges: usize,
}

/// How long an extension log waits for a missing document before its ops naming that document
/// are skipped: whichever comes first of this many replay passes or this much time.
pub const SYNC_HOLD_MAX_PASSES: u32 = 20;
pub const SYNC_HOLD_MAX_MS: i64 = 7 * 24 * 60 * 60 * 1000;

/// Replays all unread peer op-log frames in deterministic HLC order into `StudioStore`.
pub fn replay_ops_into_store(
    ops_dir: &OpLogDir,
    store: &StudioStore,
    clock: &mut HlcClock,
) -> Result<SyncReport> {
    let mut logs = ops_dir.list_device_logs()?;
    let core_count = logs.len();
    logs.extend(
        ops_dir
            .list_ext_logs()?
            .into_iter()
            .map(|(dev, path)| (ext_watermark_key(&dev), path)),
    );
    let mut all_ops: Vec<(usize, OpLogEntry)> = Vec::new();
    let mut updated_watermarks: Vec<(usize, u64, String)> = Vec::new();

    for (idx, (dev_id, path)) in logs.iter().enumerate() {
        let (last_offset, last_hlc) = store.get_sync_watermark(dev_id)?;
        let (entries, new_offset) = ops_dir.read_frames_from(path, last_offset)?;
        if !entries.is_empty() {
            let max_hlc = entries
                .iter()
                .map(|e| e.hlc.to_sortable_string())
                .max()
                .unwrap_or(last_hlc);
            updated_watermarks.push((idx, new_offset, max_hlc));
            all_ops.extend(entries.into_iter().map(|e| (idx, e)));
        }
    }

    // Total deterministic HLC order guarantees identical materialized state on every device.
    all_ops.sort_by(|a, b| a.1.hlc.cmp(&b.1.hlc));

    // A shared folder can deliver a device's extension log before its core log. A purge that
    // must wait for its move to the trash waits on its own (see PURGE_HOLD_PREFIX): the rest of
    // its log applies. Any other extension op whose document hasn't arrived yet holds its log
    // back: the rest of that log waits and
    // its watermark stays put, so the next pass (with the document present) applies it. Ops
    // already applied from a held log are applied again then, which is harmless: every op is
    // an idempotent upsert or a last-writer-wins tag change. A log held past the limit stops
    // waiting: ops naming a still-missing document are skipped and the rest apply.
    let now = folio_model::now_ms();
    let mut holds: std::collections::HashMap<usize, (i64, u32, String)> =
        std::collections::HashMap::new();
    for (idx, (key, _)) in logs.iter().enumerate().skip(core_count) {
        if let Some(h) = store.get_sync_hold(key)? {
            holds.insert(idx, h);
        }
    }
    let expired = |idx: usize| {
        holds.get(&idx).is_some_and(|(first, passes, _)| {
            *passes >= SYNC_HOLD_MAX_PASSES || now - *first >= SYNC_HOLD_MAX_MS
        })
    };
    // How far each device's core log has been read (stored watermark, or this pass's newest
    // op): a purge from that device can wait for its soft delete only while the core log is
    // behind the purge.
    let mut core_read: std::collections::HashMap<String, String> = std::collections::HashMap::new();
    for (dev, _) in logs.iter().take(core_count) {
        core_read.insert(dev.clone(), store.get_sync_watermark(dev)?.1);
    }
    for (idx, op) in &all_ops {
        if *idx < core_count {
            let h = op.hlc.to_sortable_string();
            let slot = core_read.entry(logs[*idx].0.clone()).or_default();
            if h > *slot {
                *slot = h;
            }
        }
    }
    let mut held: std::collections::HashSet<usize> = std::collections::HashSet::new();
    let mut applied_upto: std::collections::HashMap<usize, String> =
        std::collections::HashMap::new();
    let mut latest_hlc = None;
    let mut applied = 0;
    let mut skipped = 0;
    let mut ops_skipped = 0usize;
    for (idx, op) in &all_ops {
        if held.contains(idx) {
            continue;
        }
        if *idx >= core_count && !ext_op_ready(store, op, &core_read)? {
            if let OpPayload::PurgeDocument { doc_id } = &op.payload {
                // Only this purge waits (checked again after this pass and the next ones).
                clock.observe(&op.hlc);
                hold_purge(store, doc_id, &op.hlc, now)?;
                continue;
            }
            if expired(*idx) {
                skipped += 1;
                continue;
            }
            held.insert(*idx);
            continue;
        }
        clock.observe(&op.hlc);
        let hlc = op.hlc.to_sortable_string();
        let seen = holds.get(idx).map(|h| h.2.as_str()).unwrap_or("");
        let first_time = hlc.as_str() > seen;
        match apply_op(store, op) {
            Ok(()) => {
                if first_time {
                    applied += 1;
                }
            }
            Err(e) if is_check_violation(&e) => {
                if first_time {
                    ops_skipped += 1;
                    eprintln!("folio-sync: skipped op {hlc} that this database rejects: {e}");
                }
            }
            Err(e) => return Err(e),
        }
        if *idx >= core_count {
            applied_upto.insert(*idx, hlc.clone());
        }
        latest_hlc = Some(hlc);
    }

    for (idx, offset, max_hlc) in updated_watermarks {
        if !held.contains(&idx) {
            store.set_sync_watermark(&logs[idx].0, offset, &max_hlc)?;
        }
    }
    let mut held_logs = Vec::new();
    for (idx, (key, _)) in logs.iter().enumerate().skip(core_count) {
        if held.contains(&idx) {
            let (first, passes, upto) = holds.get(&idx).cloned().unwrap_or((now, 0, String::new()));
            let newest = applied_upto
                .get(&idx)
                .cloned()
                .unwrap_or_default()
                .max(upto);
            store.set_sync_hold(key, first, passes + 1, &newest)?;
            held_logs.push(key.strip_prefix("ext:").unwrap_or(key).to_string());
        } else if holds.contains_key(&idx) {
            store.clear_sync_hold(key)?;
        }
    }

    let waiting_purges = apply_waiting_purges(store, &core_read, now, &mut applied)?;

    Ok(SyncReport {
        devices_scanned: core_count,
        ops_applied: applied,
        latest_hlc,
        held_logs,
        skipped_ops: skipped,
        ops_skipped,
        waiting_purges,
    })
}

/// Hold keys of purges waiting for their move to the trash: `purge:<doc id>`, with the purge's
/// HLC (the newest, when a record is purged twice) as the hold's value.
pub const PURGE_HOLD_PREFIX: &str = "purge:";

/// Puts a purge that is not ready yet on hold by itself.
fn hold_purge(
    store: &StudioStore,
    doc_id: &str,
    hlc: &folio_model::HlcTimestamp,
    now: i64,
) -> Result<()> {
    let key = format!("{PURGE_HOLD_PREFIX}{doc_id}");
    let h = hlc.to_sortable_string();
    match store.get_sync_hold(&key)? {
        Some((first, passes, held)) => {
            store.set_sync_hold(&key, first, passes, &held.max(h))?;
        }
        None => store.set_sync_hold(&key, now, 0, &h)?,
    }
    Ok(())
}

/// Applies every waiting purge that is ready now, or that has waited past the hold limit (its
/// tombstone keeps an older copy from coming back, and a record restored here is kept, see
/// `purge_applies`). Returns how many still wait.
fn apply_waiting_purges(
    store: &StudioStore,
    core_read: &std::collections::HashMap<String, String>,
    now: i64,
    applied: &mut usize,
) -> Result<usize> {
    let mut waiting = 0;
    for (key, first, passes, hlc_s) in store.list_sync_holds(PURGE_HOLD_PREFIX)? {
        let doc_id = &key[PURGE_HOLD_PREFIX.len()..];
        let Some(hlc) = folio_model::HlcTimestamp::parse(&hlc_s) else {
            store.clear_sync_hold(&key)?;
            continue;
        };
        let expired = passes >= SYNC_HOLD_MAX_PASSES || now - first >= SYNC_HOLD_MAX_MS;
        if expired || purge_ready(store, &hlc, doc_id, core_read)? {
            let purge = OpPayload::PurgeDocument {
                doc_id: doc_id.to_string(),
            };
            store.apply_library_model_op(&purge, &hlc_s)?;
            store.clear_sync_hold(&key)?;
            *applied += 1;
        } else {
            store.set_sync_hold(&key, first, passes + 1, &hlc_s)?;
            waiting += 1;
            eprintln!(
                "folio-sync: the purge of {doc_id} waits for its move to the trash (pass {})",
                passes + 1
            );
        }
    }
    Ok(waiting)
}

/// Whether an extension op's document is already here (see the hold-back in replay).
fn ext_op_ready(
    store: &StudioStore,
    op: &OpLogEntry,
    core_read: &std::collections::HashMap<String, String>,
) -> Result<bool> {
    // A tag removal needs no document: it is recorded in the tag clock either way, so a later
    // (older) AddTag for that document can't bring the tag back.
    let doc = match &op.payload {
        OpPayload::UpsertInkNotebook(nb) => nb.attached_doc_id.as_deref(),
        OpPayload::PurgeDocument { doc_id } => {
            return purge_ready(store, &op.hlc, doc_id, core_read);
        }
        _ => None,
    };
    Ok(match doc {
        Some(id) => store.get_document(id)?.is_some(),
        None => true,
    })
}

/// A purge ("Delete permanently") waits while the purging device's core log, which holds the
/// record and its move to the trash, is still behind the purge here: the record is missing, or
/// it is live and has not changed since before the purge. Once that log has caught up (or the
/// record is trashed, already purged, or changed after the purge) it is applied.
fn purge_ready(
    store: &StudioStore,
    op_hlc: &folio_model::HlcTimestamp,
    doc_id: &str,
    core_read: &std::collections::HashMap<String, String>,
) -> Result<bool> {
    let hlc = op_hlc.to_sortable_string();
    if store.document_purge_hlc(doc_id)?.is_some() {
        return Ok(true);
    }
    let caught_up = core_read
        .get(&op_hlc.device_id)
        .is_some_and(|read| *read > hlc);
    if caught_up {
        return Ok(true);
    }
    Ok(match store.get_document(doc_id)? {
        None => false,
        Some(d) if d.deleted_hlc.is_some() => true,
        Some(_) => store
            .document_change_hlc(doc_id)?
            .is_some_and(|changed| changed > hlc),
    })
}

/// Whether the record changed (through the op-log) after `hlc`: newer change wins, whatever
/// order the device logs arrive in.
fn older_than_change(store: &StudioStore, doc_id: &str, hlc: &str) -> Result<bool> {
    Ok(store
        .document_change_hlc(doc_id)?
        .is_some_and(|changed| changed.as_str() > hlc))
}

/// Watermark key for a device's extension log (kept apart from its core log's offset).
pub fn ext_watermark_key(device_id: &str) -> String {
    format!("ext:{device_id}")
}

/// True for a SQLite CHECK failure: the op carries a value a newer schema allows but this
/// database refuses, so retrying it can never succeed. Other failures (a missing foreign row,
/// I/O) stop the sync so nothing is silently dropped.
fn is_check_violation(e: &SyncError) -> bool {
    matches!(e, SyncError::Store(s) if s.is_check_violation())
}

pub(crate) fn apply_op(store: &StudioStore, op: &OpLogEntry) -> Result<()> {
    match &op.payload {
        OpPayload::UpsertDocument(doc) => {
            // A record deleted for good after this change stays deleted, and a newer change
            // (an edit, a move to the trash, a restore) already applied here wins.
            let hlc = op.hlc.to_sortable_string();
            if store
                .document_purge_hlc(&doc.id)?
                .is_some_and(|purged| purged > hlc)
            {
                return Ok(());
            }
            // A move to the trash that arrived before the record (from another device's log
            // read in an earlier pass) applies once the record is here.
            let pending_trash = match store.get_document(&doc.id)? {
                Some(_) => None,
                None => store.take_pending_trash(&doc.id)?,
            };
            if let Some(trashed) = pending_trash.filter(|t| t.as_str() > hlc.as_str()) {
                let mut next = (**doc).clone();
                next.deleted_hlc = Some(trashed.clone());
                store.upsert_document(&next)?;
                store.record_document_change(&doc.id, &trashed)?;
                store.record_document_content_change(&doc.id, &hlc)?;
                return Ok(());
            }
            if older_than_change(store, &doc.id, &hlc)? {
                // A newer change is here. When it was only a move to the trash (or restore) and
                // this edit is newer than the content here, the fields still update and the
                // trash state stays: the same result as reading both logs in one sorted pass.
                let content_older = store
                    .document_content_hlc(&doc.id)?
                    .is_some_and(|c| c.as_str() < hlc.as_str());
                if content_older && let Some(current) = store.get_document(&doc.id)? {
                    let mut next = (**doc).clone();
                    next.deleted_hlc = current.deleted_hlc;
                    store.upsert_document(&next)?;
                    store.record_document_content_change(&doc.id, &hlc)?;
                }
                return Ok(());
            }
            store.upsert_document(doc)?;
            store.record_document_change(&doc.id, &hlc)?;
            store.record_document_content_change(&doc.id, &hlc)?;
        }
        OpPayload::SoftDeleteDocument { doc_id } => {
            let hlc = op.hlc.to_sortable_string();
            // A move to the trash older than the record's last change (say, an edit or restore
            // made later on another device) is overruled by it.
            if older_than_change(store, doc_id, &hlc)? {
                return Ok(());
            }
            if store.get_document(doc_id)?.is_some() {
                store.soft_delete_document(doc_id, &hlc)?;
            } else {
                // The record has not arrived yet (its create sits in a log read later): keep the
                // trash so the older create lands trashed rather than live.
                store.record_pending_trash(doc_id, &hlc)?;
            }
            store.record_document_change(doc_id, &hlc)?;
        }
        OpPayload::AddTag {
            doc_id,
            name,
            kind,
            score,
        } => {
            // Manual tags are last-writer-wins by HLC against removals, whatever order the
            // logs arrive in.
            let hlc = op.hlc.to_sortable_string();
            if *kind != folio_model::TagKind::Manual {
                store.add_document_tag(&op.library_id, doc_id, name, *kind, *score)?;
            } else if store.tag_change_is_newer(doc_id, name, &hlc)? {
                store.add_document_tag(&op.library_id, doc_id, name, *kind, *score)?;
                store.record_tag_change(doc_id, name, &hlc, true)?;
            }
        }
        OpPayload::RemoveTag { doc_id, name } => {
            let hlc = op.hlc.to_sortable_string();
            if store.tag_change_is_newer(doc_id, name, &hlc)? {
                store.remove_document_tag(doc_id, name)?;
                store.record_tag_change(doc_id, name, &hlc, false)?;
            }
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
        OpPayload::RecordScreeningDecision(d) => {
            let at = d.decided_at_ms.unwrap_or(op.hlc.wall_ms as i64);
            store.ensure_review_project(&d.project_id, &d.doc_id, at)?;
            store.upsert_review_decision(d)?;
        }
        // Ink strokes don't sync yet, so only a notebook this device already has is updated.
        OpPayload::UpsertInkNotebook(nb) => store.update_notebook_if_present(nb)?,
        OpPayload::UpsertCollection(_)
        | OpPayload::SetCollectionMembership { .. }
        | OpPayload::SetItemRelation { .. }
        | OpPayload::PurgeDocument { .. }
        | OpPayload::PurgeCollection { .. } => {
            store.apply_library_model_op(&op.payload, &op.hlc.to_sortable_string())?;
        }
        OpPayload::SetLibraryMark { mark, key, present } => {
            store.apply_library_mark(
                &op.library_id,
                mark,
                key,
                *present,
                &op.hlc.to_sortable_string(),
            )?;
        }
        OpPayload::UpsertAttachment(_) | OpPayload::PurgeAttachment { .. } => {
            store.apply_attachment_op(&op.payload, &op.hlc.to_sortable_string())?;
        }
        // Written by a newer build; nothing this build can apply.
        OpPayload::Unknown => {}
    }
    Ok(())
}
