//! Unified UI-agnostic application facade (`StudioEngine`) coordinating all 18 headless
//! Folio Studio domain crates, priority P0–P4 background work scheduling, cloud-folder-safe
//! CRDT op-log emission, and cross-modal graph linking.
//!
//! Both `apps/cli` (`folio-cli`) and `apps/desktop/src-tauri` (Tauri v2 desktop shell) call
//! exclusively into [`StudioEngine`], preserving a strict zero-UI core boundary.

pub mod connector;

use std::collections::{BTreeMap, BinaryHeap, HashMap};
use std::fs;
use std::path::{Path, PathBuf};

use folio_canvas::JsonCanvas;
use folio_citations::{
    CLEAN_SHEET_AUTHOR_YEAR_CSL, CLEAN_SHEET_NUMERIC_CSL, export_bibtex, render_csl_bibliography,
};
use folio_epub::parse_epub_bytes;
use folio_graph::{CitationNetworkAnalysis, analyze_citation_network};
use folio_import_qiqqa::{
    DocxInCiteMigrationReport, QiqqaImportReport, import_qiqqa_library, migrate_legacy_qiqqa_docx,
};
use folio_import_zotero::{ZoteroImportReport, import_zotero_directory};
use folio_ingest::{IngestOutcome, ingest_bytes, scan_watch_folder};
use folio_ink::{
    SnappedShape, compute_bbox, decode_points_zstd, encode_points_zstd, recognize_shape,
};
use folio_ml::{
    CpuProfile, ModelPackDiagnostic, ModelPackManager, RerankCandidate, StaticEmbedder,
    curated_model_catalog, diagnose_installed_packs, rerank_passages_cpu,
};
use folio_model::{
    Anchor, AnchorLocator, Annotation, AnnotationKind, CanvasRecord, CitationEdge, DocKind,
    Document, EntityId, InkNotebook, InkPoint, InkStrokeRecord, KeysetPage, Library, LibraryQuery,
    NormRect, Note, OcrStatus, OpLogEntry, OpPayload, PaperMode, PaperTemplate, Portal, SrsCard,
    SrsDeck, SrsReviewLog, StrokeTool, TagKind, TextQuoteSelector, WatchFolderSpec, new_device_id,
    new_id, now_ms,
};
use folio_notes::{build_graph_edges_for_note, extract_note_semantics};
use folio_office::{
    SpreadsheetCell, SpreadsheetSheet, SpreadsheetWorkbook, WordBlock, WordDocumentModel,
    evaluate_workbook, export_docx_bytes, export_sheet_csv, export_xlsx_bytes, import_csv_text,
    import_docx_bytes, import_xlsx_bytes,
};
use folio_pdf::{
    FallbackTileRenderer, PdfVectorStroke, detect_smart_jump_links, export_ink_notebook_pdf,
    extract_pdf_from_bytes,
};
use folio_publish::{
    ReportEntry, SpeedReadFrame, build_annotation_report_entries, build_speedread_frames,
    export_latex_manuscript, export_pandoc_markdown, generate_typst_manuscript,
    process_docx_incite_citations, render_annotation_report_markdown,
};
use folio_review::{
    AutoTagRules, ExpeditionTheme, ScreeningModel, ScreeningRankResult, SparseTfIdfCorpus,
    build_expedition_themes, extract_autotags, rank_active_learning_pool,
};
use folio_search::{
    CompactVectorIndex, FullTextIndex, GroundedExcerpt, IndexableChunk, SearchHit,
    grounded_extractive_answer, reciprocal_rank_fusion,
};
use folio_speech::{TtsSentencePlan, plan_read_aloud};
use folio_srs::{ReviewRating, SrsScheduler, card_from_highlight};
use folio_store::{BlobCas, StudioStore};
use folio_sync::{
    HlcClock, LanSyncSummary, OpLogDir, SyncReport, replay_ops_into_store, serve_lan_sync_once,
    sync_with_lan_peer,
};
use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum AppError {
    #[error("store error: {0}")]
    Store(#[from] folio_store::StoreError),
    #[error("sync error: {0}")]
    Sync(#[from] folio_sync::SyncError),
    #[error("ingest error: {0}")]
    Ingest(#[from] folio_ingest::IngestError),
    #[error("pdf error: {0}")]
    Pdf(#[from] folio_pdf::PdfError),
    #[error("epub error: {0}")]
    Epub(#[from] folio_epub::EpubError),
    #[error("search error: {0}")]
    Search(#[from] folio_search::SearchError),
    #[error("ink error: {0}")]
    Ink(#[from] folio_ink::InkError),
    #[error("srs error: {0}")]
    Srs(#[from] folio_srs::SrsError),
    #[error("citations error: {0}")]
    Citations(#[from] folio_citations::CitationError),
    #[error("ml error: {0}")]
    Ml(#[from] folio_ml::MlError),
    #[error("speech error: {0}")]
    Speech(#[from] folio_speech::SpeechError),
    #[error("office error: {0}")]
    Office(#[from] folio_office::OfficeError),
    #[error("qiqqa import error: {0}")]
    QiqqaImport(#[from] folio_import_qiqqa::QiqqaImportError),
    #[error("zotero import error: {0}")]
    ZoteroImport(#[from] folio_import_zotero::ZoteroImportError),
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
    #[error("not found: {0}")]
    NotFound(String),
    #[error("publish error: {0}")]
    Publish(String),
}

pub type Result<T> = std::result::Result<T, AppError>;

/// Portable mirror of every studio-suite payload, written next to `meta.sqlite` so a plain
/// folder copy, Syncthing/Dropbox sync or zip backup of the vault captures the Obsidian vault,
/// Notion databases, Anki decks, Writer manuscripts, Calc sheets and PRISMA protocols too.
pub const STUDIO_SUITES_BUNDLE_FILE: &str = "studio-suites.json";
pub const STUDIO_SUITES_BUNDLE_FORMAT: &str = "folio-studio-suites";
pub const STUDIO_SUITES_BUNDLE_VERSION: u32 = 1;

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct StudioSuitesBundle {
    pub format: String,
    pub version: u32,
    pub device_id: String,
    pub hlc: String,
    pub saved_at_ms: i64,
    pub entries: std::collections::BTreeMap<String, String>,
}

/// Priority tiers matching the Phase 3 multi-core background worker architecture.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
pub enum JobPriority {
    P0Interactive = 0,
    P1ActiveReading = 1,
    P2IngestAndSearch = 2,
    P3DiscoveryGraph = 3,
    P4OptionalLocalMl = 4,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BackgroundJob {
    pub priority: JobPriority,
    pub seq: u64,
    pub kind: String,
    pub target_id: EntityId,
}

impl Ord for BackgroundJob {
    fn cmp(&self, other: &Self) -> std::cmp::Ordering {
        // Reverse order so BinaryHeap acts as a min-heap (P0 dequeued first).
        other
            .priority
            .cmp(&self.priority)
            .then_with(|| other.seq.cmp(&self.seq))
    }
}

impl PartialOrd for BackgroundJob {
    fn partial_cmp(&self, other: &Self) -> Option<std::cmp::Ordering> {
        Some(self.cmp(other))
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StudioOverview {
    pub studio_dir: String,
    pub device_id: String,
    pub cpu: CpuProfile,
    pub libraries: Vec<Library>,
    pub queued_jobs: usize,
    pub vector_entries: usize,
}

/// Unified desktop-grade headless engine owning local SQLite, BLAKE3 CAS, Tantivy index,
/// dense quantized vector index, cloud-folder CRDT op-logs, and local CPU ML governance.
pub struct StudioEngine {
    root: PathBuf,
    store: StudioStore,
    cas: BlobCas,
    ops: OpLogDir,
    clock: HlcClock,
    search: FullTextIndex,
    vectors: CompactVectorIndex,
    embedder: StaticEmbedder,
    models: ModelPackManager,
    scheduler: SrsScheduler,
    jobs: BinaryHeap<BackgroundJob>,
    next_job_seq: u64,
}

impl StudioEngine {
    /// Persists studio-suite payloads into SQLite (BLAKE3-deduplicated) and refreshes the portable
    /// `studio-suites.json` mirror atomically. `prune_missing` makes the snapshot authoritative.
    pub fn save_studio_suite_snapshot(
        &mut self,
        entries: std::collections::BTreeMap<String, String>,
        prune_missing: bool,
    ) -> Result<folio_store::SuiteStateWriteSummary> {
        let hlc = self.clock.tick().to_sortable_string();
        let summary = self.store.put_suite_states(&entries, &hlc, prune_missing)?;
        if summary.written > 0 || summary.removed > 0 || !self.studio_suites_bundle_path().is_file()
        {
            self.write_studio_suites_mirror(&hlc)?;
        }
        Ok(summary)
    }

    /// Loads every persisted suite payload. When SQLite holds none (a vault restored from a
    /// folder copy or another device), the portable mirror is imported first.
    pub fn load_studio_suite_snapshot(&mut self) -> Result<StudioSuitesBundle> {
        let mut records = self.store.list_suite_states()?;
        if records.is_empty() {
            let mirror = self.studio_suites_bundle_path();
            if mirror.is_file() {
                let raw = fs::read_to_string(&mirror)?;
                let bundle: StudioSuitesBundle = serde_json::from_str(&raw).map_err(|e| {
                    AppError::Publish(format!("invalid {STUDIO_SUITES_BUNDLE_FILE}: {e}"))
                })?;
                if bundle.format != STUDIO_SUITES_BUNDLE_FORMAT {
                    return Err(AppError::Publish(format!(
                        "unexpected bundle format {}",
                        bundle.format
                    )));
                }
                self.store
                    .put_suite_states(&bundle.entries, &bundle.hlc, false)?;
                records = self.store.list_suite_states()?;
            }
        }
        let hlc = records
            .iter()
            .map(|r| r.hlc.clone())
            .max()
            .unwrap_or_default();
        Ok(StudioSuitesBundle {
            format: STUDIO_SUITES_BUNDLE_FORMAT.to_string(),
            version: STUDIO_SUITES_BUNDLE_VERSION,
            device_id: self.clock.device_id().to_string(),
            hlc,
            saved_at_ms: records.iter().map(|r| r.updated_at_ms).max().unwrap_or(0),
            entries: records
                .into_iter()
                .map(|r| (r.suite_key, r.payload_json))
                .collect(),
        })
    }

    pub fn studio_suites_bundle_path(&self) -> PathBuf {
        self.root.join(STUDIO_SUITES_BUNDLE_FILE)
    }

    fn write_studio_suites_mirror(&self, hlc: &str) -> Result<()> {
        let records = self.store.list_suite_states()?;
        let bundle = StudioSuitesBundle {
            format: STUDIO_SUITES_BUNDLE_FORMAT.to_string(),
            version: STUDIO_SUITES_BUNDLE_VERSION,
            device_id: self.clock.device_id().to_string(),
            hlc: hlc.to_string(),
            saved_at_ms: folio_model::now_ms(),
            entries: records
                .into_iter()
                .map(|r| (r.suite_key, r.payload_json))
                .collect(),
        };
        let json = serde_json::to_vec_pretty(&bundle)
            .map_err(|e| AppError::Publish(format!("serialize suites bundle: {e}")))?;
        let path = self.studio_suites_bundle_path();
        let tmp = path.with_extension("json.tmp");
        fs::write(&tmp, json)?;
        fs::rename(&tmp, &path)?;
        Ok(())
    }

    /// Opens or initializes a self-contained portable Folio Studio workspace directory.
    pub fn open(studio_dir: impl AsRef<Path>) -> Result<Self> {
        let root = studio_dir.as_ref().to_path_buf();
        fs::create_dir_all(&root)?;

        let device_file = root.join(".folio_device_id");
        let device_id = if device_file.is_file() {
            fs::read_to_string(&device_file)?.trim().to_string()
        } else {
            let id = new_device_id();
            fs::write(&device_file, &id)?;
            id
        };

        let store = StudioStore::open(root.join("meta.sqlite"))?;
        let cas = BlobCas::open(&root)?;
        let ops = OpLogDir::open(&root)?;
        let search = FullTextIndex::open_or_create(root.join("tantivy"))?;
        let embedder = StaticEmbedder::deterministic(256);
        let vectors = CompactVectorIndex::new(embedder.dim());
        let models = ModelPackManager::new(root.join("models"), 1024)?;
        let scheduler = SrsScheduler::default();

        Ok(Self {
            root,
            store,
            cas,
            ops,
            clock: HlcClock::new(device_id),
            search,
            vectors,
            embedder,
            models,
            scheduler,
            jobs: BinaryHeap::new(),
            next_job_seq: 1,
        })
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    pub fn store(&self) -> &StudioStore {
        &self.store
    }

    pub fn store_mut(&mut self) -> &mut StudioStore {
        &mut self.store
    }

    pub fn cas(&self) -> &BlobCas {
        &self.cas
    }

    pub fn models(&self) -> &ModelPackManager {
        &self.models
    }

    pub fn overview(&self) -> Result<StudioOverview> {
        Ok(StudioOverview {
            studio_dir: self.root.display().to_string(),
            device_id: self.clock.device_id().to_string(),
            cpu: self.models.cpu_profile(),
            libraries: self.store.list_libraries()?,
            queued_jobs: self.jobs.len(),
            vector_entries: self.vectors.len(),
        })
    }

    pub fn enqueue_job(
        &mut self,
        priority: JobPriority,
        kind: impl Into<String>,
        target_id: EntityId,
    ) {
        let seq = self.next_job_seq;
        self.next_job_seq += 1;
        self.jobs.push(BackgroundJob {
            priority,
            seq,
            kind: kind.into(),
            target_id,
        });
    }

    pub fn pop_next_job(&mut self) -> Option<BackgroundJob> {
        self.jobs.pop()
    }

    /// Creates a new research library (or updates an existing one) and logs it to the CRDT op-log.
    pub fn create_library(
        &mut self,
        title: impl Into<String>,
        description: impl Into<String>,
    ) -> Result<Library> {
        let lib = Library {
            id: new_id(),
            title: title.into(),
            description: description.into(),
            watch_folders: Vec::new(),
            created_at_ms: now_ms(),
        };
        self.store.upsert_library(&lib)?;
        Ok(lib)
    }

    /// Ensures at least one default library exists and returns its ID.
    pub fn ensure_default_library(&mut self) -> Result<Library> {
        let existing = self.store.list_libraries()?;
        if let Some(first) = existing.into_iter().next() {
            return Ok(first);
        }
        self.create_library(
            "Research Library",
            "Default local-first PDF & EPUB studio library",
        )
    }

    /// Ingests raw PDF or EPUB bytes, runs real PDF (`folio-pdf`) or EPUB 2/3 (`folio-epub`)
    /// extraction, indexes every page/chapter chunk into Tantivy + static vectors, auto-generates
    /// Sioyek Smart Jump Portals, extracts YAKE AutoTags, and appends a CRDT op-log entry.
    pub fn ingest_document_bytes(
        &mut self,
        library_id: &str,
        filename: &str,
        bytes: &[u8],
        tags: &[String],
    ) -> Result<IngestOutcome> {
        let outcome = ingest_bytes(
            &self.store,
            &self.cas,
            library_id,
            filename,
            bytes,
            None,
            None,
            tags,
        )?;
        if let Some(mut doc) = self.store.get_document(&outcome.doc_id)? {
            let mut full_text = String::new();
            let mut chunks = Vec::new();

            if doc.doc_kind == DocKind::Pdf {
                if let Ok(pdf) = extract_pdf_from_bytes(bytes) {
                    if let Some(t) = pdf.title.filter(|s| !s.trim().is_empty()) {
                        doc.title = t;
                    }
                    if let Some(a) = pdf.author.filter(|s| !s.trim().is_empty()) {
                        doc.authors_display = a;
                    }
                    doc.doi = pdf.doi.or(doc.doi);
                    doc.arxiv_id = pdf.arxiv_id.or(doc.arxiv_id);
                    doc.page_or_spine_cnt = pdf.page_count;
                    doc.ocr_status = if pdf.needs_ocr {
                        OcrStatus::None
                    } else {
                        OcrStatus::Embedded
                    };
                    for page in &pdf.pages {
                        full_text.push_str(&page.text);
                        full_text.push('\n');
                        chunks.push(IndexableChunk {
                            chunk_id: format!("{}:p{}", doc.id, page.page),
                            doc_id: doc.id.clone(),
                            library_id: doc.library_id.clone(),
                            doc_kind: doc.doc_kind.as_str().into(),
                            title: doc.title.clone(),
                            authors: doc.authors_display.clone(),
                            tags: tags.join(" "),
                            notes: String::new(),
                            body: page.text.clone(),
                            location: format!("page:{}", page.page),
                            year: doc.year.unwrap_or(0) as i64,
                        });
                    }
                    // Auto-create Sioyek Smart Jump Portals for figures, tables & equations
                    for link in detect_smart_jump_links(&pdf.pages) {
                        let now = now_ms();
                        let src_a = Anchor {
                            id: new_id(),
                            library_id: library_id.to_string(),
                            target_id: doc.id.clone(),
                            locator: AnchorLocator::PdfRect {
                                page: link.source_page,
                                rect: NormRect::new(0.1, 0.1, 0.8, 0.05),
                                region_type: "smart_jump_src".into(),
                            },
                            quote: None,
                            created_at_ms: now,
                            deleted_hlc: None,
                        };
                        let dst_a = Anchor {
                            id: new_id(),
                            library_id: library_id.to_string(),
                            target_id: doc.id.clone(),
                            locator: AnchorLocator::PdfRect {
                                page: link.target_page,
                                rect: NormRect::new(0.08, 0.1, 0.84, 0.35),
                                region_type: link.kind.to_lowercase(),
                            },
                            quote: Some(TextQuoteSelector {
                                exact: link.target_snippet,
                                prefix: String::new(),
                                suffix: String::new(),
                            }),
                            created_at_ms: now,
                            deleted_hlc: None,
                        };
                        let _ = self.store.upsert_anchor(&src_a);
                        let _ = self.store.upsert_anchor(&dst_a);
                        let _ =
                            self.create_portal(library_id, src_a.id, dst_a.id, link.label, true);
                    }
                }
            } else if matches!(doc.doc_kind, DocKind::EpubReflow | DocKind::EpubFixed)
                && let Ok(epub) = parse_epub_bytes(bytes)
            {
                if !epub.title.trim().is_empty() {
                    doc.title = epub.title;
                }
                if !epub.authors.is_empty() {
                    doc.authors_display = epub.authors.join("; ");
                }
                doc.doc_kind = epub.doc_kind;
                doc.page_or_spine_cnt = epub.chapters.len() as u32;
                doc.ocr_status = OcrStatus::Embedded;
                for ch in &epub.chapters {
                    full_text.push_str(&ch.plain_text);
                    full_text.push('\n');
                    chunks.push(IndexableChunk {
                        chunk_id: format!("{}:s{}", doc.id, ch.spine_index),
                        doc_id: doc.id.clone(),
                        library_id: doc.library_id.clone(),
                        doc_kind: doc.doc_kind.as_str().into(),
                        title: doc.title.clone(),
                        authors: doc.authors_display.clone(),
                        tags: tags.join(" "),
                        notes: String::new(),
                        body: ch.plain_text.clone(),
                        location: format!("epubcfi(/6/{}!/4)", (ch.spine_index + 1) * 2),
                        year: doc.year.unwrap_or(0) as i64,
                    });
                }
            }

            if doc.abstract_text.is_empty() && !full_text.trim().is_empty() {
                doc.abstract_text = full_text.trim().chars().take(500).collect();
            }
            self.store.upsert_document(&doc)?;

            if chunks.is_empty() {
                self.index_document_for_search(&doc, &doc.abstract_text)?;
            } else {
                self.search.index_chunks(&chunks)?;
                for c in &chunks {
                    let v = self.embedder.embed(&format!("{} {}", c.title, c.body));
                    self.vectors.insert(c.chunk_id.clone(), &v);
                }
            }

            let auto = extract_autotags(
                &format!("{} {}", doc.title, full_text),
                &AutoTagRules::default(),
                6,
            );
            for (kw, score) in auto {
                self.store
                    .add_document_tag(library_id, &doc.id, &kw, TagKind::Auto, score)?;
            }
            self.append_op(library_id, OpPayload::UpsertDocument(Box::new(doc)))?;
            self.enqueue_job(
                JobPriority::P3DiscoveryGraph,
                "extract_citations",
                outcome.doc_id.clone(),
            );
        }
        Ok(outcome)
    }

    /// Scans a Watch Folder (`path;tag1;tag2` semantics) and indexes all new PDF & EPUB documents.
    pub fn scan_watch_folder(
        &mut self,
        library_id: &str,
        spec: &WatchFolderSpec,
    ) -> Result<Vec<IngestOutcome>> {
        let mut seen = std::collections::HashSet::new();
        let outcomes = scan_watch_folder(&self.store, &self.cas, library_id, spec, &mut seen)?;
        for o in &outcomes {
            if let Some(doc) = self.store.get_document(&o.doc_id)? {
                self.index_document_for_search(&doc, &doc.abstract_text)?;
            }
        }
        Ok(outcomes)
    }

    /// Indexes a document into both Tantivy BM25F and quantized dense static vectors.
    pub fn index_document_for_search(&mut self, doc: &Document, body_text: &str) -> Result<()> {
        let chunk_id = format!("{}:0", doc.id);
        let chunk = IndexableChunk {
            chunk_id: chunk_id.clone(),
            doc_id: doc.id.clone(),
            library_id: doc.library_id.clone(),
            doc_kind: doc.doc_kind.as_str().to_string(),
            title: doc.title.clone(),
            authors: doc.authors_display.clone(),
            tags: String::new(),
            notes: String::new(),
            body: body_text.to_string(),
            location: "page:1".into(),
            year: doc.year.unwrap_or(0) as i64,
        };
        self.search.index_chunks(&[chunk])?;
        let vec = self.embedder.embed(&format!(
            "{} {} {}",
            doc.title, doc.authors_display, body_text
        ));
        self.vectors.insert(chunk_id, &vec);
        Ok(())
    }

    /// Runs hybrid BM25F + static vector Reciprocal Rank Fusion (RRF `k=60`) search.
    pub fn search_hybrid(
        &self,
        _library_id: &str,
        query: &str,
        limit: usize,
    ) -> Result<Vec<SearchHit>> {
        let bm25_hits = self.search.search_bm25(query, limit * 2)?;
        if self.vectors.is_empty() {
            return Ok(bm25_hits.into_iter().take(limit).collect());
        }
        let q_vec = self.embedder.embed(query);
        let dense_hits = self.vectors.search(&q_vec, limit * 2);
        let fused = reciprocal_rank_fusion(&bm25_hits, &dense_hits, 60.0);

        let mut by_chunk: BTreeMap<String, SearchHit> = BTreeMap::new();
        for hit in bm25_hits {
            by_chunk.entry(hit.chunk_id.clone()).or_insert(hit);
        }

        let mut out = Vec::with_capacity(limit.min(fused.len()));
        for (chunk_id, score) in fused.into_iter().take(limit) {
            if let Some(mut hit) = by_chunk.remove(&chunk_id) {
                hit.score = score;
                out.push(hit);
            } else {
                let doc_id = chunk_id.split(':').next().unwrap_or(&chunk_id).to_string();
                if let Ok(Some(doc)) = self.store.get_document(&doc_id) {
                    out.push(SearchHit {
                        chunk_id,
                        doc_id: doc.id,
                        title: doc.title,
                        location: "semantic".into(),
                        snippet_html: doc.abstract_text.chars().take(180).collect(),
                        score,
                    });
                }
            }
        }
        Ok(out)
    }

    pub fn query_library(&self, query: &LibraryQuery) -> Result<KeysetPage> {
        Ok(self.store.query_documents_keyset(query)?)
    }

    pub fn pivot_matrix(
        &self,
        library_id: &str,
        row_axis: &str,
        col_axis: &str,
    ) -> Result<BTreeMap<(String, String), u64>> {
        Ok(self.store.pivot_counts(library_id, row_axis, col_axis)?)
    }

    /// Creates a highlight/note annotation anchored to PDF region or EPUB CFI, optionally
    /// spawning a 1-click FSRS flashcard permanently linked back to the same `Anchor`.
    #[allow(clippy::too_many_arguments)]
    pub fn create_annotation(
        &mut self,
        library_id: &str,
        target_doc_id: &str,
        locator: AnchorLocator,
        quote: Option<TextQuoteSelector>,
        ann_kind: AnnotationKind,
        color_argb: u32,
        body_md: String,
        tags: Vec<String>,
        create_flashcard_in_deck: Option<&str>,
    ) -> Result<(Anchor, Annotation, Option<SrsCard>)> {
        let now = now_ms();
        let anchor = Anchor {
            id: new_id(),
            library_id: library_id.to_string(),
            target_id: target_doc_id.to_string(),
            locator,
            quote: quote.clone(),
            created_at_ms: now,
            deleted_hlc: None,
        };
        let ann = Annotation {
            id: new_id(),
            library_id: library_id.to_string(),
            anchor_id: anchor.id.clone(),
            ann_kind,
            color_argb,
            body_md,
            tags,
            rating: 0,
            follow_up_ms: None,
            suppress_in_report: false,
            legacy_pdf_native: false,
            created_at_ms: now,
            modified_at_ms: now,
            deleted_hlc: None,
        };
        self.store.upsert_anchor(&anchor)?;
        self.store.upsert_annotation(&ann)?;
        self.append_op(
            library_id,
            OpPayload::UpsertAnchor(Box::new(anchor.clone())),
        )?;
        self.append_op(
            library_id,
            OpPayload::UpsertAnnotation(Box::new(ann.clone())),
        )?;

        let card = if let Some(deck_id) = create_flashcard_in_deck {
            let excerpt = quote
                .as_ref()
                .map(|q| q.exact.as_str())
                .filter(|s| !s.is_empty())
                .unwrap_or(&ann.body_md);
            let prompt = if ann.body_md.is_empty() {
                "Recall highlighted passage"
            } else {
                &ann.body_md
            };
            let c = card_from_highlight(deck_id, &anchor.id, prompt, excerpt, target_doc_id);
            self.store.upsert_srs_card(&c)?;
            Some(c)
        } else {
            None
        };
        Ok((anchor, ann, card))
    }

    /// Creates a Sioyek-inspired synchronized Portal connecting two anchors.
    pub fn create_portal(
        &mut self,
        library_id: &str,
        source_anchor_id: EntityId,
        target_anchor_id: EntityId,
        label: String,
        auto_generated: bool,
    ) -> Result<Portal> {
        let portal = Portal {
            id: new_id(),
            library_id: library_id.to_string(),
            source_anchor_id,
            target_anchor_id,
            label,
            auto_generated,
            created_at_ms: now_ms(),
            deleted_hlc: None,
        };
        self.store.upsert_portal(&portal)?;
        Ok(portal)
    }

    /// Creates a vector ink notebook (standalone digital paper or attached to a PDF/EPUB).
    pub fn create_ink_notebook(
        &mut self,
        library_id: &str,
        attached_doc_id: Option<EntityId>,
        title: String,
        paper_mode: PaperMode,
        template: PaperTemplate,
    ) -> Result<InkNotebook> {
        let now = now_ms();
        let nb = InkNotebook {
            id: new_id(),
            library_id: library_id.to_string(),
            attached_doc_id,
            title,
            paper_mode,
            template,
            created_at_ms: now,
            modified_at_ms: now,
            deleted_hlc: None,
        };
        self.store.upsert_notebook(&nb)?;
        Ok(nb)
    }

    /// Records a high-frequency pressure/tilt stylus stroke, optionally applying deterministic
    /// snap-to-shape detection and delta-zstd persistence.
    #[allow(clippy::too_many_arguments)]
    pub fn add_ink_stroke(
        &mut self,
        _library_id: &str,
        notebook_id: &str,
        page_index: u32,
        tool_kind: StrokeTool,
        color_argb: u32,
        base_width: f32,
        points: &[InkPoint],
        snap_shape: bool,
    ) -> Result<(InkStrokeRecord, Option<SnappedShape>)> {
        let snapped = if snap_shape {
            recognize_shape(points)
        } else {
            None
        };
        let encoded = encode_points_zstd(points)?;
        let bbox = compute_bbox(points, base_width);
        let stroke = InkStrokeRecord {
            id: new_id(),
            notebook_id: notebook_id.to_string(),
            page_index,
            layer_id: "default".into(),
            tool_kind,
            color_argb,
            base_width,
            bbox,
            points_zstd: encoded,
            recording_id: None,
            audio_offset_ms: None,
            legacy_isf_blob: None,
            created_at_ms: now_ms(),
            deleted_hlc: None,
        };
        self.store.upsert_ink_stroke(&stroke)?;
        Ok((stroke, snapped))
    }

    /// Saves a Markdown note, extracts `[[wikilinks]]`/`((block-refs))`, updates bidirectional
    /// `graph_edges`, and indexes the note in Tantivy.
    pub fn upsert_note_with_backlinks(
        &mut self,
        library_id: &str,
        attached_doc_id: Option<EntityId>,
        title: String,
        markdown: String,
    ) -> Result<(Note, usize)> {
        let now = now_ms();
        let note = Note {
            id: new_id(),
            library_id: library_id.to_string(),
            attached_doc_id,
            title: title.clone(),
            markdown_cache: markdown.clone(),
            yrs_state: None,
            created_at_ms: now,
            modified_at_ms: now,
            deleted_hlc: None,
        };
        self.store.upsert_note(&note)?;
        let sem = extract_note_semantics(&markdown);
        let edges = build_graph_edges_for_note(library_id, &note.id, &sem);
        let edge_count = edges.len();
        for e in edges {
            self.store.upsert_graph_edge(&e)?;
        }
        self.search.index_chunks(&[IndexableChunk {
            chunk_id: format!("note:{}", note.id),
            doc_id: note.id.clone(),
            library_id: library_id.to_string(),
            doc_kind: "note".into(),
            title,
            authors: String::new(),
            tags: String::new(),
            notes: markdown.clone(),
            body: markdown,
            location: "note".into(),
            year: 0,
        }])?;
        self.append_op(library_id, OpPayload::UpsertNote(Box::new(note.clone())))?;
        Ok((note, edge_count))
    }

    /// Saves an open **`obsidianmd/jsoncanvas` 1.0** Brainstorm board.
    pub fn save_canvas(
        &mut self,
        library_id: &str,
        title: String,
        canvas: &JsonCanvas,
    ) -> Result<CanvasRecord> {
        let blob = serde_json::to_string_pretty(canvas).map_err(|e| AppError::Store(e.into()))?;
        let now = now_ms();
        let rec = CanvasRecord {
            id: new_id(),
            library_id: library_id.to_string(),
            title,
            jsoncanvas_blob: blob,
            created_at_ms: now,
            modified_at_ms: now,
            deleted_hlc: None,
        };
        self.store.upsert_canvas(&rec)?;
        Ok(rec)
    }

    /// Reviews an FSRS-6 spaced-repetition card and logs the review transaction.
    pub fn review_srs_card(
        &mut self,
        card: &mut SrsCard,
        rating: ReviewRating,
        duration_ms: u32,
    ) -> Result<SrsReviewLog> {
        let (updated, log) = self
            .scheduler
            .review_card(card, rating, duration_ms, now_ms())?;
        *card = updated;
        self.store.upsert_srs_card(card)?;
        self.store.insert_srs_review_log(&log)?;
        Ok(log)
    }

    pub fn create_srs_deck(&mut self, library_id: &str, name: String) -> Result<SrsDeck> {
        let deck = SrsDeck {
            id: new_id(),
            library_id: library_id.to_string(),
            name,
            fsrs_params_json: "{}".into(),
            anki_deck_id: None,
            created_at_ms: now_ms(),
            deleted_hlc: None,
        };
        self.store.upsert_srs_deck(&deck)?;
        Ok(deck)
    }

    /// Runs ASReview-inspired ELAS active-learning screening prioritization over a pool of documents.
    pub fn rank_systematic_review(
        &self,
        docs: &[Document],
        labeled_decisions: &[(usize, i8)],
        model: ScreeningModel,
    ) -> ScreeningRankResult {
        let texts: Vec<String> = docs
            .iter()
            .map(|d| format!("{} {}", d.title, d.abstract_text))
            .collect();
        let mut labels = vec![0i8; docs.len()];
        for &(idx, dec) in labeled_decisions {
            if idx < labels.len() {
                labels[idx] = dec;
            }
        }
        let corpus = SparseTfIdfCorpus::build(&texts, true, 10_000);
        rank_active_learning_pool(&corpus, &labels, model, 0, 50)
    }

    /// Builds Qiqqa Expedition upgraded theme clusters (spherical k-means++ + c-TF-IDF labels).
    pub fn build_expedition(&self, docs: &[Document], num_themes: usize) -> Vec<ExpeditionTheme> {
        let texts: Vec<String> = docs
            .iter()
            .map(|d| format!("{} {}", d.title, d.abstract_text))
            .collect();
        build_expedition_themes(&texts, num_themes, 15)
    }

    /// Analyzes the Local Citation Network (PageRank, co-citation, bibliographic coupling, Leiden communities).
    pub fn analyze_citations(
        &self,
        library_id: &str,
        max_pairs: usize,
    ) -> Result<CitationNetworkAnalysis> {
        let edges: Vec<CitationEdge> = self.store.list_citation_edges(library_id)?;
        Ok(analyze_citation_network(&edges, max_pairs))
    }

    /// Builds a Markdown Annotation Report across one or more documents (preserving Qiqqa's `1/30` vertical merge).
    pub fn generate_annotation_report(
        &self,
        title: &str,
        doc_ids: &[String],
    ) -> Result<(Vec<ReportEntry>, String)> {
        let mut pairs = Vec::new();
        for doc_id in doc_ids {
            if let Some(doc) = self.store.get_document(doc_id)? {
                let anns = self.store.list_annotations_for_document(doc_id)?;
                pairs.push((doc, anns));
            }
        }
        let all_entries = build_annotation_report_entries(&pairs);
        let md = render_annotation_report_markdown(title, &all_entries);
        Ok((all_entries, md))
    }

    pub fn build_speedread(&self, text: &str, wpm: u32) -> Vec<SpeedReadFrame> {
        build_speedread_frames(text, wpm, true)
    }

    pub fn plan_tts(&self, text: &str, voice_id: &str, speed: f32) -> Result<Vec<TtsSentencePlan>> {
        Ok(plan_read_aloud(
            text,
            voice_id,
            speed,
            &self.models.cpu_profile(),
        )?)
    }

    pub fn build_typst_manuscript(
        &self,
        title: &str,
        author: &str,
        body_markup: &str,
        bib_filename: &str,
        csl_style: &str,
    ) -> String {
        let authors = vec![author.to_string()];
        generate_typst_manuscript(title, &authors, body_markup, bib_filename, csl_style)
    }

    pub fn build_pandoc_manuscript(
        &self,
        title: &str,
        authors: &[String],
        body_md: &str,
        bib_filename: &str,
        csl_filename: &str,
    ) -> String {
        export_pandoc_markdown(title, authors, body_md, bib_filename, csl_filename)
    }

    pub fn build_latex_manuscript(
        &self,
        title: &str,
        authors: &[String],
        body_md: &str,
        bib_filename: &str,
    ) -> String {
        export_latex_manuscript(title, authors, body_md, bib_filename)
    }

    /// 3-stage offline CPU retrieval + zero-hallucination grounded extractive QA:
    /// Tantivy BM25F -> Static Vector RRF -> CPU Cross-Signal Rerank -> Verbatim Grounded Excerpts.
    pub fn search_and_answer_grounded(
        &self,
        library_id: &str,
        question: &str,
        max_excerpts: usize,
    ) -> Result<(Vec<SearchHit>, Vec<GroundedExcerpt>)> {
        let mut hits = self.search_hybrid(library_id, question, (max_excerpts * 3).max(8))?;
        let cands: Vec<RerankCandidate> = hits
            .iter()
            .map(|h| RerankCandidate {
                id: h.chunk_id.clone(),
                text: format!("{} {}", h.title, h.snippet_html),
                prior_score: h.score,
            })
            .collect();
        let reranked = rerank_passages_cpu(question, &cands, &self.embedder);
        let score_map: HashMap<String, f32> = reranked
            .into_iter()
            .map(|r| (r.id, r.combined_score))
            .collect();
        for h in &mut hits {
            if let Some(&s) = score_map.get(&h.chunk_id) {
                h.score = s;
            }
        }
        hits.sort_by(|a, b| b.score.total_cmp(&a.score));

        let mut passages = Vec::new();
        for h in hits.iter().take(6) {
            if let Ok(Some(doc)) = self.store.get_document(&h.doc_id) {
                let text = if doc.abstract_text.is_empty() {
                    doc.title
                } else {
                    format!("{}. {}", doc.title, doc.abstract_text)
                };
                passages.push((h.doc_id.clone(), h.location.clone(), text));
            }
        }
        let excerpts = grounded_extractive_answer(question, &passages, max_excerpts);
        Ok((hits, excerpts))
    }

    /// Renders a PDF document page from BLAKE3 CAS into a crisp offline SVG page tile.
    pub fn render_pdf_page_svg(
        &self,
        doc_id: &str,
        page_1based: u32,
        dark_mode: bool,
    ) -> Result<String> {
        let doc = self
            .store
            .get_document(doc_id)?
            .ok_or_else(|| AppError::NotFound(format!("document '{doc_id}'")))?;
        let hash = doc
            .content_blake3
            .ok_or_else(|| AppError::NotFound("document has no attached PDF blob".into()))?;
        let bytes = self.cas.get_verified(&hash, "pdf")?;
        Ok(FallbackTileRenderer.render_page_svg(&bytes, page_1based, dark_mode)?)
    }

    /// Exports an `InkNotebook` (all recorded vector ink strokes) into a valid PDF 1.7 file.
    pub fn export_notebook_pdf(
        &self,
        notebook_id: &str,
        title: &str,
        page_count: u32,
    ) -> Result<Vec<u8>> {
        let mut pages = Vec::new();
        for p in 0..page_count.max(1) {
            let strokes = self.store.list_ink_strokes(notebook_id, p)?;
            let mut vec_strokes = Vec::with_capacity(strokes.len());
            for s in strokes {
                if let Ok(pts) = decode_points_zstd(&s.points_zstd) {
                    let r = ((s.color_argb >> 16) & 0xFF) as f32 / 255.0;
                    let g = ((s.color_argb >> 8) & 0xFF) as f32 / 255.0;
                    let b = (s.color_argb & 0xFF) as f32 / 255.0;
                    vec_strokes.push(PdfVectorStroke {
                        rgb: [r, g, b],
                        width_pt: s.base_width,
                        points_pt: pts.into_iter().map(|pt| (pt.x, pt.y)).collect(),
                    });
                }
            }
            pages.push(vec_strokes);
        }
        Ok(export_ink_notebook_pdf(title, 595.0, 842.0, &pages)?)
    }

    /// Formats inline citations & appends a Hayagriva CSL 1.0.2 Bibliography inside a `.docx` file.
    pub fn format_docx_with_csl(
        &self,
        library_id: &str,
        docx_bytes: &[u8],
        citekeys: &[String],
        numeric_style: bool,
    ) -> Result<(Vec<u8>, usize)> {
        let page = self.store.query_documents_keyset(&LibraryQuery {
            library_id: library_id.to_string(),
            limit: 500,
            ..Default::default()
        })?;
        let mut refs = Vec::new();
        for row in page.rows {
            if let Ok(Some(doc)) = self.store.get_document(&row.id) {
                let ck = doc.citekey.clone().unwrap_or_else(|| doc.id.clone());
                refs.push(folio_citations::ScholarlyReference {
                    citekey: ck,
                    entry_type: "article".into(),
                    title: doc.title,
                    authors: doc
                        .authors_display
                        .split(';')
                        .map(|s| s.trim().to_string())
                        .filter(|s| !s.is_empty())
                        .collect(),
                    year: doc.year,
                    venue: doc.venue,
                    doi: doc.doi,
                    ..Default::default()
                });
            }
        }
        let bib_src = export_bibtex(&refs);
        let style_xml = if numeric_style {
            CLEAN_SHEET_NUMERIC_CSL
        } else {
            CLEAN_SHEET_AUTHOR_YEAR_CSL
        };
        let key_refs: Vec<&str> = citekeys.iter().map(String::as_str).collect();
        let (inlines, bib_entries) = render_csl_bibliography(&bib_src, &key_refs, style_xml, &[])?;
        let mut inline_map = HashMap::new();
        for (k, formatted) in citekeys.iter().zip(inlines) {
            inline_map.insert(k.clone(), formatted);
        }
        Ok(process_docx_incite_citations(
            docx_bytes,
            &inline_map,
            &bib_entries,
        )?)
    }

    /// Serves one incoming Local LAN P2P sync peer over TCP.
    pub fn serve_lan_sync_once(
        &self,
        listener: &std::net::TcpListener,
        library_id: &str,
        pairing_code: &str,
    ) -> Result<String> {
        Ok(serve_lan_sync_once(
            listener,
            library_id,
            pairing_code,
            self.clock.device_id(),
            &self.ops,
            &self.cas,
        )?)
    }

    /// Serves an already-accepted LAN P2P peer TCP stream (used by the desktop daemon).
    pub fn serve_lan_sync_stream(
        &self,
        stream: std::net::TcpStream,
        library_id: &str,
        pairing_code: &str,
    ) -> Result<String> {
        Ok(folio_sync::serve_lan_sync_stream(
            stream,
            library_id,
            pairing_code,
            self.clock.device_id(),
            &self.ops,
            &self.cas,
        )?)
    }

    /// This device's id in the op logs (needed for the LAN handshake outside the engine lock).
    pub fn lan_device_id(&self) -> String {
        self.clock.device_id().to_string()
    }

    /// The op-log folder and blob store a LAN peer reads from. Serving a peer from these
    /// needs no engine lock: the files are append-only and readers skip a partial last frame.
    pub fn lan_serve_sources(&self) -> LanServeSources {
        LanServeSources {
            ops: self.ops.clone(),
            cas: self.cas.clone(),
        }
    }

    /// Serves a LAN peer that already passed `folio_sync::lan_server_handshake`.
    pub fn serve_lan_after_handshake(
        &self,
        stream: std::net::TcpStream,
        hello: folio_sync::LanPeerHello,
    ) -> Result<String> {
        Ok(folio_sync::serve_lan_sync_after_handshake(
            stream, hello, &self.ops, &self.cas,
        )?)
    }

    /// Syncs op-logs & requested BLAKE3 CAS blobs from a Local LAN peer over TCP.
    pub fn sync_with_lan_peer(
        &mut self,
        peer_addr: std::net::SocketAddr,
        library_id: &str,
        pairing_code: &str,
        missing_blobs: &[(String, String)],
    ) -> Result<LanSyncSummary> {
        Ok(sync_with_lan_peer(
            peer_addr,
            library_id,
            pairing_code,
            &self.ops,
            &self.store,
            &self.cas,
            &mut self.clock,
            missing_blobs,
        )?)
    }

    /// Migrates a Classic Qiqqa library directory into this Folio Studio library.
    pub fn import_qiqqa(
        &mut self,
        qiqqa_dir: impl AsRef<Path>,
        library_id: &str,
    ) -> Result<QiqqaImportReport> {
        Ok(import_qiqqa_library(
            qiqqa_dir,
            library_id,
            &self.store,
            &self.cas,
        )?)
    }

    /// Migrates a local Zotero directory (`zotero.sqlite` + `storage/`) into this library.
    pub fn import_zotero(
        &mut self,
        zotero_dir: impl AsRef<Path>,
        library_id: &str,
    ) -> Result<ZoteroImportReport> {
        Ok(import_zotero_directory(
            zotero_dir,
            library_id,
            &self.store,
            &self.cas,
        )?)
    }

    /// Replays remote device op-logs synced via Dropbox/iCloud/OneDrive/Syncthing or LAN P2P.
    pub fn sync_replay_ops(&mut self) -> Result<SyncReport> {
        Ok(replay_ops_into_store(
            &self.ops,
            &self.store,
            &mut self.clock,
        )?)
    }

    /// Diagnoses all curated CPU-only Model Packs on disk under `<studio>/models/`.
    pub fn diagnose_model_packs(&self) -> Vec<ModelPackDiagnostic> {
        let cpu = CpuProfile::detect();
        let catalog = curated_model_catalog(&cpu);
        diagnose_installed_packs(&self.root.join("models"), &catalog, &cpu)
    }

    /// Returns the hardware-verified Kokoro-82M precision variant for this machine's CPU.
    pub fn recommended_kokoro_precision(&self) -> folio_ml::KokoroPrecision {
        folio_ml::select_kokoro_variant(&CpuProfile::detect())
    }

    /// Migrates a legacy Classic Qiqqa Microsoft Word `.docx` containing InCite `MERGEFIELD`
    /// instructions into portable `[@citekey]` markers using the library's imported fingerprints.
    pub fn migrate_qiqqa_docx(
        &self,
        library_id: &str,
        docx_bytes: &[u8],
    ) -> Result<(Vec<u8>, DocxInCiteMigrationReport)> {
        let page = self.query_library(&LibraryQuery {
            library_id: library_id.into(),
            limit: 100_000,
            ..Default::default()
        })?;
        let mut fp_map = HashMap::new();
        for row in page.rows {
            if let Ok(Some(doc)) = self.store.get_document(&row.id)
                && let Some(fp) = doc.legacy_qiqqa_fp
            {
                let ck = doc.citekey.unwrap_or(doc.id);
                fp_map.insert(fp, ck);
            }
        }
        Ok(migrate_legacy_qiqqa_docx(docx_bytes, &fp_map)?)
    }

    /// Pushes a card live into local Anki Desktop via AnkiConnect v6 (`127.0.0.1:8765`).
    pub fn push_card_ankiconnect(
        &self,
        addr: std::net::SocketAddr,
        deck_name: &str,
        card: &SrsCard,
    ) -> Result<i64> {
        Ok(folio_srs::push_card_to_ankiconnect(addr, deck_name, card)?)
    }

    /// Bootstraps full hydrated desktop workspace state directly from local SQLite + CAS
    /// for the specified library (or the default library if `None`).
    pub fn bootstrap_state(&mut self) -> Result<StudioBootstrapPayload> {
        self.bootstrap_library_state(None)
    }

    /// Bootstraps hydrated workspace state for `library_id` (or default) alongside all libraries.
    pub fn bootstrap_library_state(
        &mut self,
        library_id: Option<&str>,
    ) -> Result<StudioBootstrapPayload> {
        let default_lib = self.ensure_default_library()?;
        let libraries = self.store.list_libraries()?;
        let lib = library_id
            .and_then(|id| libraries.iter().find(|l| l.id == id).cloned())
            .unwrap_or(default_lib);
        let nb = self.ensure_default_notebook(&lib.id)?;
        let page = self.query_library(&LibraryQuery {
            library_id: lib.id.clone(),
            limit: 500,
            ..Default::default()
        })?;
        let mut documents = Vec::with_capacity(page.rows.len());
        for row in page.rows {
            if let Ok(Some(doc)) = self.store.get_document(&row.id) {
                let tags = self.store.list_document_tags(&doc.id).unwrap_or_default();
                documents.push(HydratedDocSummary {
                    document: doc,
                    tags,
                });
            }
        }
        let notes = self.store.list_notes(&lib.id)?;
        let canvases = self.store.list_canvases(&lib.id)?;
        let due_cards = self.store.list_all_srs_cards(200)?;
        let notebooks = self.store.list_notebooks(&lib.id)?;
        let ink_strokes = self.list_decoded_ink_strokes(&nb.id, 0)?;
        let audio_recordings = self.store.list_audio_recordings(&lib.id)?;
        let model_packs = self.diagnose_model_packs();
        let overview = self.overview()?;

        Ok(StudioBootstrapPayload {
            overview,
            libraries,
            active_library_id: lib.id,
            default_notebook_id: nb.id,
            documents,
            notes,
            canvases,
            due_cards,
            notebooks,
            ink_strokes,
            watch_folders: lib.watch_folders,
            model_packs,
            audio_recordings,
        })
    }

    /// Ingests a local PDF or EPUB file path from disk into CAS, SQLite, Tantivy & CRDT op-log.
    pub fn ingest_local_file(
        &mut self,
        library_id: &str,
        path: impl AsRef<Path>,
        tags: &[String],
    ) -> Result<IngestOutcome> {
        let p = path.as_ref();
        let bytes = fs::read(p)?;
        let fname = p
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("document.pdf");
        self.ingest_document_bytes(library_id, fname, &bytes, tags)
    }

    /// Updates user reading stage, star rating, favourite flag, and optional tags on a document.
    pub fn update_document_meta(
        &mut self,
        doc_id: &str,
        reading_stage: &str,
        rating: u8,
        is_favourite: bool,
        add_tags: &[String],
    ) -> Result<Document> {
        self.store.update_document_reading_meta(
            doc_id,
            reading_stage,
            rating,
            is_favourite,
            now_ms(),
        )?;
        let doc = self
            .store
            .get_document(doc_id)?
            .ok_or_else(|| AppError::NotFound(format!("document {doc_id}")))?;
        for t in add_tags {
            let trimmed = t.trim();
            if !trimmed.is_empty() {
                self.store.add_document_tag(
                    &doc.library_id,
                    doc_id,
                    trimmed,
                    TagKind::Manual,
                    1.0,
                )?;
            }
        }
        let _ = self.append_op(
            &doc.library_id,
            OpPayload::UpsertDocument(Box::new(doc.clone())),
        );
        Ok(doc)
    }

    /// Persists edited bibliographic metadata (Title, Authors, Year, Venue, DOI, CiteKey, Abstract, BibTeX)
    /// into SQLite WAL, Tantivy BM25F search index, and the local CRDT op-log.
    #[allow(clippy::too_many_arguments)]
    pub fn update_document_bibliographic_fields(
        &mut self,
        doc_id: &str,
        title: &str,
        authors_display: &str,
        year: Option<i32>,
        venue: &str,
        doi: Option<String>,
        citekey: Option<String>,
        abstract_text: &str,
        bibtex_raw: Option<&str>,
    ) -> Result<Document> {
        let mut doc = self
            .store
            .get_document(doc_id)?
            .ok_or_else(|| AppError::NotFound(format!("document {doc_id}")))?;
        if !title.trim().is_empty() {
            doc.title = title.trim().to_string();
        }
        doc.authors_display = authors_display.trim().to_string();
        doc.year = year;
        doc.venue = venue.trim().to_string();
        doc.doi = doi.map(|d| d.trim().to_string()).filter(|d| !d.is_empty());
        if let Some(ck) = citekey
            .map(|c| c.trim().to_string())
            .filter(|c| !c.is_empty())
        {
            doc.citekey = Some(ck);
        }
        doc.abstract_text = abstract_text.to_string();
        if let Some(bib) = bibtex_raw.map(str::trim).filter(|b| !b.is_empty()) {
            doc.bibtex_raw = bib.to_string();
        }
        doc.modified_at_ms = now_ms();
        self.store.upsert_document(&doc)?;
        let _ = self.index_document_for_search(&doc, &doc.abstract_text);
        let _ = self.append_op(
            &doc.library_id,
            OpPayload::UpsertDocument(Box::new(doc.clone())),
        );
        Ok(doc)
    }

    /// Marks a scanned PDF document as OCR-completed and indexes the newly recognized OCR text in Tantivy.
    pub fn mark_document_ocr_complete(
        &mut self,
        doc_id: &str,
        extracted_text: &str,
    ) -> Result<Document> {
        let mut doc = self
            .store
            .get_document(doc_id)?
            .ok_or_else(|| AppError::NotFound(format!("document {doc_id}")))?;
        doc.ocr_status = OcrStatus::OcrDone;
        if doc.abstract_text.trim().is_empty() && !extracted_text.trim().is_empty() {
            doc.abstract_text = extracted_text
                .chars()
                .take(600)
                .collect::<String>()
                .trim()
                .to_string();
        }
        doc.modified_at_ms = now_ms();
        self.store.upsert_document(&doc)?;
        let combined = format!("{}\n{}", doc.abstract_text, extracted_text);
        let _ = self.index_document_for_search(&doc, &combined);
        let _ = self.append_op(
            &doc.library_id,
            OpPayload::UpsertDocument(Box::new(doc.clone())),
        );
        Ok(doc)
    }

    /// Fetches full document details including annotations, portals, tags, PDF smart jumps, and EPUB spine.
    pub fn get_document_detail(&self, doc_id: &str) -> Result<Option<DocumentDetailPayload>> {
        let Some(doc) = self.store.get_document(doc_id)? else {
            return Ok(None);
        };
        let tags = self.store.list_document_tags(doc_id)?;
        let annotations = self.store.list_annotations_for_document(doc_id)?;
        let portals = self.store.list_portals_for_document(doc_id)?;
        let mut epub_chapters = Vec::new();
        let mut smart_jumps = Vec::new();
        if matches!(doc.doc_kind, DocKind::EpubReflow | DocKind::EpubFixed)
            && let Some(hash) = &doc.content_blake3
            && let Ok(raw) = self.cas.get_verified(hash, "epub")
            && let Ok(parsed) = parse_epub_bytes(&raw)
        {
            for ch in parsed.chapters {
                let step = (ch.spine_index + 1) * 2;
                epub_chapters.push(EpubChapterView {
                    spine_index: ch.spine_index,
                    href: ch.href,
                    title: ch
                        .title
                        .unwrap_or_else(|| format!("Chapter {}", ch.spine_index + 1)),
                    plain_text: ch.plain_text,
                    cfi_prefix: format!("/6/{step}!"),
                });
            }
        } else if doc.doc_kind == DocKind::Pdf
            && let Some(hash) = &doc.content_blake3
            && let Ok(raw) = self.cas.get_verified(hash, "pdf")
            && let Ok(extracted) = extract_pdf_from_bytes(&raw)
        {
            smart_jumps = detect_smart_jump_links(&extracted.pages);
        }
        Ok(Some(DocumentDetailPayload {
            document: doc,
            tags,
            annotations,
            portals,
            epub_chapters,
            smart_jumps,
        }))
    }

    /// Persists a PDF region or EPUB CFI highlight / sticky margin note into SQLite + op-log.
    #[allow(clippy::too_many_arguments)]
    pub fn add_document_annotation(
        &mut self,
        doc_id: &str,
        kind: AnnotationKind,
        page_1based: Option<u32>,
        epub_cfi: Option<String>,
        quote: String,
        comment: String,
        color_argb: u32,
    ) -> Result<Annotation> {
        let doc = self
            .store
            .get_document(doc_id)?
            .ok_or_else(|| AppError::NotFound(format!("document {doc_id}")))?;
        let ts = now_ms();
        let locator = if let Some(cfi) = epub_cfi {
            AnchorLocator::EpubCfi {
                cfi,
                spine_idx: page_1based.unwrap_or(0),
            }
        } else {
            AnchorLocator::PdfRegion {
                page: page_1based.unwrap_or(1),
                quads: vec![NormRect::new(0.1, 0.2, 0.7, 0.04)],
                rotation: 0,
            }
        };
        let quote_sel = if quote.trim().is_empty() {
            None
        } else {
            Some(TextQuoteSelector {
                exact: quote,
                prefix: String::new(),
                suffix: String::new(),
            })
        };
        let anchor = Anchor {
            id: new_id(),
            library_id: doc.library_id.clone(),
            target_id: doc.id.clone(),
            locator,
            quote: quote_sel,
            created_at_ms: ts,
            deleted_hlc: None,
        };
        self.store.upsert_anchor(&anchor)?;
        let ann = Annotation {
            id: new_id(),
            library_id: doc.library_id.clone(),
            anchor_id: anchor.id.clone(),
            ann_kind: kind,
            color_argb,
            body_md: comment,
            tags: Vec::new(),
            rating: 0,
            follow_up_ms: None,
            suppress_in_report: false,
            legacy_pdf_native: false,
            created_at_ms: ts,
            modified_at_ms: ts,
            deleted_hlc: None,
        };
        self.store.upsert_annotation(&ann)?;
        self.append_op(&doc.library_id, OpPayload::UpsertAnchor(Box::new(anchor)))?;
        self.append_op(
            &doc.library_id,
            OpPayload::UpsertAnnotation(Box::new(ann.clone())),
        )?;
        Ok(ann)
    }

    /// Persists a Markdown note and refreshes its bidirectional `[[wikilink]]` graph edges.
    pub fn save_note_markdown(
        &mut self,
        note_id: Option<&str>,
        library_id: &str,
        title: &str,
        markdown: &str,
    ) -> Result<Note> {
        let ts = now_ms();
        let note = Note {
            id: note_id.map(String::from).unwrap_or_else(new_id),
            library_id: library_id.to_string(),
            attached_doc_id: None,
            title: title.to_string(),
            markdown_cache: markdown.to_string(),
            yrs_state: None,
            created_at_ms: ts,
            modified_at_ms: ts,
            deleted_hlc: None,
        };
        self.store.upsert_note(&note)?;
        let sem = extract_note_semantics(markdown);
        let edges = build_graph_edges_for_note(library_id, &note.id, &sem);
        for edge in edges {
            let _ = self.store.upsert_graph_edge(&edge);
        }
        self.append_op(library_id, OpPayload::UpsertNote(Box::new(note.clone())))?;
        Ok(note)
    }

    /// Persists a Brainstorm `obsidianmd/jsoncanvas` 1.0 canvas board into SQLite + op-log.
    pub fn save_canvas_json(
        &mut self,
        canvas_id: Option<&str>,
        library_id: &str,
        title: &str,
        jsoncanvas_str: &str,
    ) -> Result<CanvasRecord> {
        let ts = now_ms();
        let rec = CanvasRecord {
            id: canvas_id.map(String::from).unwrap_or_else(new_id),
            library_id: library_id.to_string(),
            title: title.to_string(),
            jsoncanvas_blob: jsoncanvas_str.to_string(),
            created_at_ms: ts,
            modified_at_ms: ts,
            deleted_hlc: None,
        };
        self.store.upsert_canvas(&rec)?;
        self.append_op(library_id, OpPayload::UpsertCanvas(Box::new(rec.clone())))?;
        Ok(rec)
    }

    /// Ensures a default digital-paper InkNotebook exists for `library_id`.
    pub fn ensure_default_notebook(&mut self, library_id: &str) -> Result<InkNotebook> {
        let existing = self.store.list_notebooks(library_id)?;
        if let Some(first) = existing.into_iter().next() {
            return Ok(first);
        }
        let ts = now_ms();
        let nb = InkNotebook {
            id: new_id(),
            library_id: library_id.to_string(),
            attached_doc_id: None,
            title: "Research Scratchpad".into(),
            paper_mode: PaperMode::Fixed,
            template: PaperTemplate::default(),
            created_at_ms: ts,
            modified_at_ms: ts,
            deleted_hlc: None,
        };
        self.store.upsert_notebook(&nb)?;
        Ok(nb)
    }

    /// Lists and decompresses persisted vector ink strokes on a notebook page.
    pub fn list_decoded_ink_strokes(
        &self,
        notebook_id: &str,
        page_index: u32,
    ) -> Result<Vec<DecodedInkStroke>> {
        let raw = self.store.list_ink_strokes(notebook_id, page_index)?;
        let mut out = Vec::with_capacity(raw.len());
        for s in raw {
            let points = decode_points_zstd(&s.points_zstd).unwrap_or_default();
            out.push(DecodedInkStroke {
                id: s.id,
                notebook_id: s.notebook_id,
                page_index: s.page_index,
                layer_id: s.layer_id,
                tool_kind: s.tool_kind,
                color_argb: s.color_argb,
                base_width: s.base_width,
                audio_offset_ms: s.audio_offset_ms,
                points,
            });
        }
        Ok(out)
    }

    /// Encodes (`zstd`) and persists a vector ink stroke directly into SQLite.
    #[allow(clippy::too_many_arguments)]
    pub fn save_ink_stroke_points(
        &mut self,
        _library_id: &str,
        notebook_id: &str,
        page_index: u32,
        layer_id: &str,
        tool: StrokeTool,
        color_argb: u32,
        base_width: f32,
        audio_offset_ms: Option<i64>,
        points: &[InkPoint],
    ) -> Result<DecodedInkStroke> {
        let encoded = encode_points_zstd(points)?;
        let bbox = compute_bbox(points, base_width);
        let rec = InkStrokeRecord {
            id: new_id(),
            notebook_id: notebook_id.to_string(),
            page_index,
            layer_id: layer_id.to_string(),
            tool_kind: tool,
            color_argb,
            base_width,
            bbox,
            points_zstd: encoded,
            recording_id: None,
            audio_offset_ms,
            legacy_isf_blob: None,
            created_at_ms: now_ms(),
            deleted_hlc: None,
        };
        self.store.upsert_ink_stroke(&rec)?;
        Ok(DecodedInkStroke {
            id: rec.id,
            notebook_id: rec.notebook_id,
            page_index: rec.page_index,
            layer_id: rec.layer_id,
            tool_kind: rec.tool_kind,
            color_argb: rec.color_argb,
            base_width: rec.base_width,
            audio_offset_ms: rec.audio_offset_ms,
            points: points.to_vec(),
        })
    }

    /// Soft-deletes a persisted ink stroke by ID.
    pub fn delete_ink_stroke(&mut self, stroke_id: &str) -> Result<()> {
        let hlc = self.clock.tick().to_sortable_string();
        self.store.soft_delete_ink_stroke(stroke_id, &hlc)?;
        Ok(())
    }

    /// Persists a recorded audio lecture clip (`.webm` / `.wav`) in immutable BLAKE3 CAS + SQLite.
    pub fn save_audio_recording_bytes(
        &mut self,
        library_id: &str,
        ext: &str,
        bytes: &[u8],
        duration_ms: u64,
    ) -> Result<folio_model::AudioRecording> {
        let (hash, _) = self.cas.put_bytes(bytes, ext)?;
        let rec = folio_model::AudioRecording {
            id: new_id(),
            library_id: library_id.to_string(),
            blob_blake3: hash,
            duration_ms,
            transcript_json: None,
            created_at_ms: now_ms(),
            deleted_hlc: None,
        };
        self.store.upsert_audio_recording(&rec)?;
        Ok(rec)
    }

    /// Creates and persists a new FSRS flashcard directly from a UI highlight or selection.
    pub fn create_flashcard_simple(
        &mut self,
        library_id: &str,
        source_anchor_id: Option<String>,
        front: &str,
        back: &str,
        kind: folio_model::CardKind,
    ) -> Result<SrsCard> {
        let deck_id = format!("deck-{library_id}");
        let ts = now_ms();
        self.store.upsert_srs_deck(&SrsDeck {
            id: deck_id.clone(),
            library_id: library_id.to_string(),
            name: "Folio Research Deck".into(),
            fsrs_params_json: "{}".into(),
            anki_deck_id: None,
            created_at_ms: ts,
            deleted_hlc: None,
        })?;
        let card = SrsCard {
            id: new_id(),
            deck_id,
            source_anchor_id,
            card_kind: kind,
            front_md: front.to_string(),
            back_md: back.to_string(),
            occlusion_json: None,
            state: 0,
            stability: 0.0,
            difficulty: 0.0,
            due_at_ms: ts,
            last_review_ms: None,
            reps: 0,
            lapses: 0,
            suspended: false,
            anki_guid: None,
            deleted_hlc: None,
        };
        self.store.upsert_srs_card(&card)?;
        self.append_op(library_id, OpPayload::UpsertSrsCard(Box::new(card.clone())))?;
        Ok(card)
    }

    /// Exports all due/active FSRS flashcards into standard Anki `.apkg` archive bytes.
    pub fn export_library_apkg(&self, deck_name: &str) -> Result<Vec<u8>> {
        let cards = self.store.list_all_srs_cards(50_000)?;
        Ok(folio_srs::export_cards_to_apkg_bytes(deck_name, &cards)?)
    }

    /// Persists a Watch Folder specification onto `library_id` and returns the updated list.
    pub fn add_watch_folder(
        &mut self,
        library_id: &str,
        spec: WatchFolderSpec,
    ) -> Result<Vec<WatchFolderSpec>> {
        let libs = self.store.list_libraries()?;
        let mut lib = libs
            .into_iter()
            .find(|l| l.id == library_id)
            .ok_or_else(|| AppError::NotFound(format!("library {library_id}")))?;
        if !lib.watch_folders.iter().any(|w| w.path == spec.path) {
            lib.watch_folders.push(spec);
            self.store.upsert_library(&lib)?;
        }
        Ok(lib.watch_folders)
    }

    /// Scans every Watch Folder registered on `library_id` and returns total newly ingested docs.
    pub fn scan_all_watch_folders(&mut self, library_id: &str) -> Result<usize> {
        let libs = self.store.list_libraries()?;
        let Some(lib) = libs.into_iter().find(|l| l.id == library_id) else {
            return Ok(0);
        };
        let mut newly_added = 0usize;
        for spec in &lib.watch_folders {
            if Path::new(&spec.path).is_dir()
                && let Ok(outcomes) = self.scan_watch_folder(library_id, spec)
            {
                for o in outcomes {
                    if !o.was_exact_duplicate {
                        newly_added += 1;
                    }
                }
            }
        }
        Ok(newly_added)
    }

    /// Creates a Classic Qiqqa-style Vanilla Reference (bibliography record without a PDF/EPUB).
    #[allow(clippy::too_many_arguments)]
    pub fn create_vanilla_reference(
        &mut self,
        library_id: &str,
        title: &str,
        authors: &str,
        year: Option<i32>,
        venue: &str,
        doi: Option<String>,
        bibtex_raw: &str,
    ) -> Result<Document> {
        self.create_vanilla_reference_with_abstract(
            library_id, title, authors, year, venue, doi, bibtex_raw, None,
        )
    }

    /// Creates a Vanilla Reference carrying an optional cleaned abstract (e.g. from Crossref Journal Watch).
    #[allow(clippy::too_many_arguments)]
    pub fn create_vanilla_reference_with_abstract(
        &mut self,
        library_id: &str,
        title: &str,
        authors: &str,
        year: Option<i32>,
        venue: &str,
        doi: Option<String>,
        bibtex_raw: &str,
        abstract_text: Option<&str>,
    ) -> Result<Document> {
        let mut doc = folio_ingest::create_vanilla_reference(
            &self.store,
            library_id,
            title,
            authors,
            year,
            bibtex_raw,
        )?;
        doc.venue = venue.to_string();
        doc.doi = doi;
        if let Some(abs) = abstract_text
            && !abs.trim().is_empty()
        {
            doc.abstract_text = abs.trim().to_string();
        }
        let first_author = authors
            .split([',', ';', ' '])
            .find(|s| !s.trim().is_empty())
            .unwrap_or("ref")
            .to_lowercase();
        let first_word = title
            .split(|c: char| !c.is_alphanumeric())
            .find(|s| s.len() > 3)
            .unwrap_or("study")
            .to_lowercase();
        doc.citekey = Some(format!(
            "{}{}{}",
            first_author,
            year.unwrap_or(2026),
            first_word
        ));
        self.store.upsert_document(&doc)?;
        self.append_op(library_id, OpPayload::UpsertDocument(Box::new(doc.clone())))?;
        Ok(doc)
    }

    /// Live online scholarly metadata enrichment (Crossref → OpenAlex → Semantic Scholar / arXiv)
    /// updating an existing document or creating a new Vanilla Reference + citation graph edges.
    pub fn enrich_document_by_identifier(
        &mut self,
        library_id: &str,
        doc_id: Option<&str>,
        identifier: &str,
    ) -> Result<Document> {
        let (sref, cited_refs) = folio_citations::enrich_reference_online(identifier)?;
        let ts = now_ms();
        let mut doc = if let Some(id) = doc_id
            && let Some(existing) = self.store.get_document(id)?
        {
            existing
        } else {
            Document::new_minimal(library_id, DocKind::Vanilla, sref.title.clone())
        };

        if !sref.title.is_empty() {
            doc.title = sref.title.clone();
        }
        if !sref.authors.is_empty() {
            doc.authors_display = sref.authors.join("; ");
        }
        if sref.year.is_some() {
            doc.year = sref.year;
        }
        if !sref.venue.is_empty() {
            doc.venue = sref.venue.clone();
        }
        if sref.doi.is_some() {
            doc.doi = sref.doi.clone();
        }
        if sref.arxiv_id.is_some() {
            doc.arxiv_id = sref.arxiv_id.clone();
        }
        if let Some(abs) = &sref.abstract_text
            && !abs.is_empty()
        {
            doc.abstract_text = abs.clone();
        }
        doc.citekey = Some(sref.citekey.clone());
        doc.bibtex_raw = export_bibtex(std::slice::from_ref(&sref));
        doc.csl_json = folio_citations::to_csl_json(&sref);
        doc.modified_at_ms = ts;

        self.store.upsert_document(&doc)?;
        let src_key = doc.doi.clone().unwrap_or_else(|| doc.id.clone());
        for target_doi in cited_refs.into_iter().take(100) {
            let _ = self.store.upsert_citation_edge(&CitationEdge {
                library_id: library_id.to_string(),
                citing_work_key: src_key.clone(),
                cited_work_key: target_doi,
                source_api: "crossref_openalex".into(),
            });
        }
        self.append_op(library_id, OpPayload::UpsertDocument(Box::new(doc.clone())))?;
        Ok(doc)
    }

    /// Exports all documents in `library_id` as a clean BibTeX/BibLaTeX bibliography string.
    pub fn export_library_bibtex(&self, library_id: &str) -> Result<String> {
        let page = self.query_library(&LibraryQuery {
            library_id: library_id.into(),
            limit: 100_000,
            ..Default::default()
        })?;
        let mut refs = Vec::new();
        for row in page.rows {
            if let Ok(Some(doc)) = self.store.get_document(&row.id) {
                refs.push(folio_citations::ScholarlyReference {
                    citekey: doc.citekey.unwrap_or(doc.id),
                    entry_type: "article".into(),
                    title: doc.title,
                    authors: doc
                        .authors_display
                        .split(';')
                        .map(|s| s.trim().to_string())
                        .filter(|s| !s.is_empty())
                        .collect(),
                    year: doc.year,
                    venue: doc.venue,
                    doi: doc.doi,
                    arxiv_id: doc.arxiv_id,
                    ..Default::default()
                });
            }
        }
        Ok(export_bibtex(&refs))
    }

    /// Compiles a Typst manuscript directly in-process (pure Rust `typst` v0.15) using the
    /// live SQLite library's generated `library.bib`, returning crisp SVG pages + base64 PDF!
    pub fn compile_typst_for_library(
        &self,
        library_id: &str,
        typst_source: &str,
    ) -> Result<CompiledTypstView> {
        use base64::Engine as _;

        let bib = self.export_library_bibtex(library_id)?;
        let mut vfiles = HashMap::new();
        vfiles.insert("library.bib".into(), bib.into_bytes());
        let out = folio_publish::compile_typst_to_svg_and_pdf(typst_source, vfiles)
            .map_err(AppError::Publish)?;
        Ok(CompiledTypstView {
            page_count: out.page_count,
            svg_pages: out.svg_pages,
            pdf_base64: base64::engine::general_purpose::STANDARD.encode(&out.pdf_bytes),
            warnings: out.warnings,
        })
    }

    /// Synthesizes offline 24 kHz playable WAV audio + MIT IPA phonemes + synced word timing cues.
    pub fn synthesize_read_aloud_audio(
        &self,
        text: &str,
        voice_id: &str,
        speed: f32,
    ) -> Result<SynthesizedAudioView> {
        use base64::Engine as _;

        let plans = self.plan_tts(text, voice_id, speed)?;
        let ipa = folio_speech::text_to_ipa_phonemes(text);
        let wav = folio_speech::synthesize_offline_prosody_wav(text, speed);
        let word_cues: Vec<folio_speech::WordTimingCue> =
            plans.into_iter().flat_map(|p| p.word_cues).collect();
        Ok(SynthesizedAudioView {
            wav_base64: base64::engine::general_purpose::STANDARD.encode(&wav),
            ipa_phonemes: ipa,
            word_cues,
        })
    }

    /// Downloads & BLAKE3-verifies a curated MIT/Apache-2.0 CPU Model Pack into `<studio>/models/`.
    pub fn download_model_pack_by_id(
        &self,
        pack_id: &str,
        url: &str,
    ) -> Result<folio_ml::ModelPackInstallReceipt> {
        let cpu = CpuProfile::detect();
        let pack = curated_model_catalog(&cpu)
            .into_iter()
            .find(|p| p.id == pack_id)
            .ok_or_else(|| AppError::NotFound(format!("model pack {pack_id}")))?;
        Ok(folio_ml::download_and_verify_model_pack(
            &self.root.join("models"),
            url,
            &pack,
            |_, _| {},
        )?)
    }

    /// Uninstalls a downloaded CPU Model Pack from `<studio>/models/`.
    pub fn uninstall_model_pack_by_id(&self, pack_id: &str) -> Result<bool> {
        let cpu = CpuProfile::detect();
        let pack = curated_model_catalog(&cpu)
            .into_iter()
            .find(|p| p.id == pack_id)
            .ok_or_else(|| AppError::NotFound(format!("model pack {pack_id}")))?;
        Ok(folio_ml::uninstall_model_pack(
            &self.root.join("models"),
            &pack,
        )?)
    }

    /// Attaches a real PDF or EPUB file to an existing Vanilla Reference in place (preserving its
    /// UUIDv7 ID, annotations, notes, portals, and flashcards) and indexes the full text!
    pub fn attach_file_to_vanilla_doc(
        &mut self,
        doc_id: &str,
        file_path: impl AsRef<Path>,
    ) -> Result<Document> {
        let p = file_path.as_ref();
        let bytes = fs::read(p)?;
        let fname = p
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("attachment.pdf");
        let mut doc =
            folio_ingest::attach_file_to_vanilla(&self.store, &self.cas, doc_id, fname, &bytes)?;
        let mut full_text = String::new();
        if doc.doc_kind == DocKind::Pdf {
            if let Ok(ext) = extract_pdf_from_bytes(&bytes) {
                doc.page_or_spine_cnt = ext.page_count;
                full_text = ext
                    .pages
                    .iter()
                    .map(|pg| pg.text.as_str())
                    .collect::<Vec<_>>()
                    .join("\n");
            }
        } else if matches!(doc.doc_kind, DocKind::EpubReflow | DocKind::EpubFixed)
            && let Ok(parsed) = parse_epub_bytes(&bytes)
        {
            doc.doc_kind = parsed.doc_kind;
            doc.page_or_spine_cnt = parsed.chapters.len() as u32;
            full_text = parsed
                .chapters
                .iter()
                .map(|c| c.plain_text.as_str())
                .collect::<Vec<_>>()
                .join("\n");
        }
        self.store.upsert_document(&doc)?;
        let _ = self.index_document_for_search(&doc, &full_text);
        self.append_op(
            &doc.library_id,
            OpPayload::UpsertDocument(Box::new(doc.clone())),
        )?;
        Ok(doc)
    }

    /// Soft-deletes a document via HLC tombstone so cloud-folder sync stays conflict-free.
    pub fn soft_delete_document(&mut self, doc_id: &str) -> Result<()> {
        let Some(doc) = self.store.get_document(doc_id)? else {
            return Ok(());
        };
        let hlc = self.clock.tick().to_sortable_string();
        self.store.soft_delete_document(doc_id, &hlc)?;
        self.append_op(
            &doc.library_id,
            OpPayload::SoftDeleteDocument {
                doc_id: doc_id.to_string(),
            },
        )?;
        Ok(())
    }

    /// Imports BibTeX (`.bib`) or RIS (`.ris`) bibliography entries into `library_id` as indexed
    /// documents (with JabRef citekeys and CSL-JSON metadata).
    pub fn import_bibliography_text(
        &mut self,
        library_id: &str,
        filename: &str,
        raw_text: &str,
    ) -> Result<Vec<Document>> {
        let is_ris = filename.to_ascii_lowercase().ends_with(".ris")
            || raw_text.trim_start().starts_with("TY  -");
        let refs = if is_ris {
            folio_citations::parse_ris(raw_text)
        } else {
            folio_citations::parse_bibtex_entries(raw_text)?
        };
        let mut imported = Vec::with_capacity(refs.len());
        let ts = now_ms();
        for r in refs {
            let title = if r.title.trim().is_empty() {
                format!("Untitled ({})", r.citekey)
            } else {
                r.title.clone()
            };
            let mut doc = Document::new_minimal(library_id, DocKind::Vanilla, title);
            doc.authors_display = r.authors.join("; ");
            doc.year = r.year;
            doc.venue = r.venue.clone();
            doc.doi = r.doi.clone();
            doc.arxiv_id = r.arxiv_id.clone();
            doc.abstract_text = r.abstract_text.clone().unwrap_or_default();
            doc.citekey = Some(r.citekey.clone());
            doc.bibtex_raw = export_bibtex(std::slice::from_ref(&r));
            doc.csl_json = folio_citations::to_csl_json(&r);
            doc.simhash64 = Some(folio_ingest::compute_text_simhash(
                &doc.title,
                &doc.authors_display,
            ));
            doc.modified_at_ms = ts;
            self.store.upsert_document(&doc)?;
            let _ = self.index_document_for_search(&doc, &doc.abstract_text);
            let _ = self.append_op(library_id, OpPayload::UpsertDocument(Box::new(doc.clone())));
            imported.push(doc);
        }
        Ok(imported)
    }

    /// Exports all documents in `library_id` as standard RIS (`.ris`) text.
    pub fn export_library_ris(&self, library_id: &str) -> Result<String> {
        let refs = self.collect_library_references(library_id)?;
        Ok(folio_citations::export_ris(&refs))
    }

    fn collect_library_references(
        &self,
        library_id: &str,
    ) -> Result<Vec<folio_citations::ScholarlyReference>> {
        let page = self.query_library(&LibraryQuery {
            library_id: library_id.into(),
            limit: 100_000,
            ..Default::default()
        })?;
        let mut refs = Vec::new();
        for row in page.rows {
            if let Ok(Some(doc)) = self.store.get_document(&row.id) {
                refs.push(folio_citations::ScholarlyReference {
                    citekey: doc.citekey.unwrap_or(doc.id),
                    entry_type: "article".into(),
                    title: doc.title,
                    authors: doc
                        .authors_display
                        .split(';')
                        .map(|s| s.trim().to_string())
                        .filter(|s| !s.is_empty())
                        .collect(),
                    year: doc.year,
                    venue: doc.venue,
                    doi: doc.doi,
                    arxiv_id: doc.arxiv_id,
                    abstract_text: if doc.abstract_text.is_empty() {
                        None
                    } else {
                        Some(doc.abstract_text)
                    },
                    ..Default::default()
                });
            }
        }
        Ok(refs)
    }

    /// Audits `library_id` for exact (BLAKE3 / DOI / normalized title) and near (64-bit SimHash
    /// LSH Hamming distance <= 3) duplicate document clusters.
    pub fn find_duplicate_clusters(&self, library_id: &str) -> Result<Vec<DuplicateCluster>> {
        let page = self.query_library(&LibraryQuery {
            library_id: library_id.into(),
            limit: 10_000,
            ..Default::default()
        })?;
        let mut docs = Vec::with_capacity(page.rows.len());
        for row in page.rows {
            if let Ok(Some(d)) = self.store.get_document(&row.id) {
                docs.push(d);
            }
        }

        let mut seen_pairs: std::collections::HashSet<(String, String)> =
            std::collections::HashSet::new();
        let mut clusters = Vec::new();

        for d in &docs {
            if let Some(sh) = d.simhash64
                && let Ok(matches) =
                    self.store
                        .find_simhash_near_duplicates(library_id, sh, 3, Some(&d.id))
            {
                for (other_id, dist) in matches {
                    let key = if d.id < other_id {
                        (d.id.clone(), other_id.clone())
                    } else {
                        (other_id.clone(), d.id.clone())
                    };
                    if seen_pairs.insert(key)
                        && let Ok(Some(other)) = self.store.get_document(&other_id)
                    {
                        clusters.push(DuplicateCluster {
                            reason: if dist == 0 {
                                "Exact SimHash match".into()
                            } else {
                                format!("Near-duplicate (SimHash Hamming={dist})")
                            },
                            primary_id: d.id.clone(),
                            primary_title: d.title.clone(),
                            duplicate_id: other.id,
                            duplicate_title: other.title,
                            hamming_distance: dist,
                        });
                    }
                }
            }
        }

        // Also flag identical normalized DOIs
        let mut by_doi: HashMap<String, &Document> = HashMap::new();
        for d in &docs {
            if let Some(doi) = &d.doi {
                let norm = doi.trim().to_lowercase();
                if norm.is_empty() {
                    continue;
                }
                if let Some(prev) = by_doi.get(&norm) {
                    let key = if prev.id < d.id {
                        (prev.id.clone(), d.id.clone())
                    } else {
                        (d.id.clone(), prev.id.clone())
                    };
                    if seen_pairs.insert(key) {
                        clusters.push(DuplicateCluster {
                            reason: format!("Duplicate DOI ({norm})"),
                            primary_id: prev.id.clone(),
                            primary_title: prev.title.clone(),
                            duplicate_id: d.id.clone(),
                            duplicate_title: d.title.clone(),
                            hamming_distance: 0,
                        });
                    }
                } else {
                    by_doi.insert(norm, d);
                }
            }
        }
        Ok(clusters)
    }

    /// Pins a synchronized Sioyek Portal linking `source_page` -> `target_page` on `doc_id`.
    pub fn pin_document_portal(
        &mut self,
        library_id: &str,
        doc_id: &str,
        source_page: u32,
        target_page: u32,
        label: String,
    ) -> Result<Portal> {
        let ts = now_ms();
        let src_anchor = Anchor {
            id: new_id(),
            library_id: library_id.to_string(),
            target_id: doc_id.to_string(),
            locator: AnchorLocator::PdfRegion {
                page: source_page,
                quads: vec![NormRect::new(0.05, 0.05, 0.9, 0.9)],
                rotation: 0,
            },
            quote: None,
            created_at_ms: ts,
            deleted_hlc: None,
        };
        let dst_anchor = Anchor {
            id: new_id(),
            library_id: library_id.to_string(),
            target_id: doc_id.to_string(),
            locator: AnchorLocator::PdfRegion {
                page: target_page,
                quads: vec![NormRect::new(0.05, 0.05, 0.9, 0.9)],
                rotation: 0,
            },
            quote: None,
            created_at_ms: ts,
            deleted_hlc: None,
        };
        self.store.upsert_anchor(&src_anchor)?;
        self.store.upsert_anchor(&dst_anchor)?;
        let portal = self.create_portal(library_id, src_anchor.id, dst_anchor.id, label, false)?;
        self.append_op(
            library_id,
            OpPayload::UpsertPortal(Box::new(portal.clone())),
        )?;
        Ok(portal)
    }

    /// Generates a real Markdown Annotation Report across every document in `library_id`.
    pub fn generate_library_annotation_report(
        &self,
        library_id: &str,
        title: &str,
    ) -> Result<(usize, String)> {
        let page = self.query_library(&LibraryQuery {
            library_id: library_id.into(),
            limit: 1000,
            ..Default::default()
        })?;
        let ids: Vec<String> = page.rows.into_iter().map(|r| r.id).collect();
        let (entries, md) = self.generate_annotation_report(title, &ids)?;
        Ok((entries.len(), md))
    }

    /// Lists bidirectional graph backlinks targeting `entity_id` (note ID, citekey, or title).
    pub fn list_entity_backlinks(&self, entity_id: &str) -> Result<Vec<folio_model::GraphEdge>> {
        Ok(self.store.list_backlinks(entity_id)?)
    }

    /// Computes exact FSRS-6 interval previews (in days) for Again / Hard / Good / Easy.
    pub fn preview_srs_card_intervals(&self, card: &SrsCard) -> Result<folio_srs::SchedulePreview> {
        Ok(self.scheduler.preview_intervals(card, now_ms())?)
    }

    /// Imports flashcards from an Anki `.apkg` archive into `library_id`'s FSRS deck.
    pub fn import_apkg_bytes(&mut self, library_id: &str, bytes: &[u8]) -> Result<Vec<SrsCard>> {
        let deck_id = format!("deck-{library_id}");
        let ts = now_ms();
        self.store.upsert_srs_deck(&SrsDeck {
            id: deck_id.clone(),
            library_id: library_id.to_string(),
            name: "Folio Research Deck".into(),
            fsrs_params_json: "{}".into(),
            anki_deck_id: None,
            created_at_ms: ts,
            deleted_hlc: None,
        })?;
        let cards = folio_srs::import_cards_from_apkg_bytes(&deck_id, bytes)?;
        for c in &cards {
            self.store.upsert_srs_card(c)?;
            let _ = self.append_op(library_id, OpPayload::UpsertSrsCard(Box::new(c.clone())));
        }
        Ok(cards)
    }

    /// Pings local Anki Desktop's AnkiConnect v6 HTTP endpoint (`version`) and returns API version.
    pub fn ping_ankiconnect(&self, addr: std::net::SocketAddr) -> Result<u64> {
        let req = serde_json::json!({ "action": "version", "version": 6 });
        let resp = folio_srs::send_ankiconnect_request(addr, &req)?;
        Ok(resp["result"].as_u64().unwrap_or(6))
    }

    /// Runs real CPU ASReview active-learning ranking (`ELAS-Ultra Linear SVM` or `Naive Bayes`)
    /// across all documents in `library_id`, combined with persisted `review_decisions`.
    pub fn get_screening_queue(
        &mut self,
        library_id: &str,
        model_preset: &str,
    ) -> Result<ScreeningQueueView> {
        let project_id = format!("review-{library_id}");
        self.store
            .upsert_review_project(&folio_model::ReviewProject {
                id: project_id.clone(),
                library_id: library_id.to_string(),
                name: "Primary Systematic Review".into(),
                model_preset: model_preset.to_string(),
                created_at_ms: now_ms(),
            })?;

        let page = self.query_library(&LibraryQuery {
            library_id: library_id.into(),
            limit: 2000,
            ..Default::default()
        })?;
        let mut docs = Vec::with_capacity(page.rows.len());
        for row in page.rows {
            if let Ok(Some(d)) = self.store.get_document(&row.id) {
                docs.push(d);
            }
        }
        let decisions = self.store.list_review_decisions(&project_id)?;
        let mut dec_map: HashMap<String, i8> = HashMap::new();
        let mut sorted_dec = decisions.clone();
        sorted_dec.sort_by_key(|d| d.decided_at_ms.unwrap_or(0));
        let mut consecutive_excludes = 0usize;
        for d in &sorted_dec {
            dec_map.insert(d.doc_id.clone(), d.decision);
            if d.decision == -1 {
                consecutive_excludes += 1;
            } else if d.decision == 1 {
                consecutive_excludes = 0;
            }
        }

        let labels: Vec<i8> = docs
            .iter()
            .map(|d| *dec_map.get(&d.id).unwrap_or(&0))
            .collect();
        let model = if model_preset == "naive_bayes" {
            ScreeningModel::NaiveBayesTfIdf
        } else {
            ScreeningModel::ElasUltraLinearSvm
        };

        let texts: Vec<String> = docs
            .iter()
            .map(|d| format!("{} {}", d.title, d.abstract_text))
            .collect();
        let corpus = SparseTfIdfCorpus::build(&texts, true, 10_000);
        let rank_res = rank_active_learning_pool(&corpus, &labels, model, consecutive_excludes, 10);
        let mut score_by_idx: HashMap<usize, f32> = HashMap::new();
        for &(idx, score) in &rank_res.ranked_unlabeled {
            score_by_idx.insert(idx, score);
        }

        let mut items = Vec::with_capacity(docs.len());
        for (i, d) in docs.iter().enumerate() {
            let decision = labels[i];
            let raw_score = *score_by_idx.get(&i).unwrap_or(&0.5);
            // Map linear margin cleanly to [0.05, 0.99] probability-style display score
            let prob = if (0.0..=1.0).contains(&raw_score) {
                raw_score
            } else {
                1.0 / (1.0 + (-raw_score).exp())
            };
            items.push(ScreeningQueueItem {
                doc_id: d.id.clone(),
                title: d.title.clone(),
                authors: d.authors_display.clone(),
                year: d.year.unwrap_or(0),
                venue: d.venue.clone(),
                abstract_text: d.abstract_text.clone(),
                score: prob,
                decision,
            });
        }

        Ok(ScreeningQueueView {
            project_id,
            model_preset: model_preset.to_string(),
            included_count: rank_res.included_count,
            excluded_count: rank_res.excluded_count,
            consecutive_irrelevant: rank_res.consecutive_irrelevant,
            stopping_suggested: rank_res.stopping_suggested,
            items,
        })
    }

    /// Persists an Include (`+1`) / Exclude (`-1`) / Reset (`0`) systematic-review decision
    /// and immediately returns the newly re-ranked ELAS active-learning queue.
    pub fn record_screening_decision(
        &mut self,
        library_id: &str,
        doc_id: &str,
        decision: i8,
        predicted_score: f32,
        model_preset: &str,
    ) -> Result<ScreeningQueueView> {
        let project_id = format!("review-{library_id}");
        self.store
            .upsert_review_project(&folio_model::ReviewProject {
                id: project_id.clone(),
                library_id: library_id.to_string(),
                name: "Primary Systematic Review".into(),
                model_preset: model_preset.to_string(),
                created_at_ms: now_ms(),
            })?;
        let dec = folio_model::ReviewDecision {
            project_id: project_id.clone(),
            doc_id: doc_id.to_string(),
            decision,
            predicted_score,
            decided_at_ms: Some(now_ms()),
            reason: String::new(),
        };
        self.store.upsert_review_decision(&dec)?;
        let _ = self.append_op(
            library_id,
            OpPayload::RecordScreeningDecision(Box::new(dec)),
        );
        self.get_screening_queue(library_id, model_preset)
    }

    /// Analyzes the local library's citation graph (`petgraph` PageRank + `leiden-rs` communities +
    /// co-citation + bibliographic coupling) enriched with human-readable titles from SQLite.
    pub fn get_citation_network_view(&self, library_id: &str) -> Result<CitationNetworkView> {
        let edges = self.store.list_citation_edges(library_id)?;
        let analysis = self.analyze_citations(library_id, 12)?;
        let page = self.query_library(&LibraryQuery {
            library_id: library_id.into(),
            limit: 5000,
            ..Default::default()
        })?;
        let mut labels: HashMap<String, String> = HashMap::new();
        for row in page.rows {
            if let Ok(Some(d)) = self.store.get_document(&row.id) {
                let short = if d.title.len() > 42 {
                    format!("{}…", &d.title[..42])
                } else {
                    d.title.clone()
                };
                let lbl = match d.year {
                    Some(y) => format!("{short} ({y})"),
                    None => short,
                };
                labels.insert(d.id.clone(), lbl.clone());
                if let Some(doi) = &d.doi {
                    labels.insert(doi.clone(), lbl.clone());
                    labels.insert(doi.to_lowercase(), lbl.clone());
                }
                if let Some(ck) = &d.citekey {
                    labels.insert(ck.clone(), lbl);
                }
            }
        }
        Ok(CitationNetworkView {
            analysis,
            edges,
            labels,
        })
    }

    /// Fetches live backward/forward citation links from OpenCitations & OpenAlex for `doc_id`
    /// (by DOI) and stores them into SQLite `citation_edges`.
    pub fn fetch_live_citations_for_doc(
        &mut self,
        library_id: &str,
        doc_id: &str,
    ) -> Result<usize> {
        let doc = self
            .store
            .get_document(doc_id)?
            .ok_or_else(|| AppError::NotFound(format!("document {doc_id}")))?;
        let doi = doc
            .doi
            .clone()
            .ok_or_else(|| AppError::NotFound("document has no DOI for citation lookup".into()))?;
        let mut added = 0usize;
        if let Ok(links) = folio_citations::fetch_opencitations_links(&doi) {
            for (citing, cited) in links.into_iter().take(120) {
                let edge = CitationEdge {
                    library_id: library_id.to_string(),
                    citing_work_key: citing,
                    cited_work_key: cited,
                    source_api: "opencitations".into(),
                };
                if self.store.upsert_citation_edge(&edge).is_ok() {
                    added += 1;
                }
            }
        }
        if let Ok((_sref, refs)) = folio_citations::fetch_openalex_by_doi(&doi) {
            for target in refs.into_iter().take(100) {
                let edge = CitationEdge {
                    library_id: library_id.to_string(),
                    citing_work_key: doi.clone(),
                    cited_work_key: target,
                    source_api: "openalex".into(),
                };
                if self.store.upsert_citation_edge(&edge).is_ok() {
                    added += 1;
                }
            }
        }
        Ok(added)
    }

    /// Runs real Expedition c-TF-IDF + Spherical K-Means topic clustering AND YAKE AutoTags
    /// extraction (respecting user whitelist/blacklist) across `library_id`.
    pub fn run_expedition_and_autotags(
        &mut self,
        library_id: &str,
        whitelist: &[String],
        blacklist: &[String],
        num_themes: usize,
        persist_tags: bool,
    ) -> Result<ExpeditionView> {
        let page = self.query_library(&LibraryQuery {
            library_id: library_id.into(),
            limit: 1000,
            ..Default::default()
        })?;
        let mut docs = Vec::with_capacity(page.rows.len());
        for row in page.rows {
            if let Ok(Some(d)) = self.store.get_document(&row.id) {
                docs.push(d);
            }
        }
        let themes = self.build_expedition(&docs, num_themes.max(1));
        let rules = AutoTagRules {
            whitelist: whitelist.iter().cloned().collect(),
            blacklist: blacklist.iter().cloned().collect(),
        };
        let mut tags_updated = 0usize;
        if persist_tags {
            for d in &docs {
                let text = format!("{} {}", d.title, d.abstract_text);
                let extracted = extract_autotags(&text, &rules, 5);
                for (tag, score) in extracted {
                    if self
                        .store
                        .add_document_tag(library_id, &d.id, &tag, TagKind::Auto, score)
                        .is_ok()
                    {
                        tags_updated += 1;
                    }
                }
            }
        }
        let doc_order: Vec<String> = docs.iter().map(|d| d.id.clone()).collect();
        let doc_lookup: HashMap<String, (String, String)> = docs
            .iter()
            .map(|d| {
                (
                    d.id.clone(),
                    (
                        d.title.clone(),
                        d.citekey
                            .clone()
                            .unwrap_or_else(|| d.id[..8.min(d.id.len())].into()),
                    ),
                )
            })
            .collect();
        Ok(ExpeditionView {
            themes,
            doc_order,
            doc_lookup,
            tags_updated,
        })
    }

    /// Renders real Hayagriva + Citationberg CSL 1.0.2 inline citations & bibliography entries
    /// directly from the SQLite library using clean-sheet MIT CSL XML styles.
    pub fn render_library_csl_preview(
        &self,
        library_id: &str,
        citekeys: &[String],
        numeric: bool,
    ) -> Result<(Vec<String>, Vec<String>)> {
        let bib = self.export_library_bibtex(library_id)?;
        let csl_xml = if numeric {
            CLEAN_SHEET_NUMERIC_CSL
        } else {
            CLEAN_SHEET_AUTHOR_YEAR_CSL
        };
        let keys: Vec<&str> = citekeys.iter().map(|s| s.as_str()).collect();
        if keys.is_empty() || bib.trim().is_empty() {
            return Ok((Vec::new(), Vec::new()));
        }
        Ok(render_csl_bibliography(&bib, &keys, csl_xml, &[])?)
    }

    /// Evaluates all Excel formulas in a [`SpreadsheetWorkbook`] via pure-Rust IronCalc (`MIT OR Apache-2.0`).
    pub fn evaluate_spreadsheet_workbook(
        &self,
        wb: &SpreadsheetWorkbook,
    ) -> Result<SpreadsheetWorkbook> {
        Ok(evaluate_workbook(wb)?)
    }

    /// Imports an Excel `.xlsx` or `.csv` file from disk into an evaluated [`SpreadsheetWorkbook`].
    pub fn import_spreadsheet_file(&self, path: impl AsRef<Path>) -> Result<SpreadsheetWorkbook> {
        let p = path.as_ref();
        let title = p
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("Workbook.xlsx");
        if title.to_ascii_lowercase().ends_with(".csv") {
            let text = fs::read_to_string(p)?;
            Ok(import_csv_text(title, &text)?)
        } else {
            let bytes = fs::read(p)?;
            Ok(import_xlsx_bytes(&bytes, title)?)
        }
    }

    /// Exports an evaluated [`SpreadsheetWorkbook`] to `.xlsx` or `.csv` on disk.
    pub fn export_spreadsheet_file(
        &self,
        wb: &SpreadsheetWorkbook,
        path: impl AsRef<Path>,
    ) -> Result<usize> {
        let p = path.as_ref();
        let lower = p
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("workbook.xlsx")
            .to_ascii_lowercase();
        let bytes = if lower.ends_with(".csv") {
            let evaluated = evaluate_workbook(wb)?;
            let first = evaluated
                .sheets
                .first()
                .cloned()
                .unwrap_or(SpreadsheetSheet {
                    name: "Sheet1".into(),
                    rows: 1,
                    cols: 1,
                    cells: Vec::new(),
                });
            export_sheet_csv(&first).into_bytes()
        } else {
            export_xlsx_bytes(wb)?
        };
        fs::write(p, &bytes)?;
        Ok(bytes.len())
    }

    /// Generates an IronCalc Research Evidence Matrix spreadsheet directly from all papers in `library_id`
    /// with live Excel formulas (`=COUNTA`, `=AVERAGE`, `=MAX`, `=MIN`) pre-wired.
    pub fn build_library_evidence_workbook(&self, library_id: &str) -> Result<SpreadsheetWorkbook> {
        let page = self.query_library(&LibraryQuery {
            library_id: library_id.into(),
            limit: 250,
            ..Default::default()
        })?;
        let mut cells = Vec::new();
        let headers = [
            "Citekey", "Title", "Authors", "Year", "Venue", "Stage", "Rating", "Pages", "DOI",
        ];
        for (c, h) in headers.iter().enumerate() {
            cells.push(SpreadsheetCell {
                row: 1,
                col: (c + 1) as u32,
                input: (*h).into(),
                display: String::new(),
            });
        }

        let mut row_cursor = 2u32;
        for row in &page.rows {
            if let Ok(Some(doc)) = self.store.get_document(&row.id) {
                let ck = doc
                    .citekey
                    .clone()
                    .unwrap_or_else(|| doc.id[..8.min(doc.id.len())].to_string());
                let vals = [
                    ck,
                    doc.title.clone(),
                    doc.authors_display.clone(),
                    doc.year.map(|y| y.to_string()).unwrap_or_default(),
                    doc.venue.clone(),
                    doc.reading_stage.clone(),
                    doc.rating.to_string(),
                    doc.page_or_spine_cnt.to_string(),
                    doc.doi.clone().unwrap_or_default(),
                ];
                for (c, v) in vals.into_iter().enumerate() {
                    if !v.is_empty() {
                        cells.push(SpreadsheetCell {
                            row: row_cursor,
                            col: (c + 1) as u32,
                            input: v,
                            display: String::new(),
                        });
                    }
                }
                row_cursor += 1;
            }
        }

        let last_data_row = row_cursor.saturating_sub(1).max(2);
        let summary_row = last_data_row + 1;
        cells.push(SpreadsheetCell {
            row: summary_row,
            col: 1,
            input: "SUMMARY".into(),
            display: String::new(),
        });
        cells.push(SpreadsheetCell {
            row: summary_row,
            col: 2,
            input: format!("=COUNTA(A2:A{last_data_row})"),
            display: String::new(),
        });
        cells.push(SpreadsheetCell {
            row: summary_row,
            col: 4,
            input: format!("=AVERAGE(D2:D{last_data_row})"),
            display: String::new(),
        });
        cells.push(SpreadsheetCell {
            row: summary_row,
            col: 7,
            input: format!("=AVERAGE(G2:G{last_data_row})"),
            display: String::new(),
        });
        cells.push(SpreadsheetCell {
            row: summary_row,
            col: 8,
            input: format!("=SUM(H2:H{last_data_row})"),
            display: String::new(),
        });

        let wb = SpreadsheetWorkbook {
            title: "LibraryEvidenceMatrix.xlsx".into(),
            sheets: vec![SpreadsheetSheet {
                name: "EvidenceMatrix".into(),
                rows: (summary_row + 6).max(16),
                cols: 10,
                cells,
            }],
        };
        evaluate_workbook(&wb).map_err(AppError::from)
    }

    /// Imports a Microsoft Word `.docx` file from disk into an editable [`WordDocumentModel`].
    pub fn import_word_docx_file(&self, path: impl AsRef<Path>) -> Result<WordDocumentModel> {
        let p = path.as_ref();
        let fallback_title = p
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("Untitled Document");
        let bytes = fs::read(p)?;
        Ok(import_docx_bytes(&bytes, fallback_title)?)
    }

    /// Exports an editable [`WordDocumentModel`] to a real `.docx` file on disk, optionally
    /// formatting all inline `[@citekey]` citations and appending a Hayagriva CSL 1.0.2 bibliography.
    pub fn export_word_docx_file(
        &self,
        library_id: &str,
        doc: &WordDocumentModel,
        format_csl: bool,
        numeric: bool,
        path: impl AsRef<Path>,
    ) -> Result<usize> {
        let raw_docx = export_docx_bytes(doc)?;
        let final_bytes = if format_csl {
            let mut keys: Vec<String> = Vec::new();
            for block in &doc.blocks {
                let text = match block {
                    WordBlock::Heading { text, .. }
                    | WordBlock::Paragraph { text, .. }
                    | WordBlock::Bullet { text }
                    | WordBlock::Quote { text } => text.clone(),
                    WordBlock::Table { rows } => rows
                        .iter()
                        .map(|r| r.join(" "))
                        .collect::<Vec<_>>()
                        .join(" "),
                };
                for (idx, _) in text.match_indices('@') {
                    let prev_ch = text[..idx].chars().next_back().unwrap_or(' ');
                    if prev_ch != '['
                        && prev_ch != '('
                        && prev_ch != ';'
                        && !prev_ch.is_whitespace()
                    {
                        continue;
                    }
                    let after = &text[idx + 1..];
                    let end = after
                        .find(|c: char| {
                            !(c.is_ascii_alphanumeric() || c == '_' || c == ':' || c == '-')
                        })
                        .unwrap_or(after.len());
                    let candidate = &after[..end];
                    if !candidate.is_empty() && !keys.iter().any(|k| k == candidate) {
                        keys.push(candidate.to_string());
                    }
                }
            }
            if keys.is_empty() {
                raw_docx
            } else {
                match self.format_docx_with_csl(library_id, &raw_docx, &keys, numeric) {
                    Ok((formatted, _)) => formatted,
                    Err(_) => raw_docx,
                }
            }
        } else {
            raw_docx
        };
        fs::write(path.as_ref(), &final_bytes)?;
        Ok(final_bytes.len())
    }

    /// Detects the 1-based page/chapter number where a PDF or EPUB's "References" / "Bibliography"
    /// section starts so Split View can jump directly to citations alongside your reading page.
    pub fn detect_references_page(&self, doc_id: &str) -> Result<Option<u32>> {
        let Some(doc) = self.store.get_document(doc_id)? else {
            return Ok(None);
        };
        let Some(hash) = doc.content_blake3.as_deref() else {
            return Ok(None);
        };
        match doc.doc_kind {
            DocKind::Pdf => {
                let Ok(bytes) = self.cas.get_verified(hash, "pdf") else {
                    return Ok(None);
                };
                let Ok(extracted) = extract_pdf_from_bytes(&bytes) else {
                    return Ok(None);
                };
                for p in extracted.pages.iter().rev() {
                    let lower = p.text.to_ascii_lowercase();
                    if lower.contains("references")
                        || lower.contains("bibliography")
                        || lower.contains("works cited")
                    {
                        return Ok(Some(p.page));
                    }
                }
                Ok(extracted.pages.last().map(|p| p.page))
            }
            DocKind::EpubReflow | DocKind::EpubFixed => {
                let Ok(bytes) = self.cas.get_verified(hash, "epub") else {
                    return Ok(None);
                };
                let Ok(book) = parse_epub_bytes(&bytes) else {
                    return Ok(None);
                };
                for ch in book.chapters.iter().rev() {
                    let t = format!("{} {}", ch.title.as_deref().unwrap_or(""), ch.plain_text)
                        .to_ascii_lowercase();
                    if t.contains("references")
                        || t.contains("bibliography")
                        || t.contains("works cited")
                    {
                        return Ok(Some(ch.spine_index + 1));
                    }
                }
                Ok(book.chapters.last().map(|c| c.spine_index + 1))
            }
            DocKind::Vanilla => Ok(None),
        }
    }

    /// Saves searchable handwritten/stylus transcript, keywords, or OCR text for an ink notebook
    /// page and immediately indexes it into Tantivy so stylus notes can be searched and retrieved.
    pub fn upsert_ink_page_transcript(
        &mut self,
        library_id: &str,
        notebook_id: &str,
        page_index: u32,
        transcript: &str,
    ) -> Result<Note> {
        let note_id = format!("ink-transcript:{notebook_id}:{page_index}");
        let nb_title = self
            .store
            .list_notebooks(library_id)?
            .into_iter()
            .find(|n| n.id == notebook_id)
            .map(|n| n.title)
            .unwrap_or_else(|| "Ink Notebook".into());
        let title = format!("Ink · {nb_title} · p.{}", page_index + 1);
        let note = self.save_note_markdown(Some(&note_id), library_id, &title, transcript)?;
        let chunk = IndexableChunk {
            chunk_id: note_id.clone(),
            doc_id: notebook_id.to_string(),
            library_id: library_id.to_string(),
            title: title.clone(),
            authors: "Handwritten Ink".into(),
            tags: "ink handwriting stylus".into(),
            notes: transcript.to_string(),
            location: format!("ink:{notebook_id}:p{page_index}"),
            body: transcript.to_string(),
            doc_kind: "ink".into(),
            year: 0,
        };
        let _ = self.search.index_chunks(&[chunk]);
        let vec = self.embedder.embed(transcript);
        self.vectors.insert(&note_id, &vec);
        Ok(note)
    }

    /// Retrieves the saved searchable transcript / OCR text for an ink notebook page.
    pub fn get_ink_page_transcript(&self, notebook_id: &str, page_index: u32) -> Result<String> {
        let note_id = format!("ink-transcript:{notebook_id}:{page_index}");
        Ok(self
            .store
            .get_note(&note_id)?
            .map(|n| n.markdown_cache)
            .unwrap_or_default())
    }

    /// Searches handwritten/stylus ink notebook pages by transcript, keywords, notebook title, or
    /// attached document, returning direct `(notebook_id, page_index)` retrieval hits.
    pub fn search_ink_notes(&self, library_id: &str, query: &str) -> Result<Vec<InkNoteHit>> {
        let q = query.trim().to_ascii_lowercase();
        let notebooks = self.store.list_notebooks(library_id)?;
        let nb_titles: HashMap<String, String> = notebooks
            .iter()
            .map(|n| (n.id.clone(), n.title.clone()))
            .collect();
        let notes = self.store.list_notes(library_id)?;
        let mut hits = Vec::new();

        for note in notes {
            let Some(rest) = note.id.strip_prefix("ink-transcript:") else {
                continue;
            };
            let Some((nb_id, page_str)) = rest.rsplit_once(':') else {
                continue;
            };
            let page_index: u32 = page_str.parse().unwrap_or(0);
            let nb_title = nb_titles
                .get(nb_id)
                .cloned()
                .unwrap_or_else(|| "Ink Notebook".into());
            let haystack = format!("{} {}", nb_title, note.markdown_cache).to_ascii_lowercase();
            let score = if q.is_empty() {
                1.0
            } else {
                let terms: Vec<&str> = q.split_whitespace().collect();
                let matched = terms.iter().filter(|t| haystack.contains(**t)).count();
                if matched == 0 {
                    continue;
                }
                matched as f32 / terms.len().max(1) as f32
            };
            let stroke_count = self
                .store
                .list_ink_strokes(nb_id, page_index)
                .map(|v| v.len())
                .unwrap_or(0);
            hits.push(InkNoteHit {
                notebook_id: nb_id.to_string(),
                notebook_title: nb_title,
                page_index,
                snippet: note.markdown_cache.chars().take(160).collect(),
                stroke_count,
                score,
            });
        }
        hits.sort_by(|a, b| {
            b.score
                .partial_cmp(&a.score)
                .unwrap_or(std::cmp::Ordering::Equal)
                .then_with(|| b.stroke_count.cmp(&a.stroke_count))
        });
        Ok(hits)
    }

    /// Manually links a citing paper to a cited paper inside the Local Citation Network
    /// and immediately returns the recomputed `petgraph` PageRank + Leiden community view.
    pub fn add_manual_citation_edge(
        &mut self,
        library_id: &str,
        citing_key: &str,
        cited_key: &str,
    ) -> Result<CitationNetworkView> {
        let a = citing_key.trim();
        let b = cited_key.trim();
        if !a.is_empty() && !b.is_empty() && !a.eq_ignore_ascii_case(b) {
            self.store.upsert_citation_edge(&CitationEdge {
                library_id: library_id.to_string(),
                citing_work_key: a.to_string(),
                cited_work_key: b.to_string(),
                source_api: "manual".into(),
            })?;
        }
        self.get_citation_network_view(library_id)
    }

    fn append_op(&mut self, library_id: &str, payload: OpPayload) -> Result<()> {
        let dev_id = self.clock.device_id().to_string();
        let entry = OpLogEntry {
            hlc: self.clock.tick(),
            library_id: library_id.to_string(),
            payload,
        };
        self.ops.append_batch(&dev_id, &[entry])?;
        Ok(())
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HydratedDocSummary {
    pub document: Document,
    pub tags: Vec<(String, TagKind, f32)>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EpubChapterView {
    pub spine_index: u32,
    pub href: String,
    pub title: String,
    pub plain_text: String,
    pub cfi_prefix: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DocumentDetailPayload {
    pub document: Document,
    pub tags: Vec<(String, TagKind, f32)>,
    pub annotations: Vec<(Annotation, Anchor)>,
    pub portals: Vec<Portal>,
    pub epub_chapters: Vec<EpubChapterView>,
    pub smart_jumps: Vec<folio_pdf::SmartJumpLink>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DecodedInkStroke {
    pub id: String,
    pub notebook_id: String,
    pub page_index: u32,
    pub layer_id: String,
    pub tool_kind: StrokeTool,
    pub color_argb: u32,
    pub base_width: f32,
    pub audio_offset_ms: Option<i64>,
    pub points: Vec<InkPoint>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CompiledTypstView {
    pub page_count: usize,
    pub svg_pages: Vec<String>,
    pub pdf_base64: String,
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SynthesizedAudioView {
    pub wav_base64: String,
    pub ipa_phonemes: String,
    pub word_cues: Vec<folio_speech::WordTimingCue>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DuplicateCluster {
    pub reason: String,
    pub primary_id: String,
    pub primary_title: String,
    pub duplicate_id: String,
    pub duplicate_title: String,
    pub hamming_distance: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScreeningQueueItem {
    pub doc_id: String,
    pub title: String,
    pub authors: String,
    pub year: i32,
    pub venue: String,
    pub abstract_text: String,
    pub score: f32,
    pub decision: i8,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScreeningQueueView {
    pub project_id: String,
    pub model_preset: String,
    pub included_count: usize,
    pub excluded_count: usize,
    pub consecutive_irrelevant: usize,
    pub stopping_suggested: bool,
    pub items: Vec<ScreeningQueueItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CitationNetworkView {
    pub analysis: CitationNetworkAnalysis,
    pub edges: Vec<CitationEdge>,
    pub labels: HashMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExpeditionView {
    pub themes: Vec<ExpeditionTheme>,
    pub doc_order: Vec<String>,
    pub doc_lookup: HashMap<String, (String, String)>,
    pub tags_updated: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InkNoteHit {
    pub notebook_id: String,
    pub notebook_title: String,
    pub page_index: u32,
    pub snippet: String,
    pub stroke_count: usize,
    pub score: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StudioBootstrapPayload {
    pub overview: StudioOverview,
    pub libraries: Vec<Library>,
    pub active_library_id: String,
    pub default_notebook_id: String,
    pub documents: Vec<HydratedDocSummary>,
    pub notes: Vec<Note>,
    pub canvases: Vec<CanvasRecord>,
    pub due_cards: Vec<SrsCard>,
    pub notebooks: Vec<InkNotebook>,
    pub ink_strokes: Vec<DecodedInkStroke>,
    pub watch_folders: Vec<WatchFolderSpec>,
    pub model_packs: Vec<ModelPackDiagnostic>,
    pub audio_recordings: Vec<folio_model::AudioRecording>,
}

pub use folio_model::DocKind as StudioDocKind;
/// Read-only handles for serving a LAN peer outside the engine lock.
#[derive(Debug, Clone)]
pub struct LanServeSources {
    ops: OpLogDir,
    cas: folio_store::BlobCas,
}

impl LanServeSources {
    /// Sends op-log tails and requested blobs to a peer that passed the handshake.
    pub fn serve(&self, stream: std::net::TcpStream, hello: LanPeerHello) -> Result<String> {
        Ok(folio_sync::serve_lan_sync_after_handshake(
            stream, hello, &self.ops, &self.cas,
        )?)
    }
}

pub use folio_sync::{LanPeerHello, is_pairing_refusal, lan_server_handshake, new_pairing_code};

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn studio_suite_snapshot_persists_and_restores_from_portable_mirror() {
        let dir = tempfile::tempdir().unwrap();
        let mut entries = std::collections::BTreeMap::new();
        entries.insert(
            "folio_knowledge_suites_v1".to_string(),
            r##"{"vault":["# Lit note @smith2020"]}"##.to_string(),
        );
        entries.insert(
            "folio_office_stats_lab_v1".to_string(),
            r#"{"writer":{"title":"Draft"}}"#.to_string(),
        );
        {
            let mut engine = StudioEngine::open(dir.path()).unwrap();
            let s1 = engine
                .save_studio_suite_snapshot(entries.clone(), true)
                .unwrap();
            assert_eq!(s1.written, 2);
            let s2 = engine
                .save_studio_suite_snapshot(entries.clone(), true)
                .unwrap();
            assert_eq!(s2.written, 0);
            assert_eq!(s2.unchanged, 2);
            let loaded = engine.load_studio_suite_snapshot().unwrap();
            assert_eq!(loaded.entries, entries);
            assert_eq!(loaded.format, STUDIO_SUITES_BUNDLE_FORMAT);
            assert!(engine.studio_suites_bundle_path().is_file());
        }

        // Simulate copying only the portable mirror to a fresh vault on another machine.
        let other = tempfile::tempdir().unwrap();
        fs::copy(
            dir.path().join(STUDIO_SUITES_BUNDLE_FILE),
            other.path().join(STUDIO_SUITES_BUNDLE_FILE),
        )
        .unwrap();
        let mut restored = StudioEngine::open(other.path()).unwrap();
        let loaded = restored.load_studio_suite_snapshot().unwrap();
        assert_eq!(loaded.entries, entries);
        assert_eq!(restored.store().list_suite_states().unwrap().len(), 2);
    }

    #[test]
    fn studio_engine_end_to_end_research_loop() {
        let dir = tempfile::tempdir().unwrap();
        let mut engine = StudioEngine::open(dir.path()).unwrap();
        let lib = engine.ensure_default_library().unwrap();

        let sample_pdf = export_ink_notebook_pdf(
            "Active Recall Longitudinal Study",
            595.0,
            842.0,
            &[vec![PdfVectorStroke {
                rgb: [0.1, 0.1, 0.1],
                width_pt: 2.0,
                points_pt: vec![(50.0, 50.0), (200.0, 100.0)],
            }]],
        )
        .unwrap();
        let outcome = engine
            .ingest_document_bytes(
                &lib.id,
                "active_recall_study.pdf",
                &sample_pdf,
                &["learning".into()],
            )
            .unwrap();
        assert!(!outcome.was_exact_duplicate);

        let svg = engine
            .render_pdf_page_svg(&outcome.doc_id, 1, false)
            .unwrap();
        assert!(svg.contains("Active Recall Longitudinal Study"));

        let deck = engine
            .create_srs_deck(&lib.id, "Core Recall".into())
            .unwrap();
        let (_anchor, _ann, card_opt) = engine
            .create_annotation(
                &lib.id,
                &outcome.doc_id,
                AnchorLocator::PdfRect {
                    page: 1,
                    rect: folio_model::NormRect::new(0.1, 0.2, 0.5, 0.05),
                    region_type: "highlight".into(),
                },
                Some(TextQuoteSelector {
                    exact: "Spaced repetition dramatically improves long-term retention.".into(),
                    prefix: String::new(),
                    suffix: String::new(),
                }),
                AnnotationKind::Highlight,
                0x80FFEE58,
                "Verify FSRS parameters".into(),
                vec!["memory".into()],
                Some(&deck.id),
            )
            .unwrap();
        let mut card = card_opt.unwrap();
        let log = engine
            .review_srs_card(&mut card, ReviewRating::Good, 3200)
            .unwrap();
        assert!(log.scheduled_days >= 1.0);

        let (hits, excerpts) = engine
            .search_and_answer_grounded(&lib.id, "Active Recall Longitudinal", 3)
            .unwrap();
        assert!(!hits.is_empty());
        assert!(!excerpts.is_empty());

        let nb = engine
            .create_ink_notebook(
                &lib.id,
                Some(outcome.doc_id.clone()),
                "Margin Sketch".into(),
                PaperMode::Fixed,
                PaperTemplate::default(),
            )
            .unwrap();
        engine
            .add_ink_stroke(
                &lib.id,
                &nb.id,
                0,
                StrokeTool::Fountain,
                0xFF1B1917,
                2.5,
                &[
                    InkPoint {
                        x: 40.0,
                        y: 40.0,
                        pressure: 0.6,
                        tilt_x: 0.0,
                        tilt_y: 0.0,
                        dt_ms: 0,
                    },
                    InkPoint {
                        x: 180.0,
                        y: 90.0,
                        pressure: 0.8,
                        tilt_x: 0.0,
                        tilt_y: 0.0,
                        dt_ms: 16,
                    },
                ],
                true,
            )
            .unwrap();
        let exported_pdf = engine
            .export_notebook_pdf(&nb.id, "Margin Sketch", 1)
            .unwrap();
        assert!(exported_pdf.starts_with(b"%PDF-1.7"));

        let (entries, md) = engine
            .generate_annotation_report("Study Report", std::slice::from_ref(&outcome.doc_id))
            .unwrap();
        assert_eq!(entries.len(), 1);
        assert!(md.contains("Verify FSRS parameters"));

        let sync = engine.sync_replay_ops().unwrap();
        assert!(sync.ops_applied >= 3);
    }

    #[test]
    fn browser_capture_http_connector_roundtrip() {
        use std::io::{Read, Write};

        let dir = tempfile::tempdir().unwrap();
        let mut engine = StudioEngine::open(dir.path()).unwrap();
        let lib = engine.ensure_default_library().unwrap();

        let settings = connector::ConnectorSettings::load_or_create(dir.path()).unwrap();
        let token = settings.token.clone();
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let client_handle = std::thread::spawn(move || {
            let mut stream = std::net::TcpStream::connect(addr).unwrap();
            let body = r#"{"items":[{"title":"Browser Captured FSRS Study","creators":[{"firstName":"Jarrett","lastName":"Ye"}],"date":"2024-03-01","DOI":"10.1145/3534678.3539081"}]}"#;
            let req = format!(
                "POST /connector/saveItems HTTP/1.1\r\nHost: localhost\r\nOrigin: chrome-extension://abcdef\r\nX-Folio-Connector: 1\r\nX-Folio-Token: {token}\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{body}",
                body.len()
            );
            stream.write_all(req.as_bytes()).unwrap();
            let mut resp = String::new();
            stream.read_to_string(&mut resp).unwrap();
            resp
        });

        let res =
            connector::serve_browser_connector_once(&listener, &settings, &mut engine, &lib.id)
                .unwrap();
        let resp = client_handle.join().unwrap();
        assert!(resp.contains("201 Created"));
        assert_eq!(res.saved, 1);
        let saved = engine
            .store()
            .get_document(&res.doc_ids[0])
            .unwrap()
            .unwrap();
        assert_eq!(saved.title, "Browser Captured FSRS Study");
        assert_eq!(saved.citekey.as_deref(), Some("ye2024browser"));
    }

    #[test]
    fn browser_connector_refuses_websites_and_plain_form_posts() {
        use std::io::{Read, Write};
        let dir = tempfile::tempdir().unwrap();
        let mut engine = StudioEngine::open(dir.path()).unwrap();
        let lib = engine.ensure_default_library().unwrap();
        let body = r#"{"items":[{"title":"Injected by a web page"}]}"#;
        let mut settings = connector::ConnectorSettings::load_or_create(dir.path()).unwrap();
        let good = settings.token.clone();
        let cases: Vec<(String, &str, bool)> = vec![
            // A web page: refused whatever it sends.
            (
                format!("Origin: https://evil.example\r\nX-Folio-Connector: 1\r\nX-Folio-Token: {good}\r\nContent-Type: application/json\r\n"),
                "403",
                false,
            ),
            // A plain HTML form post (no custom header, form encoding).
            ("Content-Type: application/x-www-form-urlencoded\r\n".into(), "400", false),
            // Another extension or local program without the token.
            (
                "Origin: chrome-extension://other\r\nX-Folio-Connector: 1\r\nContent-Type: application/json\r\n".into(),
                "401",
                false,
            ),
            // A wrong token.
            (
                "X-Folio-Connector: 1\r\nX-Folio-Token: WRONGWRONGWRONGWRONGWRON\r\nContent-Type: application/json\r\n".into(),
                "401",
                false,
            ),
            // The Zotero Connector without the opt-in.
            (
                "Origin: chrome-extension://zotero\r\nX-Zotero-Connector-API-Version: 3\r\nContent-Type: application/json\r\n".into(),
                "401",
                false,
            ),
            // The Zotero Connector once the user has opted in.
            (
                "Origin: chrome-extension://zotero\r\nX-Zotero-Connector-API-Version: 3\r\nContent-Type: application/json\r\n".into(),
                "201",
                true,
            ),
        ];
        for (headers, expect, allow_zotero) in cases {
            settings.allow_zotero_connector = allow_zotero;
            let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
            let addr = listener.local_addr().unwrap();
            let req = format!(
                "POST /connector/saveItems HTTP/1.1\r\nHost: localhost\r\n{headers}Content-Length: {}\r\n\r\n{body}",
                body.len()
            );
            let client = std::thread::spawn(move || {
                let mut stream = std::net::TcpStream::connect(addr).unwrap();
                stream.write_all(req.as_bytes()).unwrap();
                let mut resp = String::new();
                stream.read_to_string(&mut resp).unwrap();
                resp
            });
            let res =
                connector::serve_browser_connector_once(&listener, &settings, &mut engine, &lib.id)
                    .unwrap();
            let resp = client.join().unwrap();
            assert!(resp.contains(expect), "{resp}");
            assert_eq!(res.saved, usize::from(expect == "201"));
        }
    }

    #[test]
    fn wave4_full_research_workflow_end_to_end() {
        let dir = tempfile::tempdir().unwrap();
        let mut engine = StudioEngine::open(dir.path()).unwrap();
        let lib1 = engine.ensure_default_library().unwrap();
        let lib2 = engine
            .create_library("Systematic Review Vault", "Secondary library")
            .unwrap();

        let boot = engine.bootstrap_library_state(Some(&lib2.id)).unwrap();
        assert_eq!(boot.libraries.len(), 2);
        assert_eq!(boot.active_library_id, lib2.id);

        // Import BibTeX + RIS & verify duplicate detection
        let bib = r#"
@article{ye2022fsrs,
  author = {Ye, Jarrett},
  title = {Stochastic Shortest Path for FSRS Spaced Repetition},
  journal = {ACM KDD},
  year = {2022},
  doi = {10.1145/3534678.3539081},
  abstract = {Spaced repetition memory optimization using DSR stability and retrievability.}
}
@article{vandeschoot2021asreview,
  author = {van de Schoot, Rens},
  title = {An Open Source Machine Learning Framework for Systematic Reviews},
  journal = {Nature Machine Intelligence},
  year = {2021},
  doi = {10.1038/s42256-020-00287-7},
  abstract = {Active learning screening accelerates systematic literature reviews.}
}
"#;
        let bib_docs = engine
            .import_bibliography_text(&lib1.id, "refs.bib", bib)
            .unwrap();
        assert_eq!(bib_docs.len(), 2);

        let ris = "TY  - JOUR\nTI  - Stochastic Shortest Path for FSRS Spaced Repetition\nAU  - Ye, Jarrett\nPY  - 2022\nDO  - 10.1145/3534678.3539081\nER  -\n";
        let ris_docs = engine
            .import_bibliography_text(&lib1.id, "dup.ris", ris)
            .unwrap();
        assert_eq!(ris_docs.len(), 1);
        let dups = engine.find_duplicate_clusters(&lib1.id).unwrap();
        assert!(!dups.is_empty());

        let exported_ris = engine.export_library_ris(&lib1.id).unwrap();
        assert!(exported_ris.contains("TY  - JOUR"));

        // Upgrade Vanilla Reference in-place by attaching a real PDF
        let pdf_path = dir.path().join("attached.pdf");
        let pdf_bytes = export_ink_notebook_pdf("FSRS Paper PDF", 595.0, 842.0, &[]).unwrap();
        fs::write(&pdf_path, &pdf_bytes).unwrap();
        let upgraded = engine
            .attach_file_to_vanilla_doc(&bib_docs[0].id, &pdf_path)
            .unwrap();
        assert_eq!(upgraded.id, bib_docs[0].id);
        assert_eq!(upgraded.doc_kind, DocKind::Pdf);
        assert!(upgraded.content_blake3.is_some());

        // Real ASReview ELAS screening + persisted decision
        let q1 = engine
            .record_screening_decision(&lib1.id, &bib_docs[0].id, 1, 0.9, "elas_ultra")
            .unwrap();
        assert_eq!(q1.included_count, 1);
        let q2 = engine
            .record_screening_decision(&lib1.id, &bib_docs[1].id, -1, 0.2, "elas_ultra")
            .unwrap();
        assert_eq!(q2.excluded_count, 1);

        // Real Expedition + YAKE AutoTags
        let exp = engine
            .run_expedition_and_autotags(
                &lib1.id,
                &["spaced repetition".into()],
                &["paper".into()],
                2,
                true,
            )
            .unwrap();
        assert!(!exp.themes.is_empty());
        assert!(exp.tags_updated > 0);

        // Real Citation Network analysis
        engine
            .store()
            .upsert_citation_edge(&CitationEdge {
                library_id: lib1.id.clone(),
                citing_work_key: "10.1145/3534678.3539081".into(),
                cited_work_key: "10.1038/s42256-020-00287-7".into(),
                source_api: "crossref".into(),
            })
            .unwrap();
        let net = engine.get_citation_network_view(&lib1.id).unwrap();
        assert_eq!(net.analysis.nodes.len(), 2);

        // Real FSRS interval preview + Anki .apkg export/import roundtrip
        let card = engine
            .create_flashcard_simple(
                &lib1.id,
                None,
                "What does FSRS model?",
                "Difficulty, Stability, and Retrievability",
                folio_model::CardKind::Basic,
            )
            .unwrap();
        let prev = engine.preview_srs_card_intervals(&card).unwrap();
        assert!(prev.easy_days >= prev.good_days);
        let apkg = engine.export_library_apkg("Folio Test").unwrap();
        let reimported = engine.import_apkg_bytes(&lib2.id, &apkg).unwrap();
        assert_eq!(reimported.len(), 1);

        // Real Hayagriva CSL bibliography rendering
        let (inlines, bib_lines) = engine
            .render_library_csl_preview(&lib1.id, &["ye2022fsrs".into()], false)
            .unwrap();
        assert_eq!(inlines.len(), 1);
        assert_eq!(bib_lines.len(), 1);
    }

    #[test]
    fn wave5_office_ink_search_refs_and_citations_end_to_end() {
        let dir = tempfile::tempdir().unwrap();
        let mut engine = StudioEngine::open(dir.path()).unwrap();
        let lib = engine.ensure_default_library().unwrap();

        let _doc = engine
            .create_vanilla_reference(
                &lib.id,
                "FSRS Memory Stability Model",
                "Jarrett Ye",
                Some(2022),
                "KDD",
                Some("10.1145/3534678.3539081".into()),
                "@article{ye2022fsrs, title={FSRS Memory Stability Model}, author={Ye, Jarrett}, year={2022}}",
            )
            .unwrap();

        // 1. IronCalc Research Evidence Matrix + xlsx export/import roundtrip
        let wb = engine.build_library_evidence_workbook(&lib.id).unwrap();
        assert_eq!(wb.sheets.len(), 1);
        let xlsx_path = dir.path().join("evidence.xlsx");
        let n_xlsx = engine.export_spreadsheet_file(&wb, &xlsx_path).unwrap();
        assert!(n_xlsx > 1500);
        let re_wb = engine.import_spreadsheet_file(&xlsx_path).unwrap();
        assert!(
            re_wb.sheets[0]
                .cells
                .iter()
                .any(|c| c.display.contains("FSRS Memory Stability Model"))
        );

        // 2. Rich Word .docx export with Hayagriva CSL citation formatting + re-import
        let word_doc = WordDocumentModel {
            title: "Draft Synthesis".into(),
            blocks: vec![
                WordBlock::Heading {
                    level: 1,
                    text: "Draft Synthesis".into(),
                },
                WordBlock::Paragraph {
                    text: "Spaced repetition improves retention [@ye2022fsrs].".into(),
                    bold: false,
                    italic: false,
                },
            ],
        };
        let docx_path = dir.path().join("draft.docx");
        let n_docx = engine
            .export_word_docx_file(&lib.id, &word_doc, true, false, &docx_path)
            .unwrap();
        assert!(n_docx > 600);
        let imported_docx = engine.import_word_docx_file(&docx_path).unwrap();
        assert!(!imported_docx.blocks.is_empty());

        // 3. Searchable Stylus Ink page transcript + retrieval
        let nb = engine
            .create_ink_notebook(
                &lib.id,
                None,
                "Lecture 04 Memory Curves".into(),
                PaperMode::Fixed,
                PaperTemplate::default(),
            )
            .unwrap();
        engine
            .upsert_ink_page_transcript(
                &lib.id,
                &nb.id,
                2,
                "Handwritten derivation of exponential forgetting curve and FSRS retrievability.",
            )
            .unwrap();
        let saved_t = engine.get_ink_page_transcript(&nb.id, 2).unwrap();
        assert!(saved_t.contains("retrievability"));
        let ink_hits = engine
            .search_ink_notes(&lib.id, "forgetting curve")
            .unwrap();
        assert_eq!(ink_hits.len(), 1);
        assert_eq!(ink_hits[0].notebook_id, nb.id);
        assert_eq!(ink_hits[0].page_index, 2);

        // 4. Manual citation relationship mapping
        let net = engine
            .add_manual_citation_edge(&lib.id, "ye2022fsrs", "wozniak1994sm2")
            .unwrap();
        assert_eq!(net.analysis.nodes.len(), 2);
        assert_eq!(net.edges.len(), 1);
    }
}
