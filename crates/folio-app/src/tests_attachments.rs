//! Tests for extra attachments (stored, linked, snapshots), the base directory, conversions,
//! renaming, primary swaps, trash and file clean-up, the integrity scan, sync replay, and the
//! `/connector/saveSnapshot` endpoint over real HTTP.

use super::*;
use crate::connector::{ConnectorSettings, serve_connector_request};
use crate::connector_hub::{ConnectorEvent, ConnectorHub, HubBackend};
use folio_model::{AttachmentKind, SnapshotHighlight};
use std::io::{Read, Write};
use std::sync::Mutex;

const PDF_A: &[u8] = b"%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF primary";
const PDF_B: &[u8] = b"%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF supplement";

fn engine_with_doc() -> (tempfile::TempDir, StudioEngine, String, String) {
    let dir = tempfile::tempdir().unwrap();
    let mut engine = StudioEngine::open(dir.path().join("studio")).unwrap();
    let lib = engine.ensure_default_library().unwrap().id;
    let doc = engine
        .create_vanilla_reference(&lib, "A paper", "Smith", Some(2020), "J", None, "")
        .unwrap();
    (dir, engine, lib, doc.id)
}

#[test]
fn stored_attachments_are_listed_renamed_trashed_and_purged_with_their_file() {
    let (_d, mut e, _lib, doc) = engine_with_doc();
    let a = e
        .add_attachment_bytes(&doc, "Supp data.xlsx", b"PK\x03\x04 data", None, None)
        .unwrap();
    assert_eq!(a.kind, AttachmentKind::Stored);
    assert_eq!(a.ext, "xlsx");
    assert_eq!(a.title, "Supp data");
    assert_eq!(a.file_name, "Supp data.xlsx");
    let views = e.list_doc_attachments(&doc, false, None).unwrap();
    assert_eq!(views.len(), 1);
    assert!(views[0].exists);
    let blob = PathBuf::from(views[0].path.clone().unwrap());

    let a = e
        .update_attachment_names(&a.id, Some("Dataset S1"), Some("Smith 2020 - data"))
        .unwrap();
    assert_eq!(a.title, "Dataset S1");
    assert_eq!(a.file_name, "Smith 2020 - data.xlsx");

    // Purging needs the trash first.
    assert!(e.purge_attachment(&a.id).is_err());
    e.trash_attachment(&a.id).unwrap();
    assert!(
        e.list_doc_attachments(&doc, false, None)
            .unwrap()
            .is_empty()
    );
    e.restore_attachment(&a.id).unwrap();
    assert_eq!(e.list_doc_attachments(&doc, false, None).unwrap().len(), 1);
    e.trash_attachment(&a.id).unwrap();
    assert!(blob.is_file());
    assert!(e.purge_attachment(&a.id).unwrap());
    assert!(!blob.exists(), "the unused stored file is deleted");
}

#[test]
fn a_shared_blob_survives_until_its_last_user_goes() {
    let (_d, mut e, lib, doc) = engine_with_doc();
    e.attach_bytes_to_vanilla_doc(&doc, "p.pdf", PDF_A).unwrap();
    let other = e
        .create_vanilla_reference(&lib, "Other", "Jones", None, "", None, "")
        .unwrap();
    // The same bytes as an extra attachment of another item.
    let a = e
        .add_attachment_bytes(&other.id, "copy.pdf", PDF_A, None, None)
        .unwrap();
    let supp = e
        .add_attachment_bytes(&doc, "supp.pdf", PDF_B, None, None)
        .unwrap();
    let blob_a = e
        .cas()
        .blob_path(a.content_blake3.as_deref().unwrap(), "pdf");
    let blob_b = e
        .cas()
        .blob_path(supp.content_blake3.as_deref().unwrap(), "pdf");
    e.soft_delete_document(&doc).unwrap();
    assert!(e.purge_document(&doc).unwrap());
    assert!(
        blob_a.is_file(),
        "still used by the other item's attachment"
    );
    assert!(
        !blob_b.exists(),
        "the supplement only this item used is gone"
    );
    assert!(e.list_doc_attachments(&doc, true, None).unwrap().is_empty());
    e.trash_attachment(&a.id).unwrap();
    e.purge_attachment(&a.id).unwrap();
    assert!(!blob_a.exists());
}

