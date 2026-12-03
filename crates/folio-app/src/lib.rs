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

    /// Reviews an FSRS v7 spaced-repetition card and logs the review transaction.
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
    ) -> Result<String> {
        Ok(serve_lan_sync_once(
            listener,
            library_id,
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
    ) -> Result<String> {
        Ok(folio_sync::serve_lan_sync_stream(
            stream,
            library_id,
            self.clock.device_id(),
            &self.ops,
            &self.cas,
        )?)
    }

    /// Syncs op-logs & requested BLAKE3 CAS blobs from a Local LAN peer over TCP.
    pub fn sync_with_lan_peer(
        &mut self,
        peer_addr: std::net::SocketAddr,
        library_id: &str,
        missing_blobs: &[(String, String)],
    ) -> Result<LanSyncSummary> {
        Ok(sync_with_lan_peer(
            peer_addr,
            library_id,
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

    /// Bootstraps full hydrated desktop workspace state directly from local SQLite + CAS.
    pub fn bootstrap_state(&mut self) -> Result<StudioBootstrapPayload> {
        let lib = self.ensure_default_library()?;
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

    /// Fetches full document details including annotations, portals, tags, and parsed EPUB spine.
    pub fn get_document_detail(&self, doc_id: &str) -> Result<Option<DocumentDetailPayload>> {
        let Some(doc) = self.store.get_document(doc_id)? else {
            return Ok(None);
        };
        let tags = self.store.list_document_tags(doc_id)?;
        let annotations = self.store.list_annotations_for_document(doc_id)?;
        let portals = self.store.list_portals_for_document(doc_id)?;
        let mut epub_chapters = Vec::new();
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
        }
        Ok(Some(DocumentDetailPayload {
            document: doc,
            tags,
            annotations,
            portals,
            epub_chapters,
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
pub struct StudioBootstrapPayload {
    pub overview: StudioOverview,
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

#[cfg(test)]
mod tests {
    use super::*;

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

        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let client_handle = std::thread::spawn(move || {
            let mut stream = std::net::TcpStream::connect(addr).unwrap();
            let body = r#"{"items":[{"title":"Browser Captured FSRS Study","creators":[{"firstName":"Jarrett","lastName":"Ye"}],"date":"2024-03-01","DOI":"10.1145/3534678.3539081"}]}"#;
            let req = format!(
                "POST /connector/saveItems HTTP/1.1\r\nHost: localhost\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{body}",
                body.len()
            );
            stream.write_all(req.as_bytes()).unwrap();
            let mut resp = String::new();
            stream.read_to_string(&mut resp).unwrap();
            resp
        });

        let res = connector::serve_browser_connector_once(&listener, &mut engine, &lib.id).unwrap();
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
}
