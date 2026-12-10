//! Tests for extension op-logs (`opsx-`): older builds never see them, newer ops are skipped,
//! out-of-order delivery converges, and LAN carries them only to pullers that read them.

use super::*;
use folio_model::{DocKind, Document, InkNotebook, PaperMode, PaperTemplate, TagKind};

#[test]
fn a_removed_tag_stays_removed_after_replay() {
    let shared = tempfile::tempdir().unwrap();
    let ops = OpLogDir::open(shared.path()).unwrap();
    let mut clock = HlcClock::new("DEV_A");
    let doc = Document::new_minimal("lib1", DocKind::Vanilla, "Tagged");
    let doc_id = doc.id.clone();
    let dev = clock.device_id().to_string();
    let entries = vec![
        OpLogEntry {
            hlc: clock.tick(),
            library_id: "lib1".into(),
            payload: OpPayload::UpsertDocument(Box::new(doc)),
        },
        OpLogEntry {
            hlc: clock.tick(),
            library_id: "lib1".into(),
            payload: OpPayload::AddTag {
                doc_id: doc_id.clone(),
                name: "theory".into(),
                kind: TagKind::Manual,
                score: 1.0,
            },
        },
        OpLogEntry {
            hlc: clock.tick(),
            library_id: "lib1".into(),
            payload: OpPayload::RemoveTag {
                doc_id: doc_id.clone(),
                name: "theory".into(),
            },
        },
    ];
    ops.append_batch(&dev, &entries).unwrap();
    let store = StudioStore::open_in_memory().unwrap();
    let mut other = HlcClock::new("DEV_B");
    replay_ops_into_store(&ops, &store, &mut other).unwrap();
    assert!(store.list_document_tags(&doc_id).unwrap().is_empty());
}

/// The op enum exactly as builds up to v1.1 decode it: closed, no extension ops.
#[derive(serde::Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
#[allow(dead_code)]
enum V11Payload {
    UpsertDocument(serde_json::Value),
    SoftDeleteDocument {
        doc_id: String,
    },
    AddTag {
        doc_id: String,
        name: String,
        kind: serde_json::Value,
        score: f32,
    },
    UpsertAnchor(serde_json::Value),
    UpsertAnnotation(serde_json::Value),
    UpsertPortal(serde_json::Value),
    UpsertNote(serde_json::Value),
    UpsertCanvas(serde_json::Value),
    UpsertGraphEdge(serde_json::Value),
    UpsertSrsCard(serde_json::Value),
    RecordReviewLog(serde_json::Value),
    UpsertCitationEdge(serde_json::Value),
    RecordScreeningDecision(serde_json::Value),
}

#[derive(serde::Deserialize)]
#[allow(dead_code)]
struct V11Entry {
    hlc: serde_json::Value,
    library_id: String,
    payload: V11Payload,
}

/// Decodes every frame of a log file the way a v1.1 build does.
fn decode_like_v11(path: &std::path::Path) -> std::result::Result<usize, String> {
    let raw = fs::read(path).map_err(|e| e.to_string())?;
    let mut at = 0usize;
    let mut n = 0;
    while at + 8 <= raw.len() {
        let len = u32::from_le_bytes(raw[at..at + 4].try_into().unwrap()) as usize;
        let body = zstd::decode_all(&raw[at + 8..at + 8 + len]).map_err(|e| e.to_string())?;
        let batch: Vec<V11Entry> = serde_json::from_slice(&body).map_err(|e| e.to_string())?;
        n += batch.len();
        at += 8 + len;
    }
    Ok(n)
}