#[test]
fn linked_files_use_the_base_directory_and_can_be_relinked_converted_and_renamed() {
    let (dir, mut e, lib, doc) = engine_with_doc();
    let base = dir.path().join("Papers");
    fs::create_dir_all(base.join("2020")).unwrap();
    let file = base.join("2020").join("smith.pdf");
    fs::write(&file, PDF_B).unwrap();

    // Base directory inside the data folder is refused.
    assert!(
        e.add_attachment_file(&doc, &file, true, None, Some(&dir.path().join("studio")))
            .is_err()
    );
    let a = e
        .add_attachment_file(&doc, &file, true, None, Some(&base))
        .unwrap();
    assert_eq!(a.kind, AttachmentKind::Linked);
    assert!(a.link_relative);
    assert_eq!(a.link_path.as_deref(), Some("2020/smith.pdf"));
    assert_eq!(a.content_blake3, None);
    let v = &e.list_doc_attachments(&doc, false, Some(&base)).unwrap()[0];
    assert!(v.exists);
    // Without the base directory the relative path cannot be found.
    assert!(!e.list_doc_attachments(&doc, false, None).unwrap()[0].exists);

    // Rename on disk.
    let a = e
        .rename_linked_attachment_file(&a.id, "Smith 2020 - A paper", Some(&base))
        .unwrap();
    assert_eq!(
        a.link_path.as_deref(),
        Some("2020/Smith 2020 - A paper.pdf")
    );
    assert!(base.join("2020/Smith 2020 - A paper.pdf").is_file());
    assert!(!file.exists());

    // The file moves; the scan finds it by name and Locate relinks it.
    fs::create_dir_all(base.join("moved")).unwrap();
    fs::rename(
        base.join("2020/Smith 2020 - A paper.pdf"),
        base.join("moved/Smith 2020 - A paper.pdf"),
    )
    .unwrap();
    let report = e.scan_attachment_integrity(&lib, Some(&base)).unwrap();
    assert_eq!(report.missing_linked.len(), 1);
    let found = e.find_moved_linked_files(&lib, &base).unwrap();
    assert_eq!(found.len(), 1);
    let a = e
        .relink_attachment(&a.id, Path::new(&found[0].1), Some(&base))
        .unwrap();
    assert_eq!(
        a.link_path.as_deref(),
        Some("moved/Smith 2020 - A paper.pdf")
    );

    // Linked → stored keeps the file on disk; stored → linked writes it out.
    let a = e.convert_linked_to_stored(&a.id, Some(&base)).unwrap();
    assert_eq!(a.kind, AttachmentKind::Stored);
    assert!(base.join("moved/Smith 2020 - A paper.pdf").is_file());
    let blob = e
        .cas()
        .blob_path(a.content_blake3.as_deref().unwrap(), "pdf");
    assert!(blob.is_file());
    let dest = base.join("out").join("copy.pdf");
    let a = e
        .convert_stored_to_linked(&a.id, &dest, Some(&base))
        .unwrap();
    assert_eq!(a.kind, AttachmentKind::Linked);
    assert_eq!(fs::read(&dest).unwrap(), PDF_B);
    assert!(
        !blob.exists(),
        "the stored copy no other record uses is removed"
    );
    // Never over an existing file.
    let a2 = e
        .add_attachment_bytes(&doc, "x.pdf", PDF_A, None, None)
        .unwrap();
    assert!(
        e.convert_stored_to_linked(&a2.id, &dest, Some(&base))
            .is_err()
    );
    // A relative path cannot climb out of the base directory.
    let mut evil = a.clone();
    evil.link_path = Some("../../etc/passwd".into());
    evil.link_relative = true;
    assert!(crate::engine_attachments::resolve_link(&evil, Some(&base)).is_none());
}

#[test]
fn set_primary_swaps_files_and_keeps_the_old_one() {
    let (_d, mut e, _lib, doc) = engine_with_doc();
    e.attach_bytes_to_vanilla_doc(&doc, "p.pdf", PDF_A).unwrap();
    let old_hash = e
        .store()
        .get_document(&doc)
        .unwrap()
        .unwrap()
        .content_blake3;
    let supp = e
        .add_attachment_bytes(&doc, "accepted.pdf", PDF_B, None, None)
        .unwrap();
    let new_doc = e
        .set_attachment_primary(&supp.id, Some("Published version"))
        .unwrap();
    assert_eq!(new_doc.content_blake3, supp.content_blake3);
    assert_eq!(new_doc.doc_kind, DocKind::Pdf);
    let list = e.list_doc_attachments(&doc, false, None).unwrap();
    assert_eq!(list.len(), 1);
    assert_eq!(list[0].attachment.content_blake3, old_hash);
    assert_eq!(list[0].attachment.title, "Published version");
    // Non-PDF files cannot be primary.
    let x = e
        .add_attachment_bytes(&doc, "t.txt", b"hello", None, None)
        .unwrap();
    assert!(e.set_attachment_primary(&x.id, None).is_err());
}

