//! Sync replay when a database refuses an op: only CHECK failures are skipped; screening
//! decisions create their review project on a fresh device.

use super::*;
use folio_model::{DocKind, Document, TagKind};

#[test]
fn an_op_this_database_rejects_is_skipped_and_sync_continues() {
    let shared = tempfile::tempdir().unwrap();
    let ops = OpLogDir::open(shared.path()).unwrap();
    let mut clock_new = HlcClock::new("DEV_NEW");
    let doc = Document::new_minimal("lib1", DocKind::EpubReflow, "Paper");
    let doc_id = doc.id.clone();
    let dev = clock_new.device_id().to_string();
    ops.append_batch(
        &dev,
        &[
            OpLogEntry {
                hlc: clock_new.tick(),
                library_id: "lib1".into(),
                payload: OpPayload::UpsertDocument(Box::new(doc)),
            },
            // A decision value a future build might allow but this schema's CHECK refuses
            // (the review project is created by the sync, so only the CHECK can fail).
            OpLogEntry {
                hlc: clock_new.tick(),
                library_id: "lib1".into(),
                payload: OpPayload::RecordScreeningDecision(Box::new(
                    folio_model::ReviewDecision {
                        project_id: "review-lib1".into(),
                        doc_id: doc_id.clone(),
                        decision: 7,
                        predicted_score: 0.5,
                        decided_at_ms: Some(1),
                        reason: String::new(),
                    },
                )),
            },
            OpLogEntry {
                hlc: clock_new.tick(),
                library_id: "lib1".into(),
                payload: OpPayload::AddTag {
                    doc_id: doc_id.clone(),
                    name: "after".into(),
                    kind: TagKind::Manual,
                    score: 1.0,
                },
            },
        ],
    )
    .unwrap();
    let store = StudioStore::open_in_memory().unwrap();
    let mut clock_old = HlcClock::new("DEV_OLD");
    let rep = replay_ops_into_store(&ops, &store, &mut clock_old).unwrap();
    assert_eq!(rep.ops_skipped, 1);
    assert_eq!(rep.ops_applied, 2);
    assert_eq!(store.list_document_tags(&doc_id).unwrap().len(), 1);
    // The watermark moved past the rejected op, so it is not retried forever.
    let again = replay_ops_into_store(&ops, &store, &mut clock_old).unwrap();
    assert_eq!(again.ops_applied + again.ops_skipped, 0);
}

fn decision_op(clock: &mut HlcClock, doc_id: &str, decision: i8) -> OpLogEntry {
    OpLogEntry {
        hlc: clock.tick(),
        library_id: "lib1".into(),
        payload: OpPayload::RecordScreeningDecision(Box::new(folio_model::ReviewDecision {
            project_id: "review-lib1".into(),
            doc_id: doc_id.to_string(),
            decision,
            predicted_score: 0.5,
            decided_at_ms: Some(1),
            reason: "Wrong population".into(),
        })),
    }
}

#[test]
fn a_real_decision_syncs_to_a_device_that_never_opened_screening() {
    let shared = tempfile::tempdir().unwrap();
    let ops = OpLogDir::open(shared.path()).unwrap();
    let mut clock = HlcClock::new("DEV_A");
    let doc = Document::new_minimal("lib1", DocKind::EpubReflow, "Paper");
    let doc_id = doc.id.clone();
    let dev = clock.device_id().to_string();
    let upsert = OpLogEntry {
        hlc: clock.tick(),
        library_id: "lib1".into(),
        payload: OpPayload::UpsertDocument(Box::new(doc)),
    };
    let include = decision_op(&mut clock, &doc_id, 1);
    ops.append_batch(&dev, &[upsert, include]).unwrap();
    // A fresh store has no review project; the decision must still land.
    let store = StudioStore::open_in_memory().unwrap();
    let mut clock_b = HlcClock::new("DEV_B");
    let rep = replay_ops_into_store(&ops, &store, &mut clock_b).unwrap();
    assert_eq!((rep.ops_applied, rep.ops_skipped), (2, 0));
    let got = store.list_review_decisions("review-lib1").unwrap();
    assert_eq!(got.len(), 1);
    assert_eq!(got[0].decision, 1);
    assert_eq!(got[0].reason, "Wrong population");
}

#[test]
fn a_decision_for_a_missing_document_stops_the_sync_instead_of_being_dropped() {
    let shared = tempfile::tempdir().unwrap();
    let ops = OpLogDir::open(shared.path()).unwrap();
    let mut clock = HlcClock::new("DEV_A");
    let dev = clock.device_id().to_string();
    let op = decision_op(&mut clock, "no-such-doc", 1);
    ops.append_batch(&dev, &[op]).unwrap();
    let store = StudioStore::open_in_memory().unwrap();
    let mut clock_b = HlcClock::new("DEV_B");
    // A foreign-key failure is not a CHECK failure: it is reported, and the watermark stays put.
    assert!(replay_ops_into_store(&ops, &store, &mut clock_b).is_err());
    assert!(replay_ops_into_store(&ops, &store, &mut clock_b).is_err());
}
