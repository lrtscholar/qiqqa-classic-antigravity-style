//! End-to-end import tests over a synthetic `zotero.sqlite` built here (tables created with the
//! public Zotero column names, only those the importer reads).

use std::fs;
use std::path::Path;

use folio_model::{DocKind, LibraryQuery, OpPayload, TagKind};
use folio_store::{BlobCas, StudioStore};
use lopdf::{Document as PdfDoc, Object, dictionary};
use rusqlite::Connection;
use serde_json::json;

use crate::{ZoteroImportOptions, apply_outcome_locally, import_zotero_directory};

/// A one-page US Letter PDF (`tag` makes files differ).
fn tiny_pdf(tag: &str) -> Vec<u8> {
    let mut doc = PdfDoc::with_version("1.7");
    let pages_id = doc.new_object_id();
    let page_id = doc.add_object(dictionary! { "Type" => "Page", "Parent" => pages_id });
    doc.objects.insert(
        pages_id,
        Object::Dictionary(dictionary! {
            "Type" => "Pages", "Kids" => vec![Object::Reference(page_id)], "Count" => 1,
            "MediaBox" => vec![0.into(), 0.into(), 612.into(), 792.into()],
        }),
    );
    let catalog = doc.add_object(dictionary! { "Type" => "Catalog", "Pages" => pages_id });
    doc.trailer.set("Root", catalog);
    let info = doc.add_object(dictionary! { "Title" => Object::string_literal(tag) });
    doc.trailer.set("Info", info);
    let mut out = Vec::new();
    doc.save_to(&mut out).unwrap();
    out
}

const SCHEMA: &str = "
CREATE TABLE libraries (libraryID INTEGER PRIMARY KEY, type TEXT);
CREATE TABLE groups (groupID INTEGER PRIMARY KEY, libraryID INTEGER, name TEXT);
CREATE TABLE itemTypes (itemTypeID INTEGER PRIMARY KEY, typeName TEXT);
CREATE TABLE items (itemID INTEGER PRIMARY KEY, itemTypeID INTEGER, dateAdded TEXT, dateModified TEXT, libraryID INTEGER, key TEXT);
CREATE TABLE deletedItems (itemID INTEGER PRIMARY KEY, dateDeleted TEXT);
CREATE TABLE fields (fieldID INTEGER PRIMARY KEY, fieldName TEXT);
CREATE TABLE itemDataValues (valueID INTEGER PRIMARY KEY, value);
CREATE TABLE itemData (itemID INTEGER, fieldID INTEGER, valueID INTEGER);
CREATE TABLE creators (creatorID INTEGER PRIMARY KEY, firstName TEXT, lastName TEXT, fieldMode INTEGER);
CREATE TABLE creatorTypes (creatorTypeID INTEGER PRIMARY KEY, creatorType TEXT);
CREATE TABLE itemCreators (itemID INTEGER, creatorID INTEGER, creatorTypeID INTEGER, orderIndex INTEGER);
CREATE TABLE tags (tagID INTEGER PRIMARY KEY, name TEXT);
CREATE TABLE itemTags (itemID INTEGER, tagID INTEGER, type INTEGER);
CREATE TABLE collections (collectionID INTEGER PRIMARY KEY, collectionName TEXT, parentCollectionID INTEGER, libraryID INTEGER, key TEXT);
CREATE TABLE collectionItems (collectionID INTEGER, itemID INTEGER, orderIndex INTEGER);
CREATE TABLE deletedCollections (collectionID INTEGER PRIMARY KEY);
CREATE TABLE savedSearches (savedSearchID INTEGER PRIMARY KEY, savedSearchName TEXT, libraryID INTEGER, key TEXT);
CREATE TABLE savedSearchConditions (savedSearchID INTEGER, searchConditionID INTEGER, condition TEXT, operator TEXT, value TEXT, required INTEGER);
CREATE TABLE itemAttachments (itemID INTEGER PRIMARY KEY, parentItemID INTEGER, linkMode INTEGER, contentType TEXT, path TEXT);
CREATE TABLE itemNotes (itemID INTEGER PRIMARY KEY, parentItemID INTEGER, note TEXT, title TEXT);
CREATE TABLE itemAnnotations (itemID INTEGER PRIMARY KEY, parentItemID INTEGER, type INTEGER, authorName TEXT, text TEXT, comment TEXT, color TEXT, pageLabel TEXT, sortIndex TEXT, position TEXT, isExternal INTEGER);
CREATE TABLE relationPredicates (predicateID INTEGER PRIMARY KEY, predicate TEXT);
CREATE TABLE itemRelations (itemID INTEGER, predicateID INTEGER, object TEXT);
CREATE TABLE syncedSettings (setting TEXT, libraryID INTEGER, value TEXT, version INTEGER, synced INTEGER);
";

