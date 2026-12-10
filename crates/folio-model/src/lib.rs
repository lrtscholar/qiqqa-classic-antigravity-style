//! Unified domain data model for Folio Studio.
//!
//! Every capability across the studio (PDF/EPUB reading, Sioyek portals, stylus ink,
//! rich Markdown notes, Brainstorm JSONCanvas, FSRS flashcards, citations, systematic
//! review, and audio recordings) shares a single sortable UUIDv7 identity space and
//! a unified [`Anchor`] contract.

use serde::{Deserialize, Serialize};
use uuid::Uuid;

/// Sortable 128-bit UUIDv7 string identifier shared across all entities.
pub type EntityId = String;

/// Generates a fresh monotonic time-ordered UUIDv7 identifier.
pub fn new_id() -> EntityId {
    Uuid::now_v7().to_string()
}

/// Generates a new device/actor ULID identifier (never shared across machines).
pub fn new_device_id() -> String {
    ulid::Ulid::generate().to_string()
}

/// Returns current Unix epoch time in milliseconds.
pub fn now_ms() -> i64 {
    chrono::Utc::now().timestamp_millis()
}

/// Hybrid Logical Clock timestamp with deterministic total ordering across devices.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
pub struct HlcTimestamp {
    pub wall_ms: u64,
    pub counter: u16,
    pub device_id: String,
}

impl HlcTimestamp {
    pub fn new(wall_ms: u64, counter: u16, device_id: impl Into<String>) -> Self {
        Self {
            wall_ms,
            counter,
            device_id: device_id.into(),
        }
    }

    /// Lexicographically sortable canonical wire string (`{wall:016x}-{counter:04x}-{device}`).
    pub fn to_sortable_string(&self) -> String {
        format!(
            "{:016x}-{:04x}-{}",
            self.wall_ms, self.counter, self.device_id
        )
    }

    pub fn parse(s: &str) -> Option<Self> {
        let mut parts = s.splitn(3, '-');
        let wall_ms = u64::from_str_radix(parts.next()?, 16).ok()?;
        let counter = u16::from_str_radix(parts.next()?, 16).ok()?;
        let device_id = parts.next()?.to_string();
        Some(Self {
            wall_ms,
            counter,
            device_id,
        })
    }
}

/// Supported primary document kinds with PDF & EPUB 2/3 first-class parity.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DocKind {
    Pdf,
    EpubReflow,
    EpubFixed,
    Vanilla,
}

impl DocKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Pdf => "pdf",
            Self::EpubReflow => "epub_reflow",
            Self::EpubFixed => "epub_fixed",
            Self::Vanilla => "vanilla",
        }
    }

    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "pdf" => Some(Self::Pdf),
            "epub_reflow" => Some(Self::EpubReflow),
            "epub_fixed" => Some(Self::EpubFixed),
            "vanilla" => Some(Self::Vanilla),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum OcrStatus {
    None,
    Embedded,
    OcrDone,
    Failed,
}

impl OcrStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::None => "none",
            Self::Embedded => "embedded",
            Self::OcrDone => "ocr_done",
            Self::Failed => "failed",
        }
    }

    pub fn parse(s: &str) -> Self {
        match s {
            "embedded" => Self::Embedded,
            "ocr_done" => Self::OcrDone,
            "failed" => Self::Failed,
            _ => Self::None,
        }
    }
}

/// Top-level research library container (local-first, cloud-folder portable).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Library {
    pub id: EntityId,
    pub title: String,
    pub description: String,
    pub watch_folders: Vec<WatchFolderSpec>,
    pub created_at_ms: i64,
}

/// Watch-folder entry preserving Classic Qiqqa's `path;tag1;tag2` auto-tagging workflow.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct WatchFolderSpec {
    pub path: String,
    pub auto_tags: Vec<String>,
    pub recursive: bool,
}