#[test]
fn extension_ops_never_reach_the_log_that_older_builds_read() {
    let shared = tempfile::tempdir().unwrap();
    let ops = OpLogDir::open(shared.path()).unwrap();
    let mut clock = HlcClock::new("DEV_NEW");
    let doc = Document::new_minimal("lib1", DocKind::Vanilla, "Tagged");
    let doc_id = doc.id.clone();
    let entry = |clock: &mut HlcClock, payload| OpLogEntry {
        hlc: clock.tick(),
        library_id: "lib1".into(),
        payload,
    };
    let batch = vec![
        entry(&mut clock, OpPayload::UpsertDocument(Box::new(doc))),
        entry(
            &mut clock,
            OpPayload::AddTag {
                doc_id: doc_id.clone(),
                name: "theory".into(),
                kind: TagKind::Manual,
                score: 1.0,
            },
        ),
        entry(
            &mut clock,
            OpPayload::RemoveTag {
                doc_id: doc_id.clone(),
                name: "theory".into(),
            },
        ),
        entry(&mut clock, OpPayload::Unknown),
    ];
    ops.append_batch("DEV_NEW", &batch).unwrap();
    // A v1.1 build reads only ops-DEV_NEW.zlog, and every op in it decodes.
    assert_eq!(decode_like_v11(&ops.device_log_path("DEV_NEW")), Ok(2));
    // The removal sits in the extension log, which a v1.1 build cannot decode (and never lists).
    assert!(decode_like_v11(&ops.ext_log_path("DEV_NEW")).is_err());
    assert_eq!(ops.list_device_logs().unwrap().len(), 1);
    // A current build replays both logs in HLC order and advances both watermarks.
    let store = StudioStore::open_in_memory().unwrap();
    let mut other = HlcClock::new("DEV_OTHER");
    let rep = replay_ops_into_store(&ops, &store, &mut other).unwrap();
    assert_eq!(rep.ops_applied, 3);
    assert!(store.list_document_tags(&doc_id).unwrap().is_empty());
    assert!(store.get_sync_watermark("DEV_NEW").unwrap().0 > 0);
    assert!(
        store
            .get_sync_watermark(&ext_watermark_key("DEV_NEW"))
            .unwrap()
            .0
            > 0
    );
    let again = replay_ops_into_store(&ops, &store, &mut other).unwrap();
    assert_eq!(again.ops_applied, 0);
}

#[test]
fn ops_from_a_newer_build_are_skipped_and_replay_moves_on() {
    let shared = tempfile::tempdir().unwrap();
    let ops = OpLogDir::open(shared.path()).unwrap();
    let mut clock = HlcClock::new("DEV_FUTURE");
    let doc = Document::new_minimal("lib1", DocKind::Vanilla, "Still arrives");
    let doc_id = doc.id.clone();
    let known = serde_json::to_value(vec![OpLogEntry {
        hlc: clock.tick(),
        library_id: "lib1".into(),
        payload: OpPayload::UpsertDocument(Box::new(doc)),
    }])
    .unwrap();
    let mut entries = known.as_array().unwrap().clone();
    let mut future = entries[0].clone();
    future["hlc"] = serde_json::to_value(clock.tick()).unwrap();
    future["payload"] =
        serde_json::json!({ "op": "rename_galaxy", "galaxy_id": "g1", "name": "x" });
    entries.push(future);
    let json = serde_json::to_vec(&entries).unwrap();
    let compressed = zstd::encode_all(json.as_slice(), 3).unwrap();
    let crc = u32::from_le_bytes(
        blake3::hash(&compressed).as_bytes()[0..4]
            .try_into()
            .unwrap(),
    );
    let mut frame = (compressed.len() as u32).to_le_bytes().to_vec();
    frame.extend_from_slice(&crc.to_le_bytes());
    frame.extend_from_slice(&compressed);
    fs::write(ops.ext_log_path("DEV_FUTURE"), &frame).unwrap();

    let store = StudioStore::open_in_memory().unwrap();
    let mut me = HlcClock::new("DEV_ME");
    let rep = replay_ops_into_store(&ops, &store, &mut me).unwrap();
    assert_eq!(rep.ops_applied, 2);
    assert!(store.get_document(&doc_id).unwrap().is_some());
    assert_eq!(
        store
            .get_sync_watermark(&ext_watermark_key("DEV_FUTURE"))
            .unwrap()
            .0,
        frame.len() as u64
    );
}

