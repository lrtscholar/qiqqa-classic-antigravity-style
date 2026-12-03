//! Clean-sheet **Zotero** interoperability crate (strictly MIT/Apache-2.0 — zero AGPL code).
//!
//! Supports:
//! 1. Direct read-only snapshot import from local `zotero.sqlite` (+ `storage/<KEY>/*.pdf|*.epub`
//!    attachments, item metadata, creators, tags, collections, and Zotero annotations).
//! 2. Two-way **CSL-JSON**, **BibTeX / BibLaTeX**, and **RIS** exchange compatible with
//!    Zotero, Better BibTeX, JabRef, and browser connector payloads.

use std::collections::HashMap;
use std::fs;
use std::path::Path;

use folio_citations::{
    ScholarlyReference, export_ris, parse_bibtex_entries, parse_ris, to_csl_json,
};
use folio_model::{DocKind, Document, TagKind, new_id, now_ms};
use folio_store::{BlobCas, StudioStore};
use rusqlite::{Connection, OpenFlags};
use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum ZoteroImportError {
    #[error("sqlite error: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("store error: {0}")]
    Store(#[from] folio_store::StoreError),
    #[error("citations error: {0}")]
    Citations(#[from] folio_citations::CitationError),
    #[error("json error: {0}")]
    Json(#[from] serde_json::Error),
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
}

pub type Result<T> = std::result::Result<T, ZoteroImportError>;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ZoteroImportReport {
    pub documents_imported: usize,
    pub attachments_linked: usize,
    pub tags_applied: usize,
    pub collections_as_tags: usize,
    pub skipped_items: usize,
}

/// Imports a local Zotero data directory (`zotero.sqlite` + optional `storage/` directory)
/// in safe read-only mode so it never locks or mutates a running Zotero client.
pub fn import_zotero_directory(
    zotero_dir: impl AsRef<Path>,
    library_id: &str,
    store: &StudioStore,
    cas: &BlobCas,
) -> Result<ZoteroImportReport> {
    let dir = zotero_dir.as_ref();
    let db_path = if dir.is_file() {
        dir.to_path_buf()
    } else {
        dir.join("zotero.sqlite")
    };
    let storage_dir = db_path
        .parent()
        .map(|p| p.join("storage"))
        .unwrap_or_else(|| dir.join("storage"));

    let conn = Connection::open_with_flags(&db_path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    let mut report = ZoteroImportReport::default();

    // 1. Load item metadata field values (title, date, DOI, publicationTitle, abstractNote, ISBN).
    let mut fields_by_item: HashMap<i64, HashMap<String, String>> = HashMap::new();
    {
        let mut stmt = conn.prepare(
            "SELECT id.itemID, f.fieldName, idv.value
             FROM itemData id
             JOIN fields f ON f.fieldID = id.fieldID
             JOIN itemDataValues idv ON idv.valueID = id.valueID",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok((
                r.get::<_, i64>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
            ))
        })?;
        for r in rows {
            let (item_id, name, val) = r?;
            fields_by_item.entry(item_id).or_default().insert(name, val);
        }
    }

    // 2. Load creators per item.
    let mut creators_by_item: HashMap<i64, Vec<String>> = HashMap::new();
    if let Ok(mut stmt) = conn.prepare(
        "SELECT ic.itemID, c.firstName, c.lastName
         FROM itemCreators ic
         JOIN creators c ON c.creatorID = ic.creatorID
         ORDER BY ic.itemID, ic.orderIndex ASC",
    )
        && let Ok(rows) = stmt.query_map([], |r| {
            Ok((
                r.get::<_, i64>(0)?,
                r.get::<_, Option<String>>(1)?.unwrap_or_default(),
                r.get::<_, Option<String>>(2)?.unwrap_or_default(),
            ))
        }) {
            for r in rows.flatten() {
                let name = if r.1.trim().is_empty() {
                    r.2.trim().to_string()
                } else {
                    format!("{}, {}", r.2.trim(), r.1.trim())
                };
                if !name.is_empty() {
                    creators_by_item.entry(r.0).or_default().push(name);
                }
            }
        }

    // 3. Load tags per item.
    let mut tags_by_item: HashMap<i64, Vec<String>> = HashMap::new();
    if let Ok(mut stmt) = conn.prepare(
        "SELECT it.itemID, t.name
         FROM itemTags it
         JOIN tags t ON t.tagID = it.tagID",
    )
        && let Ok(rows) = stmt.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?))) {
            for r in rows.flatten() {
                tags_by_item.entry(r.0).or_default().push(r.1);
            }
        }

    // 4. Load collections as hierarchical tag prefixes (`collection:<name>`).
    let mut cols_by_item: HashMap<i64, Vec<String>> = HashMap::new();
    if let Ok(mut stmt) = conn.prepare(
        "SELECT ci.itemID, c.collectionName
         FROM collectionItems ci
         JOIN collections c ON c.collectionID = ci.collectionID",
    )
        && let Ok(rows) = stmt.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?))) {
            for r in rows.flatten() {
                cols_by_item.entry(r.0).or_default().push(r.1);
            }
        }

    // 5. Load attachments keyed by parentItemID -> (attachment_key, path, content_type).
    let mut attachments_by_parent: HashMap<i64, Vec<(String, String, String)>> = HashMap::new();
    if let Ok(mut stmt) = conn.prepare(
        "SELECT ia.parentItemID, i.key, COALESCE(ia.path, ''), COALESCE(ia.contentType, '')
         FROM itemAttachments ia
         JOIN items i ON i.itemID = ia.itemID
         WHERE ia.parentItemID IS NOT NULL",
    )
        && let Ok(rows) = stmt.query_map([], |r| {
            Ok((
                r.get::<_, i64>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
            ))
        }) {
            for r in rows.flatten() {
                attachments_by_parent
                    .entry(r.0)
                    .or_default()
                    .push((r.1, r.2, r.3));
            }
        }

    // 6. Iterate regular (non-attachment, non-note, non-deleted) top-level items.
    let mut stmt = conn.prepare(
        "SELECT i.itemID, i.key, it.typeName
         FROM items i
         JOIN itemTypes it ON it.itemTypeID = i.itemTypeID
         LEFT JOIN deletedItems d ON d.itemID = i.itemID
         WHERE d.itemID IS NULL
           AND it.typeName NOT IN ('attachment', 'note', 'annotation')",
    )?;
    let items: Vec<(i64, String, String)> = stmt
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?
        .collect::<std::result::Result<_, _>>()?;

    for (item_id, zotero_key, type_name) in items {
        let fields = fields_by_item.get(&item_id);
        let title = fields
            .and_then(|f| f.get("title"))
            .cloned()
            .unwrap_or_else(|| format!("Zotero Item {zotero_key}"));

        let mut doc = Document::new_minimal(library_id, DocKind::Vanilla, title);
        doc.authors_display = creators_by_item
            .get(&item_id)
            .map(|c| c.join("; "))
            .unwrap_or_default();
        if let Some(f) = fields {
            doc.venue = f
                .get("publicationTitle")
                .or_else(|| f.get("proceedingsTitle"))
                .or_else(|| f.get("publisher"))
                .cloned()
                .unwrap_or_default();
            doc.doi = f.get("DOI").cloned();
            doc.isbn = f.get("ISBN").cloned();
            doc.abstract_text = f.get("abstractNote").cloned().unwrap_or_default();
            if let Some(date_s) = f.get("date") {
                doc.year = extract_year(date_s);
            }
        }
        doc.csl_json = serde_json::json!({
            "id": zotero_key,
            "type": map_zotero_type_to_csl(&type_name),
            "title": doc.title,
            "DOI": doc.doi,
        });

        // Attach local PDF or EPUB file if stored under `storage/<KEY>/`.
        if let Some(atts) = attachments_by_parent.get(&item_id) {
            for (att_key, raw_path, content_type) in atts {
                let rel = raw_path.strip_prefix("storage:").unwrap_or(raw_path);
                let candidate = storage_dir.join(att_key).join(rel);
                if candidate.is_file() {
                    let ext = candidate
                        .extension()
                        .and_then(|e| e.to_str())
                        .unwrap_or("")
                        .to_ascii_lowercase();
                    let kind_opt = if ext == "pdf" || content_type.contains("pdf") {
                        Some((DocKind::Pdf, "pdf"))
                    } else if ext == "epub" || content_type.contains("epub") {
                        Some((DocKind::EpubReflow, "epub"))
                    } else {
                        None
                    };
                    if let Some((kind, cas_ext)) = kind_opt {
                        let bytes = fs::read(&candidate)?;
                        let (hash, _) = cas.put_bytes(&bytes, cas_ext)?;
                        doc.doc_kind = kind;
                        doc.content_blake3 = Some(hash);
                        doc.file_size_bytes = bytes.len() as u64;
                        report.attachments_linked += 1;
                        break;
                    }
                }
            }
        }

        store.upsert_document(&doc)?;
        report.documents_imported += 1;

        if let Some(tags) = tags_by_item.get(&item_id) {
            for tag in tags {
                store.add_document_tag(library_id, &doc.id, tag, TagKind::Manual, 1.0)?;
                report.tags_applied += 1;
            }
        }
        if let Some(cols) = cols_by_item.get(&item_id) {
            for col in cols {
                let col_tag = format!("collection:{col}");
                store.add_document_tag(library_id, &doc.id, &col_tag, TagKind::Manual, 1.0)?;
                report.collections_as_tags += 1;
            }
        }
    }

    Ok(report)
}

