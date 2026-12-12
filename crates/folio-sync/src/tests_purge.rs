//! Tests for "Delete permanently" across devices: a purge waits for the move to the trash that
//! precedes it, leaves a tombstone so an older copy can't come back, and library marks merge.

use super::*;
use folio_model::{DocKind, Document};

const T0: u64 = 1_700_000_000_000;

fn at(dev: &str, wall: u64, payload: OpPayload) -> OpLogEntry {
    OpLogEntry {
        hlc: HlcTimestamp::new(T0 + wall, 0, dev),
        library_id: "lib1".into(),
        payload,
    }
}

fn copy_log(from: &OpLogDir, to: &OpLogDir, ext: bool, dev: &str) {
    let (src, dst) = if ext {
        (from.ext_log_path(dev), to.ext_log_path(dev))
    } else {
        (from.device_log_path(dev), to.device_log_path(dev))
    };
    fs::copy(src, dst).unwrap();
}

fn purge(id: &str) -> OpPayload {
    OpPayload::PurgeDocument { doc_id: id.into() }
}

fn trash(id: &str) -> OpPayload {
    OpPayload::SoftDeleteDocument { doc_id: id.into() }
}

#[test]
fn a_purge_whose_extension_log_arrives_first_waits_for_the_trash_and_then_applies() {
    let writer = tempfile::tempdir().unwrap();
    let w = OpLogDir::open(writer.path()).unwrap();
    let doc = Document::new_minimal("lib1", DocKind::Vanilla, "Gone soon");
    let id = doc.id.clone();
    w.append_batch(
        "DEV_A",
        &[at("DEV_A", 1, OpPayload::UpsertDocument(Box::new(doc)))],
    )
    .unwrap();

    let shared = tempfile::tempdir().unwrap();
    let s = OpLogDir::open(shared.path()).unwrap();
    let store = StudioStore::open_in_memory().unwrap();
    let mut me = HlcClock::new("DEV_B");
    copy_log(&w, &s, false, "DEV_A");
    replay_ops_into_store(&s, &store, &mut me).unwrap();
    assert!(store.get_document(&id).unwrap().is_some());

    // Device A trashes (core log) and then empties the trash (extension log).
    w.append_batch(
        "DEV_A",
        &[at("DEV_A", 2, trash(&id)), at("DEV_A", 3, purge(&id))],
    )
    .unwrap();
    copy_log(&w, &s, true, "DEV_A");
    let rep = replay_ops_into_store(&s, &store, &mut me).unwrap();
    assert_eq!(rep.waiting_purges, 1, "the purge waits");
    assert!(
        rep.held_logs.is_empty(),
        "by itself, not with its whole log"
    );
    assert!(store.get_document(&id).unwrap().is_some());

    copy_log(&w, &s, false, "DEV_A");
    let rep = replay_ops_into_store(&s, &store, &mut me).unwrap();
    assert!(rep.held_logs.is_empty());
    assert_eq!(rep.waiting_purges, 0);
    assert!(
        store.get_document(&id).unwrap().is_none(),
        "purged once the trash arrived"
    );
    assert!(store.document_purge_hlc(&id).unwrap().is_some());
}

#[test]
fn a_purge_applies_in_log_order_and_before_the_record_ever_arrived() {
    for ext_first in [false, true] {
        let writer = tempfile::tempdir().unwrap();
        let w = OpLogDir::open(writer.path()).unwrap();
        let doc = Document::new_minimal("lib1", DocKind::Vanilla, "Gone");
        let id = doc.id.clone();
        w.append_batch(
            "DEV_A",
            &[
                at("DEV_A", 1, OpPayload::UpsertDocument(Box::new(doc))),
                at("DEV_A", 2, trash(&id)),
                at("DEV_A", 3, purge(&id)),
            ],
        )
        .unwrap();
        let shared = tempfile::tempdir().unwrap();
        let s = OpLogDir::open(shared.path()).unwrap();
        let store = StudioStore::open_in_memory().unwrap();
        let mut me = HlcClock::new("DEV_B");
        copy_log(&w, &s, !ext_first, "DEV_A");
        replay_ops_into_store(&s, &store, &mut me).unwrap();
        copy_log(&w, &s, ext_first, "DEV_A");
        replay_ops_into_store(&s, &store, &mut me).unwrap();
        assert!(
            store.get_document(&id).unwrap().is_none(),
            "ext first: {ext_first}"
        );
        assert!(store.list_trashed_document_ids("lib1").unwrap().is_empty());
    }
}