/// Unified bibliographic + physical document record (PDF, EPUB 2/3, or Vanilla Reference).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Document {
    pub id: EntityId,
    pub library_id: EntityId,
    pub doc_kind: DocKind,
    pub content_blake3: Option<String>,
    /// Preserved exact Classic Qiqqa variable-length X1 SHA-1 or `<GUID>_REF`.
    pub legacy_qiqqa_fp: Option<String>,
    /// 64-bit near-duplicate SimHash fingerprint over normalized title + abstract/text.
    pub simhash64: Option<u64>,
    pub file_size_bytes: u64,
    pub page_or_spine_cnt: u32,

    pub title: String,
    pub authors_display: String,
    pub year: Option<i32>,
    pub venue: String,
    pub doi: Option<String>,
    pub arxiv_id: Option<String>,
    pub isbn: Option<String>,
    pub openalex_id: Option<String>,
    pub citekey: Option<String>,
    pub csl_json: serde_json::Value,
    pub bibtex_raw: String,
    pub abstract_text: String,

    pub reading_stage: String,
    pub rating: u8,
    pub is_favourite: bool,
    pub have_hardcopy: bool,
    pub color_argb: Option<u32>,
    pub last_location_json: Option<String>,
    pub ocr_status: OcrStatus,
    pub index_generation: i64,

    pub added_at_ms: i64,
    pub modified_at_ms: i64,
    pub last_read_at_ms: Option<i64>,
    pub deleted_hlc: Option<String>,
}

impl Document {
    pub fn new_minimal(
        library_id: impl Into<String>,
        doc_kind: DocKind,
        title: impl Into<String>,
    ) -> Self {
        let now = now_ms();
        Self {
            id: new_id(),
            library_id: library_id.into(),
            doc_kind,
            content_blake3: None,
            legacy_qiqqa_fp: None,
            simhash64: None,
            file_size_bytes: 0,
            page_or_spine_cnt: 0,
            title: title.into(),
            authors_display: String::new(),
            year: None,
            venue: String::new(),
            doi: None,
            arxiv_id: None,
            isbn: None,
            openalex_id: None,
            citekey: None,
            csl_json: serde_json::json!({}),
            bibtex_raw: String::new(),
            abstract_text: String::new(),
            reading_stage: "Unread".to_string(),
            rating: 0,
            is_favourite: false,
            have_hardcopy: false,
            color_argb: None,
            last_location_json: None,
            ocr_status: OcrStatus::None,
            index_generation: 0,
            added_at_ms: now,
            modified_at_ms: now,
            last_read_at_ms: None,
            deleted_hlc: None,
        }
    }

    /// Computes a deterministic folded sort key for fast 100k SQLite keyset sorting.
    pub fn title_sort_key(&self) -> String {
        self.title
            .trim()
            .to_lowercase()
            .chars()
            .filter(|c| c.is_alphanumeric() || c.is_whitespace())
            .collect()
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TagKind {
    Manual,
    Auto,
    Theme,
}

impl TagKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Manual => "manual",
            Self::Auto => "auto",
            Self::Theme => "theme",
        }
    }

    pub fn parse(s: &str) -> Self {
        match s {
            "auto" => Self::Auto,
            "theme" => Self::Theme,
            _ => Self::Manual,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Tag {
    pub id: EntityId,
    pub library_id: EntityId,
    pub name: String,
    pub tag_kind: TagKind,
    pub color_argb: Option<u32>,
}

/// Normalized rectangle in `[0.0, 1.0]` page coordinates with top-left origin.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct NormRect {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

impl NormRect {
    pub fn new(x: f64, y: f64, w: f64, h: f64) -> Self {
        Self { x, y, w, h }
    }

    pub fn is_valid(&self) -> bool {
        self.w > 0.0 && self.h > 0.0 && self.x.is_finite() && self.y.is_finite()
    }

    pub fn union(&self, other: &Self) -> Self {
        let min_x = self.x.min(other.x);
        let min_y = self.y.min(other.y);
        let max_x = (self.x + self.w).max(other.x + other.w);
        let max_y = (self.y + self.h).max(other.y + other.h);
        Self {
            x: min_x,
            y: min_y,
            w: (max_x - min_x).max(0.0),
            h: (max_y - min_y).max(0.0),
        }
    }
}

/// W3C Web Annotation `TextQuoteSelector` for reflow-safe fuzzy re-anchoring.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TextQuoteSelector {
    pub exact: String,
    pub prefix: String,
    pub suffix: String,
}

/// Unified structural locator across PDF, EPUB, Ink, Notes, Canvas, and Audio.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum AnchorLocator {
    PdfRegion {
        page: u32,
        quads: Vec<NormRect>,
        rotation: i16,
    },
    PdfRect {
        page: u32,
        rect: NormRect,
        region_type: String,
    },
    EpubCfi {
        cfi: String,
        spine_idx: u32,
    },
    InkGroup {
        notebook_id: EntityId,
        page_index: u32,
        stroke_ids: Vec<EntityId>,
        bbox: NormRect,
    },
    NoteBlock {
        note_id: EntityId,
        block_id: String,
    },
    CanvasNode {
        canvas_id: EntityId,
        node_id: String,
    },
    AudioSpan {
        recording_id: EntityId,
        start_ms: u64,
        end_ms: u64,
    },
}

