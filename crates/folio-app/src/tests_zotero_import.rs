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
    let child = state.collections.iter().find(|c| c.name == "Child").unwrap();
    let parent = state.collections.iter().find(|c| c.name == "Parent").unwrap();
    assert_eq!(child.parent_id.as_deref(), Some(parent.id.as_str()));
    assert_eq!(state.memberships.len(), 1);
    let sidecar = out.attachments_sidecar_path.expect("sidecar written");
    let body: serde_json::Value = serde_json::from_slice(&std::fs::read(sidecar).unwrap()).unwrap();
    assert_eq!(body["attachments"][0]["link_mode"], "linked_url");

    // A second import changes nothing and duplicates nothing.
    let again = engine.import_zotero(z.path(), &lib, None).unwrap();
    assert_eq!(again.report.documents_imported, 0);
    assert_eq!(again.report.documents_updated, 2);
    assert_eq!(engine.list_trashed_documents(&lib).unwrap().len(), 1);
    assert_eq!(engine.library_model_state(&lib).unwrap().collections.len(), 2);
}