#[test]
fn an_older_copy_from_a_third_device_does_not_bring_a_purged_record_back() {
    let doc = Document::new_minimal("lib1", DocKind::Vanilla, "Purged");
    let id = doc.id.clone();
    let mut edited = doc.clone();
    edited.title = "Edited on C before the purge".into();
    let shared = tempfile::tempdir().unwrap();
    let s = OpLogDir::open(shared.path()).unwrap();
    s.append_batch(
        "DEV_A",
        &[
            at("DEV_A", 1, OpPayload::UpsertDocument(Box::new(doc))),
            at("DEV_A", 3, trash(&id)),
            at("DEV_A", 4, purge(&id)),
        ],
    )
    .unwrap();
    let store = StudioStore::open_in_memory().unwrap();
    let mut me = HlcClock::new("DEV_B");
    replay_ops_into_store(&s, &store, &mut me).unwrap();
    assert!(store.get_document(&id).unwrap().is_none());

    // Device C's log, with an edit made before the purge, arrives late.
    s.append_batch(
        "DEV_C",
        &[at(
            "DEV_C",
            2,
            OpPayload::UpsertDocument(Box::new(edited.clone())),
        )],
    )
    .unwrap();
    replay_ops_into_store(&s, &store, &mut me).unwrap();
    assert!(
        store.get_document(&id).unwrap().is_none(),
        "the purge is newer"
    );

    // An edit made after the purge is a newer change and brings the record back.
    edited.title = "Restored on C after the purge".into();
    s.append_batch(
        "DEV_C",
        &[at("DEV_C", 9, OpPayload::UpsertDocument(Box::new(edited)))],
    )
    .unwrap();
    replay_ops_into_store(&s, &store, &mut me).unwrap();
    assert_eq!(
        store.get_document(&id).unwrap().unwrap().title,
        "Restored on C after the purge"
    );
}

#[test]
fn a_record_restored_here_after_the_purge_is_kept() {
    let doc = Document::new_minimal("lib1", DocKind::Vanilla, "Kept");
    let id = doc.id.clone();
    let shared = tempfile::tempdir().unwrap();
    let s = OpLogDir::open(shared.path()).unwrap();
    let mut restored = doc.clone();
    restored.deleted_hlc = None;
    s.append_batch(
        "DEV_A",
        &[
            at("DEV_A", 1, OpPayload::UpsertDocument(Box::new(doc))),
            at("DEV_A", 2, trash(&id)),
            at("DEV_A", 4, purge(&id)),
        ],
    )
    .unwrap();
    s.append_batch(
        "DEV_C",
        &[at(
            "DEV_C",
            5,
            OpPayload::UpsertDocument(Box::new(restored)),
        )],
    )
    .unwrap();
    let store = StudioStore::open_in_memory().unwrap();
    let mut me = HlcClock::new("DEV_B");
    replay_ops_into_store(&s, &store, &mut me).unwrap();
    let d = store.get_document(&id).unwrap().unwrap();
    assert!(d.deleted_hlc.is_none());
}

#[test]
fn library_marks_from_two_devices_merge_per_key() {
    let mark = |dev: &str, wall: u64, key: &str, present: bool| {
        at(
            dev,
            wall,
            OpPayload::SetLibraryMark {
                mark: folio_model::LIBRARY_MARK_MY_PUBLICATION.into(),
                key: key.into(),
                present,
            },
        )
    };
    for a_first in [true, false] {
        let shared = tempfile::tempdir().unwrap();
        let s = OpLogDir::open(shared.path()).unwrap();
        let a = [mark("DEV_A", 1, "d1", true), mark("DEV_A", 5, "d3", false)];
        let c = [mark("DEV_C", 2, "d2", true), mark("DEV_C", 3, "d3", true)];
        let store = StudioStore::open_in_memory().unwrap();
        let mut me = HlcClock::new("DEV_B");
        let (first, second) = if a_first {
            (("DEV_A", &a), ("DEV_C", &c))
        } else {
            (("DEV_C", &c), ("DEV_A", &a))
        };
        s.append_batch(first.0, first.1).unwrap();
        replay_ops_into_store(&s, &store, &mut me).unwrap();
        s.append_batch(second.0, second.1).unwrap();
        replay_ops_into_store(&s, &store, &mut me).unwrap();
        let keys: Vec<String> = store
            .list_library_marks("lib1")
            .unwrap()
            .into_iter()
            .map(|(_, k)| k)
            .collect();
        assert_eq!(
            keys,
            vec!["d1".to_string(), "d2".to_string()],
            "a first: {a_first}"
        );
    }
}
