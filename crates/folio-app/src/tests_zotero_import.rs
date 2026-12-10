//! Engine test for the Zotero import: library ops are logged (so they sync and replay), Zotero's
//! trash goes to Folio's trash, and the attachments list is saved next to the studio.
use super::*;

fn zotero_dir() -> tempfile::TempDir {
    let dir = tempfile::tempdir().unwrap();
    let conn = rusqlite::Connection::open(dir.path().join("zotero.sqlite")).unwrap();
    conn.execute_batch(
        "CREATE TABLE itemTypes (itemTypeID INTEGER PRIMARY KEY, typeName TEXT);
         CREATE TABLE items (itemID INTEGER PRIMARY KEY, itemTypeID INTEGER, libraryID INTEGER, key TEXT);
         CREATE TABLE deletedItems (itemID INTEGER PRIMARY KEY);
         CREATE TABLE fields (fieldID INTEGER PRIMARY KEY, fieldName TEXT);
         CREATE TABLE itemDataValues (valueID INTEGER PRIMARY KEY, value TEXT);
         CREATE TABLE itemData (itemID INTEGER, fieldID INTEGER, valueID INTEGER);
         CREATE TABLE collections (collectionID INTEGER PRIMARY KEY, collectionName TEXT, parentCollectionID INTEGER, libraryID INTEGER, key TEXT);
         CREATE TABLE collectionItems (collectionID INTEGER, itemID INTEGER);
         CREATE TABLE itemAttachments (itemID INTEGER PRIMARY KEY, parentItemID INTEGER, linkMode INTEGER, contentType TEXT, path TEXT);
         INSERT INTO itemTypes VALUES (1,'journalArticle'),(2,'attachment');
         INSERT INTO items VALUES (1,1,1,'KEEPKEY1'),(2,1,1,'GONEKEY2'),(3,2,1,'LINKKEY3');
         INSERT INTO deletedItems VALUES (2);
         INSERT INTO fields VALUES (1,'title');
         INSERT INTO itemDataValues VALUES (1,'Kept paper'),(2,'Trashed paper');
         INSERT INTO itemData VALUES (1,1,1),(2,1,2);
         INSERT INTO collections VALUES (1,'Parent',NULL,1,'COLPAR01'),(2,'Child',1,1,'COLCHI02');
         INSERT INTO collectionItems VALUES (2,1);
         INSERT INTO itemAttachments VALUES (3,1,3,'text/html',NULL);",
    )
    .unwrap();
    dir
}

#[test]
fn zotero_import_logs_library_ops_trashes_and_saves_the_attachment_list() {
    let studio = tempfile::tempdir().unwrap();
    let mut engine = StudioEngine::open(studio.path()).unwrap();
    let lib = engine.ensure_default_library().unwrap().id;
    let z = zotero_dir();
    let out = engine.import_zotero(z.path(), &lib, None).unwrap();
    assert_eq!(out.report.documents_imported, 2);
    assert_eq!(out.report.items_trashed, 1);
    assert_eq!(engine.list_trashed_documents(&lib).unwrap().len(), 1);
    let state = engine.library_model_state(&lib).unwrap();
    let child = state
        .collections
        .iter()
        .find(|c| c.name == "Child")
        .unwrap();
    let parent = state
        .collections
        .iter()
        .find(|c| c.name == "Parent")
        .unwrap();
    assert_eq!(child.parent_id.as_deref(), Some(parent.id.as_str()));
    assert_eq!(state.memberships.len(), 1);
    let sidecar = out.attachments_sidecar_path.expect("sidecar written");
    let body: serde_json::Value = serde_json::from_slice(&std::fs::read(sidecar).unwrap()).unwrap();
    assert_eq!(body["attachments"][0]["link_mode"], "linked_url");

    // A second import changes nothing and duplicates nothing.
    let again = engine.import_zotero(z.path(), &lib, None).unwrap();
    assert_eq!(again.report.documents_imported, 0);
    assert_eq!(again.report.documents_updated, 0);
    assert_eq!(again.report.documents_unchanged, 2);
    assert_eq!(engine.list_trashed_documents(&lib).unwrap().len(), 1);
    assert_eq!(
        engine.library_model_state(&lib).unwrap().collections.len(),
        2
    );
}

