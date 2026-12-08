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
    CitationEdge, DocKind, Document, DocumentRowSummary, EntityId, GraphEdge, InkNotebook,
    InkStrokeRecord, KeysetPage, Library, LibraryQuery, Note, OcrStatus, PaperMode, PaperTemplate,
    Portal, ReviewDecision, ReviewProject, SortDir, SortField, SrsCard, SrsDeck, SrsReviewLog,
    StrokeTool, TagKind, TextQuoteSelector, now_ms,
};
use rusqlite::{Connection, OptionalExtension, params};
use thiserror::Error;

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

/// Immutable content-addressed blob storage (`<root>/blobs/<ab>/<blake3>.<ext>`).
#[derive(Debug, Clone)]
pub struct BlobCas {
    root: PathBuf,
}

impl BlobCas {
    pub fn open(library_root: impl AsRef<Path>) -> Result<Self> {
        let root = library_root.as_ref().join("blobs");
        fs::create_dir_all(&root)?;
        Ok(Self { root })
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    /// Computes BLAKE3 hash and atomically persists immutable bytes if not already present.
    pub fn put_bytes(&self, bytes: &[u8], ext: &str) -> Result<(String, PathBuf)> {
        let hash = blake3::hash(bytes).to_hex().to_string();
        let path = self.blob_path(&hash, ext);
        if path.exists() {
            return Ok((hash, path));
        }
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)?;
        }
        let tmp = path.with_extension(format!("{ext}.tmp.{}", folio_model::new_id()));
        fs::write(&tmp, bytes)?;
        fs::rename(&tmp, &path)?;
        Ok((hash, path))
    }

    /// Reads and cryptographically verifies a blob by its BLAKE3 hash.
    pub fn get_verified(&self, hash: &str, ext: &str) -> Result<Vec<u8>> {
        let path = self.blob_path(hash, ext);
        let bytes = fs::read(&path)?;
        let actual = blake3::hash(&bytes).to_hex().to_string();
        if actual != hash {
            return Err(StoreError::IntegrityMismatch {
                expected: hash.to_string(),
                actual,
            });
        }
        Ok(bytes)
    }

    pub fn blob_path(&self, hash: &str, ext: &str) -> PathBuf {
        // Hashes and extensions can arrive from synced records or LAN peers. Keeping only hex
        // digits and alphanumerics means a value such as `../x` can never leave the store.
        let hash: String = hash.chars().filter(char::is_ascii_hexdigit).collect();
        let shard = &hash[..hash.len().min(2)];
        let clean_ext: String = ext
            .to_lowercase()
            .chars()
            .filter(char::is_ascii_alphanumeric)
            .collect();
        let filename = if clean_ext.is_empty() {
            hash.to_string()
        } else {
            format!("{hash}.{clean_ext}")
        };
        self.root.join(shard).join(filename)
    }
}