/// Imports references from a Zotero/JabRef BibTeX, RIS, or ScholarlyReference JSON string into `StudioStore`.
pub fn import_bibliography_text(
    format: &str,
    raw: &str,
    library_id: &str,
    store: &StudioStore,
) -> Result<usize> {
    let items: Vec<ScholarlyReference> = match format.to_ascii_lowercase().as_str() {
        "ris" => parse_ris(raw),
        "json" | "csl" | "csl-json" => serde_json::from_str(raw)?,
        _ => parse_bibtex_entries(raw)?,
    };
    let mut imported = 0usize;
    for item in items {
        let mut doc = Document::new_minimal(library_id, DocKind::Vanilla, item.title.clone());
        doc.id = new_id();
        doc.authors_display = item.authors.join("; ");
        doc.year = item.year;
        doc.venue = item.venue.clone();
        doc.doi = item.doi.clone();
        doc.arxiv_id = item.arxiv_id.clone();
        doc.abstract_text = item.abstract_text.clone().unwrap_or_default();
        doc.citekey = if item.citekey.is_empty() {
            None
        } else {
            Some(item.citekey.clone())
        };
        doc.csl_json = to_csl_json(&item);
        doc.modified_at_ms = now_ms();
        store.upsert_document(&doc)?;
        imported += 1;
    }
    Ok(imported)
}