impl AnchorLocator {
    pub fn kind_str(&self) -> &'static str {
        match self {
            Self::PdfRegion { .. } => "pdf_region",
            Self::PdfRect { .. } => "pdf_rect",
            Self::EpubCfi { .. } => "epub_cfi",
            Self::InkGroup { .. } => "ink_group",
            Self::NoteBlock { .. } => "note_block",
            Self::CanvasNode { .. } => "canvas_node",
            Self::AudioSpan { .. } => "audio_span",
        }
    }

    pub fn page_or_index(&self) -> Option<i32> {
        match self {
            Self::PdfRegion { page, .. } | Self::PdfRect { page, .. } => Some(*page as i32),
            Self::EpubCfi { spine_idx, .. } => Some(*spine_idx as i32),
            Self::InkGroup { page_index, .. } => Some(*page_index as i32),
            Self::AudioSpan { start_ms, .. } => Some((*start_ms / 1000) as i32),
            Self::NoteBlock { .. } | Self::CanvasNode { .. } => None,
        }
    }
}

/// First-class graph anchor unifying every cross-modal reference in the studio.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Anchor {
    pub id: EntityId,
    pub library_id: EntityId,
    pub target_id: EntityId,
    pub locator: AnchorLocator,
    pub quote: Option<TextQuoteSelector>,
    pub created_at_ms: i64,
    pub deleted_hlc: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AnnotationKind {
    Highlight,
    Note,
    MarginBox,
    Clip,
    OcclusionMask,
}

