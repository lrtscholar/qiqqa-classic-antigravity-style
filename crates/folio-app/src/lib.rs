//! Unified UI-agnostic application facade (`StudioEngine`) coordinating all 18 headless
//! Folio Studio domain crates, priority P0–P4 background work scheduling, cloud-folder-safe
//! CRDT op-log emission, and cross-modal graph linking.
//!
//! Both `apps/cli` (`folio-cli`) and `apps/desktop/src-tauri` (Tauri v2 desktop shell) call
//! exclusively into [`StudioEngine`], preserving a strict zero-UI core boundary.

pub mod connector;
pub mod connector_cite;
pub mod connector_hub;
pub mod connector_snapshot;
mod engine_attachments;
mod engine_desktop_collections;
mod engine_desktop_docs;
mod engine_desktop_ink;
mod engine_desktop_library;
mod engine_desktop_merge;
mod engine_desktop_office;
mod engine_ingest_search;
mod engine_io_sync;
mod engine_research;
mod engine_suites;
mod engine_word_citations;
pub mod local_api;
pub use engine_attachments::{
    AttachmentIndex, AttachmentView, DocFileStats, IntegrityItem, IntegrityReport, OrphanBlob,
    PrimarySelection,
};
pub use engine_desktop_collections::{LibraryModelState, TrashedDocument};
pub use engine_desktop_docs::CitationExportSnapshot;
pub use engine_research::ReaderHighlightRef;
pub use engine_suites::{SuiteBackupInfo, SuiteSnapshotSaveReport};
pub use engine_word_citations::WordCitationSpan;
#[cfg(test)]
mod tests;
#[cfg(test)]
mod tests_attachments;
#[cfg(test)]
mod tests_library;
#[cfg(test)]
mod tests_zotero_import;

use std::collections::{BTreeMap, BinaryHeap, HashMap};
use std::fs;
use std::path::{Path, PathBuf};

use folio_canvas::JsonCanvas;
use folio_citations::{CLEAN_SHEET_AUTHOR_YEAR_CSL, CLEAN_SHEET_NUMERIC_CSL, export_bibtex};
use folio_epub::parse_epub_bytes;
use folio_graph::{CitationNetworkAnalysis, analyze_citation_network};
use folio_import_qiqqa::{
    DocxInCiteMigrationReport, QiqqaImportReport, import_qiqqa_library, migrate_legacy_qiqqa_docx,
};
use folio_import_zotero::{
    PreparedZoteroImport, ZoteroImportOptions, ZoteroImportOutcome, import_prepared,
    prepare_zotero_import,
};
use folio_ingest::{IngestOutcome, ingest_bytes, scan_watch_folder};
use folio_ink::{
    SnappedShape, compute_bbox, decode_points_zstd, encode_points_zstd, recognize_shape,
};
use folio_ml::{
    CpuProfile, ModelPackDiagnostic, ModelPackManager, RerankCandidate, StaticEmbedder,
    curated_model_catalog, diagnose_installed_packs, rerank_passages_cpu,
};
use folio_model::{
    Anchor, AnchorLocator, Annotation, AnnotationKind, CanvasRecord, CitationEdge, Collection,
    DocKind, Document, EntityId, InkNotebook, InkPoint, InkStrokeRecord, KeysetPage, Library,
    LibraryQuery, NormRect, Note, OcrStatus, OpLogEntry, OpPayload, PaperMode, PaperTemplate,
    Portal, SrsCard, SrsDeck, SrsReviewLog, StrokeTool, TagKind, TextQuoteSelector,
    WatchFolderSpec, new_device_id, new_id, now_ms,
};
use folio_notes::{build_graph_edges_for_note, extract_note_semantics};
use folio_office::{
    SpreadsheetCell, SpreadsheetSheet, SpreadsheetWorkbook, WordBlock, WordDocumentModel,
    evaluate_workbook, export_docx_bytes, export_sheet_csv, export_xlsx_bytes, import_csv_text,
    import_docx_file, import_xlsx_bytes,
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
    #[error("invalid input: {0}")]
    InvalidInput(String),
}

pub type Result<T> = std::result::Result<T, AppError>;