#[test]
fn a_reimport_reports_permanently_deleted_collections_without_counting_their_placements() {
    let studio = tempfile::tempdir().unwrap();
    let mut engine = StudioEngine::open(studio.path()).unwrap();
    let lib = engine.ensure_default_library().unwrap().id;
    let zotero = zotero_dir();
    engine.import_zotero(zotero.path(), &lib, None).unwrap();
    let state = engine.library_model_state(&lib).unwrap();
    let child = state
        .collections
        .iter()
        .find(|c| c.name == "Child")
        .unwrap();
    let (_, paper) = &state.memberships[0];

    engine.trash_collection(&child.id).unwrap();
    engine.purge_collection(&child.id).unwrap();
    let again = engine.import_zotero(zotero.path(), &lib, None).unwrap();

    assert_eq!(again.report.collections_created, 0);
    assert_eq!(again.report.collection_memberships, 0);
    assert!(again.report.skipped.iter().any(|s| {
        s.kind == "collection" && s.title == "Child" && s.reason.contains("deleted permanently")
    }));
    assert!(engine.store.get_collection(&child.id).unwrap().is_none());
    assert!(engine.store.get_document(paper).unwrap().is_some());
}

#[test]
fn failure_to_write_the_attachment_list_still_returns_the_committed_import() {
    let studio = tempfile::tempdir().unwrap();
    let mut engine = StudioEngine::open(studio.path()).unwrap();
    let lib = engine.ensure_default_library().unwrap().id;
    let zotero = zotero_dir();
    std::fs::write(studio.path().join("imports"), b"a file, not a folder").unwrap();

    let out = engine.import_zotero(zotero.path(), &lib, None).unwrap();
    assert_eq!(out.report.documents_imported, 2);
    assert_eq!(out.extra_attachments.len(), 1);
    assert!(out.attachments_sidecar_path.is_none());
    assert!(out.attachments_sidecar_error.is_some());
    assert_eq!(document_rows(&engine), 2);
    assert!(!logged_ops(&engine).is_empty());
}

fn logged_ops(engine: &StudioEngine) -> Vec<OpPayload> {
    let mut out = Vec::new();
    for (_, path) in engine
        .ops
        .list_device_logs()
        .unwrap()
        .into_iter()
        .chain(engine.ops.list_ext_logs().unwrap())
    {
        let (entries, _) = engine.ops.read_frames_from(&path, 0).unwrap();
        out.extend(entries.into_iter().map(|e| e.payload));
    }
    out
}

#[test]
fn every_imported_row_is_logged_and_a_re_import_logs_nothing_new() {
    let studio = tempfile::tempdir().unwrap();
    let mut engine = StudioEngine::open(studio.path()).unwrap();
    let lib = engine.ensure_default_library().unwrap().id;
    let z = zotero_dir();
    engine.import_zotero(z.path(), &lib, None).unwrap();
    let ops = logged_ops(&engine);
    let logged: std::collections::HashSet<String> = ops
        .iter()
        .filter_map(|o| match o {
            OpPayload::UpsertDocument(d) => Some(d.id.clone()),
            _ => None,
        })
        .collect();
    let rows: Vec<String> = engine
        .store
        .connection()
        .prepare("SELECT id FROM documents WHERE library_id = ?1")
        .unwrap()
        .query_map([&lib], |r| r.get::<_, String>(0))
        .unwrap()
        .map(|r| r.unwrap())
        .collect();
    assert_eq!(rows.len(), 2);
    assert!(
        rows.iter().all(|id| logged.contains(id)),
        "{rows:?} {logged:?}"
    );
    let n = ops.len();
    engine.import_zotero(z.path(), &lib, None).unwrap();
    assert_eq!(
        logged_ops(&engine).len(),
        n,
        "nothing changed, nothing logged"
    );
}

#[test]
fn a_failed_import_leaves_no_rows_behind() {
    let studio = tempfile::tempdir().unwrap();
    let mut engine = StudioEngine::open(studio.path()).unwrap();
    let lib = engine.ensure_default_library().unwrap().id;
    let z = zotero_dir();
    let prepared = folio_import_zotero::prepare_zotero_import(
        z.path(),
        &engine.cas,
        &ZoteroImportOptions::default(),
    )
    .unwrap();
    // The op-log cannot be written: the import fails and its rows are rolled back with it.
    let log_dir = engine.ops.path().to_path_buf();
    std::fs::remove_dir_all(&log_dir).unwrap();
    std::fs::write(&log_dir, b"not a folder").unwrap();
    assert!(engine.import_zotero_prepared(prepared, &lib).is_err());
    let count: i64 = engine
        .store
        .connection()
        .query_row("SELECT COUNT(*) FROM documents", [], |r| r.get(0))
        .unwrap();
    assert_eq!(count, 0);
    assert!(
        engine.store.connection().is_autocommit(),
        "no transaction left open"
    );
}