const DATA: &str = r##"
INSERT INTO libraries VALUES (1, 'user'), (2, 'group'), (3, 'feed');
INSERT INTO groups VALUES (77, 2, 'Lab group');
INSERT INTO itemTypes VALUES (1,'journalArticle'),(2,'attachment'),(3,'note'),(4,'annotation'),(5,'book'),(6,'bookSection');
INSERT INTO fields VALUES (1,'title'),(2,'date'),(3,'DOI'),(4,'publicationTitle'),(5,'abstractNote'),(6,'extra'),(7,'volume'),(8,'pages'),(9,'url'),(10,'accessDate'),(11,'publisher'),(12,'citationKey'),(13,'bookTitle'),(14,'place');
INSERT INTO creatorTypes VALUES (1,'author'),(2,'editor'),(3,'translator'),(4,'seriesEditor');
-- Items: 10 article (PDF + extra attachments + notes + annotations), 20 book (editor, BBT key), 30 chapter (Zotero 8 key, trashed),
-- 40 group item, 50 feed item, 60 standalone PDF.
INSERT INTO items VALUES
 (10,1,'2020-05-06 07:08:09','2021-01-01 00:00:00',1,'ART10KEY'),
 (11,2,'2020-05-06 07:08:09','2020-05-06 07:08:09',1,'ATT11KEY'),
 (12,2,'2020-05-06 07:08:09','2020-05-06 07:08:09',1,'ATT12KEY'),
 (13,2,'2020-05-06 07:08:09','2020-05-06 07:08:09',1,'ATT13KEY'),
 (14,2,'2020-05-06 07:08:09','2020-05-06 07:08:09',1,'ATT14KEY'),
 (15,3,'2020-05-07 00:00:00','2020-05-08 00:00:00',1,'NOTE15KY'),
 (16,4,'2020-05-07 01:00:00','2020-05-07 01:00:00',1,'ANN16KEY'),
 (17,4,'2020-05-07 01:00:00','2020-05-07 01:00:00',1,'ANN17KEY'),
 (18,4,'2020-05-07 01:00:00','2020-05-07 01:00:00',1,'ANN18KEY'),
 (19,4,'2020-05-07 01:00:00','2020-05-07 01:00:00',1,'ANN19KEY'),
 (20,5,'2019-01-01 00:00:00','2019-01-01 00:00:00',1,'BOOK20KY'),
 (21,4,'2020-05-07 01:00:00','2020-05-07 01:00:00',1,'ANN21KEY'),
 (30,6,'2018-01-01 00:00:00','2018-01-01 00:00:00',1,'CHAP30KY'),
 (35,3,'2018-01-01 00:00:00','2018-01-01 00:00:00',1,'NOTE35KY'),
 (40,1,'2018-01-01 00:00:00','2018-01-01 00:00:00',2,'GRP40KEY'),
 (50,1,'2018-01-01 00:00:00','2018-01-01 00:00:00',3,'FEED50KY'),
 (60,2,'2018-01-01 00:00:00','2018-01-01 00:00:00',1,'SOLO60KY');
