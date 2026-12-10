//! Fix round 2 (judge J2r2 #3, #7): replayed record edits and moves to the trash are
//! newer-change-wins whatever order the device logs arrive in, and a purge that waits for its
//! move to the trash holds only itself, not the rest of its device's extension log.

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

fn upsert(d: &Document) -> OpPayload {
    OpPayload::UpsertDocument(Box::new(d.clone()))
}

fn trash(id: &str) -> OpPayload {
    OpPayload::SoftDeleteDocument { doc_id: id.into() }
}

/// (title, trashed) after replaying `first` in one pass and `second` in the next, and after
/// replaying both in one sorted pass.
fn two_passes_and_one(
    first: &[(&str, Vec<OpLogEntry>)],
    second: &[(&str, Vec<OpLogEntry>)],
    id: &str,
) -> ((String, bool), (String, bool)) {
    let state = |store: &StudioStore| {
        let d = store.get_document(id).unwrap().unwrap();
        (d.title, d.deleted_hlc.is_some())
    };
    let split = {
        let dir = tempfile::tempdir().unwrap();
        let s = OpLogDir::open(dir.path()).unwrap();
        let store = StudioStore::open_in_memory().unwrap();
        let mut me = HlcClock::new("DEV_B");
        for (dev, ops) in first {
            s.append_batch(dev, ops).unwrap();
        }
        replay_ops_into_store(&s, &store, &mut me).unwrap();
        for (dev, ops) in second {
            s.append_batch(dev, ops).unwrap();
        }
        replay_ops_into_store(&s, &store, &mut me).unwrap();
        state(&store)
    };
    let together = {
        let dir = tempfile::tempdir().unwrap();
        let s = OpLogDir::open(dir.path()).unwrap();
        let store = StudioStore::open_in_memory().unwrap();
        let mut me = HlcClock::new("DEV_B");
        for (dev, ops) in first.iter().chain(second) {
            s.append_batch(dev, ops).unwrap();
        }
        replay_ops_into_store(&s, &store, &mut me).unwrap();
        state(&store)
    };
    (split, together)
}

#[test]
fn an_older_edit_arriving_after_a_newer_trash_keeps_the_record_trashed() {
    let doc = Document::new_minimal("lib1", DocKind::Vanilla, "Original");
    let id = doc.id.clone();
    let mut edited = doc.clone();
    edited.title = "Edited on C".into();
    // A creates (1) and trashes (3); C edits its live copy at 2.
    let a = vec![at("DEV_A", 1, upsert(&doc)), at("DEV_A", 3, trash(&id))];
    let c = vec![at("DEV_C", 2, upsert(&edited))];
    for a_first in [true, false] {
        let (first, second) = if a_first {
            (vec![("DEV_A", a.clone())], vec![("DEV_C", c.clone())])
        } else {
            (vec![("DEV_C", c.clone())], vec![("DEV_A", a.clone())])
        };
        let (split, together) = two_passes_and_one(&first, &second, &id);
        assert_eq!(
            split,
            ("Edited on C".to_string(), true),
            "A first: {a_first}"
        );
        assert_eq!(split, together, "A first: {a_first}");
    }
}

#[test]
fn an_older_trash_arriving_after_a_newer_edit_does_not_trash_the_record() {
    let doc = Document::new_minimal("lib1", DocKind::Vanilla, "Original");
    let id = doc.id.clone();
    let mut edited = doc.clone();
    edited.title = "Edited on C after the trash".into();
    // A creates (1) and trashes (2); C, which never saw the trash, edits at 3.
    let a = vec![at("DEV_A", 1, upsert(&doc)), at("DEV_A", 2, trash(&id))];
    let c = vec![at("DEV_C", 3, upsert(&edited))];
    for a_first in [true, false] {
        let (first, second) = if a_first {
            (vec![("DEV_A", a.clone())], vec![("DEV_C", c.clone())])
        } else {
            (vec![("DEV_C", c.clone())], vec![("DEV_A", a.clone())])
        };
        let (split, together) = two_passes_and_one(&first, &second, &id);
        assert_eq!(
            split,
            ("Edited on C after the trash".to_string(), false),
            "A first: {a_first}"
        );
        assert_eq!(split, together, "A first: {a_first}");
    }
}