#[test]
fn lan_sync_carries_extension_ops_to_a_current_puller() {
    let dir_server = tempfile::tempdir().unwrap();
    let dir_client = tempfile::tempdir().unwrap();
    let srv_ops = OpLogDir::open(dir_server.path()).unwrap();
    let mut srv_clock = HlcClock::new("DEV_SRV");
    let doc = Document::new_minimal("lib-lan", DocKind::Vanilla, "Tagged");
    let doc_id = doc.id.clone();
    let mut batch = vec![OpLogEntry {
        hlc: srv_clock.tick(),
        library_id: "lib-lan".into(),
        payload: OpPayload::UpsertDocument(Box::new(doc)),
    }];
    batch.push(OpLogEntry {
        hlc: srv_clock.tick(),
        library_id: "lib-lan".into(),
        payload: OpPayload::AddTag {
            doc_id: doc_id.clone(),
            name: "theory".into(),
            kind: TagKind::Manual,
            score: 1.0,
        },
    });
    batch.push(OpLogEntry {
        hlc: srv_clock.tick(),
        library_id: "lib-lan".into(),
        payload: OpPayload::RemoveTag {
            doc_id: doc_id.clone(),
            name: "theory".into(),
        },
    });
    srv_ops.append_batch("DEV_SRV", &batch).unwrap();

    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = listener.local_addr().unwrap();
    let srv_root = dir_server.path().to_path_buf();
    let handle = std::thread::spawn(move || {
        let ops = OpLogDir::open(&srv_root).unwrap();
        let cas = folio_store::BlobCas::open(&srv_root).unwrap();
        serve_lan_sync_once(&listener, "lib-lan", "K7Q2M9XP", "DEV_SRV", &ops, &cas).unwrap()
    });
    let cli_ops = OpLogDir::open(dir_client.path()).unwrap();
    let cli_cas = folio_store::BlobCas::open(dir_client.path()).unwrap();
    let cli_store = StudioStore::open_in_memory().unwrap();
    let mut cli_clock = HlcClock::new("DEV_CLI");
    let summary = sync_with_lan_peer(
        addr,
        "lib-lan",
        "K7Q2M9XP",
        &cli_ops,
        &cli_store,
        &cli_cas,
        &mut cli_clock,
        &[],
    )
    .unwrap();
    handle.join().unwrap();
    assert_eq!(summary.ops_applied, 3);
    assert!(cli_ops.ext_log_path("DEV_SRV").exists());
    assert!(cli_store.list_document_tags(&doc_id).unwrap().is_empty());
}

#[test]
fn an_older_puller_hello_gets_no_extension_logs() {
    // A v1.1 Hello has no ext_watermarks field; it must decode as None so the listener
    // leaves the extension logs out of what it sends.
    let raw = serde_json::json!({ "Hello": {
        "library_id": "lib", "device_id": "DEV_OLD", "watermarks": [], "proof": "", "key": "", "spake": ""
    }});
    let msg: LanSyncMessage = serde_json::from_value(raw).unwrap();
    match msg {
        LanSyncMessage::Hello { ext_watermarks, .. } => assert!(ext_watermarks.is_none()),
        _ => panic!("expected Hello"),
    }
    // And a core OpDelta from a current listener still decodes for an older puller's shape.
    let delta = serde_json::to_value(LanSyncMessage::OpDelta {
        device_id: "DEV".into(),
        from_offset: 0,
        compressed_chunk: vec![],
        ext: false,
    })
    .unwrap();
    assert!(delta["OpDelta"].get("ext").is_none());
}

fn op(clock: &mut HlcClock, payload: OpPayload) -> OpLogEntry {
    OpLogEntry {
        hlc: clock.tick(),
        library_id: "lib1".into(),
        payload,
    }
}

fn add_tag(doc_id: &str) -> OpPayload {
    OpPayload::AddTag {
        doc_id: doc_id.into(),
        name: "theory".into(),
        kind: TagKind::Manual,
        score: 1.0,
    }
}

fn remove_tag(doc_id: &str) -> OpPayload {
    OpPayload::RemoveTag {
        doc_id: doc_id.into(),
        name: "theory".into(),
    }
}

/// Copies one log file from a writer's folder into a shared folder, as a cloud sync would.
fn deliver(from: &OpLogDir, to: &OpLogDir, ext: bool, dev: &str) {
    let (src, dst) = if ext {
        (from.ext_log_path(dev), to.ext_log_path(dev))
    } else {
        (from.device_log_path(dev), to.device_log_path(dev))
    };
    fs::copy(src, dst).unwrap();
}

fn has_tag(store: &StudioStore, doc_id: &str) -> bool {
    store
        .list_document_tags(doc_id)
        .unwrap()
        .iter()
        .any(|(n, _, _)| n == "theory")
}