#[test]
fn snapshots_are_cleaned_and_keep_highlights() {
    let (_d, mut e, _lib, doc) = engine_with_doc();
    let a = e
        .save_web_snapshot(
            &doc,
            "Page",
            "https://example.org/a",
            "<p onclick=\"x()\">Hi</p><script>bad()</script>",
        )
        .unwrap();
    assert_eq!(a.kind, AttachmentKind::Snapshot);
    let (bytes, ext) = e.read_attachment_bytes(&a.id, None).unwrap();
    assert_eq!(ext, "html");
    assert_eq!(String::from_utf8(bytes).unwrap(), "<p>Hi</p>");
    let h = SnapshotHighlight {
        id: "h1".into(),
        exact: "Hi".into(),
        prefix: String::new(),
        suffix: String::new(),
        color: "yellow".into(),
        comment: "note".into(),
        created_at_ms: 1,
    };
    let a = e.set_snapshot_highlights(&a.id, vec![h.clone()]).unwrap();
    assert_eq!(a.highlights, vec![h]);
    // The copy opened in another app forbids scripts even if the cleaning missed one.
    let opened = e.attachment_open_path(&a.id, None).unwrap();
    let text = std::fs::read_to_string(&opened).unwrap();
    assert!(
        text.starts_with(
            "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'"
        )
    );
    assert!(text.ends_with("<p>Hi</p>"));
}

#[test]
fn executables_are_never_opened() {
    let (_d, mut e, _lib, doc) = engine_with_doc();
    let a = e
        .add_attachment_bytes(&doc, "run.exe", b"MZ", None, None)
        .unwrap();
    assert!(e.attachment_open_path(&a.id, None).is_err());
}

#[test]
fn integrity_scan_reports_orphans_and_sizes_and_removes_orphans() {
    let (_d, mut e, lib, doc) = engine_with_doc();
    e.attach_bytes_to_vanilla_doc(&doc, "p.pdf", PDF_A).unwrap();
    e.add_attachment_bytes(&doc, "s.pdf", PDF_B, None, None)
        .unwrap();
    let (orphan, _) = e.cas().put_bytes(b"nobody uses me", "pdf").unwrap();
    let r = e.scan_attachment_integrity(&lib, None).unwrap();
    assert_eq!(r.orphan_blobs.len(), 1);
    assert_eq!(r.orphan_blobs[0].hash, orphan);
    let stats = r.per_doc.iter().find(|s| s.doc_id == doc).unwrap();
    assert_eq!(stats.files, 2);
    assert_eq!(stats.bytes, (PDF_A.len() + PDF_B.len()) as u64);
    let (n, bytes) = e
        .remove_orphan_blobs(&[(orphan.clone(), "pdf".into())])
        .unwrap();
    assert_eq!((n, bytes), (1, 14));
    assert!(
        e.scan_attachment_integrity(&lib, None)
            .unwrap()
            .orphan_blobs
            .is_empty()
    );
    let idx = e.attachment_index(&lib).unwrap();
    assert_eq!(idx.attachments.len(), 1);
    assert_eq!(
        idx.primary_bytes.get(&doc).copied(),
        Some(PDF_A.len() as u64)
    );
}