INSERT INTO deletedItems VALUES (30, '2022-01-01');
INSERT INTO itemDataValues VALUES
 (1,'Sensemaking in organizations'),(2,'2005-07-00 July 2005'),(3,'10.1287/orsc.1050.0133'),(4,'Organization Science'),
 (5,'An abstract.'),(6,'Citation Key: weick2005
tex.note: kept'),(7,'16'),(8,'409-421'),(9,'https://example.org/paper'),(10,'2023-02-03 04:05:06'),
 (11,'Free Press'),(12,'A primer'),(13,'1994-00-00 1994'),(14,'Citation Key: march1994'),
 (15,'A chapter'),(16,'key8chapter'),(17,'Big book'),(18,'Oslo'),(19,'Group paper'),(20,'Feed paper'),(21,'Attached web page'),(22,'Supplement');
INSERT INTO itemData VALUES
 (10,1,1),(10,2,2),(10,3,3),(10,4,4),(10,5,5),(10,6,6),(10,7,7),(10,8,8),(10,9,9),(10,10,10),
 (20,1,12),(20,11,11),(20,2,13),(20,6,14),
 (30,1,15),(30,12,16),(30,13,17),(30,14,18),
 (40,1,19),(50,1,20),(13,1,21),(14,1,22),(13,9,9);
INSERT INTO creators VALUES (1,'Karl E.','Weick',0),(2,'Kathleen','Sutcliffe',0),(3,'James G.','March',0),(4,'','Research Council',1),(5,'Ann','Translator',0);
INSERT INTO itemCreators VALUES (10,1,1,0),(10,2,1,1),(10,5,3,2),(20,3,2,0),(20,4,4,1),(30,1,1,0);
INSERT INTO tags VALUES (1,'theory'),(2,'organizations'),(3,'auto-topic'),(4,'to-read'),(5,'hl-tag');
INSERT INTO itemTags VALUES (10,1,0),(10,2,0),(10,3,1),(20,4,0),(16,5,0);
INSERT INTO collections VALUES
 (1,'Management',NULL,1,'COLMGMT1'),(2,'Sensemaking',1,1,'COLSENS2'),(3,'Decision',1,1,'COLDECI3'),(4,'Old stuff',NULL,1,'COLOLD04'),
 (5,'Group topic',NULL,2,'COLGRP05'),(6,'Feed col',NULL,3,'COLFEED6');
INSERT INTO deletedCollections VALUES (4);
INSERT INTO collectionItems VALUES (2,10,0),(3,10,0),(3,20,0),(5,40,0),(6,50,0);
INSERT INTO savedSearches VALUES (1,'Weick on theory',1,'SRCH0001'),(2,'By collection',1,'SRCH0002');
INSERT INTO savedSearchConditions VALUES
 (1,0,'joinMode','all','',0),(1,1,'creator','contains','Weick',0),(1,2,'tag','is','theory',0),
 (2,0,'collection','is','COLMGMT1',0);
INSERT INTO itemAttachments VALUES
 (11,10,1,'application/pdf','storage:paper.pdf'),
 (12,10,2,'application/pdf','attachments:Papers/extra.pdf'),
 (13,10,3,'text/html',NULL),
 (14,10,2,'application/pdf','/nonexistent/abs/supp.pdf'),
 (60,NULL,0,'application/pdf','storage:solo.pdf');
INSERT INTO itemNotes VALUES
 (15,10,'<div data-schema-version="9"><h1>Reading notes</h1><p>Key idea: <strong>enactment</strong>.</p><ul><li>one</li></ul></div>',''),
 (35,30,'<p>On a trashed chapter</p>','');
INSERT INTO itemAnnotations VALUES
 (16,11,1,'Karl','retrospective sense','central claim','#ffd400','1','00000|000100|00010','{"pageIndex":0,"rects":[[61.2,712.8,306,732.6]]}',0),
 (17,11,2,'','','a sticky note','#5fb236','1','00000|000200|00010','{"pageIndex":0,"rects":[[100,600,122,622]]}',0),
 (18,11,4,'','','','#2ea8e5','1','00000|000300|00010','{"pageIndex":0,"width":3,"paths":[[0,792,306,396]]}',0),
 (19,11,5,'','under','','#ff6666','1','00000|000050|00010','{"pageIndex":0,"rects":[[0,0,100,10]]}',0),
 (21,12,1,'','on another file','','#ffd400','1','00000|000050|00010','{"pageIndex":0,"rects":[[0,0,100,10]]}',0);
INSERT INTO relationPredicates VALUES (1,'dc:relation'),(2,'owl:sameAs');
INSERT INTO itemRelations VALUES (10,1,'http://zotero.org/users/123/items/BOOK20KY'),(20,1,'http://zotero.org/users/123/items/ART10KEY'),(10,2,'http://zotero.org/users/123/items/CHAP30KY');
INSERT INTO syncedSettings VALUES ('tagColors',1,'[{"name":"to-read","color":"#FF6666"},{"name":"theory","color":"#2EA8E5"}]',1,1);
"##;

fn build(dir: &Path) {
    let conn = Connection::open(dir.join("zotero.sqlite")).unwrap();
    conn.execute_batch(SCHEMA).unwrap();
    conn.execute_batch(DATA).unwrap();
    for (key, file) in [("ATT11KEY", "paper.pdf"), ("SOLO60KY", "solo.pdf")] {
        let d = dir.join("storage").join(key);
        fs::create_dir_all(&d).unwrap();
        fs::write(d.join(file), tiny_pdf(file)).unwrap();
    }
}

fn docs(store: &StudioStore, lib: &str) -> Vec<folio_model::Document> {
    store
        .query_documents_keyset(&LibraryQuery {
            library_id: lib.into(),
            limit: 100,
            ..Default::default()
        })
        .unwrap()
        .rows
        .into_iter()
        .filter_map(|r| store.get_document(&r.id).unwrap())
        .collect()
}

#[test]
fn imports_every_part_of_a_zotero_library() {
    let dir = tempfile::tempdir().unwrap();
    build(dir.path());
    let base = dir.path().join("base");
    fs::create_dir_all(base.join("Papers")).unwrap();
    fs::write(base.join("Papers").join("extra.pdf"), tiny_pdf("extra")).unwrap();
    let store = StudioStore::open_in_memory().unwrap();
    let cas = BlobCas::open(dir.path().join("cas")).unwrap();
    let opts = ZoteroImportOptions {
        linked_base_dir: Some(base.clone()),
        ..Default::default()
    };
    let out = import_zotero_directory(dir.path(), "lib", &store, &cas, &opts).unwrap();
    apply_outcome_locally(&store, &out).unwrap();
    let r = &out.report;

    // Items: article, book, chapter (trashed), group item, standalone PDF; the feed item is skipped.
    assert_eq!(r.documents_imported, 5, "{r:?}");
    assert_eq!(r.documents_updated, 0);
    assert!(
        r.skipped
            .iter()
            .any(|s| s.key == "FEED50KY" && s.reason.contains("feed"))
    );
    let all = docs(&store, "lib");
    assert_eq!(all.len(), 4, "the trashed chapter is hidden");
    let art = all
        .iter()
        .find(|d| d.title == "Sensemaking in organizations")
        .unwrap();
    assert_eq!(art.doc_kind, DocKind::Pdf);
    assert_eq!(art.page_or_spine_cnt, 1);
    assert_eq!(art.authors_display, "Weick, Karl E.; Sutcliffe, Kathleen");
    assert_eq!(art.year, Some(2005));
    assert_eq!(art.venue, "Organization Science");
    assert_eq!(art.doi.as_deref(), Some("10.1287/orsc.1050.0133"));
    assert_eq!(art.citekey.as_deref(), Some("weick2005"));
    assert_eq!(art.abstract_text, "An abstract.");
    let csl = &art.csl_json;
    assert_eq!(csl["type"], "article-journal");
    assert_eq!(csl["issued"], json!({"date-parts": [[2005, 7]]}));
    assert_eq!(csl["accessed"], json!({"date-parts": [[2023, 2, 3]]}));
    assert_eq!(csl["volume"], "16");
    assert_eq!(csl["page"], "409-421");
    assert_eq!(csl["URL"], "https://example.org/paper");
    assert_eq!(csl["translator"][0]["family"], "Translator");
    assert_eq!(csl["custom"]["zoteroKey"], "ART10KEY");
    assert!(csl["note"].as_str().unwrap().contains("tex.note: kept"));
    assert_eq!(art.added_at_ms, 1_588_748_889_000);

    let book = all.iter().find(|d| d.title == "A primer").unwrap();
    assert_eq!(book.citekey.as_deref(), Some("march1994"));
    assert_eq!(book.authors_display, "March, James G.");
    assert_eq!(book.csl_json["editor"][0]["family"], "March");
    assert_eq!(
        book.csl_json["collection-editor"],
        json!([{"literal": "Research Council"}])
    );
    assert_eq!(book.venue, "Free Press");
    let solo = all
        .iter()
        .find(|d| d.title == "solo.pdf" || d.csl_json["custom"]["zoteroKey"] == "SOLO60KY")
        .unwrap();
    assert_eq!(solo.doc_kind, DocKind::Pdf);
    // No annotations on it: the page count comes from the PDF's metadata, without the geometry.
    assert_eq!(solo.page_or_spine_cnt, 1);

    // Trash: the chapter (with its Zotero 8 citation key) is in Folio's trash.
    assert_eq!(r.items_trashed, 1);
    let trashed = store.list_trashed_document_ids("lib").unwrap();
    assert_eq!(trashed.len(), 1);
    let chap = store.get_document(&trashed[0]).unwrap().unwrap();
    assert_eq!(chap.citekey.as_deref(), Some("key8chapter"));
    assert_eq!(chap.csl_json["container-title"], "Big book");
    assert_eq!(r.citation_keys, 3);

    // Tags: manual and automatic.
    let tags = store.list_document_tags(&art.id).unwrap();
    assert!(
        tags.iter()
            .any(|(n, k, _)| n == "theory" && *k == TagKind::Manual)
    );
    assert!(
        tags.iter()
            .any(|(n, k, _)| n == "auto-topic" && *k == TagKind::Auto)
    );
    assert_eq!(r.automatic_tags, 1);

    // Collections: nested, an item in two, the trashed one in the trash, a group root.
    let cols = store.list_collections("lib").unwrap();
    let by_name = |n: &str| cols.iter().find(|c| c.name == n).unwrap();
    assert_eq!(
        by_name("Sensemaking").parent_id.as_deref(),
        Some(by_name("Management").id.as_str())
    );
    assert_eq!(
        by_name("Decision").parent_id.as_deref(),
        Some(by_name("Management").id.as_str())
    );
    assert!(by_name("Old stuff").deleted_hlc.is_some());
    let grp = by_name("Lab group (group library)");
    assert_eq!(
        by_name("Group topic").parent_id.as_deref(),
        Some(grp.id.as_str())
    );
    assert!(!cols.iter().any(|c| c.name == "Feed col"));
    let mem = store.list_collection_memberships("lib").unwrap();
    let in_col = |c: &str, d: &str| mem.contains(&(by_name(c).id.clone(), d.to_string()));
    assert!(
        in_col("Sensemaking", &art.id)
            && in_col("Decision", &art.id)
            && in_col("Decision", &book.id)
    );
    assert_eq!(r.collections_created, 6);

    // Related items (two-way, once), sameAs ignored.
    assert_eq!(r.relations_linked, 1);
    assert_eq!(store.list_item_relations("lib").unwrap().len(), 1);

    // Notes: the article's note (Markdown); the trashed chapter's note is still attached to it.
    let note = out
        .notes
        .iter()
        .find(|n| n.zotero_key == "NOTE15KY")
        .unwrap();
    assert_eq!(note.doc_id.as_deref(), Some(art.id.as_str()));
    assert_eq!(note.title, "Reading notes");
    assert!(note.markdown.contains("Key idea: **enactment**."));
    assert!(note.markdown.contains("- one"));
    assert_eq!(note.id, "zotero-note-1-NOTE15KY");

    // Annotations on the primary PDF; one on another attachment is skipped with a reason.
    assert_eq!(r.annotations_imported, 4);
    assert_eq!(r.annotations_skipped, 1);
    assert!(
        r.skipped
            .iter()
            .any(|s| s.key == "ANN21KEY" && s.reason.contains("not imported yet"))
    );
    let anns = out.annotations.iter().find(|a| a.doc_id == art.id).unwrap();
    assert_eq!(anns.highlights.len(), 2);
    assert_eq!(
        anns.highlights[0]["style"], "underline",
        "sorted by position"
    );
    let hl = &anns.highlights[1];
    assert_eq!(hl["id"], "zotero-ANN16KEY");
    assert_eq!(hl["text"], "retrospective sense");
    assert_eq!(hl["comment"], "central claim");
    assert_eq!(hl["tags"], json!(["hl-tag"]));
    assert_eq!(hl["semanticLabel"], "Zotero (Karl)");
    assert_eq!(anns.boxes.len(), 1);
    assert_eq!(anns.boxes[0]["text"], "a sticky note");
    assert_eq!(anns.ink.len(), 1);
    assert_eq!(anns.ink[0].key, "zotero:ANN18KEY");
    assert_eq!(
        anns.ink[0].strokes[0]["points"][1],
        json!({"x": 0.5, "y": 0.5})
    );

    // Extra attachments: the linked file (resolved via the base dir), a web link and a missing file.
    assert_eq!(r.attachments_linked, 2);
    assert_eq!(r.extra_attachments, 3);
    let linked = out
        .extra_attachments
        .iter()
        .find(|a| a.attachment_key == "ATT12KEY")
        .unwrap();
    assert!(linked.file_exists);
    assert_eq!(linked.link_mode, "linked_file");
    assert_eq!(
        linked.resolved_path.as_deref(),
        Some(base.join("Papers/extra.pdf").display().to_string().as_str())
    );
    let web = out
        .extra_attachments
        .iter()
        .find(|a| a.attachment_key == "ATT13KEY")
        .unwrap();
    assert_eq!(web.link_mode, "linked_url");
    assert_eq!(web.url, "https://example.org/paper");
    assert!(
        !out.extra_attachments
            .iter()
            .find(|a| a.attachment_key == "ATT14KEY")
            .unwrap()
            .file_exists
    );

    // Saved searches: one translated, one reported.
    assert_eq!(out.smart_collections.len(), 1);
    assert_eq!(out.smart_collections[0]["query"], "+author:Weick");
    assert_eq!(
        out.smart_collections[0]["facets"]["tags"]["selected"],
        json!(["theory"])
    );
    assert_eq!(r.saved_searches_skipped.len(), 1);
    assert_eq!(r.saved_searches_skipped[0].name, "By collection");

    // Coloured tags, in Zotero's order, colours lower-cased.
    assert_eq!(out.tag_colors.len(), 2);
    assert_eq!(
        (
            out.tag_colors[0].name.as_str(),
            out.tag_colors[0].color.as_str(),
            out.tag_colors[0].position
        ),
        ("to-read", "#ff6666", 1)
    );

    // The ops carry documents, tags and library-model changes for sync.
    assert!(
        out.ops
            .iter()
            .any(|o| matches!(o, OpPayload::UpsertDocument(_)))
    );
    assert!(out.ops.iter().any(|o| matches!(
        o,
        OpPayload::AddTag {
            kind: TagKind::Auto,
            ..
        }
    )));
    assert!(
        out.ops
            .iter()
            .any(|o| matches!(o, OpPayload::SetItemRelation { .. }))
    );
}

#[test]
fn reimport_updates_in_place_without_duplicates() {
    let dir = tempfile::tempdir().unwrap();
    build(dir.path());
    let store = StudioStore::open_in_memory().unwrap();
    let cas = BlobCas::open(dir.path().join("cas")).unwrap();
    let opts = ZoteroImportOptions::default();
    let first = import_zotero_directory(dir.path(), "lib", &store, &cas, &opts).unwrap();
    apply_outcome_locally(&store, &first).unwrap();
    // Without a base directory the base-relative linked file is listed as unresolved.
    assert_eq!(first.report.unresolved_linked_files, 1);
    let before = docs(&store, "lib");
    let art_id = before
        .iter()
        .find(|d| d.title.starts_with("Sensemaking"))
        .unwrap()
        .id
        .clone();
    // The user changes something Folio-only; Zotero changes the title.
    let mut d = store.get_document(&art_id).unwrap().unwrap();
    d.rating = 4;
    store.upsert_document(&d).unwrap();
    let conn = Connection::open(dir.path().join("zotero.sqlite")).unwrap();
    conn.execute(
        "UPDATE itemDataValues SET value = 'Sensemaking, revised' WHERE valueID = 1",
        [],
    )
    .unwrap();
    conn.execute(
        "UPDATE collections SET collectionName = 'Mgmt' WHERE collectionID = 1",
        [],
    )
    .unwrap();
    drop(conn);

    let second = import_zotero_directory(dir.path(), "lib", &store, &cas, &opts).unwrap();
    apply_outcome_locally(&store, &second).unwrap();
    assert_eq!(second.report.documents_imported, 0);
    assert_eq!(
        second.report.documents_updated, 1,
        "only the retitled article changed"
    );
    assert_eq!(second.report.documents_unchanged, 4);
    assert!(second.report.conflicts.is_empty());
    // Only the changed document is sent again.
    let upserts: Vec<&OpPayload> = second
        .ops
        .iter()
        .filter(|o| matches!(o, OpPayload::UpsertDocument(_)))
        .collect();
    assert_eq!(upserts.len(), 1);
    assert_eq!(second.report.collections_created, 0);
    assert_eq!(second.report.collections_updated, 1);
    assert_eq!(second.report.items_trashed, 0, "already in the trash");
    let after = docs(&store, "lib");
    assert_eq!(after.len(), before.len());
    let art = store.get_document(&art_id).unwrap().unwrap();
    assert_eq!(art.title, "Sensemaking, revised");
    assert_eq!(art.rating, 4, "Folio's own fields are kept");
    assert_eq!(store.list_collections("lib").unwrap().len(), 6);
    assert!(
        store
            .list_collections("lib")
            .unwrap()
            .iter()
            .any(|c| c.name == "Mgmt")
    );
    // Nothing that already exists is sent again.
    assert!(!second.ops.iter().any(|o| matches!(
        o,
        OpPayload::SetCollectionMembership { .. }
            | OpPayload::SetItemRelation { .. }
            | OpPayload::AddTag { .. }
    )));
    // Notes and annotations keep their ids.
    assert_eq!(first.notes[0].id, second.notes[0].id);
    assert_eq!(
        first.annotations[0].highlights[0]["id"],
        second.annotations[0].highlights[0]["id"]
    );
}

#[test]
fn tolerates_a_minimal_older_schema() {
    let dir = tempfile::tempdir().unwrap();
    let conn = Connection::open(dir.path().join("zotero.sqlite")).unwrap();
    conn.execute_batch(
        "CREATE TABLE itemTypes (itemTypeID INTEGER PRIMARY KEY, typeName TEXT);
         CREATE TABLE items (itemID INTEGER PRIMARY KEY, itemTypeID INTEGER, key TEXT);
         CREATE TABLE fields (fieldID INTEGER PRIMARY KEY, fieldName TEXT);
         CREATE TABLE itemDataValues (valueID INTEGER PRIMARY KEY, value TEXT);
         CREATE TABLE itemData (itemID INTEGER, fieldID INTEGER, valueID INTEGER);
         CREATE TABLE creators (creatorID INTEGER PRIMARY KEY, firstName TEXT, lastName TEXT);
         CREATE TABLE itemCreators (itemID INTEGER, creatorID INTEGER, orderIndex INTEGER);
         CREATE TABLE collections (collectionID INTEGER PRIMARY KEY, collectionName TEXT);
         CREATE TABLE collectionItems (collectionID INTEGER, itemID INTEGER);
         INSERT INTO itemTypes VALUES (1,'journalArticle');
         INSERT INTO items VALUES (1,1,'OLDKEY01');
         INSERT INTO fields VALUES (1,'title');
         INSERT INTO itemDataValues VALUES (1,'Old paper');
         INSERT INTO itemData VALUES (1,1,1);
         INSERT INTO creators VALUES (1,'A','Author');
         INSERT INTO itemCreators VALUES (1,1,0);
         INSERT INTO collections VALUES (1,'Flat');
         INSERT INTO collectionItems VALUES (1,1);",
    )
    .unwrap();
    drop(conn);
    let store = StudioStore::open_in_memory().unwrap();
    let cas = BlobCas::open(dir.path().join("cas")).unwrap();
    let out = import_zotero_directory(
        dir.path().join("zotero.sqlite"),
        "lib",
        &store,
        &cas,
        &ZoteroImportOptions::default(),
    )
    .unwrap();
    apply_outcome_locally(&store, &out).unwrap();
    assert_eq!(out.report.documents_imported, 1);
    let d = &docs(&store, "lib")[0];
    assert_eq!(d.authors_display, "Author, A");
    assert_eq!(store.list_collection_memberships("lib").unwrap().len(), 1);
}

fn set_zotero(dir: &Path, sql: &str) {
    let conn = Connection::open(dir.join("zotero.sqlite")).unwrap();
    conn.execute_batch(sql).unwrap();
}

#[test]
fn reimport_keeps_folio_edits_and_lists_them_as_conflicts() {
    let dir = tempfile::tempdir().unwrap();
    build(dir.path());
    let store = StudioStore::open_in_memory().unwrap();
    let cas = BlobCas::open(dir.path().join("cas")).unwrap();
    let opts = ZoteroImportOptions::default();
    let first = import_zotero_directory(dir.path(), "lib", &store, &cas, &opts).unwrap();
    apply_outcome_locally(&store, &first).unwrap();
    let art_id = docs(&store, "lib")
        .into_iter()
        .find(|d| d.title.starts_with("Sensemaking"))
        .unwrap()
        .id;
    let hashes =
        store.get_document(&art_id).unwrap().unwrap().csl_json["custom"]["zoteroHash"].clone();
    assert!(
        hashes["title"].is_string()
            && hashes["csl.volume"].is_string()
            && hashes["csl.page"].is_string()
            && hashes.get("csl").is_none(),
        "one hash per CSL variable: {hashes}"
    );

    // A third import with nothing changed anywhere sends nothing and touches nothing.
    let same = import_zotero_directory(dir.path(), "lib", &store, &cas, &opts).unwrap();
    assert_eq!(same.report.documents_updated, 0);
    assert!(
        !same
            .ops
            .iter()
            .any(|o| matches!(o, OpPayload::UpsertDocument(_)))
    );

    // In Folio: the abstract and the volume (a CSL variable) are edited. In Zotero: the
    // abstract, the volume, the pages and the title change.
    let mut d = store.get_document(&art_id).unwrap().unwrap();
    d.abstract_text = "My own summary.".into();
    d.csl_json["volume"] = json!("16 (corrected)");
    store.upsert_document(&d).unwrap();
    set_zotero(
        dir.path(),
        "UPDATE itemDataValues SET value = 'Zotero abstract' WHERE valueID = 5;
         UPDATE itemDataValues SET value = '17' WHERE valueID = 7;
         UPDATE itemDataValues SET value = '409-430' WHERE valueID = 8;
         UPDATE itemDataValues SET value = 'Sensemaking, revised' WHERE valueID = 1;",
    );

    let next = import_zotero_directory(dir.path(), "lib", &store, &cas, &opts).unwrap();
    apply_outcome_locally(&store, &next).unwrap();
    let art = store.get_document(&art_id).unwrap().unwrap();
    assert_eq!(
        art.title, "Sensemaking, revised",
        "unchanged in Folio: follows Zotero"
    );
    assert_eq!(
        art.abstract_text, "My own summary.",
        "edited in Folio: kept"
    );
    assert_eq!(art.csl_json["volume"], "16 (corrected)");
    assert_eq!(
        art.csl_json["page"], "409-430",
        "an edit to the volume does not hold back the pages"
    );
    assert_eq!(art.csl_json["title"], "Sensemaking, revised");
    assert_eq!(art.csl_json["custom"]["zoteroKey"], "ART10KEY");
    assert_eq!(next.report.conflicts.len(), 1);
    let c = &next.report.conflicts[0];
    assert_eq!((c.kind.as_str(), c.key.as_str()), ("item", "ART10KEY"));
    assert_eq!(c.fields, ["abstract", "volume"]);
    assert_eq!(c.library_id, 1);
    assert!(c.details.iter().all(|f| f.reason == "edited"));
    assert_eq!(c.details[1].fields, ["csl.volume"]);

    // The conflict stays visible on the next import (the old hash is kept).
    let again = import_zotero_directory(dir.path(), "lib", &store, &cas, &opts).unwrap();
    assert_eq!(again.report.conflicts.len(), 1);
    assert_eq!(
        store.get_document(&art_id).unwrap().unwrap().abstract_text,
        "My own summary."
    );

    // From the report: "Use Zotero's version" for the abstract, "Keep Folio's" for the volume.
    let choose = |field: &str, take_zotero: bool| crate::ZoteroFieldChoice {
        library_id: 1,
        key: "ART10KEY".into(),
        field: field.into(),
        take_zotero,
    };
    let chosen = ZoteroImportOptions {
        choices: vec![choose("abstract", true), choose("csl.volume", false)],
        ..Default::default()
    };
    let resolved = import_zotero_directory(dir.path(), "lib", &store, &cas, &chosen).unwrap();
    assert!(resolved.report.conflicts.is_empty());
    let art = store.get_document(&art_id).unwrap().unwrap();
    assert_eq!(art.abstract_text, "Zotero abstract");
    assert_eq!(art.csl_json["volume"], "16 (corrected)");
    // Settled: the next import is quiet, until Zotero changes the volume again.
    let quiet = import_zotero_directory(dir.path(), "lib", &store, &cas, &opts).unwrap();
    assert!(quiet.report.conflicts.is_empty());
    set_zotero(
        dir.path(),
        "UPDATE itemDataValues SET value = '18' WHERE valueID = 7;",
    );
    let later = import_zotero_directory(dir.path(), "lib", &store, &cas, &opts).unwrap();
    assert_eq!(later.report.conflicts[0].fields, ["volume"]);
}

#[test]
fn items_imported_before_fingerprints_follow_zotero_where_they_still_match() {
    let dir = tempfile::tempdir().unwrap();
    build(dir.path());
    let store = StudioStore::open_in_memory().unwrap();
    let cas = BlobCas::open(dir.path().join("cas")).unwrap();
    let opts = ZoteroImportOptions::default();
    import_zotero_directory(dir.path(), "lib", &store, &cas, &opts).unwrap();
    let art_id = docs(&store, "lib")
        .into_iter()
        .find(|d| d.title.starts_with("Sensemaking"))
        .unwrap()
        .id;
    // As an older Folio left it: no fingerprints at all, and the abstract edited in Folio.
    let mut d = store.get_document(&art_id).unwrap().unwrap();
    d.csl_json["custom"]
        .as_object_mut()
        .unwrap()
        .remove("zoteroHash");
    d.abstract_text = "Edited in Folio.".into();
    store.upsert_document(&d).unwrap();
    set_zotero(
        dir.path(),
        "UPDATE itemDataValues SET value = '409-430' WHERE valueID = 8;
         UPDATE itemDataValues SET value = 'Zotero abstract' WHERE valueID = 5;",
    );
    let out = import_zotero_directory(dir.path(), "lib", &store, &cas, &opts).unwrap();
    // Values equal to Zotero's are fingerprinted; a difference cannot be told apart from an
    // edit, so it is reported with that reason (the pages and the abstract).
    assert_eq!(out.report.conflicts.len(), 1);
    let c = &out.report.conflicts[0];
    assert_eq!(c.fields, ["abstract", "page"]);
    assert!(c.details.iter().all(|f| f.reason == "no_fingerprint"));
    let art = store.get_document(&art_id).unwrap().unwrap();
    assert_eq!(art.abstract_text, "Edited in Folio.");
    let hashes = &art.csl_json["custom"]["zoteroHash"];
    assert!(hashes["title"].is_string() && hashes["csl.volume"].is_string());

    // An import from the first fix round: one hash for all other fields, still matching.
    let mut d = store.get_document(&art_id).unwrap().unwrap();
    let mut csl = d.csl_json.as_object().unwrap().clone();
    csl.remove("custom");
    let old = crate::merge::value_hash(&serde_json::Value::Object(csl));
    let h = d.csl_json["custom"]["zoteroHash"].as_object_mut().unwrap();
    h.retain(|k, _| !k.starts_with("csl."));
    h.insert("csl".into(), json!(old));
    store.upsert_document(&d).unwrap();
    let out = import_zotero_directory(dir.path(), "lib", &store, &cas, &opts).unwrap();
    let art = store.get_document(&art_id).unwrap().unwrap();
    assert_eq!(
        art.csl_json["page"], "409-430",
        "untouched CSL follows Zotero"
    );
    assert_eq!(out.report.conflicts[0].fields, ["abstract"]);
}

#[test]
fn a_second_import_into_the_same_store_waits_for_the_first() {
    let dir = tempfile::tempdir().unwrap();
    build(dir.path());
    let cas = BlobCas::open(dir.path().join("cas")).unwrap();
    let opts = ZoteroImportOptions::default();
    let first = crate::prepare_zotero_import(dir.path(), &cas, &opts).unwrap();
    let err = crate::prepare_zotero_import(dir.path(), &cas, &opts)
        .err()
        .expect("a second import is refused")
        .to_string();
    assert_eq!(err, crate::import::ALREADY_RUNNING);
    let store = StudioStore::open_in_memory().unwrap();
    crate::import_prepared(first, "lib", &store, &cas).unwrap();
    assert!(crate::prepare_zotero_import(dir.path(), &cas, &opts).is_ok());
}

#[test]
fn progress_is_reported_by_phase() {
    use std::sync::{Arc, Mutex};
    let dir = tempfile::tempdir().unwrap();
    build(dir.path());
    let store = StudioStore::open_in_memory().unwrap();
    let cas = BlobCas::open(dir.path().join("cas")).unwrap();
    let seen: Arc<Mutex<Vec<String>>> = Arc::default();
    let sink = seen.clone();
    let opts = ZoteroImportOptions {
        progress: Some(Arc::new(move |p| {
            sink.lock().unwrap().push(p.phase.clone())
        })),
        ..Default::default()
    };
    import_zotero_directory(dir.path(), "lib", &store, &cas, &opts).unwrap();
    let phases = seen.lock().unwrap().clone();
    for want in ["reading", "files", "items", "done"] {
        assert!(phases.iter().any(|p| p == want), "{phases:?}");
    }
    assert_eq!(phases.last().map(String::as_str), Some("done"));
}

/// A file that exists but cannot be read is skipped with a reason; the import goes on.
#[cfg(target_os = "linux")]
#[test]
fn an_unreadable_file_is_skipped_not_fatal() {
    let dir = tempfile::tempdir().unwrap();
    build(dir.path());
    // /proc/self/mem is a regular file that cannot be read from its start, even as root.
    let conn = Connection::open(dir.path().join("zotero.sqlite")).unwrap();
    conn.execute(
        "UPDATE itemAttachments SET linkMode = 2, path = '/proc/self/mem' WHERE itemID = 11",
        [],
    )
    .unwrap();
    drop(conn);
    let store = StudioStore::open_in_memory().unwrap();
    let cas = BlobCas::open(dir.path().join("cas")).unwrap();
    let out = import_zotero_directory(
        dir.path(),
        "lib",
        &store,
        &cas,
        &ZoteroImportOptions::default(),
    )
    .unwrap();
    assert_eq!(out.report.documents_imported, 5);
    assert!(
        out.report
            .skipped
            .iter()
            .any(|s| s.key == "ATT11KEY" && s.reason.contains("could not be read")),
        "{:?}",
        out.report.skipped
    );
}