/// Complete clean-sheet SQLite DDL engineered for 100,000+ PDF/EPUB libraries.
pub const SCHEMA_SQL: &str = r#"
CREATE TABLE IF NOT EXISTS libraries (
    id              TEXT PRIMARY KEY,
    title           TEXT NOT NULL,
    description     TEXT NOT NULL DEFAULT '',
    watch_json      TEXT NOT NULL DEFAULT '[]',
    created_at_ms   INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS documents (
    id                TEXT PRIMARY KEY,
    library_id        TEXT NOT NULL,
    doc_kind          TEXT NOT NULL CHECK (doc_kind IN ('pdf','epub_reflow','epub_fixed','vanilla')),
    content_blake3    TEXT,
    legacy_qiqqa_fp   TEXT,
    simhash64         INTEGER,
    simhash_b0        INTEGER,
    simhash_b1        INTEGER,
    simhash_b2        INTEGER,
    simhash_b3        INTEGER,
    file_size_bytes   INTEGER NOT NULL DEFAULT 0,
    page_or_spine_cnt INTEGER NOT NULL DEFAULT 0,

    title             TEXT NOT NULL DEFAULT '',
    title_sort        TEXT NOT NULL DEFAULT '',
    authors_display   TEXT NOT NULL DEFAULT '',
    year              INTEGER,
    venue             TEXT NOT NULL DEFAULT '',
    doi               TEXT,
    arxiv_id          TEXT,
    isbn              TEXT,
    openalex_id       TEXT,
    citekey           TEXT,
    csl_json          TEXT NOT NULL DEFAULT '{}',
    bibtex_raw        TEXT NOT NULL DEFAULT '',
    abstract_text     TEXT NOT NULL DEFAULT '',

    reading_stage     TEXT NOT NULL DEFAULT 'Unread',
    rating            INTEGER NOT NULL DEFAULT 0 CHECK (rating BETWEEN 0 AND 5),
    is_favourite      INTEGER NOT NULL DEFAULT 0,
    have_hardcopy     INTEGER NOT NULL DEFAULT 0,
    color_argb        INTEGER,
    last_location_json TEXT,
    ocr_status        TEXT NOT NULL DEFAULT 'none' CHECK (ocr_status IN ('none','embedded','ocr_done','failed')),
    index_generation  INTEGER NOT NULL DEFAULT 0,

    added_at_ms       INTEGER NOT NULL,
    modified_at_ms    INTEGER NOT NULL,
    last_read_at_ms   INTEGER,
    deleted_hlc       TEXT
);

CREATE INDEX IF NOT EXISTS idx_docs_lib_added   ON documents(library_id, added_at_ms DESC, id DESC) WHERE deleted_hlc IS NULL;
CREATE INDEX IF NOT EXISTS idx_docs_lib_title   ON documents(library_id, title_sort ASC, id ASC)    WHERE deleted_hlc IS NULL;
CREATE INDEX IF NOT EXISTS idx_docs_lib_year    ON documents(library_id, year DESC, id DESC)        WHERE deleted_hlc IS NULL;
CREATE INDEX IF NOT EXISTS idx_docs_lib_stage   ON documents(library_id, reading_stage, rating DESC) WHERE deleted_hlc IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_docs_blake3 ON documents(library_id, content_blake3)          WHERE content_blake3 IS NOT NULL AND deleted_hlc IS NULL;
CREATE INDEX IF NOT EXISTS idx_docs_qiqqa_fp    ON documents(legacy_qiqqa_fp)                       WHERE legacy_qiqqa_fp IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_docs_doi         ON documents(doi)                                   WHERE doi IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_docs_sim_b0      ON documents(library_id, simhash_b0)                WHERE simhash_b0 IS NOT NULL AND deleted_hlc IS NULL;
CREATE INDEX IF NOT EXISTS idx_docs_sim_b1      ON documents(library_id, simhash_b1)                WHERE simhash_b1 IS NOT NULL AND deleted_hlc IS NULL;
CREATE INDEX IF NOT EXISTS idx_docs_sim_b2      ON documents(library_id, simhash_b2)                WHERE simhash_b2 IS NOT NULL AND deleted_hlc IS NULL;
CREATE INDEX IF NOT EXISTS idx_docs_sim_b3      ON documents(library_id, simhash_b3)                WHERE simhash_b3 IS NOT NULL AND deleted_hlc IS NULL;

CREATE TABLE IF NOT EXISTS tags (
    id          TEXT PRIMARY KEY,
    library_id  TEXT NOT NULL,
    name        TEXT NOT NULL,
    tag_kind    TEXT NOT NULL CHECK (tag_kind IN ('manual','auto','theme')),
    color_argb  INTEGER,
    UNIQUE(library_id, name, tag_kind)
);

CREATE TABLE IF NOT EXISTS document_tags (
    doc_id      TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    tag_id      TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    score       REAL NOT NULL DEFAULT 1.0,
    PRIMARY KEY (doc_id, tag_id)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS idx_doctags_tag ON document_tags(tag_id, doc_id);

CREATE TABLE IF NOT EXISTS anchors (
    id            TEXT PRIMARY KEY,
    library_id    TEXT NOT NULL,
    anchor_kind   TEXT NOT NULL,
    target_id     TEXT NOT NULL,
    page_or_idx   INTEGER,
    locator_json  TEXT NOT NULL,
    quote_exact   TEXT,
    quote_prefix  TEXT,
    quote_suffix  TEXT,
    created_at_ms INTEGER NOT NULL,
    deleted_hlc   TEXT
);
CREATE INDEX IF NOT EXISTS idx_anchors_target_page ON anchors(target_id, page_or_idx) WHERE deleted_hlc IS NULL;

CREATE TABLE IF NOT EXISTS annotations (
    id                 TEXT PRIMARY KEY,
    library_id         TEXT NOT NULL,
    anchor_id          TEXT NOT NULL REFERENCES anchors(id) ON DELETE CASCADE,
    ann_kind           TEXT NOT NULL,
    color_argb         INTEGER NOT NULL,
    body_md            TEXT NOT NULL DEFAULT '',
    tags_json          TEXT NOT NULL DEFAULT '[]',
    rating             INTEGER NOT NULL DEFAULT 0,
    follow_up_ms       INTEGER,
    suppress_in_report INTEGER NOT NULL DEFAULT 0,
    legacy_pdf_native  INTEGER NOT NULL DEFAULT 0,
    created_at_ms      INTEGER NOT NULL,
    modified_at_ms     INTEGER NOT NULL,
    deleted_hlc        TEXT
);
CREATE INDEX IF NOT EXISTS idx_annotations_anchor ON annotations(anchor_id) WHERE deleted_hlc IS NULL;

CREATE TABLE IF NOT EXISTS portals (
    id               TEXT PRIMARY KEY,
    library_id       TEXT NOT NULL,
    source_anchor_id TEXT NOT NULL REFERENCES anchors(id) ON DELETE CASCADE,
    target_anchor_id TEXT NOT NULL REFERENCES anchors(id) ON DELETE CASCADE,
    label            TEXT NOT NULL DEFAULT '',
    auto_generated   INTEGER NOT NULL DEFAULT 0,
    created_at_ms    INTEGER NOT NULL,
    deleted_hlc      TEXT
);
CREATE INDEX IF NOT EXISTS idx_portals_source ON portals(source_anchor_id) WHERE deleted_hlc IS NULL;

CREATE TABLE IF NOT EXISTS ink_notebooks (
    id              TEXT PRIMARY KEY,
    library_id      TEXT NOT NULL,
    attached_doc_id TEXT REFERENCES documents(id) ON DELETE SET NULL,
    title           TEXT NOT NULL,
    paper_mode      TEXT NOT NULL,
    template_json   TEXT NOT NULL,
    created_at_ms   INTEGER NOT NULL,
    modified_at_ms  INTEGER NOT NULL,
    deleted_hlc     TEXT
);

CREATE TABLE IF NOT EXISTS ink_strokes (
    id              TEXT PRIMARY KEY,
    notebook_id     TEXT NOT NULL REFERENCES ink_notebooks(id) ON DELETE CASCADE,
    page_index      INTEGER NOT NULL,
    layer_id        TEXT NOT NULL DEFAULT 'default',
    tool_kind       TEXT NOT NULL,
    color_argb      INTEGER NOT NULL,
    base_width      REAL NOT NULL,
    bbox_min_x      REAL NOT NULL,
    bbox_min_y      REAL NOT NULL,
    bbox_max_x      REAL NOT NULL,
    bbox_max_y      REAL NOT NULL,
    points_zstd     BLOB NOT NULL,
    recording_id    TEXT,
    audio_offset_ms INTEGER,
    legacy_isf_blob BLOB,
    created_at_ms   INTEGER NOT NULL,
    deleted_hlc     TEXT
);
CREATE INDEX IF NOT EXISTS idx_ink_nb_page ON ink_strokes(notebook_id, page_index) WHERE deleted_hlc IS NULL;

CREATE TABLE IF NOT EXISTS notes (
    id              TEXT PRIMARY KEY,
    library_id      TEXT NOT NULL,
    attached_doc_id TEXT REFERENCES documents(id) ON DELETE SET NULL,
    title           TEXT NOT NULL,
    markdown_cache  TEXT NOT NULL DEFAULT '',
    yrs_state       BLOB,
    created_at_ms   INTEGER NOT NULL,
    modified_at_ms  INTEGER NOT NULL,
    deleted_hlc     TEXT
);

CREATE TABLE IF NOT EXISTS canvases (
    id              TEXT PRIMARY KEY,
    library_id      TEXT NOT NULL,
    title           TEXT NOT NULL,
    jsoncanvas_blob TEXT NOT NULL,
    created_at_ms   INTEGER NOT NULL,
    modified_at_ms  INTEGER NOT NULL,
    deleted_hlc     TEXT
);

CREATE TABLE IF NOT EXISTS graph_edges (
    id              TEXT PRIMARY KEY,
    library_id      TEXT NOT NULL,
    src_kind        TEXT NOT NULL,
    src_id          TEXT NOT NULL,
    dst_kind        TEXT NOT NULL,
    dst_id          TEXT NOT NULL,
    relation        TEXT NOT NULL,
    created_at_ms   INTEGER NOT NULL,
    deleted_hlc     TEXT
);
CREATE INDEX IF NOT EXISTS idx_edges_src ON graph_edges(src_id, relation) WHERE deleted_hlc IS NULL;
CREATE INDEX IF NOT EXISTS idx_edges_dst ON graph_edges(dst_id, relation) WHERE deleted_hlc IS NULL;

CREATE TABLE IF NOT EXISTS srs_decks (
    id               TEXT PRIMARY KEY,
    library_id       TEXT NOT NULL,
    name             TEXT NOT NULL,
    fsrs_params_json TEXT NOT NULL,
    anki_deck_id     INTEGER,
    created_at_ms    INTEGER NOT NULL,
    deleted_hlc      TEXT
);

CREATE TABLE IF NOT EXISTS srs_cards (
    id                TEXT PRIMARY KEY,
    deck_id           TEXT NOT NULL REFERENCES srs_decks(id) ON DELETE CASCADE,
    source_anchor_id  TEXT REFERENCES anchors(id) ON DELETE SET NULL,
    card_kind         TEXT NOT NULL,
    front_md          TEXT NOT NULL,
    back_md           TEXT NOT NULL,
    occlusion_json    TEXT,
    state             INTEGER NOT NULL DEFAULT 0,
    stability         REAL NOT NULL DEFAULT 0.0,
    difficulty        REAL NOT NULL DEFAULT 0.0,
    due_at_ms         INTEGER NOT NULL,
    last_review_ms    INTEGER,
    reps              INTEGER NOT NULL DEFAULT 0,
    lapses            INTEGER NOT NULL DEFAULT 0,
    suspended         INTEGER NOT NULL DEFAULT 0,
    anki_guid         TEXT,
    deleted_hlc       TEXT
);
CREATE INDEX IF NOT EXISTS idx_srs_due ON srs_cards(deck_id, suspended, due_at_ms) WHERE deleted_hlc IS NULL;

CREATE TABLE IF NOT EXISTS srs_review_logs (
    id              TEXT PRIMARY KEY,
    card_id         TEXT NOT NULL REFERENCES srs_cards(id) ON DELETE CASCADE,
    rating          INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 4),
    elapsed_days    REAL NOT NULL,
    scheduled_days  REAL NOT NULL,
    duration_ms     INTEGER NOT NULL,
    reviewed_at_ms  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_srs_logs_card ON srs_review_logs(card_id, reviewed_at_ms);

CREATE TABLE IF NOT EXISTS citation_edges (
    library_id      TEXT NOT NULL,
    citing_work_key TEXT NOT NULL,
    cited_work_key  TEXT NOT NULL,
    source_api      TEXT NOT NULL,
    PRIMARY KEY (library_id, citing_work_key, cited_work_key)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS idx_cite_cited ON citation_edges(library_id, cited_work_key);

CREATE TABLE IF NOT EXISTS review_projects (
    id              TEXT PRIMARY KEY,
    library_id      TEXT NOT NULL,
    name            TEXT NOT NULL,
    model_preset    TEXT NOT NULL DEFAULT 'elas_ultra_svm',
    created_at_ms   INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS review_decisions (
    project_id      TEXT NOT NULL REFERENCES review_projects(id) ON DELETE CASCADE,
    doc_id          TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    decision        INTEGER NOT NULL CHECK (decision IN (-1, 0, 1)),
    predicted_score REAL NOT NULL DEFAULT 0.5,
    decided_at_ms   INTEGER,
    reason          TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (project_id, doc_id)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS idx_review_queue ON review_decisions(project_id, decision, predicted_score DESC);

CREATE TABLE IF NOT EXISTS audio_recordings (
    id              TEXT PRIMARY KEY,
    library_id      TEXT NOT NULL,
    blob_blake3     TEXT NOT NULL,
    duration_ms     INTEGER NOT NULL,
    transcript_json TEXT,
    created_at_ms   INTEGER NOT NULL,
    deleted_hlc     TEXT
);

CREATE TABLE IF NOT EXISTS background_jobs (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    priority        INTEGER NOT NULL,
    job_kind        TEXT NOT NULL,
    target_id       TEXT NOT NULL,
    payload_json    TEXT NOT NULL DEFAULT '{}',
    status          TEXT NOT NULL DEFAULT 'queued',
    attempts        INTEGER NOT NULL DEFAULT 0,
    updated_at_ms   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_jobs_dequeue ON background_jobs(status, priority ASC, id ASC);

CREATE TABLE IF NOT EXISTS sync_watermarks (
    device_id       TEXT PRIMARY KEY,
    last_offset     INTEGER NOT NULL DEFAULT 0,
    last_hlc        TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS studio_suite_state (
    suite_key       TEXT PRIMARY KEY,
    payload_json    TEXT NOT NULL,
    blake3_hex      TEXT NOT NULL,
    hlc             TEXT NOT NULL DEFAULT '',
    updated_at_ms   INTEGER NOT NULL
) WITHOUT ROWID;
"#;

/// One persisted studio-suite payload (Obsidian vault, Notion DBs, Anki decks, Writer
/// manuscripts, Calc sheets, PRISMA protocols, appearance, keymaps, ...).
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct SuiteStateRecord {
    pub suite_key: String,
    pub payload_json: String,
    pub blake3_hex: String,
    pub hlc: String,
    pub updated_at_ms: i64,
}

/// Outcome of a batched suite-state upsert.
#[derive(Debug, Clone, Default, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct SuiteStateWriteSummary {
    pub written: usize,
    pub unchanged: usize,
    pub removed: usize,
}

/// Suite keys must be short, printable identifiers (`folio_knowledge_suites_v1`).
pub fn is_valid_suite_key(key: &str) -> bool {
    !key.is_empty()
        && key.len() <= 96
        && key
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-' || b == b'.' || b == b':')
}

/// Local SQLite materialized store wrapping all 15 unified tables.
pub struct StudioStore {
    conn: Connection,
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

    pub fn upsert_document(&self, doc: &Document) -> Result<()> {
        let csl_str = serde_json::to_string(&doc.csl_json)?;
        let title_sort = doc.title_sort_key();
        let (sim_i64, b0, b1, b2, b3) = match doc.simhash64 {
            Some(s) => (
                Some(s as i64),
                Some((s & 0xFFFF) as i64),
                Some(((s >> 16) & 0xFFFF) as i64),
                Some(((s >> 32) & 0xFFFF) as i64),
                Some(((s >> 48) & 0xFFFF) as i64),
            ),
            None => (None, None, None, None, None),
        };
        self.conn.execute(
            "INSERT INTO documents (
                id, library_id, doc_kind, content_blake3, legacy_qiqqa_fp,
                simhash64, simhash_b0, simhash_b1, simhash_b2, simhash_b3,
                file_size_bytes, page_or_spine_cnt, title, title_sort, authors_display,
                year, venue, doi, arxiv_id, isbn, openalex_id, citekey, csl_json,
                bibtex_raw, abstract_text, reading_stage, rating, is_favourite,
                have_hardcopy, color_argb, last_location_json, ocr_status,
                index_generation, added_at_ms, modified_at_ms, last_read_at_ms, deleted_hlc
             ) VALUES (
                ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10,
                ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20,
                ?21, ?22, ?23, ?24, ?25, ?26, ?27, ?28, ?29, ?30,
                ?31, ?32, ?33, ?34, ?35, ?36, ?37
             )
             ON CONFLICT(id) DO UPDATE SET
                doc_kind = excluded.doc_kind,
                content_blake3 = excluded.content_blake3,
                legacy_qiqqa_fp = excluded.legacy_qiqqa_fp,
                simhash64 = excluded.simhash64,
                simhash_b0 = excluded.simhash_b0,
                simhash_b1 = excluded.simhash_b1,
                simhash_b2 = excluded.simhash_b2,
                simhash_b3 = excluded.simhash_b3,
                file_size_bytes = excluded.file_size_bytes,
                page_or_spine_cnt = excluded.page_or_spine_cnt,
                title = excluded.title,
                title_sort = excluded.title_sort,
                authors_display = excluded.authors_display,
                year = excluded.year,
                venue = excluded.venue,
                doi = excluded.doi,
                arxiv_id = excluded.arxiv_id,
                isbn = excluded.isbn,
                openalex_id = excluded.openalex_id,
                citekey = excluded.citekey,
                csl_json = excluded.csl_json,
                bibtex_raw = excluded.bibtex_raw,
                abstract_text = excluded.abstract_text,
                reading_stage = excluded.reading_stage,
                rating = excluded.rating,
                is_favourite = excluded.is_favourite,
                have_hardcopy = excluded.have_hardcopy,
                color_argb = excluded.color_argb,
                last_location_json = excluded.last_location_json,
                ocr_status = excluded.ocr_status,
                index_generation = excluded.index_generation,
                modified_at_ms = excluded.modified_at_ms,
                last_read_at_ms = excluded.last_read_at_ms,
                deleted_hlc = excluded.deleted_hlc",
            params![
                doc.id,
                doc.library_id,
                doc.doc_kind.as_str(),
                doc.content_blake3,
                doc.legacy_qiqqa_fp,
                sim_i64,
                b0,
                b1,
                b2,
                b3,
                doc.file_size_bytes as i64,
                doc.page_or_spine_cnt as i64,
                doc.title,
                title_sort,
                doc.authors_display,
                doc.year,
                doc.venue,
                doc.doi,
                doc.arxiv_id,
                doc.isbn,
                doc.openalex_id,
                doc.citekey,
                csl_str,
                doc.bibtex_raw,
                doc.abstract_text,
                doc.reading_stage,
                doc.rating as i64,
                i32::from(doc.is_favourite),
                i32::from(doc.have_hardcopy),
                doc.color_argb.map(|c| c as i64),
                doc.last_location_json,
                doc.ocr_status.as_str(),
                doc.index_generation,
                doc.added_at_ms,
                doc.modified_at_ms,
                doc.last_read_at_ms,
                doc.deleted_hlc,
            ],
        )?;
        Ok(())
    }

    /// Bulk-inserts documents inside a single ACID transaction (optimized for 100k ingestion).
    pub fn bulk_upsert_documents(&mut self, docs: &[Document]) -> Result<usize> {
        let tx = self.conn.transaction()?;
        {
            let mut stmt = tx.prepare_cached(
                "INSERT INTO documents (
                    id, library_id, doc_kind, content_blake3, legacy_qiqqa_fp,
                    simhash64, simhash_b0, simhash_b1, simhash_b2, simhash_b3,
                    file_size_bytes, page_or_spine_cnt, title, title_sort, authors_display,
                    year, venue, doi, arxiv_id, isbn, openalex_id, citekey, csl_json,
                    bibtex_raw, abstract_text, reading_stage, rating, is_favourite,
                    have_hardcopy, color_argb, last_location_json, ocr_status,
                    index_generation, added_at_ms, modified_at_ms, last_read_at_ms, deleted_hlc
                 ) VALUES (
                    ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10,
                    ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20,
                    ?21, ?22, ?23, ?24, ?25, ?26, ?27, ?28, ?29, ?30,
                    ?31, ?32, ?33, ?34, ?35, ?36, ?37
                 )
                 ON CONFLICT(id) DO UPDATE SET
                    title = excluded.title,
                    title_sort = excluded.title_sort,
                    modified_at_ms = excluded.modified_at_ms,
                    deleted_hlc = excluded.deleted_hlc",
            )?;
            for doc in docs {
                let csl_str = serde_json::to_string(&doc.csl_json)?;
                let title_sort = doc.title_sort_key();
                let (sim_i64, b0, b1, b2, b3) = match doc.simhash64 {
                    Some(s) => (
                        Some(s as i64),
                        Some((s & 0xFFFF) as i64),
                        Some(((s >> 16) & 0xFFFF) as i64),
                        Some(((s >> 32) & 0xFFFF) as i64),
                        Some(((s >> 48) & 0xFFFF) as i64),
                    ),
                    None => (None, None, None, None, None),
                };
                stmt.execute(params![
                    doc.id,
                    doc.library_id,
                    doc.doc_kind.as_str(),
                    doc.content_blake3,
                    doc.legacy_qiqqa_fp,
                    sim_i64,
                    b0,
                    b1,
                    b2,
                    b3,
                    doc.file_size_bytes as i64,
                    doc.page_or_spine_cnt as i64,
                    doc.title,
                    title_sort,
                    doc.authors_display,
                    doc.year,
                    doc.venue,
                    doc.doi,
                    doc.arxiv_id,
                    doc.isbn,
                    doc.openalex_id,
                    doc.citekey,
                    csl_str,
                    doc.bibtex_raw,
                    doc.abstract_text,
                    doc.reading_stage,
                    doc.rating as i64,
                    i32::from(doc.is_favourite),
                    i32::from(doc.have_hardcopy),
                    doc.color_argb.map(|c| c as i64),
                    doc.last_location_json,
                    doc.ocr_status.as_str(),
                    doc.index_generation,
                    doc.added_at_ms,
                    doc.modified_at_ms,
                    doc.last_read_at_ms,
                    doc.deleted_hlc,
                ])?;
            }
        }
        tx.commit()?;
        Ok(docs.len())
    }

    pub fn get_document(&self, id: &str) -> Result<Option<Document>> {
        self.conn
            .query_row(
                "SELECT id, library_id, doc_kind, content_blake3, legacy_qiqqa_fp, simhash64,
                        file_size_bytes, page_or_spine_cnt, title, authors_display, year, venue,
                        doi, arxiv_id, isbn, openalex_id, citekey, csl_json, bibtex_raw,
                        abstract_text, reading_stage, rating, is_favourite, have_hardcopy,
                        color_argb, last_location_json, ocr_status, index_generation,
                        added_at_ms, modified_at_ms, last_read_at_ms, deleted_hlc
                 FROM documents WHERE id = ?1",
                params![id],
                |r| {
                    let kind_s: String = r.get(2)?;
                    let csl_s: String = r.get(17)?;
                    let ocr_s: String = r.get(26)?;
                    Ok(Document {
                        id: r.get(0)?,
                        library_id: r.get(1)?,
                        doc_kind: DocKind::parse(&kind_s).unwrap_or(DocKind::Pdf),
                        content_blake3: r.get(3)?,
                        legacy_qiqqa_fp: r.get(4)?,
                        simhash64: r.get::<_, Option<i64>>(5)?.map(|v| v as u64),
                        file_size_bytes: r.get::<_, i64>(6)? as u64,
                        page_or_spine_cnt: r.get::<_, i64>(7)? as u32,
                        title: r.get(8)?,
                        authors_display: r.get(9)?,
                        year: r.get(10)?,
                        venue: r.get(11)?,
                        doi: r.get(12)?,
                        arxiv_id: r.get(13)?,
                        isbn: r.get(14)?,
                        openalex_id: r.get(15)?,
                        citekey: r.get(16)?,
                        csl_json: serde_json::from_str(&csl_s).unwrap_or(serde_json::json!({})),
                        bibtex_raw: r.get(18)?,
                        abstract_text: r.get(19)?,
                        reading_stage: r.get(20)?,
                        rating: r.get::<_, i64>(21)? as u8,
                        is_favourite: r.get::<_, i32>(22)? != 0,
                        have_hardcopy: r.get::<_, i32>(23)? != 0,
                        color_argb: r.get::<_, Option<i64>>(24)?.map(|v| v as u32),
                        last_location_json: r.get(25)?,
                        ocr_status: OcrStatus::parse(&ocr_s),
                        index_generation: r.get(27)?,
                        added_at_ms: r.get(28)?,
                        modified_at_ms: r.get(29)?,
                        last_read_at_ms: r.get(30)?,
                        deleted_hlc: r.get(31)?,
                    })
                },
            )
            .optional()
            .map_err(Into::into)
    }

    pub fn find_by_blake3(&self, library_id: &str, blake3_hex: &str) -> Result<Option<EntityId>> {
        self.conn
            .query_row(
                "SELECT id FROM documents WHERE library_id = ?1 AND content_blake3 = ?2 AND deleted_hlc IS NULL",
                params![library_id, blake3_hex],
                |r| r.get(0),
            )
            .optional()
            .map_err(Into::into)
    }

    pub fn find_by_legacy_qiqqa_fp(&self, fp: &str) -> Result<Option<EntityId>> {
        self.conn
            .query_row(
                "SELECT id FROM documents WHERE legacy_qiqqa_fp = ?1 AND deleted_hlc IS NULL",
                params![fp],
                |r| r.get(0),
            )
            .optional()
            .map_err(Into::into)
    }

    pub fn soft_delete_document(&self, doc_id: &str, hlc: &str) -> Result<()> {
        self.conn.execute(
            "UPDATE documents SET deleted_hlc = ?2, modified_at_ms = ?3 WHERE id = ?1",
            params![doc_id, hlc, now_ms()],
        )?;
        Ok(())
    }

    /// O(1) LSH band lookup for near-duplicate detection across 100k+ documents (pigeonhole
    /// guarantee: any two 64-bit hashes within Hamming distance <= 3 MUST share at least one
    /// of the four 16-bit bands).
    pub fn find_simhash_near_duplicates(
        &self,
        library_id: &str,
        simhash: u64,
        max_hamming: u32,
        exclude_doc_id: Option<&str>,
    ) -> Result<Vec<(EntityId, u32)>> {
        let b0 = (simhash & 0xFFFF) as i64;
        let b1 = ((simhash >> 16) & 0xFFFF) as i64;
        let b2 = ((simhash >> 32) & 0xFFFF) as i64;
        let b3 = ((simhash >> 48) & 0xFFFF) as i64;
        let mut stmt = self.conn.prepare(
            "SELECT id, simhash64 FROM documents WHERE library_id = ?1 AND simhash_b0 = ?2 AND deleted_hlc IS NULL
             UNION
             SELECT id, simhash64 FROM documents WHERE library_id = ?1 AND simhash_b1 = ?3 AND deleted_hlc IS NULL
             UNION
             SELECT id, simhash64 FROM documents WHERE library_id = ?1 AND simhash_b2 = ?4 AND deleted_hlc IS NULL
             UNION
             SELECT id, simhash64 FROM documents WHERE library_id = ?1 AND simhash_b3 = ?5 AND deleted_hlc IS NULL",
        )?;
        let rows = stmt.query_map(params![library_id, b0, b1, b2, b3], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)? as u64))
        })?;
        let mut matches = Vec::new();
        for row in rows {
            let (id, other) = row?;
            if exclude_doc_id.is_some_and(|ex| ex == id) {
                continue;
            }
            let dist = (simhash ^ other).count_ones();
            if dist <= max_hamming {
                matches.push((id, dist));
            }
        }
        matches.sort_by_key(|(_, d)| *d);
        Ok(matches)
    }

    /// Content hashes and file kinds of every live document in a library (used to fetch missing files).
    pub fn list_content_hashes(&self, library_id: &str) -> Result<Vec<(String, String)>> {
        let mut stmt = self.conn.prepare(
            "SELECT content_blake3, doc_kind FROM documents
             WHERE library_id = ?1 AND content_blake3 IS NOT NULL AND deleted_hlc IS NULL",
        )?;
        let rows = stmt.query_map([library_id], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
        })?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    }

    /// Keyset-paginated library query optimized for 100,000+ virtualized desktop rows.
    pub fn query_documents_keyset(&self, q: &LibraryQuery) -> Result<KeysetPage> {
        let limit = q.limit.clamp(1, 500) as i64;
        let sort_field = q.sort_field.unwrap_or(SortField::AddedAt);
        let sort_dir = q.sort_dir.unwrap_or(SortDir::Desc);

        let mut base_where = String::from("d.library_id = ?1 AND d.deleted_hlc IS NULL");
        let mut join_sql = String::new();
        let mut bind_vals: Vec<rusqlite::types::Value> = vec![q.library_id.clone().into()];

        if let Some(kind) = q.doc_kind {
            bind_vals.push(kind.as_str().to_string().into());
            base_where.push_str(&format!(" AND d.doc_kind = ?{}", bind_vals.len()));
        }
        if let Some(ref stage) = q.reading_stage {
            bind_vals.push(stage.clone().into());
            base_where.push_str(&format!(" AND d.reading_stage = ?{}", bind_vals.len()));
        }
        if let Some(min_r) = q.min_rating {
            bind_vals.push((min_r as i64).into());
            base_where.push_str(&format!(" AND d.rating >= ?{}", bind_vals.len()));
        }
        if let Some(ref tag) = q.tag_name {
            join_sql.push_str(
                " JOIN document_tags dt ON dt.doc_id = d.id JOIN tags t ON t.id = dt.tag_id",
            );
            bind_vals.push(tag.clone().into());
            base_where.push_str(&format!(" AND t.name = ?{}", bind_vals.len()));
        }

        let count_sql = format!("SELECT COUNT(*) FROM documents d{join_sql} WHERE {base_where}");
        let total_matching: i64 = self.conn.query_row(
            &count_sql,
            rusqlite::params_from_iter(bind_vals.iter()),
            |r| r.get(0),
        )?;

        let (col, is_numeric) = match sort_field {
            SortField::AddedAt => ("d.added_at_ms", true),
            SortField::Title => ("d.title_sort", false),
            SortField::Year => ("COALESCE(d.year, -9999)", true),
            SortField::Rating => ("d.rating", true),
        };
        let (dir_sql, cmp_op) = match sort_dir {
            SortDir::Asc => ("ASC", ">"),
            SortDir::Desc => ("DESC", "<"),
        };

        let mut page_where = base_where.clone();
        if let (Some(sv), Some(aid)) = (&q.after_sort_value, &q.after_id) {
            if is_numeric {
                let parsed: i64 = sv.parse().unwrap_or(0);
                bind_vals.push(parsed.into());
            } else {
                bind_vals.push(sv.clone().into());
            }
            let p_val = bind_vals.len();
            bind_vals.push(aid.clone().into());
            let p_id = bind_vals.len();
            page_where.push_str(&format!(
                " AND ({col} {cmp_op} ?{p_val} OR ({col} = ?{p_val} AND d.id {cmp_op} ?{p_id}))"
            ));
        }

        bind_vals.push(limit.into());
        let p_lim = bind_vals.len();

        let data_sql = format!(
            "SELECT d.id, d.doc_kind, d.title, d.authors_display, d.year, d.venue,
                    d.reading_stage, d.rating, d.is_favourite, d.page_or_spine_cnt,
                    d.added_at_ms, d.citekey, d.doi, d.title_sort
             FROM documents d{join_sql}
             WHERE {page_where}
             ORDER BY {col} {dir_sql}, d.id {dir_sql}
             LIMIT ?{p_lim}"
        );

        let mut stmt = self.conn.prepare(&data_sql)?;
        let mapped = stmt.query_map(rusqlite::params_from_iter(bind_vals.iter()), |r| {
            let kind_s: String = r.get(1)?;
            let row = DocumentRowSummary {
                id: r.get(0)?,
                doc_kind: DocKind::parse(&kind_s).unwrap_or(DocKind::Pdf),
                title: r.get(2)?,
                authors_display: r.get(3)?,
                year: r.get(4)?,
                venue: r.get(5)?,
                reading_stage: r.get(6)?,
                rating: r.get::<_, i64>(7)? as u8,
                is_favourite: r.get::<_, i32>(8)? != 0,
                page_or_spine_cnt: r.get::<_, i64>(9)? as u32,
                added_at_ms: r.get(10)?,
                citekey: r.get(11)?,
                doi: r.get(12)?,
            };
            let title_sort: String = r.get(13)?;
            Ok((row, title_sort))
        })?;

        let mut rows = Vec::new();
        let mut last_sort_val = None;
        let mut last_id = None;
        for item in mapped {
            let (row, title_sort) = item?;
            last_sort_val = Some(match sort_field {
                SortField::AddedAt => row.added_at_ms.to_string(),
                SortField::Title => title_sort,
                SortField::Year => row.year.unwrap_or(-9999).to_string(),
                SortField::Rating => row.rating.to_string(),
            });
            last_id = Some(row.id.clone());
            rows.push(row);
        }

        let has_more = (rows.len() as i64) == limit;
        Ok(KeysetPage {
            rows,
            total_matching: total_matching as u64,
            next_sort_value: if has_more { last_sort_val } else { None },
            next_id: if has_more { last_id } else { None },
        })
    }

    pub fn add_document_tag(
        &self,
        library_id: &str,
        doc_id: &str,
        tag_name: &str,
        kind: TagKind,
        score: f32,
    ) -> Result<()> {
        let trimmed = tag_name.trim();
        if trimmed.is_empty() {
            return Ok(());
        }
        let existing_id: Option<String> = self
            .conn
            .query_row(
                "SELECT id FROM tags WHERE library_id = ?1 AND name = ?2 AND tag_kind = ?3",
                params![library_id, trimmed, kind.as_str()],
                |r| r.get(0),
            )
            .optional()?;
        let tag_id = match existing_id {
            Some(id) => id,
            None => {
                let id = folio_model::new_id();
                self.conn.execute(
                    "INSERT INTO tags (id, library_id, name, tag_kind) VALUES (?1, ?2, ?3, ?4)",
                    params![id, library_id, trimmed, kind.as_str()],
                )?;
                id
            }
        };
        self.conn.execute(
            "INSERT INTO document_tags (doc_id, tag_id, score) VALUES (?1, ?2, ?3)
             ON CONFLICT(doc_id, tag_id) DO UPDATE SET score = excluded.score",
            params![doc_id, tag_id, score],
        )?;
        Ok(())
    }

    pub fn list_document_tags(&self, doc_id: &str) -> Result<Vec<(String, TagKind, f32)>> {
        let mut stmt = self.conn.prepare(
            "SELECT t.name, t.tag_kind, dt.score
             FROM document_tags dt
             JOIN tags t ON t.id = dt.tag_id
             WHERE dt.doc_id = ?1
             ORDER BY t.tag_kind, t.name",
        )?;
        let rows = stmt.query_map(params![doc_id], |r| {
            let ks: String = r.get(1)?;
            Ok((r.get(0)?, TagKind::parse(&ks), r.get(2)?))
        })?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        Ok(out)
    }

    pub fn upsert_anchor(&self, anchor: &Anchor) -> Result<()> {
        let loc_json = serde_json::to_string(&anchor.locator)?;
        let (qe, qp, qs) = match &anchor.quote {
            Some(q) => (
                Some(q.exact.as_str()),
                Some(q.prefix.as_str()),
                Some(q.suffix.as_str()),
            ),
            None => (None, None, None),
        };
        self.conn.execute(
            "INSERT INTO anchors (
                id, library_id, anchor_kind, target_id, page_or_idx,
                locator_json, quote_exact, quote_prefix, quote_suffix, created_at_ms, deleted_hlc
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
             ON CONFLICT(id) DO UPDATE SET
                locator_json = excluded.locator_json,
                quote_exact = excluded.quote_exact,
                deleted_hlc = excluded.deleted_hlc",
            params![
                anchor.id,
                anchor.library_id,
                anchor.locator.kind_str(),
                anchor.target_id,
                anchor.locator.page_or_index(),
                loc_json,
                qe,
                qp,
                qs,
                anchor.created_at_ms,
                anchor.deleted_hlc,
            ],
        )?;
        Ok(())
    }

    pub fn list_anchors_for_target(&self, target_id: &str) -> Result<Vec<Anchor>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, library_id, target_id, locator_json, quote_exact, quote_prefix,
                    quote_suffix, created_at_ms, deleted_hlc
             FROM anchors WHERE target_id = ?1 AND deleted_hlc IS NULL
             ORDER BY page_or_idx ASC, created_at_ms ASC",
        )?;
        let rows = stmt.query_map(params![target_id], |r| {
            let loc_s: String = r.get(3)?;
            let qe: Option<String> = r.get(4)?;
            let qp: Option<String> = r.get(5)?;
            let qs: Option<String> = r.get(6)?;
            let quote = qe.map(|exact| TextQuoteSelector {
                exact,
                prefix: qp.unwrap_or_default(),
                suffix: qs.unwrap_or_default(),
            });
            let locator: AnchorLocator = serde_json::from_str(&loc_s).map_err(|e| {
                rusqlite::Error::FromSqlConversionFailure(
                    3,
                    rusqlite::types::Type::Text,
                    Box::new(e),
                )
            })?;
            Ok(Anchor {
                id: r.get(0)?,
                library_id: r.get(1)?,
                target_id: r.get(2)?,
                locator,
                quote,
                created_at_ms: r.get(7)?,
                deleted_hlc: r.get(8)?,
            })
        })?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        Ok(out)
    }

    pub fn upsert_annotation(&self, ann: &Annotation) -> Result<()> {
        let tags_json = serde_json::to_string(&ann.tags)?;
        self.conn.execute(
            "INSERT INTO annotations (
                id, library_id, anchor_id, ann_kind, color_argb, body_md, tags_json,
                rating, follow_up_ms, suppress_in_report, legacy_pdf_native,
                created_at_ms, modified_at_ms, deleted_hlc
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)
             ON CONFLICT(id) DO UPDATE SET
                color_argb = excluded.color_argb,
                body_md = excluded.body_md,
                tags_json = excluded.tags_json,
                rating = excluded.rating,
                follow_up_ms = excluded.follow_up_ms,
                suppress_in_report = excluded.suppress_in_report,
                modified_at_ms = excluded.modified_at_ms,
                deleted_hlc = excluded.deleted_hlc",
            params![
                ann.id,
                ann.library_id,
                ann.anchor_id,
                ann.ann_kind.as_str(),
                ann.color_argb as i64,
                ann.body_md,
                tags_json,
                ann.rating as i64,
                ann.follow_up_ms,
                i32::from(ann.suppress_in_report),
                i32::from(ann.legacy_pdf_native),
                ann.created_at_ms,
                ann.modified_at_ms,
                ann.deleted_hlc,
            ],
        )?;
        Ok(())
    }

    pub fn list_annotations_for_document(&self, doc_id: &str) -> Result<Vec<(Annotation, Anchor)>> {
        let mut stmt = self.conn.prepare(
            "SELECT a.id, a.library_id, a.anchor_id, a.ann_kind, a.color_argb, a.body_md,
                    a.tags_json, a.rating, a.follow_up_ms, a.suppress_in_report,
                    a.legacy_pdf_native, a.created_at_ms, a.modified_at_ms, a.deleted_hlc,
                    n.target_id, n.locator_json, n.quote_exact, n.quote_prefix, n.quote_suffix,
                    n.created_at_ms
             FROM annotations a
             JOIN anchors n ON n.id = a.anchor_id
             WHERE n.target_id = ?1 AND a.deleted_hlc IS NULL AND n.deleted_hlc IS NULL
             ORDER BY n.page_or_idx ASC, a.created_at_ms ASC",
        )?;
        let rows = stmt.query_map(params![doc_id], |r| {
            let kind_s: String = r.get(3)?;
            let tags_s: String = r.get(6)?;
            let loc_s: String = r.get(15)?;
            let qe: Option<String> = r.get(16)?;
            let qp: Option<String> = r.get(17)?;
            let qs: Option<String> = r.get(18)?;
            let locator: AnchorLocator = serde_json::from_str(&loc_s).map_err(|e| {
                rusqlite::Error::FromSqlConversionFailure(
                    15,
                    rusqlite::types::Type::Text,
                    Box::new(e),
                )
            })?;
            let ann = Annotation {
                id: r.get(0)?,
                library_id: r.get(1)?,
                anchor_id: r.get(2)?,
                ann_kind: AnnotationKind::parse(&kind_s),
                color_argb: r.get::<_, i64>(4)? as u32,
                body_md: r.get(5)?,
                tags: serde_json::from_str(&tags_s).unwrap_or_default(),
                rating: r.get::<_, i64>(7)? as u8,
                follow_up_ms: r.get(8)?,
                suppress_in_report: r.get::<_, i32>(9)? != 0,
                legacy_pdf_native: r.get::<_, i32>(10)? != 0,
                created_at_ms: r.get(11)?,
                modified_at_ms: r.get(12)?,
                deleted_hlc: r.get(13)?,
            };
            let anchor = Anchor {
                id: ann.anchor_id.clone(),
                library_id: ann.library_id.clone(),
                target_id: r.get(14)?,
                locator,
                quote: qe.map(|exact| TextQuoteSelector {
                    exact,
                    prefix: qp.unwrap_or_default(),
                    suffix: qs.unwrap_or_default(),
                }),
                created_at_ms: r.get(19)?,
                deleted_hlc: None,
            };
            Ok((ann, anchor))
        })?;
        let mut out = Vec::new();
        for item in rows {
            out.push(item?);
        }
        Ok(out)
    }

    pub fn upsert_portal(&self, portal: &Portal) -> Result<()> {
        self.conn.execute(
            "INSERT INTO portals (id, library_id, source_anchor_id, target_anchor_id, label, auto_generated, created_at_ms, deleted_hlc)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
             ON CONFLICT(id) DO UPDATE SET label = excluded.label, deleted_hlc = excluded.deleted_hlc",
            params![
                portal.id,
                portal.library_id,
                portal.source_anchor_id,
                portal.target_anchor_id,
                portal.label,
                i32::from(portal.auto_generated),
                portal.created_at_ms,
                portal.deleted_hlc,
            ],
        )?;
        Ok(())
    }

    pub fn upsert_notebook(&self, nb: &InkNotebook) -> Result<()> {
        let tpl = serde_json::to_string(&nb.template)?;
        self.conn.execute(
            "INSERT INTO ink_notebooks (id, library_id, attached_doc_id, title, paper_mode, template_json, created_at_ms, modified_at_ms, deleted_hlc)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
             ON CONFLICT(id) DO UPDATE SET title = excluded.title, template_json = excluded.template_json, modified_at_ms = excluded.modified_at_ms, deleted_hlc = excluded.deleted_hlc",
            params![
                nb.id,
                nb.library_id,
                nb.attached_doc_id,
                nb.title,
                nb.paper_mode.as_str(),
                tpl,
                nb.created_at_ms,
                nb.modified_at_ms,
                nb.deleted_hlc,
            ],
        )?;
        Ok(())
    }

    pub fn list_notebooks(&self, library_id: &str) -> Result<Vec<InkNotebook>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, library_id, attached_doc_id, title, paper_mode, template_json, created_at_ms, modified_at_ms, deleted_hlc
             FROM ink_notebooks WHERE library_id = ?1 AND deleted_hlc IS NULL ORDER BY modified_at_ms DESC",
        )?;
        let rows = stmt.query_map(params![library_id], |r| {
            let pm: String = r.get(4)?;
            let tj: String = r.get(5)?;
            Ok(InkNotebook {
                id: r.get(0)?,
                library_id: r.get(1)?,
                attached_doc_id: r.get(2)?,
                title: r.get(3)?,
                paper_mode: PaperMode::parse(&pm),
                template: serde_json::from_str::<PaperTemplate>(&tj).unwrap_or_default(),
                created_at_ms: r.get(6)?,
                modified_at_ms: r.get(7)?,
                deleted_hlc: r.get(8)?,
            })
        })?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        Ok(out)
    }

    pub fn upsert_ink_stroke(&self, stroke: &InkStrokeRecord) -> Result<()> {
        self.conn.execute(
            "INSERT INTO ink_strokes (
                id, notebook_id, page_index, layer_id, tool_kind, color_argb, base_width,
                bbox_min_x, bbox_min_y, bbox_max_x, bbox_max_y, points_zstd,
                recording_id, audio_offset_ms, legacy_isf_blob, created_at_ms, deleted_hlc
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17)
             ON CONFLICT(id) DO UPDATE SET deleted_hlc = excluded.deleted_hlc",
            params![
                stroke.id,
                stroke.notebook_id,
                stroke.page_index as i64,
                stroke.layer_id,
                stroke.tool_kind.as_str(),
                stroke.color_argb as i64,
                stroke.base_width as f64,
                stroke.bbox[0] as f64,
                stroke.bbox[1] as f64,
                stroke.bbox[2] as f64,
                stroke.bbox[3] as f64,
                stroke.points_zstd,
                stroke.recording_id,
                stroke.audio_offset_ms,
                stroke.legacy_isf_blob,
                stroke.created_at_ms,
                stroke.deleted_hlc,
            ],
        )?;
        Ok(())
    }

    pub fn list_ink_strokes(
        &self,
        notebook_id: &str,
        page_index: u32,
    ) -> Result<Vec<InkStrokeRecord>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, notebook_id, page_index, layer_id, tool_kind, color_argb, base_width,
                    bbox_min_x, bbox_min_y, bbox_max_x, bbox_max_y, points_zstd,
                    recording_id, audio_offset_ms, legacy_isf_blob, created_at_ms, deleted_hlc
             FROM ink_strokes
             WHERE notebook_id = ?1 AND page_index = ?2 AND deleted_hlc IS NULL
             ORDER BY created_at_ms ASC",
        )?;
        let rows = stmt.query_map(params![notebook_id, page_index as i64], |r| {
            let tk: String = r.get(4)?;
            Ok(InkStrokeRecord {
                id: r.get(0)?,
                notebook_id: r.get(1)?,
                page_index: r.get::<_, i64>(2)? as u32,
                layer_id: r.get(3)?,
                tool_kind: StrokeTool::parse(&tk),
                color_argb: r.get::<_, i64>(5)? as u32,
                base_width: r.get::<_, f64>(6)? as f32,
                bbox: [
                    r.get::<_, f64>(7)? as f32,
                    r.get::<_, f64>(8)? as f32,
                    r.get::<_, f64>(9)? as f32,
                    r.get::<_, f64>(10)? as f32,
                ],
                points_zstd: r.get(11)?,
                recording_id: r.get(12)?,
                audio_offset_ms: r.get(13)?,
                legacy_isf_blob: r.get(14)?,
                created_at_ms: r.get(15)?,
                deleted_hlc: r.get(16)?,
            })
        })?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        Ok(out)
    }

    pub fn upsert_note(&self, note: &Note) -> Result<()> {
        self.conn.execute(
            "INSERT INTO notes (id, library_id, attached_doc_id, title, markdown_cache, yrs_state, created_at_ms, modified_at_ms, deleted_hlc)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
             ON CONFLICT(id) DO UPDATE SET
                title = excluded.title,
                markdown_cache = excluded.markdown_cache,
                yrs_state = excluded.yrs_state,
                modified_at_ms = excluded.modified_at_ms,
                deleted_hlc = excluded.deleted_hlc",
            params![
                note.id,
                note.library_id,
                note.attached_doc_id,
                note.title,
                note.markdown_cache,
                note.yrs_state,
                note.created_at_ms,
                note.modified_at_ms,
                note.deleted_hlc,
            ],
        )?;
        Ok(())
    }

    pub fn upsert_canvas(&self, canvas: &CanvasRecord) -> Result<()> {
        self.conn.execute(
            "INSERT INTO canvases (id, library_id, title, jsoncanvas_blob, created_at_ms, modified_at_ms, deleted_hlc)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(id) DO UPDATE SET
                title = excluded.title,
                jsoncanvas_blob = excluded.jsoncanvas_blob,
                modified_at_ms = excluded.modified_at_ms,
                deleted_hlc = excluded.deleted_hlc",
            params![
                canvas.id,
                canvas.library_id,
                canvas.title,
                canvas.jsoncanvas_blob,
                canvas.created_at_ms,
                canvas.modified_at_ms,
                canvas.deleted_hlc,
            ],
        )?;
        Ok(())
    }

    pub fn upsert_graph_edge(&self, edge: &GraphEdge) -> Result<()> {
        self.conn.execute(
            "INSERT INTO graph_edges (id, library_id, src_kind, src_id, dst_kind, dst_id, relation, created_at_ms, deleted_hlc)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
             ON CONFLICT(id) DO UPDATE SET deleted_hlc = excluded.deleted_hlc",
            params![
                edge.id,
                edge.library_id,
                edge.src_kind,
                edge.src_id,
                edge.dst_kind,
                edge.dst_id,
                edge.relation,
                edge.created_at_ms,
                edge.deleted_hlc,
            ],
        )?;
        Ok(())
    }

    pub fn list_backlinks(&self, dst_id: &str) -> Result<Vec<GraphEdge>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, library_id, src_kind, src_id, dst_kind, dst_id, relation, created_at_ms, deleted_hlc
             FROM graph_edges WHERE dst_id = ?1 AND deleted_hlc IS NULL",
        )?;
        let rows = stmt.query_map(params![dst_id], |r| {
            Ok(GraphEdge {
                id: r.get(0)?,
                library_id: r.get(1)?,
                src_kind: r.get(2)?,
                src_id: r.get(3)?,
                dst_kind: r.get(4)?,
                dst_id: r.get(5)?,
                relation: r.get(6)?,
                created_at_ms: r.get(7)?,
                deleted_hlc: r.get(8)?,
            })
        })?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        Ok(out)
    }

    pub fn upsert_srs_deck(&self, deck: &SrsDeck) -> Result<()> {
        self.conn.execute(
            "INSERT INTO srs_decks (id, library_id, name, fsrs_params_json, anki_deck_id, created_at_ms, deleted_hlc)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(id) DO UPDATE SET name = excluded.name, fsrs_params_json = excluded.fsrs_params_json, deleted_hlc = excluded.deleted_hlc",
            params![deck.id, deck.library_id, deck.name, deck.fsrs_params_json, deck.anki_deck_id, deck.created_at_ms, deck.deleted_hlc],
        )?;
        Ok(())
    }

    pub fn upsert_srs_card(&self, card: &SrsCard) -> Result<()> {
        self.conn.execute(
            "INSERT INTO srs_cards (
                id, deck_id, source_anchor_id, card_kind, front_md, back_md, occlusion_json,
                state, stability, difficulty, due_at_ms, last_review_ms, reps, lapses,
                suspended, anki_guid, deleted_hlc
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17)
             ON CONFLICT(id) DO UPDATE SET
                front_md = excluded.front_md,
                back_md = excluded.back_md,
                state = excluded.state,
                stability = excluded.stability,
                difficulty = excluded.difficulty,
                due_at_ms = excluded.due_at_ms,
                last_review_ms = excluded.last_review_ms,
                reps = excluded.reps,
                lapses = excluded.lapses,
                suspended = excluded.suspended,
                deleted_hlc = excluded.deleted_hlc",
            params![
                card.id,
                card.deck_id,
                card.source_anchor_id,
                card.card_kind.as_str(),
                card.front_md,
                card.back_md,
                card.occlusion_json,
                card.state as i64,
                card.stability as f64,
                card.difficulty as f64,
                card.due_at_ms,
                card.last_review_ms,
                card.reps as i64,
                card.lapses as i64,
                i32::from(card.suspended),
                card.anki_guid,
                card.deleted_hlc,
            ],
        )?;
        Ok(())
    }

    pub fn list_due_srs_cards(
        &self,
        deck_id: &str,
        as_of_ms: i64,
        limit: u32,
    ) -> Result<Vec<SrsCard>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, deck_id, source_anchor_id, card_kind, front_md, back_md, occlusion_json,
                    state, stability, difficulty, due_at_ms, last_review_ms, reps, lapses,
                    suspended, anki_guid, deleted_hlc
             FROM srs_cards
             WHERE deck_id = ?1 AND suspended = 0 AND deleted_hlc IS NULL AND due_at_ms <= ?2
             ORDER BY due_at_ms ASC LIMIT ?3",
        )?;
        let rows = stmt.query_map(params![deck_id, as_of_ms, limit as i64], |r| {
            let ck: String = r.get(3)?;
            Ok(SrsCard {
                id: r.get(0)?,
                deck_id: r.get(1)?,
                source_anchor_id: r.get(2)?,
                card_kind: CardKind::parse(&ck),
                front_md: r.get(4)?,
                back_md: r.get(5)?,
                occlusion_json: r.get(6)?,
                state: r.get::<_, i64>(7)? as u8,
                stability: r.get::<_, f64>(8)? as f32,
                difficulty: r.get::<_, f64>(9)? as f32,
                due_at_ms: r.get(10)?,
                last_review_ms: r.get(11)?,
                reps: r.get::<_, i64>(12)? as u32,
                lapses: r.get::<_, i64>(13)? as u32,
                suspended: r.get::<_, i32>(14)? != 0,
                anki_guid: r.get(15)?,
                deleted_hlc: r.get(16)?,
            })
        })?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        Ok(out)
    }

    pub fn list_all_srs_cards(&self, limit: u32) -> Result<Vec<SrsCard>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, deck_id, source_anchor_id, card_kind, front_md, back_md, occlusion_json,
                    state, stability, difficulty, due_at_ms, last_review_ms, reps, lapses,
                    suspended, anki_guid, deleted_hlc
             FROM srs_cards
             WHERE suspended = 0 AND deleted_hlc IS NULL
             ORDER BY due_at_ms ASC LIMIT ?1",
        )?;
        let rows = stmt.query_map(params![limit as i64], |r| {
            let ck: String = r.get(3)?;
            Ok(SrsCard {
                id: r.get(0)?,
                deck_id: r.get(1)?,
                source_anchor_id: r.get(2)?,
                card_kind: CardKind::parse(&ck),
                front_md: r.get(4)?,
                back_md: r.get(5)?,
                occlusion_json: r.get(6)?,
                state: r.get::<_, i64>(7)? as u8,
                stability: r.get::<_, f64>(8)? as f32,
                difficulty: r.get::<_, f64>(9)? as f32,
                due_at_ms: r.get(10)?,
                last_review_ms: r.get(11)?,
                reps: r.get::<_, i64>(12)? as u32,
                lapses: r.get::<_, i64>(13)? as u32,
                suspended: r.get::<_, i32>(14)? != 0,
                anki_guid: r.get(15)?,
                deleted_hlc: r.get(16)?,
            })
        })?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        Ok(out)
    }

    pub fn insert_srs_review_log(&self, log: &SrsReviewLog) -> Result<()> {
        self.conn.execute(
            "INSERT OR REPLACE INTO srs_review_logs (id, card_id, rating, elapsed_days, scheduled_days, duration_ms, reviewed_at_ms)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                log.id,
                log.card_id,
                log.rating as i64,
                log.elapsed_days as f64,
                log.scheduled_days as f64,
                log.duration_ms as i64,
                log.reviewed_at_ms,
            ],
        )?;
        Ok(())
    }

    pub fn upsert_citation_edge(&self, edge: &CitationEdge) -> Result<()> {
        self.conn.execute(
            "INSERT INTO citation_edges (library_id, citing_work_key, cited_work_key, source_api)
             VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(library_id, citing_work_key, cited_work_key) DO NOTHING",
            params![
                edge.library_id,
                edge.citing_work_key,
                edge.cited_work_key,
                edge.source_api
            ],
        )?;
        Ok(())
    }

    pub fn list_citation_edges(&self, library_id: &str) -> Result<Vec<CitationEdge>> {
        let mut stmt = self.conn.prepare(
            "SELECT library_id, citing_work_key, cited_work_key, source_api
             FROM citation_edges WHERE library_id = ?1",
        )?;
        let rows = stmt.query_map(params![library_id], |r| {
            Ok(CitationEdge {
                library_id: r.get(0)?,
                citing_work_key: r.get(1)?,
                cited_work_key: r.get(2)?,
                source_api: r.get(3)?,
            })
        })?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        Ok(out)
    }

    pub fn upsert_review_project(&self, proj: &ReviewProject) -> Result<()> {
        self.conn.execute(
            "INSERT INTO review_projects (id, library_id, name, model_preset, created_at_ms)
             VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(id) DO UPDATE SET name = excluded.name, model_preset = excluded.model_preset",
            params![proj.id, proj.library_id, proj.name, proj.model_preset, proj.created_at_ms],
        )?;
        Ok(())
    }

    pub fn upsert_review_decision(&self, dec: &ReviewDecision) -> Result<()> {
        self.conn.execute(
            "INSERT INTO review_decisions (project_id, doc_id, decision, predicted_score, decided_at_ms, reason)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(project_id, doc_id) DO UPDATE SET
                decision = excluded.decision,
                predicted_score = excluded.predicted_score,
                decided_at_ms = excluded.decided_at_ms,
                reason = excluded.reason",
            params![
                dec.project_id,
                dec.doc_id,
                dec.decision as i64,
                dec.predicted_score as f64,
                dec.decided_at_ms,
                dec.reason,
            ],
        )?;
        Ok(())
    }

    pub fn upsert_audio_recording(&self, rec: &AudioRecording) -> Result<()> {
        self.conn.execute(
            "INSERT INTO audio_recordings (id, library_id, blob_blake3, duration_ms, transcript_json, created_at_ms, deleted_hlc)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(id) DO UPDATE SET transcript_json = excluded.transcript_json, deleted_hlc = excluded.deleted_hlc",
            params![
                rec.id,
                rec.library_id,
                rec.blob_blake3,
                rec.duration_ms as i64,
                rec.transcript_json,
                rec.created_at_ms,
                rec.deleted_hlc,
            ],
        )?;
        Ok(())
    }

    /// Classic Qiqqa Pivot: 2D document-count intersection matrix over reading_stage, rating, year, or doc_kind.
    pub fn pivot_counts(
        &self,
        library_id: &str,
        row_axis: &str,
        col_axis: &str,
    ) -> Result<BTreeMap<(String, String), u64>> {
        let axis_expr = |axis: &str| match axis {
            "reading_stage" => "reading_stage",
            "rating" => "CAST(rating AS TEXT)",
            "year" => "COALESCE(CAST(year AS TEXT), 'Unknown')",
            "doc_kind" => "doc_kind",
            "venue" => "CASE WHEN venue = '' THEN 'Unknown' ELSE venue END",
            _ => "reading_stage",
        };
        let r_expr = axis_expr(row_axis);
        let c_expr = axis_expr(col_axis);
        let sql = format!(
            "SELECT {r_expr} AS rk, {c_expr} AS ck, COUNT(*)
             FROM documents
             WHERE library_id = ?1 AND deleted_hlc IS NULL
             GROUP BY rk, ck"
        );
        let mut stmt = self.conn.prepare(&sql)?;
        let rows = stmt.query_map(params![library_id], |r| {
            Ok((
                (r.get::<_, String>(0)?, r.get::<_, String>(1)?),
                r.get::<_, i64>(2)? as u64,
            ))
        })?;
        let mut out = BTreeMap::new();
        for row in rows {
            let (k, cnt) = row?;
            out.insert(k, cnt);
        }
        Ok(out)
    }

    pub fn get_sync_watermark(&self, device_id: &str) -> Result<(u64, String)> {
        let row = self
            .conn
            .query_row(
                "SELECT last_offset, last_hlc FROM sync_watermarks WHERE device_id = ?1",
                params![device_id],
                |r| Ok((r.get::<_, i64>(0)? as u64, r.get::<_, String>(1)?)),
            )
            .optional()?;
        Ok(row.unwrap_or((0, String::new())))
    }

    pub fn set_sync_watermark(&self, device_id: &str, offset: u64, last_hlc: &str) -> Result<()> {
        self.conn.execute(
            "INSERT INTO sync_watermarks (device_id, last_offset, last_hlc) VALUES (?1, ?2, ?3)
             ON CONFLICT(device_id) DO UPDATE SET last_offset = excluded.last_offset, last_hlc = excluded.last_hlc",
            params![device_id, offset as i64, last_hlc],
        )?;
        Ok(())
    }

    /// Upserts suite payloads in one transaction. Payloads whose BLAKE3 digest is unchanged are
    /// skipped so frequent autosaves stay cheap. When `prune_missing` is true, keys absent from
    /// `entries` are removed (a full snapshot replaces the previous one).
    pub fn put_suite_states(
        &mut self,
        entries: &BTreeMap<String, String>,
        hlc: &str,
        prune_missing: bool,
    ) -> Result<SuiteStateWriteSummary> {
        let mut summary = SuiteStateWriteSummary::default();
        let now = now_ms();
        let tx = self.conn.transaction()?;
        {
            let mut existing_stmt =
                tx.prepare("SELECT blake3_hex FROM studio_suite_state WHERE suite_key = ?1")?;
            let mut upsert = tx.prepare(
                "INSERT INTO studio_suite_state (suite_key, payload_json, blake3_hex, hlc, updated_at_ms)
                 VALUES (?1, ?2, ?3, ?4, ?5)
                 ON CONFLICT(suite_key) DO UPDATE SET
                   payload_json = excluded.payload_json,
                   blake3_hex = excluded.blake3_hex,
                   hlc = excluded.hlc,
                   updated_at_ms = excluded.updated_at_ms",
            )?;
            for (key, payload) in entries {
                if !is_valid_suite_key(key) {
                    continue;
                }
                let digest = blake3::hash(payload.as_bytes()).to_hex().to_string();
                let prev: Option<String> = existing_stmt
                    .query_row(params![key], |r| r.get(0))
                    .optional()?;
                if prev.as_deref() == Some(digest.as_str()) {
                    summary.unchanged += 1;
                    continue;
                }
                upsert.execute(params![key, payload, digest, hlc, now])?;
                summary.written += 1;
            }
            if prune_missing {
                let mut keys_stmt = tx.prepare("SELECT suite_key FROM studio_suite_state")?;
                let keys: Vec<String> = keys_stmt
                    .query_map([], |r| r.get::<_, String>(0))?
                    .collect::<std::result::Result<_, _>>()?;
                for key in keys {
                    if !entries.contains_key(&key) {
                        tx.execute(
                            "DELETE FROM studio_suite_state WHERE suite_key = ?1",
                            params![key],
                        )?;
                        summary.removed += 1;
                    }
                }
            }
        }
        tx.commit()?;
        Ok(summary)
    }

    pub fn get_suite_state(&self, key: &str) -> Result<Option<SuiteStateRecord>> {
        Ok(self
            .conn
            .query_row(
                "SELECT suite_key, payload_json, blake3_hex, hlc, updated_at_ms
                 FROM studio_suite_state WHERE suite_key = ?1",
                params![key],
                |r| {
                    Ok(SuiteStateRecord {
                        suite_key: r.get(0)?,
                        payload_json: r.get(1)?,
                        blake3_hex: r.get(2)?,
                        hlc: r.get(3)?,
                        updated_at_ms: r.get(4)?,
                    })
                },
            )
            .optional()?)
    }

    pub fn list_suite_states(&self) -> Result<Vec<SuiteStateRecord>> {
        let mut stmt = self.conn.prepare(
            "SELECT suite_key, payload_json, blake3_hex, hlc, updated_at_ms
             FROM studio_suite_state ORDER BY suite_key ASC",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(SuiteStateRecord {
                suite_key: r.get(0)?,
                payload_json: r.get(1)?,
                blake3_hex: r.get(2)?,
                hlc: r.get(3)?,
                updated_at_ms: r.get(4)?,
            })
        })?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    }

    /// Updates user reading stage, star rating, and favourite flag on an existing document.
    pub fn update_document_reading_meta(
        &self,
        doc_id: &str,
        reading_stage: &str,
        rating: u8,
        is_favourite: bool,
        modified_at_ms: i64,
    ) -> Result<()> {
        self.conn.execute(
            "UPDATE documents
             SET reading_stage = ?2, rating = ?3, is_favourite = ?4, modified_at_ms = ?5
             WHERE id = ?1",
            params![
                doc_id,
                reading_stage,
                rating.min(5) as i64,
                i32::from(is_favourite),
                modified_at_ms,
            ],
        )?;
        Ok(())
    }

    pub fn list_notes(&self, library_id: &str) -> Result<Vec<Note>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, library_id, attached_doc_id, title, markdown_cache, yrs_state, created_at_ms, modified_at_ms, deleted_hlc
             FROM notes WHERE library_id = ?1 AND deleted_hlc IS NULL ORDER BY modified_at_ms DESC",
        )?;
        let rows = stmt.query_map(params![library_id], |r| {
            Ok(Note {
                id: r.get(0)?,
                library_id: r.get(1)?,
                attached_doc_id: r.get(2)?,
                title: r.get(3)?,
                markdown_cache: r.get(4)?,
                yrs_state: r.get(5)?,
                created_at_ms: r.get(6)?,
                modified_at_ms: r.get(7)?,
                deleted_hlc: r.get(8)?,
            })
        })?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    }

    pub fn get_note(&self, note_id: &str) -> Result<Option<Note>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, library_id, attached_doc_id, title, markdown_cache, yrs_state, created_at_ms, modified_at_ms, deleted_hlc
             FROM notes WHERE id = ?1 AND deleted_hlc IS NULL",
        )?;
        let mut rows = stmt.query_map(params![note_id], |r| {
            Ok(Note {
                id: r.get(0)?,
                library_id: r.get(1)?,
                attached_doc_id: r.get(2)?,
                title: r.get(3)?,
                markdown_cache: r.get(4)?,
                yrs_state: r.get(5)?,
                created_at_ms: r.get(6)?,
                modified_at_ms: r.get(7)?,
                deleted_hlc: r.get(8)?,
            })
        })?;
        match rows.next() {
            Some(row) => Ok(Some(row?)),
            None => Ok(None),
        }
    }

    pub fn list_canvases(&self, library_id: &str) -> Result<Vec<CanvasRecord>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, library_id, title, jsoncanvas_blob, created_at_ms, modified_at_ms, deleted_hlc
             FROM canvases WHERE library_id = ?1 AND deleted_hlc IS NULL ORDER BY modified_at_ms DESC",
        )?;
        let rows = stmt.query_map(params![library_id], |r| {
            Ok(CanvasRecord {
                id: r.get(0)?,
                library_id: r.get(1)?,
                title: r.get(2)?,
                jsoncanvas_blob: r.get(3)?,
                created_at_ms: r.get(4)?,
                modified_at_ms: r.get(5)?,
                deleted_hlc: r.get(6)?,
            })
        })?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    }

    pub fn list_portals_for_document(&self, doc_id: &str) -> Result<Vec<Portal>> {
        let mut stmt = self.conn.prepare(
            "SELECT p.id, p.library_id, p.source_anchor_id, p.target_anchor_id, p.label, p.auto_generated, p.created_at_ms, p.deleted_hlc
             FROM portals p
             JOIN anchors a ON a.id = p.source_anchor_id
             WHERE a.target_id = ?1 AND p.deleted_hlc IS NULL
             ORDER BY p.created_at_ms ASC",
        )?;
        let rows = stmt.query_map(params![doc_id], |r| {
            Ok(Portal {
                id: r.get(0)?,
                library_id: r.get(1)?,
                source_anchor_id: r.get(2)?,
                target_anchor_id: r.get(3)?,
                label: r.get(4)?,
                auto_generated: r.get::<_, i32>(5)? != 0,
                created_at_ms: r.get(6)?,
                deleted_hlc: r.get(7)?,
            })
        })?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    }

    pub fn soft_delete_ink_stroke(&self, stroke_id: &str, hlc: &str) -> Result<()> {
        self.conn.execute(
            "UPDATE ink_strokes SET deleted_hlc = ?2 WHERE id = ?1",
            params![stroke_id, hlc],
        )?;
        Ok(())
    }

    pub fn list_review_decisions(&self, project_id: &str) -> Result<Vec<ReviewDecision>> {
        let mut stmt = self.conn.prepare(
            "SELECT project_id, doc_id, decision, predicted_score, decided_at_ms, reason
             FROM review_decisions WHERE project_id = ?1 ORDER BY decided_at_ms DESC",
        )?;
        let rows = stmt.query_map(params![project_id], |r| {
            Ok(ReviewDecision {
                project_id: r.get(0)?,
                doc_id: r.get(1)?,
                decision: r.get::<_, i64>(2)? as i8,
                predicted_score: r.get::<_, f64>(3)? as f32,
                decided_at_ms: r.get(4)?,
                reason: r.get(5)?,
            })
        })?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    }

    pub fn list_audio_recordings(&self, library_id: &str) -> Result<Vec<AudioRecording>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, library_id, blob_blake3, duration_ms, transcript_json, created_at_ms, deleted_hlc
             FROM audio_recordings WHERE library_id = ?1 AND deleted_hlc IS NULL ORDER BY created_at_ms DESC",
        )?;
        let rows = stmt.query_map(params![library_id], |r| {
            Ok(AudioRecording {
                id: r.get(0)?,
                library_id: r.get(1)?,
                blob_blake3: r.get(2)?,
                duration_ms: r.get::<_, i64>(3)? as u64,
                transcript_json: r.get(4)?,
                created_at_ms: r.get(5)?,
                deleted_hlc: r.get(6)?,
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