#[test]
fn attachment_ops_replay_into_a_second_device() {
    let dir = tempfile::tempdir().unwrap();
    let shared = dir.path().join("studio");
    let mut a = StudioEngine::open(&shared).unwrap();
    let lib = a.ensure_default_library().unwrap().id;
    let doc = a
        .create_vanilla_reference(&lib, "P", "", None, "", None, "")
        .unwrap();
    let att = a
        .add_attachment_bytes(&doc.id, "s.pdf", PDF_B, Some("Supplement"), None)
        .unwrap();
    a.update_attachment_names(&att.id, Some("Supplement S1"), None)
        .unwrap();
    // A second store replays the op logs.
    let store = StudioStore::open_in_memory().unwrap();
    let ops = folio_sync::OpLogDir::open(&shared).unwrap();
    let mut clock = folio_sync::HlcClock::new("DEV_B");
    folio_sync::replay_ops_into_store(&ops, &store, &mut clock).unwrap();
    let got = store.list_attachments_for_doc(&doc.id, false).unwrap();
    assert_eq!(got.len(), 1);
    assert_eq!(got[0].title, "Supplement S1");
    assert_eq!(
        store.attachment_blob_keys(&lib).unwrap(),
        vec![(att.content_blake3.clone().unwrap(), "pdf".into())]
    );
}

#[test]
fn merging_duplicates_moves_attachments_and_keeps_a_different_file() {
    let (_d, mut e, lib, keep) = engine_with_doc();
    e.attach_bytes_to_vanilla_doc(&keep, "k.pdf", PDF_A)
        .unwrap();
    let from = e
        .create_vanilla_reference(
            &lib,
            "A paper (preprint)",
            "Smith",
            Some(2020),
            "J",
            None,
            "",
        )
        .unwrap()
        .id;
    e.attach_bytes_to_vanilla_doc(&from, "f.pdf", PDF_B)
        .unwrap();
    let supp = e
        .add_attachment_bytes(&from, "Supp.xlsx", b"PK\x03\x04 supp", None, None)
        .unwrap();
    let trashed = e
        .add_attachment_bytes(&from, "old.txt", b"old notes", None, None)
        .unwrap();
    e.trash_attachment(&trashed.id).unwrap();
    let from_hash = e
        .store()
        .get_document(&from)
        .unwrap()
        .unwrap()
        .content_blake3
        .unwrap();

    let out = e.merge_duplicate_into(&keep, &from).unwrap();
    assert_eq!(out.attachments_moved, 1);
    assert!(out.file_kept_as_attachment);
    let on_keep = e.list_doc_attachments(&keep, false, None).unwrap();
    assert_eq!(on_keep.len(), 2);
    assert!(on_keep.iter().any(|v| v.attachment.id == supp.id));
    let kept_file = on_keep
        .iter()
        .find(|v| v.attachment.content_blake3.as_deref() == Some(from_hash.as_str()))
        .expect("the copy's PDF is a stored attachment of the kept record");
    assert_eq!(kept_file.attachment.ext, "pdf");
    assert_eq!(kept_file.attachment.file_name, "A paper (preprint).pdf");
    assert!(kept_file.exists);
    // The trashed attachment stays with the copy.
    assert_eq!(
        e.store()
            .list_attachments_for_doc(&from, true)
            .unwrap()
            .len(),
        1
    );

    // Emptying the trash (purging the copy) leaves every moved file in place.
    assert!(e.purge_document(&from).unwrap());
    for v in e.list_doc_attachments(&keep, false, None).unwrap() {
        assert!(v.exists, "{} survives the purge", v.attachment.file_name);
    }

    // The moves are synced: a second store replaying the logs has them on the kept record.
    let store = StudioStore::open_in_memory().unwrap();
    let ops = folio_sync::OpLogDir::open(e.root()).unwrap();
    let mut clock = folio_sync::HlcClock::new("DEV_B");
    folio_sync::replay_ops_into_store(&ops, &store, &mut clock).unwrap();
    assert_eq!(
        store.list_attachments_for_doc(&keep, false).unwrap().len(),
        2
    );
}

// --- /connector/saveSnapshot over HTTP ---

const TOKEN: &str = "ABCDEFGHJKLMNPQRSTUVWXYZ";