#[test]
fn an_extension_log_arriving_before_its_core_log_converges() {
    let writer = tempfile::tempdir().unwrap();
    let w = OpLogDir::open(writer.path()).unwrap();
    let mut clock = HlcClock::new("DEV_A");
    let doc = Document::new_minimal("lib1", DocKind::Vanilla, "Tagged");
    let id = doc.id.clone();
    // Same device: create + tag (core), then remove the tag (extension).
    let batch = vec![
        op(&mut clock, OpPayload::UpsertDocument(Box::new(doc))),
        op(&mut clock, add_tag(&id)),
        op(&mut clock, remove_tag(&id)),
    ];
    w.append_batch("DEV_A", &batch).unwrap();

    let shared = tempfile::tempdir().unwrap();
    let s = OpLogDir::open(shared.path()).unwrap();
    let store = StudioStore::open_in_memory().unwrap();
    let mut me = HlcClock::new("DEV_ME");
    // The extension log lands first: the removal is recorded although the paper is unknown,
    // so nothing waits.
    deliver(&w, &s, true, "DEV_A");
    let rep = replay_ops_into_store(&s, &store, &mut me).unwrap();
    assert_eq!(rep.ops_applied, 1);
    assert!(rep.held_logs.is_empty());
    assert!(
        store
            .get_sync_watermark(&ext_watermark_key("DEV_A"))
            .unwrap()
            .0
            > 0
    );
    // Then the core log: the paper arrives, and its older AddTag loses to the removal.
    deliver(&w, &s, false, "DEV_A");
    replay_ops_into_store(&s, &store, &mut me).unwrap();
    assert!(store.get_document(&id).unwrap().is_some());
    assert!(!has_tag(&store, &id), "the later removal wins");
}

#[test]
fn tag_adds_and_removals_resolve_by_time_whatever_order_they_arrive_in() {
    // Device A creates the paper and tags it; device B removes the tag later; device A then
    // tags it again later still. Every delivery order must end with the tag present.
    let writer = tempfile::tempdir().unwrap();
    let w = OpLogDir::open(writer.path()).unwrap();
    let mut a = HlcClock::new("DEV_A");
    let mut b = HlcClock::new("DEV_B");
    let doc = Document::new_minimal("lib1", DocKind::Vanilla, "Tagged");
    let id = doc.id.clone();
    w.append_batch(
        "DEV_A",
        &[
            op(&mut a, OpPayload::UpsertDocument(Box::new(doc))),
            op(&mut a, add_tag(&id)),
        ],
    )
    .unwrap();
    std::thread::sleep(std::time::Duration::from_millis(3));
    w.append_batch("DEV_B", &[op(&mut b, remove_tag(&id))])
        .unwrap();
    std::thread::sleep(std::time::Duration::from_millis(3));
    w.append_batch("DEV_A", &[op(&mut a, add_tag(&id))])
        .unwrap();

    let orders: [&[(bool, &str)]; 3] = [
        &[(false, "DEV_A"), (true, "DEV_B")],
        &[(true, "DEV_B"), (false, "DEV_A")],
        &[(false, "DEV_A"), (true, "DEV_B"), (false, "DEV_A")],
    ];
    for order in orders {
        let shared = tempfile::tempdir().unwrap();
        let s = OpLogDir::open(shared.path()).unwrap();
        let store = StudioStore::open_in_memory().unwrap();
        let mut me = HlcClock::new("DEV_ME");
        for (ext, dev) in order {
            deliver(&w, &s, *ext, dev);
            replay_ops_into_store(&s, &store, &mut me).unwrap();
        }
        assert!(has_tag(&store, &id), "order {order:?}");
    }

    // And with only the first add and the removal, the removal wins in either order.
    let w2dir = tempfile::tempdir().unwrap();
    let w2 = OpLogDir::open(w2dir.path()).unwrap();
    let mut a2 = HlcClock::new("DEV_A");
    let mut b2 = HlcClock::new("DEV_B");
    let doc2 = Document::new_minimal("lib1", DocKind::Vanilla, "Tagged");
    let id2 = doc2.id.clone();
    w2.append_batch(
        "DEV_A",
        &[
            op(&mut a2, OpPayload::UpsertDocument(Box::new(doc2))),
            op(&mut a2, add_tag(&id2)),
        ],
    )
    .unwrap();
    std::thread::sleep(std::time::Duration::from_millis(3));
    w2.append_batch("DEV_B", &[op(&mut b2, remove_tag(&id2))])
        .unwrap();
    for order in [
        [(false, "DEV_A"), (true, "DEV_B")],
        [(true, "DEV_B"), (false, "DEV_A")],
    ] {
        let shared = tempfile::tempdir().unwrap();
        let s = OpLogDir::open(shared.path()).unwrap();
        let store = StudioStore::open_in_memory().unwrap();
        let mut me = HlcClock::new("DEV_ME");
        for (ext, dev) in order {
            deliver(&w2, &s, ext, dev);
            replay_ops_into_store(&s, &store, &mut me).unwrap();
        }
        assert!(!has_tag(&store, &id2), "order {order:?}");
    }
}

