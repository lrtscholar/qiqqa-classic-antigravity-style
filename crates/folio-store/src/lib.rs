//! High-speed local SQLite WAL materialized store + immutable BLAKE3 blob CAS.
//!
//! Engineered for 100,000+ PDF & EPUB libraries:
//! - WAL mode, 512 MB mmap, 128 MB page cache, `WITHOUT ROWID` join tables
//! - Covering keyset pagination indexes (`<2 ms` scrolling over 100k items)
//! - 4×16-bit SimHash LSH band indexes for O(1) near-duplicate candidate lookup
//! - Content-addressed immutable blob storage (`blobs/<ab>/<blake3>.<ext>`) safe
//!   for Dropbox, iCloud Drive, OneDrive, Syncthing, and LAN P2P replication.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use folio_model::{
    Anchor, AnchorLocator, Annotation, AnnotationKind, AudioRecording, CanvasRecord, CardKind,
    CitationEdge, Collection, DocKind, Document, DocumentRowSummary, EntityId, GraphEdge,
    InkNotebook, InkStrokeRecord, KeysetPage, Library, LibraryQuery, Note, OcrStatus, PaperMode,
    PaperTemplate, Portal, ReviewDecision, ReviewProject, SortDir, SortField, SrsCard, SrsDeck,
    SrsReviewLog, StrokeTool, TagKind, TextQuoteSelector, now_ms,
};
use rusqlite::{Connection, OptionalExtension, params};
use thiserror::Error;

mod annotations;
mod attachments;
mod blob;
mod collections;
mod documents;
mod notes_ink;
mod research;
mod schema;
mod srs;
mod suite_state;

pub use attachments::{PrimaryFileRow, primary_blob_ext};
pub use blob::BlobCas;
pub use documents::IdentityRow;
pub use schema::SCHEMA_SQL;
pub use suite_state::{SuiteStateRecord, SuiteStateWriteSummary, is_valid_suite_key};

#[derive(Debug, Error)]
pub enum StoreError {
    #[error("sqlite error: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
    #[error("json error: {0}")]
    Json(#[from] serde_json::Error),
    #[error("blob hash mismatch: expected {expected}, actual {actual}")]
    IntegrityMismatch { expected: String, actual: String },
}

pub type Result<T> = std::result::Result<T, StoreError>;

/// Local SQLite materialized store wrapping all 15 unified tables.
pub struct StudioStore {
    conn: Connection,
}

impl StoreError {
    /// True only when a CHECK constraint refused a row (SQLITE_CONSTRAINT_CHECK, extended code
    /// 275): the value is valid for a newer schema but not this one. Foreign-key, NOT NULL and
    /// UNIQUE failures are not included, because they mean missing or conflicting data.
    pub fn is_check_violation(&self) -> bool {
        const SQLITE_CONSTRAINT_CHECK: std::os::raw::c_int = 275;
        matches!(
            self,
            StoreError::Sqlite(rusqlite::Error::SqliteFailure(f, _))
                if f.extended_code == SQLITE_CONSTRAINT_CHECK
        )
    }
}

impl StudioStore {
    /// Opens (or creates) a WAL-mode SQLite database on disk.
    pub fn open(path: impl AsRef<Path>) -> Result<Self> {
        if let Some(parent) = path.as_ref().parent() {
            fs::create_dir_all(parent)?;
        }
        let conn = Connection::open(path)?;
        Self::configure_and_migrate(conn)
    }

    /// Opens an in-memory SQLite database for fast isolated tests.
    pub fn open_in_memory() -> Result<Self> {
        let conn = Connection::open_in_memory()?;
        Self::configure_and_migrate(conn)
    }

    fn configure_and_migrate(conn: Connection) -> Result<Self> {
        conn.execute_batch(
            "PRAGMA journal_mode = WAL;
             PRAGMA synchronous = NORMAL;
             PRAGMA foreign_keys = ON;
             PRAGMA temp_store = MEMORY;
             PRAGMA mmap_size = 536870912;
             PRAGMA cache_size = -131072;
             PRAGMA busy_timeout = 5000;",
        )?;
        conn.execute_batch(SCHEMA_SQL)?;
        Ok(Self { conn })
    }

    pub fn connection(&self) -> &Connection {
        &self.conn
    }