fn call(
    hub: &Mutex<ConnectorHub>,
    engine: &Mutex<StudioEngine>,
    lib: &str,
    headers: &str,
    body: &[u8],
) -> (u16, serde_json::Value, Vec<ConnectorEvent>) {
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = listener.local_addr().unwrap();
    let mut raw = format!(
        "POST /connector/saveSnapshot HTTP/1.1\r\nHost: 127.0.0.1:23119\r\n{headers}Content-Length: {}\r\n\r\n",
        body.len()
    )
    .into_bytes();
    raw.extend_from_slice(body);
    let client = std::thread::spawn(move || {
        let mut s = std::net::TcpStream::connect(addr).unwrap();
        s.write_all(&raw).unwrap();
        let mut resp = Vec::new();
        let _ = s.read_to_end(&mut resp);
        String::from_utf8_lossy(&resp).into_owned()
    });
    let (stream, _) = listener.accept().unwrap();
    let mut backend = HubBackend::new(hub, engine, lib);
    let settings = ConnectorSettings {
        token: TOKEN.into(),
        allow_zotero_connector: false,
    };
    serve_connector_request(
        stream,
        &settings,
        &mut backend,
        std::time::Duration::from_secs(5),
    )
    .unwrap();
    let resp = client.join().unwrap();
    let code: u16 = resp[9..12].parse().unwrap();
    let body = resp.split_once("\r\n\r\n").map(|x| x.1).unwrap_or("");
    (
        code,
        serde_json::from_str(body).unwrap_or(serde_json::Value::Null),
        backend.take_events(),
    )
}

fn json_headers(token: &str) -> String {
    format!("X-Folio-Connector: 1\r\nX-Folio-Token: {token}\r\nContent-Type: application/json\r\n")
}

#[test]
fn save_snapshot_endpoint_needs_the_token_and_stores_a_clean_snapshot() {
    let dir = tempfile::tempdir().unwrap();
    let mut engine = StudioEngine::open(dir.path()).unwrap();
    let lib = engine.ensure_default_library().unwrap().id;
    let existing = engine
        .create_vanilla_reference(&lib, "Known", "", None, "", None, "")
        .unwrap();
    let hub = Mutex::new(ConnectorHub::new(dir.path()));
    let engine = Mutex::new(engine);
    let body = serde_json::json!({
        "url": "https://news.example/article",
        "title": "An article",
        "html": "<html><body><h1>An article</h1><script>steal()</script><p onmouseover='x()'>Text</p></body></html>",
    });

    // Wrong token: refused before the body is read.
    let (code, _, ev) = call(
        &hub,
        &engine,
        &lib,
        &json_headers("WRONGWRONGWRONGWRONGWRON"),
        body.to_string().as_bytes(),
    );
    assert_eq!(code, 401);
    assert!(ev.is_empty());

    // New page: a web page record is made and the snapshot attached.
    let (code, json, ev) = call(
        &hub,
        &engine,
        &lib,
        &json_headers(TOKEN),
        body.to_string().as_bytes(),
    );
    assert_eq!(code, 201, "{json}");
    assert_eq!(json["createdRecord"], true);
    assert_eq!(ev.len(), 1);
    assert_eq!(ev[0].name, "folio://snapshot-saved");
    let doc_id = json["docId"].as_str().unwrap().to_string();
    let att_id = json["attachmentId"].as_str().unwrap().to_string();
    {
        let e = engine.lock().unwrap();
        let doc = e.store().get_document(&doc_id).unwrap().unwrap();
        assert_eq!(doc.title, "An article");
        let (bytes, _) = e.read_attachment_bytes(&att_id, None).unwrap();
        let html = String::from_utf8(bytes).unwrap();
        assert!(
            html.contains("<p>Text</p>")
                && !html.contains("steal")
                && !html.contains("onmouseover")
        );
    }

    // To a named record.
    let mut to_known = body.clone();
    to_known["docId"] = serde_json::json!(existing.id);
    let (code, json, _) = call(
        &hub,
        &engine,
        &lib,
        &json_headers(TOKEN),
        to_known.to_string().as_bytes(),
    );
    assert_eq!(code, 201);
    assert_eq!(json["docId"], serde_json::json!(existing.id));
    assert_eq!(json["createdRecord"], false);

    // Not http(s), or empty: refused.
    let mut bad = body.clone();
    bad["url"] = serde_json::json!("file:///etc/passwd");
    let (code, json, _) = call(
        &hub,
        &engine,
        &lib,
        &json_headers(TOKEN),
        bad.to_string().as_bytes(),
    );
    assert_eq!((code, json["error"].as_str()), (400, Some("URL_NOT_HTTP")));
    let mut empty = body.clone();
    empty["html"] = serde_json::json!("   ");
    let (code, _, _) = call(
        &hub,
        &engine,
        &lib,
        &json_headers(TOKEN),
        empty.to_string().as_bytes(),
    );
    assert_eq!(code, 400);
}