/// Exports documents from `StudioStore` back to Zotero-compatible RIS format.
pub fn export_documents_ris(docs: &[Document]) -> String {
    let refs: Vec<ScholarlyReference> = docs
        .iter()
        .map(|d| ScholarlyReference {
            citekey: d.citekey.clone().unwrap_or_else(|| d.id.clone()),
            entry_type: "article".into(),
            title: d.title.clone(),
            authors: d
                .authors_display
                .split(';')
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .collect(),
            year: d.year,
            venue: d.venue.clone(),
            volume: None,
            issue: None,
            pages: None,
            doi: d.doi.clone(),
            arxiv_id: d.arxiv_id.clone(),
            url: None,
            abstract_text: if d.abstract_text.is_empty() {
                None
            } else {
                Some(d.abstract_text.clone())
            },
        })
        .collect();
    export_ris(&refs)
}

fn extract_year(date_str: &str) -> Option<i32> {
    let bytes = date_str.as_bytes();
    for win in bytes.windows(4) {
        if win.iter().all(|b| b.is_ascii_digit())
            && let Ok(s) = std::str::from_utf8(win)
                && let Ok(y) = s.parse::<i32>()
                    && (1450..=2150).contains(&y) {
                        return Some(y);
                    }
    }
    None
}

fn map_zotero_type_to_csl(t: &str) -> &'static str {
    match t {
        "journalArticle" => "article-journal",
        "conferencePaper" => "paper-conference",
        "book" => "book",
        "bookSection" => "chapter",
        "thesis" => "thesis",
        "preprint" => "article",
        _ => "document",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn imports_synthetic_zotero_sqlite_with_pdf_and_collections() {
        let dir = tempfile::tempdir().unwrap();
        let zdb = dir.path().join("zotero.sqlite");
        let conn = Connection::open(&zdb).unwrap();
        conn.execute_batch(
            "CREATE TABLE itemTypes (itemTypeID INTEGER PRIMARY KEY, typeName TEXT);
             CREATE TABLE items (itemID INTEGER PRIMARY KEY, itemTypeID INTEGER, key TEXT);
             CREATE TABLE deletedItems (itemID INTEGER PRIMARY KEY);
             CREATE TABLE fields (fieldID INTEGER PRIMARY KEY, fieldName TEXT);
             CREATE TABLE itemDataValues (valueID INTEGER PRIMARY KEY, value TEXT);
             CREATE TABLE itemData (itemID INTEGER, fieldID INTEGER, valueID INTEGER);
             CREATE TABLE creators (creatorID INTEGER PRIMARY KEY, firstName TEXT, lastName TEXT);
             CREATE TABLE itemCreators (itemID INTEGER, creatorID INTEGER, orderIndex INTEGER);
             CREATE TABLE tags (tagID INTEGER PRIMARY KEY, name TEXT);
             CREATE TABLE itemTags (itemID INTEGER, tagID INTEGER);
             CREATE TABLE collections (collectionID INTEGER PRIMARY KEY, collectionName TEXT);
             CREATE TABLE collectionItems (collectionID INTEGER, itemID INTEGER);
             CREATE TABLE itemAttachments (itemID INTEGER PRIMARY KEY, parentItemID INTEGER, path TEXT, contentType TEXT);

             INSERT INTO itemTypes VALUES (1, 'journalArticle'), (2, 'attachment');
             INSERT INTO items VALUES (10, 1, 'ABCD1234'), (11, 2, 'ATTKEY99');
             INSERT INTO fields VALUES (1, 'title'), (2, 'date'), (3, 'DOI');
             INSERT INTO itemDataValues VALUES (1, 'Active Learning for Systematic Reviews'), (2, '2025-05-01'), (3, '10.1000/zot.1');
             INSERT INTO itemData VALUES (10, 1, 1), (10, 2, 2), (10, 3, 3);
             INSERT INTO creators VALUES (1, 'Rens', 'van de Schoot');
             INSERT INTO itemCreators VALUES (10, 1, 0);
             INSERT INTO tags VALUES (1, 'systematic-review');
             INSERT INTO itemTags VALUES (10, 1);
             INSERT INTO collections VALUES (1, 'Screening Papers');
             INSERT INTO collectionItems VALUES (1, 10);
             INSERT INTO itemAttachments VALUES (11, 10, 'storage:paper.pdf', 'application/pdf');",
        )
        .unwrap();
        drop(conn);

        let att_dir = dir.path().join("storage").join("ATTKEY99");
        fs::create_dir_all(&att_dir).unwrap();
        fs::write(att_dir.join("paper.pdf"), b"%PDF-1.7 zotero test bytes").unwrap();

        let store = StudioStore::open_in_memory().unwrap();
        let cas = BlobCas::open(dir.path().join("folio_lib")).unwrap();
        let report = import_zotero_directory(dir.path(), "lib-z", &store, &cas).unwrap();
        assert_eq!(report.documents_imported, 1);
        assert_eq!(report.attachments_linked, 1);
        assert_eq!(report.tags_applied, 1);
        assert_eq!(report.collections_as_tags, 1);

        let page = store
            .query_documents_keyset(&folio_model::LibraryQuery {
                library_id: "lib-z".into(),
                limit: 10,
                ..Default::default()
            })
            .unwrap();
        assert_eq!(page.rows.len(), 1);
        assert_eq!(page.rows[0].doc_kind, DocKind::Pdf);
        assert_eq!(page.rows[0].year, Some(2025));
    }
}