impl AnnotationKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Highlight => "highlight",
            Self::Note => "note",
            Self::MarginBox => "margin_box",
            Self::Clip => "clip",
            Self::OcclusionMask => "occlusion_mask",
        }
    }

    pub fn parse(s: &str) -> Self {
        match s {
            "note" => Self::Note,
            "margin_box" => Self::MarginBox,
            "clip" => Self::Clip,
            "occlusion_mask" => Self::OcclusionMask,
            _ => Self::Highlight,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Annotation {
    pub id: EntityId,
    pub library_id: EntityId,
    pub anchor_id: EntityId,
    pub ann_kind: AnnotationKind,
    pub color_argb: u32,
    pub body_md: String,
    pub tags: Vec<String>,
    pub rating: u8,
    pub follow_up_ms: Option<i64>,
    pub suppress_in_report: bool,
    pub legacy_pdf_native: bool,
    pub created_at_ms: i64,
    pub modified_at_ms: i64,
    pub deleted_hlc: Option<String>,
}

/// Sioyek-inspired live synchronized Portal linking a reading position to a figure/table/eq/ref.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Portal {
    pub id: EntityId,
    pub library_id: EntityId,
    pub source_anchor_id: EntityId,
    pub target_anchor_id: EntityId,
    pub label: String,
    pub auto_generated: bool,
    pub created_at_ms: i64,
    pub deleted_hlc: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PaperMode {
    Fixed,
    Continuous,
    Infinite,
}

impl PaperMode {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Fixed => "fixed",
            Self::Continuous => "continuous",
            Self::Infinite => "infinite",
        }
    }

    pub fn parse(s: &str) -> Self {
        match s {
            "continuous" => Self::Continuous,
            "infinite" => Self::Infinite,
            _ => Self::Fixed,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PaperPattern {
    Blank,
    Ruled,
    Grid,
    DotGrid,
    Cornell,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PaperTemplate {
    pub pattern: PaperPattern,
    pub spacing_pt: f32,
    pub page_width_pt: f32,
    pub page_height_pt: f32,
    pub background_argb: u32,
    pub smart_dark_invert: bool,
}

impl Default for PaperTemplate {
    fn default() -> Self {
        Self {
            pattern: PaperPattern::DotGrid,
            spacing_pt: 20.0,
            page_width_pt: 595.0,
            page_height_pt: 842.0,
            background_argb: 0xFFFFFDF7,
            smart_dark_invert: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InkNotebook {
    pub id: EntityId,
    pub library_id: EntityId,
    pub attached_doc_id: Option<EntityId>,
    pub title: String,
    pub paper_mode: PaperMode,
    pub template: PaperTemplate,
    pub created_at_ms: i64,
    pub modified_at_ms: i64,
    pub deleted_hlc: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StrokeTool {
    Pen,
    Fountain,
    Pencil,
    Highlighter,
    Shape,
}

impl StrokeTool {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Pen => "pen",
            Self::Fountain => "fountain",
            Self::Pencil => "pencil",
            Self::Highlighter => "highlighter",
            Self::Shape => "shape",
        }
    }

    pub fn parse(s: &str) -> Self {
        match s {
            "fountain" => Self::Fountain,
            "pencil" => Self::Pencil,
            "highlighter" => Self::Highlighter,
            "shape" => Self::Shape,
            _ => Self::Pen,
        }
    }
}

/// High-frequency coalesced stylus sample (120–240 Hz).
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct InkPoint {
    pub x: f32,
    pub y: f32,
    /// Normalized pen pressure in `[0.0, 1.0]`.
    pub pressure: f32,
    /// X tilt angle in degrees `[-90.0, 90.0]`.
    pub tilt_x: f32,
    /// Y tilt angle in degrees `[-90.0, 90.0]`.
    pub tilt_y: f32,
    /// Milliseconds elapsed since stroke start.
    pub dt_ms: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InkStrokeRecord {
    pub id: EntityId,
    pub notebook_id: EntityId,
    pub page_index: u32,
    pub layer_id: String,
    pub tool_kind: StrokeTool,
    pub color_argb: u32,
    pub base_width: f32,
    pub bbox: [f32; 4], // [min_x, min_y, max_x, max_y]
    pub points_zstd: Vec<u8>,
    pub recording_id: Option<EntityId>,
    pub audio_offset_ms: Option<i64>,
    pub legacy_isf_blob: Option<Vec<u8>>,
    pub created_at_ms: i64,
    pub deleted_hlc: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Note {
    pub id: EntityId,
    pub library_id: EntityId,
    pub attached_doc_id: Option<EntityId>,
    pub title: String,
    pub markdown_cache: String,
    pub yrs_state: Option<Vec<u8>>,
    pub created_at_ms: i64,
    pub modified_at_ms: i64,
    pub deleted_hlc: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CanvasRecord {
    pub id: EntityId,
    pub library_id: EntityId,
    pub title: String,
    pub jsoncanvas_blob: String,
    pub created_at_ms: i64,
    pub modified_at_ms: i64,
    pub deleted_hlc: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GraphEdge {
    pub id: EntityId,
    pub library_id: EntityId,
    pub src_kind: String,
    pub src_id: EntityId,
    pub dst_kind: String,
    pub dst_id: EntityId,
    pub relation: String,
    pub created_at_ms: i64,
    pub deleted_hlc: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CardKind {
    Basic,
    Cloze,
    ImageOcclusion,
    MathFormula,
    IncrementalExtract,
}

impl CardKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Basic => "basic",
            Self::Cloze => "cloze",
            Self::ImageOcclusion => "image_occlusion",
            Self::MathFormula => "math_formula",
            Self::IncrementalExtract => "incremental_extract",
        }
    }

    pub fn parse(s: &str) -> Self {
        match s {
            "cloze" => Self::Cloze,
            "image_occlusion" => Self::ImageOcclusion,
            "math_formula" => Self::MathFormula,
            "incremental_extract" => Self::IncrementalExtract,
            _ => Self::Basic,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SrsDeck {
    pub id: EntityId,
    pub library_id: EntityId,
    pub name: String,
    pub fsrs_params_json: String,
    pub anki_deck_id: Option<i64>,
    pub created_at_ms: i64,
    pub deleted_hlc: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SrsCard {
    pub id: EntityId,
    pub deck_id: EntityId,
    pub source_anchor_id: Option<EntityId>,
    pub card_kind: CardKind,
    pub front_md: String,
    pub back_md: String,
    pub occlusion_json: Option<String>,
    pub state: u8,
    pub stability: f32,
    pub difficulty: f32,
    pub due_at_ms: i64,
    pub last_review_ms: Option<i64>,
    pub reps: u32,
    pub lapses: u32,
    pub suspended: bool,
    pub anki_guid: Option<String>,
    pub deleted_hlc: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SrsReviewLog {
    pub id: EntityId,
    pub card_id: EntityId,
    pub rating: u8,
    pub elapsed_days: f32,
    pub scheduled_days: f32,
    pub duration_ms: u32,
    pub reviewed_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CitationEdge {
    pub library_id: EntityId,
    pub citing_work_key: String,
    pub cited_work_key: String,
    pub source_api: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReviewProject {
    pub id: EntityId,
    pub library_id: EntityId,
    pub name: String,
    pub model_preset: String,
    pub created_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReviewDecision {
    pub project_id: EntityId,
    pub doc_id: EntityId,
    /// `-1 = Exclude`, `0 = Unscreened`, `1 = Include`.
    pub decision: i8,
    pub predicted_score: f32,
    pub decided_at_ms: Option<i64>,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AudioRecording {
    pub id: EntityId,
    pub library_id: EntityId,
    pub blob_blake3: String,
    pub duration_ms: u64,
    pub transcript_json: Option<String>,
    pub created_at_ms: i64,
    pub deleted_hlc: Option<String>,
}

/// What an extra attachment of an item is. The item's own file (`Document::content_blake3`)
/// is its primary attachment; these are the others (supplements, other versions, snapshots).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AttachmentKind {
    /// A file copied into the content store (synced like the primary file).
    Stored,
    /// A file left where it is on this computer; only its path is recorded (not synced).
    Linked,
    /// A self-contained HTML copy of a web page, kept in the content store.
    Snapshot,
}

impl AttachmentKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Stored => "stored",
            Self::Linked => "linked",
            Self::Snapshot => "snapshot",
        }
    }

    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "stored" => Some(Self::Stored),
            "linked" => Some(Self::Linked),
            "snapshot" => Some(Self::Snapshot),
            _ => None,
        }
    }
}

/// A highlight in a web snapshot, anchored by the quoted text and its surroundings (a W3C
/// text-quote selector), so it can be found again whatever the layout.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SnapshotHighlight {
    pub id: EntityId,
    pub exact: String,
    #[serde(default)]
    pub prefix: String,
    #[serde(default)]
    pub suffix: String,
    #[serde(default)]
    pub color: String,
    #[serde(default)]
    pub comment: String,
    pub created_at_ms: i64,
}

/// An extra attachment of a document. Last writer wins by HLC per attachment; removing one moves
/// it to the trash (`deleted_hlc`), and [`OpPayload::PurgeAttachment`] deletes it for good.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Attachment {
    pub id: EntityId,
    pub library_id: EntityId,
    pub doc_id: EntityId,
    pub kind: AttachmentKind,
    pub title: String,
    /// File name shown, used when the file is opened in another app or exported, and the name
    /// on disk for linked files (`Smith 2020 - Title.pdf`).
    #[serde(default)]
    pub file_name: String,
    /// BLAKE3 key in the content store (stored files and snapshots).
    #[serde(default)]
    pub content_blake3: Option<String>,
    /// Lower-case file extension (`pdf`, `epub`, `html`, `docx`...), also the content-store suffix.
    #[serde(default)]
    pub ext: String,
    /// Linked files: the path, relative to the linked-attachment base directory when
    /// `link_relative` is set, else absolute.
    #[serde(default)]
    pub link_path: Option<String>,
    #[serde(default)]
    pub link_relative: bool,
    #[serde(default)]
    pub mime: String,
    #[serde(default)]
    pub size_bytes: u64,
    /// Where the file or snapshot came from (web address), when known.
    #[serde(default)]
    pub source_url: String,
    /// Snapshot highlights (empty for other kinds).
    #[serde(default)]
    pub highlights: Vec<SnapshotHighlight>,
    pub added_at_ms: i64,
    pub modified_at_ms: i64,
    #[serde(default)]
    pub deleted_hlc: Option<String>,
}

/// A manual collection (folder) in a library. Collections nest through `parent_id`; an item can
/// sit in many collections (see [`OpPayload::SetCollectionMembership`]). Deleting a collection
/// moves it to the trash (`deleted_hlc` set) and keeps its items in the library.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Collection {
    pub id: EntityId,
    pub library_id: EntityId,
    pub parent_id: Option<EntityId>,
    pub name: String,
    /// Position among siblings (ascending); ties sort by name.
    pub sort_order: i32,
    pub created_at_ms: i64,
    pub modified_at_ms: i64,
    pub deleted_hlc: Option<String>,
    /// The fields this change sets, for per-field last-writer-wins: any of
    /// [`Collection::FIELD_NAME`], [`Collection::FIELD_PARENT`] (parent and position) and
    /// [`Collection::FIELD_TRASH`]. Empty means every field (a new collection, or an op written
    /// before fields were merged one by one). Never stored; only carried by the op.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub changed: Vec<String>,
}

impl Collection {
    pub const FIELD_NAME: &'static str = "name";
    pub const FIELD_PARENT: &'static str = "parent";
    pub const FIELD_TRASH: &'static str = "trash";
    pub const FIELDS: [&'static str; 3] = [Self::FIELD_NAME, Self::FIELD_PARENT, Self::FIELD_TRASH];

    /// Whether this change sets `field` (see [`Collection::changed`]).
    pub fn sets(&self, field: &str) -> bool {
        self.changed.is_empty() || self.changed.iter().any(|f| f == field)
    }

    /// This record as a change of `fields` only.
    pub fn changing(mut self, fields: &[&str]) -> Self {
        self.changed = fields.iter().map(|f| f.to_string()).collect();
        self
    }

    pub fn new(
        library_id: impl Into<String>,
        parent_id: Option<EntityId>,
        name: impl Into<String>,
    ) -> Self {
        let now = now_ms();
        Self {
            id: new_id(),
            library_id: library_id.into(),
            parent_id,
            name: name.into(),
            sort_order: 0,
            created_at_ms: now,
            modified_at_ms: now,
            deleted_hlc: None,
            changed: Vec::new(),
        }
    }
}

/// "My publications": records the user authored (key: the document id).
pub const LIBRARY_MARK_MY_PUBLICATION: &str = "my-publication";
/// "Not duplicates": two records the user says are different works (key: `a|b`, a < b).
pub const LIBRARY_MARK_NOT_DUPLICATE: &str = "not-duplicate";

/// Keyset cursor pagination query for 100k+ virtualized desktop tables.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SortField {
    AddedAt,
    Title,
    Year,
    Rating,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SortDir {
    Asc,
    Desc,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct LibraryQuery {
    pub library_id: EntityId,
    pub doc_kind: Option<DocKind>,
    pub reading_stage: Option<String>,
    pub min_rating: Option<u8>,
    pub tag_name: Option<String>,
    pub sort_field: Option<SortField>,
    pub sort_dir: Option<SortDir>,
    pub after_sort_value: Option<String>,
    pub after_id: Option<EntityId>,
    pub limit: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DocumentRowSummary {
    pub id: EntityId,
    pub doc_kind: DocKind,
    pub title: String,
    pub authors_display: String,
    pub year: Option<i32>,
    pub venue: String,
    pub reading_stage: String,
    pub rating: u8,
    pub is_favourite: bool,
    pub page_or_spine_cnt: u32,
    pub added_at_ms: i64,
    pub citekey: Option<String>,
    pub doi: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KeysetPage {
    pub rows: Vec<DocumentRowSummary>,
    pub total_matching: u64,
    pub next_sort_value: Option<String>,
    pub next_id: Option<EntityId>,
}

/// Append-only cloud-folder-safe CRDT operation log entry.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OpLogEntry {
    pub hlc: HlcTimestamp,
    pub library_id: EntityId,
    pub payload: OpPayload,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
pub enum OpPayload {
    UpsertDocument(Box<Document>),
    SoftDeleteDocument {
        doc_id: EntityId,
    },
    AddTag {
        doc_id: EntityId,
        name: String,
        kind: TagKind,
        score: f32,
    },
    /// Extension op (written to the `opsx-` log, see [`OpPayload::is_extension`]).
    RemoveTag {
        doc_id: EntityId,
        name: String,
    },
    UpsertAnchor(Box<Anchor>),
    UpsertAnnotation(Box<Annotation>),
    UpsertPortal(Box<Portal>),
    UpsertNote(Box<Note>),
    UpsertCanvas(Box<CanvasRecord>),
    UpsertGraphEdge(Box<GraphEdge>),
    UpsertSrsCard(Box<SrsCard>),
    RecordReviewLog(Box<SrsReviewLog>),
    UpsertCitationEdge(Box<CitationEdge>),
    RecordScreeningDecision(Box<ReviewDecision>),
    /// Extension op: an ink notebook's record (title, template, attached document).
    UpsertInkNotebook(Box<InkNotebook>),
    /// Extension op: a collection's record (name, parent, order, trash state). Last writer wins
    /// by HLC per collection.
    UpsertCollection(Box<Collection>),
    /// Extension op: puts a document in a collection (`present`) or takes it out. Last writer
    /// wins by HLC per (collection, document).
    SetCollectionMembership {
        collection_id: EntityId,
        doc_id: EntityId,
        present: bool,
    },
    /// Extension op: a two-way "related" link between two documents (order does not matter).
    /// Last writer wins by HLC per pair.
    SetItemRelation {
        doc_a: EntityId,
        doc_b: EntityId,
        present: bool,
    },
    /// Extension op: removes a trashed document for good ("Delete permanently", "Empty trash").
    PurgeDocument {
        doc_id: EntityId,
    },
    /// Extension op: removes a trashed collection (and its memberships) for good.
    PurgeCollection {
        collection_id: EntityId,
    },
    /// Extension op: an extra attachment's record (title, file, link, highlights, trash state).
    /// Last writer wins by HLC per attachment.
    UpsertAttachment(Box<Attachment>),
    /// Extension op: deletes an attachment record for good.
    PurgeAttachment {
        attachment_id: EntityId,
    },
    /// Extension op: puts a mark on (`present`) or takes it off one library key, last writer
    /// wins by HLC per (library, mark, key), so marks made on two devices at once all survive.
    /// Marks: [`LIBRARY_MARK_MY_PUBLICATION`] (key: a document id) and
    /// [`LIBRARY_MARK_NOT_DUPLICATE`] (key: two document ids, sorted, joined by `|`).
    SetLibraryMark {
        mark: String,
        key: String,
        present: bool,
    },
    /// Any op this build does not know (written by a newer build). Decoding it never fails, so
    /// replay skips it instead of stopping; it is never written.
    #[serde(other)]
    Unknown,
}

impl OpPayload {
    /// Ops added after v1.1. Builds up to v1.1 can't decode them, so they go to a separate
    /// `opsx-<device>.zlog` log that those builds never read; v1.0/v1.1 peers keep syncing the
    /// rest and simply don't see these changes.
    pub fn is_extension(&self) -> bool {
        matches!(
            self,
            Self::RemoveTag { .. }
                | Self::UpsertInkNotebook(_)
                | Self::UpsertCollection(_)
                | Self::SetCollectionMembership { .. }
                | Self::SetItemRelation { .. }
                | Self::PurgeDocument { .. }
                | Self::PurgeCollection { .. }
                | Self::UpsertAttachment(_)
                | Self::PurgeAttachment { .. }
                | Self::SetLibraryMark { .. }
                | Self::Unknown
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hlc_sortable_roundtrip_preserves_order() {
        let a = HlcTimestamp::new(1_700_000_000_000, 0, "DEV_A");
        let b = HlcTimestamp::new(1_700_000_000_000, 1, "DEV_A");
        let c = HlcTimestamp::new(1_700_000_000_001, 0, "DEV_A");
        assert!(a.to_sortable_string() < b.to_sortable_string());
        assert!(b.to_sortable_string() < c.to_sortable_string());
        assert_eq!(HlcTimestamp::parse(&b.to_sortable_string()), Some(b));
    }

    #[test]
    fn library_model_ops_are_extension_ops_and_roundtrip() {
        let c = Collection::new("lib1", None, "Methods");
        let ops = vec![
            OpPayload::UpsertCollection(Box::new(c.clone())),
            OpPayload::SetCollectionMembership {
                collection_id: c.id.clone(),
                doc_id: "d1".into(),
                present: true,
            },
            OpPayload::SetItemRelation {
                doc_a: "d1".into(),
                doc_b: "d2".into(),
                present: true,
            },
            OpPayload::PurgeDocument {
                doc_id: "d1".into(),
            },
            OpPayload::PurgeCollection {
                collection_id: c.id.clone(),
            },
            OpPayload::SetLibraryMark {
                mark: LIBRARY_MARK_NOT_DUPLICATE.into(),
                key: "d1|d2".into(),
                present: true,
            },
            OpPayload::UpsertCollection(Box::new(c.clone().changing(&[Collection::FIELD_NAME]))),
        ];
        for op in ops {
            assert!(op.is_extension());
            let json = serde_json::to_string(&op).unwrap();
            let back: OpPayload = serde_json::from_str(&json).unwrap();
            assert_eq!(serde_json::to_string(&back).unwrap(), json);
        }
        let back: OpPayload = serde_json::from_str(
            &serde_json::to_string(&OpPayload::UpsertCollection(Box::new(c.clone()))).unwrap(),
        )
        .unwrap();
        match back {
            OpPayload::UpsertCollection(b) => assert_eq!(*b, c),
            _ => panic!("wrong op"),
        }
        // A whole-record change carries no field list (older builds read it unchanged), and a
        // record written before field lists existed reads as a change of every field.
        let json = serde_json::to_string(&c).unwrap();
        assert!(!json.contains("changed"));
        let renamed = c.clone().changing(&[Collection::FIELD_NAME]);
        assert!(renamed.sets("name") && !renamed.sets("parent"));
        assert!(c.sets("trash"));
    }

    #[test]
    fn attachment_ops_are_extension_ops_and_old_records_decode() {
        let a = Attachment {
            id: "a1".into(),
            library_id: "lib".into(),
            doc_id: "d1".into(),
            kind: AttachmentKind::Snapshot,
            title: "Snapshot".into(),
            file_name: "page.html".into(),
            content_blake3: Some("ab".repeat(32)),
            ext: "html".into(),
            link_path: None,
            link_relative: false,
            mime: "text/html".into(),
            size_bytes: 3,
            source_url: "https://example.org".into(),
            highlights: vec![],
            added_at_ms: 1,
            modified_at_ms: 1,
            deleted_hlc: None,
        };
        for op in [
            OpPayload::UpsertAttachment(Box::new(a.clone())),
            OpPayload::PurgeAttachment {
                attachment_id: "a1".into(),
            },
        ] {
            assert!(op.is_extension());
            let json = serde_json::to_string(&op).unwrap();
            let back: OpPayload = serde_json::from_str(&json).unwrap();
            assert_eq!(serde_json::to_string(&back).unwrap(), json);
        }
        // A record written without the optional fields still decodes.
        let minimal = r#"{"op":"upsert_attachment","id":"a2","library_id":"l","doc_id":"d","kind":"linked","title":"T","added_at_ms":1,"modified_at_ms":1}"#;
        match serde_json::from_str::<OpPayload>(minimal).unwrap() {
            OpPayload::UpsertAttachment(b) => {
                assert_eq!(b.kind, AttachmentKind::Linked);
                assert!(b.highlights.is_empty());
            }
            _ => panic!("wrong op"),
        }
    }

    #[test]
    fn universal_anchor_serializes_cleanly() {
        let anchor = Anchor {
            id: new_id(),
            library_id: "lib1".into(),
            target_id: "doc1".into(),
            locator: AnchorLocator::EpubCfi {
                cfi: "epubcfi(/6/14!/4/2/1:12,/4/2/3:45)".into(),
                spine_idx: 6,
            },
            quote: Some(TextQuoteSelector {
                exact: "active recall".into(),
                prefix: "evidence for ".into(),
                suffix: " in long-term".into(),
            }),
            created_at_ms: now_ms(),
            deleted_hlc: None,
        };
        let json = serde_json::to_string(&anchor).unwrap();
        let back: Anchor = serde_json::from_str(&json).unwrap();
        assert_eq!(back.locator, anchor.locator);
        assert_eq!(back.quote, anchor.quote);
    }
}