#[test]
fn reader_erasure_keeps_the_other_page_and_replays_only_the_confirmed_changes() {
    let (_d, mut engine, lib, id) = engine_with_doc();
    let first = engine
        .attach_bytes_to_vanilla_doc(&id, "paper.pdf", PDF_A)
        .unwrap();
    let hash = first.content_blake3.as_deref().unwrap();
    let save = |engine: &mut StudioEngine, page| {
        engine
            .add_document_annotation_for_file(
                &id,
                AnnotationKind::Highlight,
                Some(page),
                None,
                "repeat".into(),
                String::new(),
                0xffffff00,
                Some(hash.to_owned()),
                vec![NormRect::new(0.1, 0.2, 0.2, 0.04)],
            )
            .map(|mark| ReaderHighlightRef::from(&mark))
    };
    let one = save(&mut engine, 1).unwrap();
    let two = save(&mut engine, 2).unwrap();
    let change = |engine: &mut StudioEngine, marks: &[ReaderHighlightRef], deleted| {
        engine.set_document_annotations_deleted(&lib, &id, hash, marks, deleted)
    };
    let single = std::slice::from_ref(&one);
    let mut missing = two.clone();
    missing.id = "not-an-annotation".into();
    assert!(change(&mut engine, &[one.clone(), missing], true).is_err());
    assert!(change(&mut engine, &[one.clone(), one.clone()], true).is_err());
    let mut wrong = one.clone();
    wrong.anchor_id = two.anchor_id.clone();
    assert!(change(&mut engine, &[wrong], true).is_err());
    assert!(
        engine
            .set_document_annotations_deleted("other", &id, hash, single, true)
            .is_err()
    );
    assert!(
        engine
            .set_document_annotations_deleted(&lib, "other", hash, single, true)
            .is_err()
    );
    assert!(
        engine
            .set_document_annotations_deleted(&lib, &id, "wrong", single, true)
            .is_err()
    );
    // A failed log/SQLite commit must leave neither an extra row nor a tombstone.
    crate::engine_io_sync::FAIL_ZOTERO_COMMIT.with(|f| f.set(true));
    let failed_erase = change(&mut engine, single, true);
    let failed_insert = save(&mut engine, 3);
    crate::engine_io_sync::FAIL_ZOTERO_COMMIT.with(|f| f.set(false));
    assert!(failed_erase.is_err() && failed_insert.is_err());
    assert_eq!(
        engine
            .store
            .list_annotations_for_document(&id)
            .unwrap()
            .len(),
        2
    );
    assert_eq!(engine.store.list_anchors_for_target(&id).unwrap().len(), 2);
    let peer_annotations = |engine: &StudioEngine| {
        let peer = StudioStore::open_in_memory().unwrap();
        let ops = folio_sync::OpLogDir::open(engine.root()).unwrap();
        let mut clock = folio_sync::HlcClock::new("PEER");
        folio_sync::replay_ops_into_store(&ops, &peer, &mut clock).unwrap();
        peer.list_annotations_for_document(&id).unwrap()
    };
    assert_eq!(peer_annotations(&engine).len(), 2);
    let erased = change(&mut engine, single, true).unwrap();
    assert_eq!(erased.len(), 1);
    assert!(change(&mut engine, single, true).is_err());
    assert!(
        change(&mut engine, single, false).is_err(),
        "undo must match the tombstone version"
    );
    let (report, _) = engine
        .generate_annotation_report("After", std::slice::from_ref(&id))
        .unwrap();
    assert_eq!(report.len(), 1);
    assert_eq!(report[0].quote, "repeat");
    for active in [
        peer_annotations(&engine),
        engine
            .get_document_detail(&id)
            .unwrap()
            .unwrap()
            .annotations,
    ] {
        assert_eq!(active.len(), 1);
        assert_eq!(active[0].0.id, two.id);
        assert_eq!(active[0].1.locator.page_or_index(), Some(2));
    }
    let restored = change(&mut engine, &erased, false).unwrap();
    assert_eq!(restored[0].id, one.id);
    assert_eq!(peer_annotations(&engine).len(), 2);
    assert!(
        change(&mut engine, single, true).is_err(),
        "reject earlier Reader versions"
    );
    let extra = engine
        .add_attachment_bytes(&id, "second.pdf", PDF_B, None, None)
        .unwrap();
    let other_hash = extra.content_blake3.clone().unwrap();
    engine.set_attachment_primary(&extra.id, None).unwrap();
    assert!(change(&mut engine, &restored, true).is_err());
    assert!(
        engine
            .set_document_annotations_deleted(&lib, &id, &other_hash, &restored, true)
            .is_err()
    );
}