    pub fn upsert_library(&self, lib: &Library) -> Result<()> {
        let watch_json = serde_json::to_string(&lib.watch_folders)?;
        self.conn.execute(
            "INSERT INTO libraries (id, title, description, watch_json, created_at_ms)
             VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(id) DO UPDATE SET
               title = excluded.title,
               description = excluded.description,
               watch_json = excluded.watch_json",
            params![
                lib.id,
                lib.title,
                lib.description,
                watch_json,
                lib.created_at_ms
            ],
        )?;
        Ok(())
    }

    pub fn list_libraries(&self) -> Result<Vec<Library>> {
        let mut stmt = self
            .conn
            .prepare("SELECT id, title, description, watch_json, created_at_ms FROM libraries ORDER BY created_at_ms ASC")?;
        let rows = stmt.query_map([], |r| {
            let watch_str: String = r.get(3)?;
            Ok(Library {
                id: r.get(0)?,
                title: r.get(1)?,
                description: r.get(2)?,
                watch_folders: serde_json::from_str(&watch_str).unwrap_or_default(),
                created_at_ms: r.get(4)?,
            })
        })?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn suite_state_roundtrip_dedup_and_prune() {
        let mut store = StudioStore::open_in_memory().unwrap();
        let mut entries = BTreeMap::new();
        entries.insert(
            "folio_knowledge_suites_v1".to_string(),
            r#"{"notes":[1]}"#.to_string(),
        );
        entries.insert(
            "folio_office_stats_lab_v1".to_string(),
            r#"{"writer":"draft"}"#.to_string(),
        );
        entries.insert("bad key with spaces".to_string(), "{}".to_string());
        let s1 = store.put_suite_states(&entries, "hlc-1", false).unwrap();
        assert_eq!(s1.written, 2);
        assert_eq!(s1.unchanged, 0);

        let s2 = store.put_suite_states(&entries, "hlc-2", false).unwrap();
        assert_eq!(s2.written, 0);
        assert_eq!(s2.unchanged, 2);

        let rec = store
            .get_suite_state("folio_knowledge_suites_v1")
            .unwrap()
            .unwrap();
        assert_eq!(rec.payload_json, r#"{"notes":[1]}"#);
        assert_eq!(rec.hlc, "hlc-1");
        assert_eq!(
            rec.blake3_hex,
            blake3::hash(br#"{"notes":[1]}"#).to_hex().to_string()
        );

        entries.remove("folio_office_stats_lab_v1");
        entries.insert(
            "folio_knowledge_suites_v1".to_string(),
            r#"{"notes":[1,2]}"#.to_string(),
        );
        let s3 = store.put_suite_states(&entries, "hlc-3", true).unwrap();
        assert_eq!(s3.written, 1);
        assert_eq!(s3.removed, 1);
        let all = store.list_suite_states().unwrap();
        assert_eq!(all.len(), 1);
        assert_eq!(all[0].hlc, "hlc-3");
    }

    #[test]
    fn suite_key_validation() {
        assert!(is_valid_suite_key("folio_cpu_ai_lab_v1"));
        assert!(is_valid_suite_key("folio:keymap.v1"));
        assert!(!is_valid_suite_key(""));
        assert!(!is_valid_suite_key("../etc/passwd"));
        assert!(!is_valid_suite_key(&"x".repeat(97)));
    }

    #[test]
    fn blob_cas_roundtrip_and_dedup() {
        let dir = tempfile::tempdir().unwrap();
        let cas = BlobCas::open(dir.path()).unwrap();
        let (h1, p1) = cas.put_bytes(b"%PDF-1.7 hello folio", "pdf").unwrap();
        let (h2, p2) = cas.put_bytes(b"%PDF-1.7 hello folio", "pdf").unwrap();
        assert_eq!(h1, h2);
        assert_eq!(p1, p2);
        assert_eq!(
            cas.get_verified(&h1, "pdf").unwrap(),
            b"%PDF-1.7 hello folio"
        );
    }

    #[test]
    fn blob_cas_streams_a_reader_like_put_bytes() {
        let dir = tempfile::tempdir().unwrap();
        let cas = BlobCas::open(dir.path()).unwrap();
        let body: Vec<u8> = (0..700_000u32).map(|i| (i % 251) as u8).collect();
        let (h1, p1, n) = cas.put_reader(&body[..], "pdf").unwrap();
        assert_eq!(n, body.len() as u64);
        let (h2, p2) = cas.put_bytes(&body, "pdf").unwrap();
        assert_eq!((h1.clone(), p1), (h2, p2));
        assert_eq!(cas.get_verified(&h1, "pdf").unwrap(), body);
        // Storing it again keeps one copy and leaves no temporary file behind.
        cas.put_reader(&body[..], "pdf").unwrap();
        assert_eq!(cas.list_blobs().unwrap().len(), 1);
        let stray: Vec<_> = std::fs::read_dir(cas.root())
            .unwrap()
            .flatten()
            .filter(|e| e.file_type().unwrap().is_file())
            .collect();
        assert!(stray.is_empty());
    }

    #[test]
    fn blob_listing_and_removal() {
        let dir = tempfile::tempdir().unwrap();
        let cas = BlobCas::open(dir.path()).unwrap();
        let (h, _) = cas.put_bytes(b"<html>snap</html>", "html").unwrap();
        // A stray temporary file is never listed.
        std::fs::write(
            cas.root().join(&h[..2]).join(format!("{h}.pdf.tmp.x")),
            b"x",
        )
        .unwrap();
        assert_eq!(
            cas.list_blobs().unwrap(),
            vec![(h.clone(), "html".into(), 17)]
        );
        assert!(cas.remove(&h, "html").unwrap());
        assert!(!cas.remove(&h, "html").unwrap());
        assert!(cas.list_blobs().unwrap().is_empty());
    }

    #[test]
    fn keyset_pagination_and_simhash_lsh_work() {
        let mut store = StudioStore::open_in_memory().unwrap();
        let mut docs = Vec::new();
        for i in 0..120u32 {
            let mut d = Document::new_minimal("lib1", DocKind::Pdf, format!("Paper {:03}", i));
            d.added_at_ms = 1_700_000_000_000 + i as i64;
            d.year = Some(2000 + (i % 25) as i32);
            d.simhash64 = Some(0x1234_5678_9ABC_0000u64 ^ (i as u64));
            docs.push(d);
        }
        store.bulk_upsert_documents(&docs).unwrap();

        let p1 = store
            .query_documents_keyset(&LibraryQuery {
                library_id: "lib1".into(),
                limit: 50,
                ..Default::default()
            })
            .unwrap();
        assert_eq!(p1.total_matching, 120);
        assert_eq!(p1.rows.len(), 50);
        assert!(p1.next_id.is_some());

        let p2 = store
            .query_documents_keyset(&LibraryQuery {
                library_id: "lib1".into(),
                after_sort_value: p1.next_sort_value,
                after_id: p1.next_id,
                limit: 50,
                ..Default::default()
            })
            .unwrap();
        assert_eq!(p2.rows.len(), 50);
        assert_ne!(p1.rows[49].id, p2.rows[0].id);

        // Near duplicate lookup within Hamming distance 1 of doc 0's simhash
        let target_hash = docs[0].simhash64.unwrap() ^ 0b10;
        let near = store
            .find_simhash_near_duplicates("lib1", target_hash, 1, None)
            .unwrap();
        assert!(
            near.iter()
                .any(|(id, dist)| id == &docs[0].id && *dist <= 1)
        );
    }

    #[test]
    fn blob_paths_cannot_leave_the_store() {
        let dir = tempfile::tempdir().unwrap();
        let cas = BlobCas::open(dir.path()).unwrap();
        let root = cas.blob_path(&"ab".repeat(32), "pdf");
        let root = root.parent().unwrap().parent().unwrap().to_path_buf();
        for (hash, ext) in [
            ("../../../../etc/passwd", ""),
            ("..\\..\\Windows\\win.ini", ""),
            (&"ab".repeat(32) as &str, "../../../evil"),
            (&"ab".repeat(32) as &str, "pdf/../../x"),
            ("/abs/path", "pdf"),
        ] {
            let p = cas.blob_path(hash, ext);
            assert!(p.starts_with(&root), "{hash} {ext} -> {}", p.display());
            assert!(
                !p.components()
                    .any(|c| matches!(c, std::path::Component::ParentDir)),
                "{}",
                p.display()
            );
        }
        // Ordinary keys are unchanged.
        let h = "0f".repeat(32);
        assert!(cas.blob_path(&h, "PDF").ends_with(format!("0f/{h}.pdf")));
    }
}