#[test]
fn an_ink_notebook_update_waits_for_its_document_and_never_creates_a_notebook() {
    let writer = tempfile::tempdir().unwrap();
    let w = OpLogDir::open(writer.path()).unwrap();
    let mut clock = HlcClock::new("DEV_A");
    let doc = Document::new_minimal("lib1", DocKind::Vanilla, "Inked");
    let id = doc.id.clone();
    let nb = InkNotebook {
        id: folio_model::new_id(),
        library_id: "lib1".into(),
        attached_doc_id: Some(id.clone()),
        title: "Margin ink".into(),
        paper_mode: PaperMode::Fixed,
        template: PaperTemplate::default(),
        created_at_ms: 1,
        modified_at_ms: 2,
        deleted_hlc: None,
    };
    w.append_batch(
        "DEV_A",
        &[
            op(&mut clock, OpPayload::UpsertDocument(Box::new(doc))),
            op(
                &mut clock,
                OpPayload::UpsertInkNotebook(Box::new(nb.clone())),
            ),
        ],
    )
    .unwrap();
    let shared = tempfile::tempdir().unwrap();
    let s = OpLogDir::open(shared.path()).unwrap();
    let store = StudioStore::open_in_memory().unwrap();
    let mut me = HlcClock::new("DEV_ME");
    deliver(&w, &s, true, "DEV_A");
    // Before the document: held back (and reported), no foreign-key failure, replay succeeds.
    let rep = replay_ops_into_store(&s, &store, &mut me).unwrap();
    assert_eq!(rep.ops_applied, 0);
    assert_eq!(rep.held_logs, vec!["DEV_A".to_string()]);
    assert_eq!(
        store
            .get_sync_watermark(&ext_watermark_key("DEV_A"))
            .unwrap()
            .0,
        0
    );
    deliver(&w, &s, false, "DEV_A");
    let rep = replay_ops_into_store(&s, &store, &mut me).unwrap();
    assert!(rep.held_logs.is_empty());
    assert!(
        store
            .get_sync_hold(&ext_watermark_key("DEV_A"))
            .unwrap()
            .is_none()
    );
    assert!(
        store
            .get_sync_watermark(&ext_watermark_key("DEV_A"))
            .unwrap()
            .0
            > 0
    );
    // The notebook isn't here (strokes don't sync), so the update creates nothing.
    assert!(store.list_notebooks("lib1").unwrap().is_empty());
}

#[test]
fn a_current_puller_syncs_with_a_listener_that_predates_extension_logs() {
    // A v1.1 listener ignores ext_watermarks and sends only core OpDelta frames (no `ext`).
    let frame = crate::tests::op_frame_with_pdf(&"cd".repeat(32));
    let (res, dir) = crate::tests::sync_against_fake_listener(move |ch| {
        let raw = serde_json::json!({ "OpDelta": {
            "device_id": "DEV_OLD", "from_offset": 0, "compressed_chunk": frame
        }});
        let old_shape: LanSyncMessage = serde_json::from_value(raw).unwrap();
        ch.send(&old_shape).unwrap();
        ch.send(&LanSyncMessage::Done).unwrap();
        // The puller then asks for the PDF; an old listener says it doesn't have it.
        while let Ok(LanSyncMessage::BlobRequest { blake3, .. }) = ch.recv(1 << 20) {
            ch.send(&LanSyncMessage::BlobMissing { blake3 }).unwrap();
        }
    });
    let summary = res.unwrap();
    assert_eq!(summary.ops_applied, 1);
    let ops = OpLogDir::open(dir.path()).unwrap();
    assert!(ops.device_log_path("DEV_OLD").exists());
    assert!(!ops.ext_log_path("DEV_OLD").exists());
}