#[test]
fn reader_epub_annotations_keep_the_cfi_and_zero_based_spine_index_separate() {
    let (_d, mut engine, lib, id) = engine_with_doc();
    let mut doc = engine.store.get_document(&id).unwrap().unwrap();
    doc.doc_kind = DocKind::EpubReflow;
    let hash = "a".repeat(64);
    doc.content_blake3 = Some(hash.clone());
    engine.store.upsert_document(&doc).unwrap();
    let cfi = "epubcfi(/6/6!/4/2,/1:12,/1:31)";
    let save = |engine: &mut StudioEngine, index, cfi: &str| {
        engine.add_document_annotation_for_file(
            &id,
            AnnotationKind::Highlight,
            index,
            Some(cfi.into()),
            "paragraph in part 3".into(),
            String::new(),
            0xffffff00,
            Some(hash.clone()),
            vec![],
        )
    };
    assert!(save(&mut engine, None, cfi).is_err());
    assert!(save(&mut engine, Some(2), "ch.3").is_err());
    let mark = save(&mut engine, Some(2), cfi).unwrap();
    let rows = engine.store.list_annotations_for_document(&id).unwrap();
    assert_eq!(
        rows[0].1.locator,
        AnchorLocator::EpubCfi {
            cfi: cfi.into(),
            spine_idx: 2
        }
    );
    engine
        .set_document_annotations_deleted(
            &lib,
            &id,
            &hash,
            &[ReaderHighlightRef::from(&mark)],
            true,
        )
        .unwrap();
    assert!(
        engine
            .store
            .list_annotations_for_document(&id)
            .unwrap()
            .is_empty()
    );
    save(&mut engine, Some(0), "epubcfi(/6/2!/4/2,/1:12,/1:31)").unwrap();
    assert_eq!(
        engine.store.list_annotations_for_document(&id).unwrap()[0]
            .1
            .locator
            .page_or_index(),
        Some(0)
    );
}

