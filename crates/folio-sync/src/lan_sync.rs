//! LAN sync sessions: serving op-log tails and blobs to a paired peer, and pulling them from one.

use super::*;

pub(crate) fn frame_checksum(bytes: &[u8]) -> u32 {
    u32::from_le_bytes(blake3::hash(bytes).as_bytes()[0..4].try_into().unwrap())
}

/// Splits `tail` (op-log bytes that start at a frame boundary) into runs of whole frames.
/// Each run holds at least one frame and stays under `target` bytes when frames allow.
/// Returns the runs and the length of the checked prefix. Stops at the first partial frame
/// or the first frame whose checksum does not match.
pub(crate) fn whole_frames(tail: &[u8], target: usize) -> (Vec<&[u8]>, usize, bool) {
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
    // Extension logs go only to a puller that reads them (older builds can't decode their ops).
    let ext_map: Option<std::collections::HashMap<String, u64>> =
        hello.ext_watermarks.map(|w| w.into_iter().collect());
    let mut logs: Vec<(String, PathBuf, bool)> = ops_dir
        .list_device_logs()?
        .into_iter()
        .map(|(d, p)| (d, p, false))
        .collect();
    if ext_map.is_some() {
        logs.extend(
            ops_dir
                .list_ext_logs()?
                .into_iter()
                .map(|(d, p)| (d, p, true)),
        );
    }

    // Send each local device log beyond the peer's offset, in runs of whole, checked frames.
    for (dev_id, path, ext) in logs {
        if !is_valid_device_id(&dev_id) {
            continue;
        }
        let from_off = if ext {
            ext_map
                .as_ref()
                .and_then(|m| m.get(&dev_id))
                .copied()
                .unwrap_or(0)
        } else {
            wm_map.get(&dev_id).copied().unwrap_or(0)
        };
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
                ext,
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
    // The listener sends extension-log bytes from these offsets (the file length on disk:
    // replay's watermark may lag the bytes already received).
    let mut ext_watermarks = Vec::new();
    for (dev_id, path) in local_ops.list_ext_logs()? {
        ext_watermarks.push((dev_id, fs::metadata(&path).map(|m| m.len()).unwrap_or(0)));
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
            ext_watermarks: Some(ext_watermarks),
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
                ext,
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
                let target_path = if ext {
                    local_ops.ext_log_path(&device_id)
                } else {
                    local_ops.device_log_path(&device_id)
                };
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
    summary.held_logs = rep.held_logs;
    summary.skipped_ops = rep.skipped_ops;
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
    // Extra stored attachments and web snapshots travel the same way as primary files.
    for (hash, ext) in store.attachment_blob_keys(library_id)? {
        if !wanted.iter().any(|(h, e)| *h == hash && *e == ext) {
            wanted.push((hash, ext));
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