fn notebook_on(doc_id: &str) -> InkNotebook {
    InkNotebook {
        id: folio_model::new_id(),
        library_id: "lib1".into(),
        attached_doc_id: Some(doc_id.into()),
        title: "Margin ink".into(),
        paper_mode: PaperMode::Fixed,
        template: PaperTemplate::default(),
        created_at_ms: 1,
        modified_at_ms: 2,
        deleted_hlc: None,
    }
}

#[test]
fn a_log_held_past_the_limit_skips_ops_for_the_missing_paper_and_applies_the_rest() {
    let shared = tempfile::tempdir().unwrap();
    let s = OpLogDir::open(shared.path()).unwrap();
    let mut a = HlcClock::new("DEV_A");
    let doc = Document::new_minimal("lib1", DocKind::Vanilla, "Here");
    let here = doc.id.clone();
    // The core log has `here` and its tag; the extension log first names a paper that never
    // arrives, then removes the tag.
    s.append_batch(
        "DEV_A",
        &[
            op(&mut a, OpPayload::UpsertDocument(Box::new(doc))),
            op(&mut a, add_tag(&here)),
        ],
    )
    .unwrap();
    s.append_batch(
        "DEV_A",
        &[
            op(
                &mut a,
                OpPayload::UpsertInkNotebook(Box::new(notebook_on("never-synced"))),
            ),
            op(&mut a, remove_tag(&here)),
        ],
    )
    .unwrap();
    let store = StudioStore::open_in_memory().unwrap();
    let mut me = HlcClock::new("DEV_ME");
    let key = ext_watermark_key("DEV_A");
    for pass in 1..=SYNC_HOLD_MAX_PASSES {
        let rep = replay_ops_into_store(&s, &store, &mut me).unwrap();
        assert_eq!(rep.held_logs, vec!["DEV_A".to_string()], "pass {pass}");
        assert_eq!(rep.skipped_ops, 0);
        assert_eq!(store.get_sync_hold(&key).unwrap().unwrap().1, pass);
    }
    assert!(
        has_tag(&store, &here),
        "the removal waited behind the held op"
    );
    // Past the limit: the notebook op is skipped (and counted), the removal applies, the log
    // moves on and the hold is cleared.
    let rep = replay_ops_into_store(&s, &store, &mut me).unwrap();
    assert!(rep.held_logs.is_empty());
    assert_eq!(rep.skipped_ops, 1);
    assert!(!has_tag(&store, &here));
    assert!(store.get_sync_hold(&key).unwrap().is_none());
    assert!(store.get_sync_watermark(&key).unwrap().0 > 0);
    let again = replay_ops_into_store(&s, &store, &mut me).unwrap();
    assert_eq!(again.ops_applied, 0);
}

#[test]
fn ops_re_applied_after_a_hold_are_not_counted_twice() {
    let writer = tempfile::tempdir().unwrap();
    let w = OpLogDir::open(writer.path()).unwrap();
    let mut a = HlcClock::new("DEV_A");
    let early = Document::new_minimal("lib1", DocKind::Vanilla, "Early");
    let early_id = early.id.clone();
    let late = Document::new_minimal("lib1", DocKind::Vanilla, "Late");
    let late_id = late.id.clone();
    w.append_batch(
        "DEV_A",
        &[
            op(&mut a, OpPayload::UpsertDocument(Box::new(early))),
            op(&mut a, OpPayload::UpsertDocument(Box::new(late))),
            op(&mut a, remove_tag(&early_id)),
            op(
                &mut a,
                OpPayload::UpsertInkNotebook(Box::new(notebook_on(&late_id))),
            ),
        ],
    )
    .unwrap();
    let shared = tempfile::tempdir().unwrap();
    let s = OpLogDir::open(shared.path()).unwrap();
    let store = StudioStore::open_in_memory().unwrap();
    let mut me = HlcClock::new("DEV_ME");
    deliver(&w, &s, true, "DEV_A");
    // The removal applies (1); the notebook op waits for `late`.
    let first = replay_ops_into_store(&s, &store, &mut me).unwrap();
    assert_eq!(first.ops_applied, 1);
    assert_eq!(first.held_logs.len(), 1);
    deliver(&w, &s, false, "DEV_A");
    // Now two documents and the notebook op are new; the removal re-applies uncounted.
    let second = replay_ops_into_store(&s, &store, &mut me).unwrap();
    assert_eq!(second.ops_applied, 3);
    assert!(second.held_logs.is_empty());
}