fn log_sizes(engine: &StudioEngine) -> Vec<u64> {
    let dev = engine.clock.device_id().to_string();
    [
        engine.ops.device_log_path(&dev),
        engine.ops.ext_log_path(&dev),
    ]
    .iter()
    .map(|p| std::fs::metadata(p).map(|m| m.len()).unwrap_or(0))
    .collect()
}

fn document_rows(engine: &StudioEngine) -> i64 {
    engine
        .store
        .connection()
        .query_row("SELECT COUNT(*) FROM documents", [], |r| r.get(0))
        .unwrap()
}

#[test]
fn trash_moves_are_logged_with_the_rest_of_the_import() {
    let studio = tempfile::tempdir().unwrap();
    let mut engine = StudioEngine::open(studio.path()).unwrap();
    let lib = engine.ensure_default_library().unwrap().id;
    let z = zotero_dir();
    let out = engine.import_zotero(z.path(), &lib, None).unwrap();
    assert_eq!(out.report.items_trashed, 1);
    let ops = logged_ops(&engine);
    let trashed = engine.list_trashed_documents(&lib).unwrap();
    assert!(ops.iter().any(|o| matches!(
        o,
        OpPayload::SoftDeleteDocument { doc_id } if *doc_id == trashed[0].document.id
    )));
}

#[test]
fn a_commit_that_fails_after_the_ops_were_written_takes_the_ops_back() {
    let studio = tempfile::tempdir().unwrap();
    let mut engine = StudioEngine::open(studio.path()).unwrap();
    let lib = engine.ensure_default_library().unwrap().id;
    let before = log_sizes(&engine);
    let z = zotero_dir();
    let prepared = folio_import_zotero::prepare_zotero_import(
        z.path(),
        &engine.cas,
        &ZoteroImportOptions::default(),
    )
    .unwrap();
    crate::engine_io_sync::FAIL_ZOTERO_COMMIT.with(|f| f.set(true));
    let failed = engine.import_zotero_prepared(prepared, &lib);
    crate::engine_io_sync::FAIL_ZOTERO_COMMIT.with(|f| f.set(false));
    assert!(failed.is_err());
    assert_eq!(document_rows(&engine), 0, "rows rolled back");
    assert_eq!(log_sizes(&engine), before, "ops taken back");
    assert!(logged_ops(&engine).is_empty());
    assert!(engine.store.connection().is_autocommit());

    // The next import writes both.
    engine.import_zotero(z.path(), &lib, None).unwrap();
    assert_eq!(document_rows(&engine), 2);
    assert!(
        logged_ops(&engine)
            .iter()
            .any(|o| matches!(o, OpPayload::SoftDeleteDocument { .. }))
    );
}

#[test]
fn a_half_written_batch_is_taken_back_with_the_rows() {
    let studio = tempfile::tempdir().unwrap();
    let mut engine = StudioEngine::open(studio.path()).unwrap();
    let lib = engine.ensure_default_library().unwrap().id;
    let z = zotero_dir();
    let prepared = folio_import_zotero::prepare_zotero_import(
        z.path(),
        &engine.cas,
        &ZoteroImportOptions::default(),
    )
    .unwrap();
    // The extension log (collections, memberships) can be written; the core log cannot.
    let dev = engine.clock.device_id().to_string();
    let core = engine.ops.device_log_path(&dev);
    let _ = std::fs::remove_file(&core);
    std::fs::create_dir_all(&core).unwrap();
    assert!(engine.import_zotero_prepared(prepared, &lib).is_err());
    assert_eq!(document_rows(&engine), 0);
    let ext = engine.ops.ext_log_path(&dev);
    assert_eq!(
        std::fs::metadata(&ext).map(|m| m.len()).unwrap_or(0),
        0,
        "the extension ops written before the failure are taken back"
    );
    assert!(engine.store.connection().is_autocommit());
}