#[test]
fn an_older_edit_never_overwrites_a_newer_one() {
    let doc = Document::new_minimal("lib1", DocKind::Vanilla, "Original");
    let id = doc.id.clone();
    let mut old = doc.clone();
    old.title = "Older edit".into();
    let mut new = doc.clone();
    new.title = "Newer edit".into();
    let a = vec![at("DEV_A", 1, upsert(&doc)), at("DEV_A", 4, upsert(&new))];
    let c = vec![at("DEV_C", 2, upsert(&old)), at("DEV_C", 3, trash(&id))];
    for a_first in [true, false] {
        let (first, second) = if a_first {
            (vec![("DEV_A", a.clone())], vec![("DEV_C", c.clone())])
        } else {
            (vec![("DEV_C", c.clone())], vec![("DEV_A", a.clone())])
        };
        let (split, together) = two_passes_and_one(&first, &second, &id);
        assert_eq!(
            split,
            ("Newer edit".to_string(), false),
            "A first: {a_first}"
        );
        assert_eq!(split, together, "A first: {a_first}");
    }
}

#[test]
fn a_trash_read_before_its_record_is_kept_until_the_record_arrives() {
    // Judge J2r3 #1: B's log (B trashed X at 2) is read in pass 1, A's log (A created X at 1)
    // in pass 2. X must end up trashed, as after one sorted pass.
    let doc = Document::new_minimal("lib1", DocKind::Vanilla, "Created on A");
    let id = doc.id.clone();
    let a = vec![at("DEV_A", 1, upsert(&doc))];
    let b = vec![at("DEV_C", 2, trash(&id))];
    for trash_first in [true, false] {
        let (first, second) = if trash_first {
            (vec![("DEV_C", b.clone())], vec![("DEV_A", a.clone())])
        } else {
            (vec![("DEV_A", a.clone())], vec![("DEV_C", b.clone())])
        };
        let (split, together) = two_passes_and_one(&first, &second, &id);
        assert_eq!(
            split,
            ("Created on A".to_string(), true),
            "trash first: {trash_first}"
        );
        assert_eq!(split, together, "trash first: {trash_first}");
    }
}

#[test]
fn a_trash_read_before_its_record_loses_to_a_newer_create() {
    // The pending trash is older than the create (made after the trash on another device):
    // the record stays live, as after one sorted pass.
    let doc = Document::new_minimal("lib1", DocKind::Vanilla, "Recreated on A");
    let id = doc.id.clone();
    let a = vec![at("DEV_A", 3, upsert(&doc))];
    let b = vec![at("DEV_C", 2, trash(&id))];
    for trash_first in [true, false] {
        let (first, second) = if trash_first {
            (vec![("DEV_C", b.clone())], vec![("DEV_A", a.clone())])
        } else {
            (vec![("DEV_A", a.clone())], vec![("DEV_C", b.clone())])
        };
        let (split, together) = two_passes_and_one(&first, &second, &id);
        assert_eq!(
            split,
            ("Recreated on A".to_string(), false),
            "trash first: {trash_first}"
        );
        assert_eq!(split, together, "trash first: {trash_first}");
    }
}

#[test]
fn a_trash_before_its_record_then_an_edit_between_keeps_the_newest_fields_trashed() {
    // Trash (3) read first; then the create (1) and an edit (2) from two later passes.
    let doc = Document::new_minimal("lib1", DocKind::Vanilla, "Original");
    let id = doc.id.clone();
    let mut edited = doc.clone();
    edited.title = "Edited at 2".into();
    let dir = tempfile::tempdir().unwrap();
    let s = OpLogDir::open(dir.path()).unwrap();
    let store = StudioStore::open_in_memory().unwrap();
    let mut me = HlcClock::new("DEV_B");
    for (dev, ops) in [
        ("DEV_C", vec![at("DEV_C", 3, trash(&id))]),
        ("DEV_A", vec![at("DEV_A", 1, upsert(&doc))]),
        ("DEV_D", vec![at("DEV_D", 2, upsert(&edited))]),
    ] {
        s.append_batch(dev, &ops).unwrap();
        replay_ops_into_store(&s, &store, &mut me).unwrap();
    }
    let d = store.get_document(&id).unwrap().unwrap();
    assert_eq!(d.title, "Edited at 2");
    assert!(d.deleted_hlc.is_some());
}