#[test]
fn a_log_held_for_seven_days_stops_waiting_even_after_few_passes() {
    let shared = tempfile::tempdir().unwrap();
    let s = OpLogDir::open(shared.path()).unwrap();
    let mut a = HlcClock::new("DEV_A");
    s.append_batch(
        "DEV_A",
        &[op(
            &mut a,
            OpPayload::UpsertInkNotebook(Box::new(notebook_on("never-synced"))),
        )],
    )
    .unwrap();
    let store = StudioStore::open_in_memory().unwrap();
    let mut me = HlcClock::new("DEV_ME");
    let key = ext_watermark_key("DEV_A");
    let rep = replay_ops_into_store(&s, &store, &mut me).unwrap();
    assert_eq!(rep.held_logs.len(), 1);
    // One day short of the limit: still waiting.
    let now = folio_model::now_ms();
    store
        .set_sync_hold(&key, now - SYNC_HOLD_MAX_MS + 86_400_000, 2, "")
        .unwrap();
    assert_eq!(
        replay_ops_into_store(&s, &store, &mut me)
            .unwrap()
            .held_logs
            .len(),
        1
    );
    // Held since seven days ago (only 3 passes): the op is skipped and the log moves on.
    store
        .set_sync_hold(&key, now - SYNC_HOLD_MAX_MS, 3, "")
        .unwrap();
    let rep = replay_ops_into_store(&s, &store, &mut me).unwrap();
    assert!(rep.held_logs.is_empty());
    assert_eq!(rep.skipped_ops, 1);
    assert!(store.get_sync_hold(&key).unwrap().is_none());
}

#[test]
fn a_lan_pull_reports_waiting_and_skipped_changes() {
    let dir_server = tempfile::tempdir().unwrap();
    let srv_ops = OpLogDir::open(dir_server.path()).unwrap();
    let mut a = HlcClock::new("DEV_SRV");
    srv_ops
        .append_batch(
            "DEV_SRV",
            &[op(
                &mut a,
                OpPayload::UpsertInkNotebook(Box::new(notebook_on("never-synced"))),
            )],
        )
        .unwrap();
    let pull = |cli_root: &Path, store: &StudioStore| {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let srv_root = dir_server.path().to_path_buf();
        let handle = std::thread::spawn(move || {
            let ops = OpLogDir::open(&srv_root).unwrap();
            let cas = folio_store::BlobCas::open(&srv_root).unwrap();
            serve_lan_sync_once(&listener, "lib1", "K7Q2M9XP", "DEV_SRV", &ops, &cas).unwrap()
        });
        let ops = OpLogDir::open(cli_root).unwrap();
        let cas = folio_store::BlobCas::open(cli_root).unwrap();
        let mut clock = HlcClock::new("DEV_CLI");
        let sum = sync_with_lan_peer(addr, "lib1", "K7Q2M9XP", &ops, store, &cas, &mut clock, &[])
            .unwrap();
        handle.join().unwrap();
        sum
    };
    let dir_client = tempfile::tempdir().unwrap();
    let store = StudioStore::open_in_memory().unwrap();
    let first = pull(dir_client.path(), &store);
    assert_eq!(first.held_logs, vec!["DEV_SRV".to_string()]);
    assert_eq!(first.skipped_ops, 0);
    store
        .set_sync_hold(
            &ext_watermark_key("DEV_SRV"),
            folio_model::now_ms() - SYNC_HOLD_MAX_MS,
            1,
            "",
        )
        .unwrap();
    let second = pull(dir_client.path(), &store);
    assert!(second.held_logs.is_empty());
    assert_eq!(second.skipped_ops, 1);
}