/// Portable mirror of every studio-suite payload, written next to `meta.sqlite` so a plain
/// folder copy, Syncthing/Dropbox sync or zip backup of the vault captures the Obsidian vault,
/// Notion databases, Anki decks, Writer manuscripts, Calc sheets and PRISMA protocols too.
pub const STUDIO_SUITES_BUNDLE_FILE: &str = "studio-suites.json";
pub const STUDIO_SUITES_BUNDLE_FORMAT: &str = "folio-studio-suites";
pub const STUDIO_SUITES_BUNDLE_VERSION: u32 = 1;
/// Folder (inside the vault) holding a copy of every suite payload removed by a pruning save.
pub const SUITE_PRUNE_BACKUP_DIR: &str = "suite-backups";
/// How many backups of each kind (removed, overwritten) are kept; older ones are deleted.
pub const SUITE_PRUNE_BACKUP_KEEP: usize = 50;
/// Backups younger than this are never trimmed, however many there are.
pub const SUITE_BACKUP_MIN_AGE_DAYS: i64 = 30;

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

    pub(crate) fn append_op(&mut self, library_id: &str, payload: OpPayload) -> Result<()> {
        self.append_ops(library_id, vec![payload])
    }

    /// Appends ops as one batch (one frame per log), in order, each with its own HLC. Manual
    /// tag adds/removals also record their HLC so ops replayed later from other devices resolve
    /// last-writer-wins against this device's own changes.
    pub(crate) fn append_ops(&mut self, library_id: &str, payloads: Vec<OpPayload>) -> Result<()> {
        if payloads.is_empty() {
            return Ok(());
        }
        let entries = self.op_entries(library_id, payloads);
        self.record_op_entries(&entries)?;
        let dev_id = self.clock.device_id().to_string();
        self.ops.append_batch(&dev_id, &entries)?;
        Ok(())
    }

    /// Gives each op its HLC (in order) without writing anything.
    pub(crate) fn op_entries(
        &mut self,
        library_id: &str,
        payloads: Vec<OpPayload>,
    ) -> Vec<OpLogEntry> {
        payloads
            .into_iter()
            .map(|payload| OpLogEntry {
                hlc: self.clock.tick(),
                library_id: library_id.to_string(),
                payload,
            })
            .collect()
    }

    /// Writes what the store keeps of each op (the rows of library-model ops, and the change
    /// clocks that later ops from other devices resolve against). The op-log is not written.
    pub(crate) fn record_op_entries(&mut self, entries: &[OpLogEntry]) -> Result<()> {
        for e in entries {
            match &e.payload {
                OpPayload::AddTag {
                    doc_id,
                    name,
                    kind: TagKind::Manual,
                    ..
                } => {
                    self.store
                        .record_tag_change(doc_id, name, &e.hlc.to_sortable_string(), true)?
                }
                OpPayload::RemoveTag { doc_id, name } => self.store.record_tag_change(
                    doc_id,
                    name,
                    &e.hlc.to_sortable_string(),
                    false,
                )?,
                // Collections, membership, relations and purges are written here, with the op's
                // own HLC, so later ops from other devices resolve last-writer-wins against them.
                OpPayload::UpsertCollection(_)
                | OpPayload::SetCollectionMembership { .. }
                | OpPayload::SetItemRelation { .. }
                | OpPayload::PurgeDocument { .. }
                | OpPayload::PurgeCollection { .. } => self
                    .store
                    .apply_library_model_op(&e.payload, &e.hlc.to_sortable_string())?,
                OpPayload::UpsertAttachment(_) | OpPayload::PurgeAttachment { .. } => self
                    .store
                    .apply_attachment_op(&e.payload, &e.hlc.to_sortable_string())?,
                OpPayload::SetLibraryMark { mark, key, present } => {
                    self.store.apply_library_mark(
                        &e.library_id,
                        mark,
                        key,
                        *present,
                        &e.hlc.to_sortable_string(),
                    )?;
                }
                // The record's change clock decides whether a purge from another device
                // still applies here (a restore or edit after it keeps the record).
                OpPayload::UpsertDocument(doc) => {
                    let hlc = e.hlc.to_sortable_string();
                    self.store.record_document_change(&doc.id, &hlc)?;
                    self.store.record_document_content_change(&doc.id, &hlc)?;
                }
                OpPayload::SoftDeleteDocument { doc_id } => self
                    .store
                    .record_document_change(doc_id, &e.hlc.to_sortable_string())?,
                _ => {}
            }
        }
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
    /// Verified targets of the visible portals, keyed by the anchor's own ID.
    #[serde(default)]
    pub portal_targets: Vec<Anchor>,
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
    /// `1` include, `-1` exclude, `2` maybe (undecided, kept out of the model), `0` not screened.
    pub decision: i8,
    /// Exclusion reason (or note) recorded with the decision; empty when none.
    #[serde(default)]
    pub reason: String,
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
    pub document_count: u64,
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

pub use engine_desktop_merge::DuplicateMergeOutcome;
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
