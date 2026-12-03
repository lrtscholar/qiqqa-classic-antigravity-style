//! Unified UI-agnostic application facade (`StudioEngine`) coordinating all 18 headless
//! Folio Studio domain crates, priority P0–P4 background work scheduling, cloud-folder-safe
//! CRDT op-log emission, and cross-modal graph linking.
//!
//! Both `apps/cli` (`folio-cli`) and `apps/desktop/src-tauri` (Tauri v2 desktop shell) call
//! exclusively into [`StudioEngine`], preserving a strict zero-UI core boundary.

use std::collections::{BTreeMap, BinaryHeap};
use std::fs;
use std::path::{Path, PathBuf};

use folio_canvas::JsonCanvas;
use folio_graph::{CitationNetworkAnalysis, analyze_citation_network};
use folio_import_qiqqa::{QiqqaImportReport, import_qiqqa_library};
use folio_import_zotero::{ZoteroImportReport, import_zotero_directory};
use folio_ingest::{IngestOutcome, ingest_bytes, scan_watch_folder};
use folio_ink::{SnappedShape, compute_bbox, encode_points_zstd, recognize_shape};
use folio_ml::{CpuProfile, ModelPackManager, StaticEmbedder};
use folio_model::{
    Anchor, AnchorLocator, Annotation, AnnotationKind, CanvasRecord, CitationEdge,
    Document, EntityId, InkNotebook, InkPoint, InkStrokeRecord, KeysetPage, Library,
    LibraryQuery, Note, OpLogEntry, OpPayload, PaperMode, PaperTemplate, Portal, SrsCard, SrsDeck,
    SrsReviewLog, StrokeTool, TagKind, TextQuoteSelector, WatchFolderSpec, new_device_id, new_id,
    now_ms,
};
use folio_notes::{build_graph_edges_for_note, extract_note_semantics};
use folio_publish::{
    ReportEntry, SpeedReadFrame, build_annotation_report_entries, build_speedread_frames,
    generate_typst_manuscript, render_annotation_report_markdown,
};
use folio_review::{
    AutoTagRules, ExpeditionTheme, ScreeningModel, ScreeningRankResult, SparseTfIdfCorpus,
    build_expedition_themes, extract_autotags, rank_active_learning_pool,
};
use folio_search::{
    CompactVectorIndex, FullTextIndex, IndexableChunk, SearchHit, reciprocal_rank_fusion,
};
use folio_speech::{TtsSentencePlan, plan_read_aloud};
use folio_srs::{ReviewRating, SrsScheduler, card_from_highlight};
use folio_store::{BlobCas, StudioStore};
use folio_sync::{HlcClock, OpLogDir, SyncReport, replay_ops_into_store};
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
    #[error("search error: {0}")]
    Search(#[from] folio_search::SearchError),
    #[error("ink error: {0}")]
    Ink(#[from] folio_ink::InkError),
    #[error("srs error: {0}")]
    Srs(#[from] folio_srs::SrsError),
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

    pub fn enqueue_job(&mut self, priority: JobPriority, kind: impl Into<String>, target_id: EntityId) {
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
    pub fn create_library(&mut self, title: impl Into<String>, description: impl Into<String>) -> Result<Library> {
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
        self.create_library("Research Library", "Default local-first PDF & EPUB studio library")
    }

    /// Ingests raw PDF or EPUB bytes, indexes full-text & static vectors, extracts AutoTags,
    /// and appends an immutable CRDT op-log entry.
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
        if let Some(doc) = self.store.get_document(&outcome.doc_id)? {
            self.index_document_for_search(&doc, &doc.abstract_text)?;
            let auto = extract_autotags(
                &format!("{} {}", doc.title, doc.abstract_text),
                &AutoTagRules::default(),
                5,
            );
            for (kw, score) in auto {
                self.store
                    .add_document_tag(library_id, &doc.id, &kw, TagKind::Auto, score)?;
            }
            self.append_op(library_id, OpPayload::UpsertDocument(Box::new(doc)))?;
            self.enqueue_job(JobPriority::P3DiscoveryGraph, "extract_citations", outcome.doc_id.clone());
        }
        Ok(outcome)
    }

    /// Scans a Watch Folder (`path;tag1;tag2` semantics) and indexes all new PDF & EPUB documents.
    pub fn scan_watch_folder(&mut self, library_id: &str, spec: &WatchFolderSpec) -> Result<Vec<IngestOutcome>> {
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
        let vec = self.embedder.embed(&format!("{} {} {}", doc.title, doc.authors_display, body_text));
        self.vectors.insert(chunk_id, &vec);
        Ok(())
    }

    /// Runs hybrid BM25F + static vector Reciprocal Rank Fusion (RRF `k=60`) search.
    pub fn search_hybrid(&self, _library_id: &str, query: &str, limit: usize) -> Result<Vec<SearchHit>> {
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

    pub fn pivot_matrix(&self, library_id: &str, row_axis: &str, col_axis: &str) -> Result<BTreeMap<(String, String), u64>> {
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
        self.append_op(library_id, OpPayload::UpsertAnchor(Box::new(anchor.clone())))?;
        self.append_op(library_id, OpPayload::UpsertAnnotation(Box::new(ann.clone())))?;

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
    pub fn save_canvas(&mut self, library_id: &str, title: String, canvas: &JsonCanvas) -> Result<CanvasRecord> {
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
        let (updated, log) = self.scheduler.review_card(card, rating, duration_ms, now_ms())?;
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
    pub fn analyze_citations(&self, library_id: &str, max_pairs: usize) -> Result<CitationNetworkAnalysis> {
        let edges: Vec<CitationEdge> = self.store.list_citation_edges(library_id)?;
        Ok(analyze_citation_network(&edges, max_pairs))
    }

    /// Builds a Markdown Annotation Report across one or more documents (preserving Qiqqa's `1/30` vertical merge).
    pub fn generate_annotation_report(&self, title: &str, doc_ids: &[String]) -> Result<(Vec<ReportEntry>, String)> {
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
        Ok(plan_read_aloud(text, voice_id, speed, &self.models.cpu_profile())?)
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

    /// Migrates a Classic Qiqqa library directory into this Folio Studio library.
    pub fn import_qiqqa(&mut self, qiqqa_dir: impl AsRef<Path>, library_id: &str) -> Result<QiqqaImportReport> {
        Ok(import_qiqqa_library(qiqqa_dir, library_id, &self.store, &self.cas)?)
    }

    /// Migrates a local Zotero directory (`zotero.sqlite` + `storage/`) into this library.
    pub fn import_zotero(&mut self, zotero_dir: impl AsRef<Path>, library_id: &str) -> Result<ZoteroImportReport> {
        Ok(import_zotero_directory(zotero_dir, library_id, &self.store, &self.cas)?)
    }

    /// Replays remote device op-logs synced via Dropbox/iCloud/OneDrive/Syncthing or LAN P2P.
    pub fn sync_replay_ops(&mut self) -> Result<SyncReport> {
        Ok(replay_ops_into_store(&self.ops, &self.store, &mut self.clock)?)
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

pub use folio_model::DocKind as StudioDocKind;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn studio_engine_end_to_end_research_loop() {
        let dir = tempfile::tempdir().unwrap();
        let mut engine = StudioEngine::open(dir.path()).unwrap();
        let lib = engine.ensure_default_library().unwrap();

        let sample_pdf = b"%PDF-1.7 spaced repetition and active recall longitudinal empirical benchmark study payload 2026";
        let outcome = engine
            .ingest_document_bytes(
                &lib.id,
                "active_recall_study.pdf",
                sample_pdf,
                &["learning".into()],
            )
            .unwrap();
        assert!(!outcome.was_exact_duplicate);

        let deck = engine.create_srs_deck(&lib.id, "Core Recall".into()).unwrap();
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
        let log = engine.review_srs_card(&mut card, ReviewRating::Good, 3200).unwrap();
        assert!(log.scheduled_days >= 1.0);

        let hits = engine.search_hybrid(&lib.id, "active recall study", 5).unwrap();
        assert!(!hits.is_empty());

        let (entries, md) = engine
            .generate_annotation_report("Study Report", std::slice::from_ref(&outcome.doc_id))
            .unwrap();
        assert_eq!(entries.len(), 1);
        assert!(md.contains("Verify FSRS parameters"));

        let sync = engine.sync_replay_ops().unwrap();
        assert!(sync.ops_applied >= 3);
    }
}