#[test]
fn a_waiting_purge_holds_only_itself() {
    let writer = tempfile::tempdir().unwrap();
    let w = OpLogDir::open(writer.path()).unwrap();
    let doc = Document::new_minimal("lib1", DocKind::Vanilla, "Purged later");
    let id = doc.id.clone();
    let keep = Document::new_minimal("lib1", DocKind::Vanilla, "Marked");
    w.append_batch("DEV_A", &[at("DEV_A", 1, upsert(&doc))])
        .unwrap();
    let shared = tempfile::tempdir().unwrap();
    let s = OpLogDir::open(shared.path()).unwrap();
    std::fs::copy(w.device_log_path("DEV_A"), s.device_log_path("DEV_A")).unwrap();
    w.append_batch(
        "DEV_A",
        &[
            at("DEV_A", 2, upsert(&keep)),
            at("DEV_A", 3, trash(&id)),
            at("DEV_A", 4, OpPayload::PurgeDocument { doc_id: id.clone() }),
            at(
                "DEV_A",
                5,
                OpPayload::SetLibraryMark {
                    mark: folio_model::LIBRARY_MARK_MY_PUBLICATION.into(),
                    key: keep.id.clone(),
                    present: true,
                },
            ),
        ],
    )
    .unwrap();
    let store = StudioStore::open_in_memory().unwrap();
    let mut me = HlcClock::new("DEV_B");
    // Only the creation and A's extension log have arrived: the purge must wait for the
    // trash, but the mark after it applies now.
    std::fs::copy(w.ext_log_path("DEV_A"), s.ext_log_path("DEV_A")).unwrap();
    let rep = replay_ops_into_store(&s, &store, &mut me).unwrap();
    assert_eq!(rep.waiting_purges, 1);
    assert!(rep.held_logs.is_empty());
    let marks = store.list_library_marks("lib1").unwrap();
    assert_eq!(marks.len(), 1, "the mark did not wait for the purge");
    assert!(store.get_document(&id).unwrap().is_some());
    // A pass with nothing new still waits, without holding anything else.
    let rep = replay_ops_into_store(&s, &store, &mut me).unwrap();
    assert_eq!(rep.waiting_purges, 1);
    // The core log arrives: the purge applies.
    std::fs::copy(w.device_log_path("DEV_A"), s.device_log_path("DEV_A")).unwrap();
    let rep = replay_ops_into_store(&s, &store, &mut me).unwrap();
    assert_eq!(rep.waiting_purges, 0);
    assert!(store.get_document(&id).unwrap().is_none());
    assert!(store.get_document(&keep.id).unwrap().is_some());
    assert!(store.list_sync_holds(PURGE_HOLD_PREFIX).unwrap().is_empty());
}

#[test]
fn a_purge_that_waits_past_the_limit_applies() {
    let doc = Document::new_minimal("lib1", DocKind::Vanilla, "Never trashed here");
    let id = doc.id.clone();
    let shared = tempfile::tempdir().unwrap();
    let s = OpLogDir::open(shared.path()).unwrap();
    s.append_batch("DEV_C", &[at("DEV_C", 1, upsert(&doc))])
        .unwrap();
    // A's extension log only: its core log (with the trash) never arrives.
    let writer = tempfile::tempdir().unwrap();
    let w = OpLogDir::open(writer.path()).unwrap();
    w.append_batch(
        "DEV_A",
        &[at(
            "DEV_A",
            4,
            OpPayload::PurgeDocument { doc_id: id.clone() },
        )],
    )
    .unwrap();
    std::fs::copy(w.ext_log_path("DEV_A"), s.ext_log_path("DEV_A")).unwrap();
    let store = StudioStore::open_in_memory().unwrap();
    let mut me = HlcClock::new("DEV_B");
    for _ in 0..SYNC_HOLD_MAX_PASSES {
        let rep = replay_ops_into_store(&s, &store, &mut me).unwrap();
        assert_eq!(rep.waiting_purges, 1);
    }
    let rep = replay_ops_into_store(&s, &store, &mut me).unwrap();
    assert_eq!(rep.waiting_purges, 0);
    // The record's last change (1) is older than the purge (4): it goes.
    assert!(store.get_document(&id).unwrap().is_none());
}