#[test]
fn collections_membership_and_relations_replay_into_another_store() {
    let shared = tempfile::tempdir().unwrap();
    let ops = OpLogDir::open(shared.path()).unwrap();
    let mut a = HlcClock::new("DEV_A");
    let doc = Document::new_minimal("lib1", DocKind::Vanilla, "Filed");
    let doc_id = doc.id.clone();
    let mut col = folio_model::Collection::new("lib1", None, "Reading list");
    let first = op(&mut a, OpPayload::UpsertDocument(Box::new(doc)));
    let made = op(&mut a, OpPayload::UpsertCollection(Box::new(col.clone())));
    col.name = "Renamed".into();
    let renamed = op(&mut a, OpPayload::UpsertCollection(Box::new(col.clone())));
    let filed = op(
        &mut a,
        OpPayload::SetCollectionMembership {
            collection_id: col.id.clone(),
            doc_id: doc_id.clone(),
            present: true,
        },
    );
    let related = op(
        &mut a,
        OpPayload::SetItemRelation {
            doc_a: doc_id.clone(),
            doc_b: "other".into(),
            present: true,
        },
    );
    // The rename is delivered before the creation: the newer name still wins.
    ops.append_batch("DEV_A", &[first, renamed, made, filed, related])
        .unwrap();
    let store = StudioStore::open_in_memory().unwrap();
    let mut b = HlcClock::new("DEV_B");
    replay_ops_into_store(&ops, &store, &mut b).unwrap();
    let cols = store.list_collections("lib1").unwrap();
    assert_eq!(cols.len(), 1);
    assert_eq!(cols[0].name, "Renamed");
    assert_eq!(
        store.list_collection_memberships("lib1").unwrap(),
        vec![(col.id.clone(), doc_id.clone())]
    );
    assert_eq!(store.list_item_relations("lib1").unwrap().len(), 1);
}

#[test]
fn a_collection_purge_replayed_before_its_create_retires_the_id() {
    let shared = tempfile::tempdir().unwrap();
    let ops = OpLogDir::open(shared.path()).unwrap();
    let mut a = HlcClock::new("DEV_A");
    let mut b = HlcClock::new("DEV_B");
    let mut receiver = HlcClock::new("DEV_RECEIVER");
    let store = StudioStore::open_in_memory().unwrap();

    let doc = Document::new_minimal("lib1", DocKind::Vanilla, "A paper");
    let doc_id = doc.id.clone();
    let collection = folio_model::Collection::new("lib1", None, "Reading");
    let doc_op = op(&mut a, OpPayload::UpsertDocument(Box::new(doc)));
    let created = op(
        &mut a,
        OpPayload::UpsertCollection(Box::new(collection.clone())),
    );
    let filed = op(
        &mut a,
        OpPayload::SetCollectionMembership {
            collection_id: collection.id.clone(),
            doc_id: doc_id.clone(),
            present: true,
        },
    );
    let mut trashed = collection
        .clone()
        .changing(&[folio_model::Collection::FIELD_TRASH]);
    trashed.deleted_hlc = Some(a.tick().to_sortable_string());
    let trashed = op(&mut a, OpPayload::UpsertCollection(Box::new(trashed)));
    b.observe(&trashed.hlc);
    let purge = op(
        &mut b,
        OpPayload::PurgeCollection {
            collection_id: collection.id.clone(),
            confirmed_trashed: true,
        },
    );
    a.observe(&purge.hlc);
    let restore = collection
        .clone()
        .changing(&[folio_model::Collection::FIELD_TRASH]);
    let restore = op(&mut a, OpPayload::UpsertCollection(Box::new(restore)));
    ops.append_batch("DEV_B", &[purge]).unwrap();
    replay_ops_into_store(&ops, &store, &mut receiver).unwrap();
    ops.append_batch("DEV_A", &[doc_op, created, filed, trashed, restore])
        .unwrap();
    replay_ops_into_store(&ops, &store, &mut receiver).unwrap();

    assert!(store.get_collection(&collection.id).unwrap().is_none());
    assert!(
        store
            .list_collection_memberships("lib1")
            .unwrap()
            .is_empty()
    );
    assert!(store.get_document(&doc_id).unwrap().is_some());
}