#[test]
fn annotations_and_portals_follow_the_file_across_primary_swaps() {
    let (_d, mut engine, lib, id) = engine_with_doc();
    let first = engine
        .attach_bytes_to_vanilla_doc(&id, "paper.pdf", PDF_A)
        .unwrap();
    let rect = NormRect::new(0.21, 0.34, 0.12, 0.04);
    let save = |engine: &mut StudioEngine| {
        engine.add_document_annotation_for_file(
            &id,
            AnnotationKind::Highlight,
            Some(1),
            None,
            "same words".into(),
            String::new(),
            0xffffff00,
            first.content_blake3.clone(),
            vec![rect],
        )
    };
    save(&mut engine).unwrap();
    let pin = |engine: &mut StudioEngine, target| {
        engine.pin_document_portal(
            &lib,
            &id,
            1,
            target,
            "see appendix".into(),
            first.content_blake3.as_deref().unwrap(),
            "Figure 2. Study design.".into(),
        )
    };
    assert!(pin(&mut engine, 0).is_err());
    let portal = pin(&mut engine, 2).unwrap();
    let extra = engine
        .add_attachment_bytes(&id, "second.pdf", PDF_B, None, None)
        .unwrap();
    engine.set_attachment_primary(&extra.id, None).unwrap();
    assert!(
        save(&mut engine).is_err(),
        "reject a delayed save against the old file"
    );
    assert!(pin(&mut engine, 2).is_err(), "reject a stale preview");
    let second = engine.get_document_detail(&id).unwrap().unwrap();
    assert!(second.portals.is_empty());
    assert!(second.portal_targets.is_empty());
    assert_eq!(second.annotations.len(), 1);
    let old = &second.annotations[0].1.locator;
    assert!(old.matches_document_file(&first));
    assert!(!old.matches_document_file(&second.document));
    let (report, markdown) = engine
        .generate_annotation_report("History", std::slice::from_ref(&id))
        .unwrap();
    assert!(markdown.contains("earlier or unverified PDF"));
    // A remote copy replayed from the op log must also retain A's anchor on B.
    let peer = StudioStore::open_in_memory().unwrap();
    let ops = folio_sync::OpLogDir::open(engine.root()).unwrap();
    let mut clock = folio_sync::HlcClock::new("DEV_B");
    folio_sync::replay_ops_into_store(&ops, &peer, &mut clock).unwrap();
    let copied = peer.list_annotations_for_document(&id).unwrap();
    assert_eq!(copied.len(), 1);
    assert_eq!(&copied[0].1.locator, old);
    assert_eq!(peer.list_portals_for_document(&id).unwrap().len(), 1);
    let peer_anchors = peer.list_anchors_for_target(&id).unwrap();
    assert_eq!(peer_anchors.len(), 3);
    assert!(
        peer_anchors
            .iter()
            .all(|a| a.locator.matches_document_file(&first))
    );
    assert!(!copied[0].1.locator.matches_document_file(&second.document));
    assert_eq!(report[0].quote, "same words");
    assert!(report[0].location_label.contains("earlier"));
    assert_eq!(report[0].page_rect, None);

    let previous = engine.list_doc_attachments(&id, false, None).unwrap();
    engine
        .set_attachment_primary(&previous[0].attachment.id, None)
        .unwrap();
    let restored = engine.get_document_detail(&id).unwrap().unwrap();
    assert_eq!(restored.portals.len(), 1);
    assert_eq!(restored.portal_targets.len(), 1);
    let target = &restored.portal_targets[0];
    assert_eq!(target.id, portal.target_anchor_id);
    assert_eq!(
        target.quote.as_ref().unwrap().exact,
        "Figure 2. Study design."
    );
    assert!(matches!(
        target.locator,
        AnchorLocator::PdfRegion { page: 2, .. }
    ));
    assert!(target.locator.matches_document_file(&first));
    // The desktop bridge resolves the real target by ID from this payload.
    let wire = serde_json::to_value(&restored).unwrap();
    let visible_target = &wire["portal_targets"][0];
    assert_eq!(visible_target["id"], wire["portals"][0]["target_anchor_id"]);
    assert_eq!(visible_target["target_id"], id);
    assert_eq!(visible_target["library_id"], lib);
    assert_eq!(visible_target["locator"]["kind"], "pdf_region");
    assert_eq!(visible_target["locator"]["page"], 2);
    assert_eq!(
        visible_target["locator"]["content_blake3"],
        first.content_blake3.as_deref().unwrap()
    );
    assert_eq!(visible_target["quote"]["exact"], "Figure 2. Study design.");
    assert!(
        peer_anchors
            .iter()
            .any(|a| a.id == target.id && a.locator == target.locator && a.quote == target.quote)
    );
    let (report, _) = engine
        .generate_annotation_report("Restored", &[id])
        .unwrap();
    assert_eq!(report[0].location_label, "Page 1");
    assert_eq!(report[0].page_rect, Some(rect));
}

#[test]
fn a_stale_menu_cannot_replace_a_new_primary_or_promote_a_different_file() {
    let (_d, mut engine, lib, id) = engine_with_doc();
    let first = engine
        .attach_bytes_to_vanilla_doc(&id, "paper.pdf", PDF_A)
        .unwrap();
    let peer = engine
        .add_attachment_bytes(&id, "second.pdf", PDF_B, None, None)
        .unwrap();
    let mine = engine
        .add_attachment_bytes(
            &id,
            "third.pdf",
            b"%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF preprint",
            None,
            None,
        )
        .unwrap();
    let mut selection = PrimarySelection {
        library_id: lib,
        doc_id: id.clone(),
        previous_blake3: first.content_blake3,
        next_blake3: mine.content_blake3.clone().unwrap(),
    };
    let current = engine.set_attachment_primary(&peer.id, None).unwrap();
    let promote = |engine: &mut StudioEngine, shown: &PrimarySelection| {
        engine.set_attachment_primary_if_current(&mine.id, Some("Previous"), Some(shown))
    };
    assert!(promote(&mut engine, &selection).is_err());
    selection.previous_blake3 = current.content_blake3.clone();
    selection.next_blake3 = peer.content_blake3.unwrap();
    assert!(promote(&mut engine, &selection).is_err());
    assert_eq!(
        engine
            .store()
            .get_document(&id)
            .unwrap()
            .unwrap()
            .content_blake3,
        current.content_blake3
    );
    assert_eq!(
        engine.list_doc_attachments(&id, false, None).unwrap().len(),
        2
    );
    selection.next_blake3 = mine.content_blake3.clone().unwrap();
    assert_eq!(
        promote(&mut engine, &selection).unwrap().content_blake3,
        mine.content_blake3
    );
}
