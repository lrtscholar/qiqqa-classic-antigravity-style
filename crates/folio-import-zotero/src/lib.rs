//! Clean-sheet **Zotero** interoperability crate (strictly MIT/Apache-2.0 — zero AGPL code).
//!
//! Supports:
//! 1. Lossless, repeatable import from a local Zotero data directory (`zotero.sqlite`, read from
//!    a private copy so a running Zotero is never locked or changed, + `storage/`): every field mapped to CSL-JSON with creator roles and full dates,
//!    citation keys, manual and automatic tags, coloured tags, nested collections, saved searches
//!    (as smart collections where their conditions translate), child notes (HTML → Markdown),
//!    PDF annotations, related items, the trash, and a list of the attachments not imported yet.
//!    Re-importing matches documents by their Zotero item key and updates them in place: only
//!    values Folio has not changed since the last import are replaced (a per-field hash of the
//!    imported values is kept in `custom.zoteroHash`), and only real changes are logged as ops.
//! 2. Two-way **CSL-JSON**, **BibTeX / BibLaTeX**, and **RIS** exchange compatible with
//!    Zotero, Better BibTeX, JabRef, and browser connector payloads.
//!
//! The data layout (table and column names) is public knowledge of Zotero's database; no Zotero
//! code is used.

pub mod annotations;
pub mod csl_map;
mod files;
mod import;
mod merge;
pub mod note_html;
mod primary;
pub mod searches;
pub mod snapshot;
#[cfg(test)]
mod tests;

use std::path::PathBuf;
use std::sync::Arc;

use folio_citations::{
    ScholarlyReference, export_ris, parse_bibtex_entries, parse_ris, to_csl_json,
};
use folio_model::{DocKind, Document, OpPayload, new_id, now_ms};
use folio_store::StudioStore;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use thiserror::Error;

pub use files::remove_stale_import_copies;
pub use import::{
    PreparedZoteroImport, apply_outcome_locally, import_prepared, import_zotero_directory,
    prepare_zotero_import,
};
pub use searches::SkippedSearch;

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
    /// Zotero's database could not be read as it is (Zotero is running and writing to it, or
    /// the folder holds no database). The message is for the user as it stands.
    #[error("{0}")]
    Unavailable(String),
}

pub type Result<T> = std::result::Result<T, ZoteroImportError>;

/// How far an import has got, for a progress line.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct ZoteroImportProgress {
    /// "reading" (copying and reading Zotero's database), "files" (copying PDFs and EPUBs),
    /// "items" (writing records), "done".
    pub phase: String,
    pub done: usize,
    pub total: usize,
}

/// Called with each progress step (from the importing thread).
pub type ZoteroProgressFn = Arc<dyn Fn(&ZoteroImportProgress) + Send + Sync>;

/// Options for [`import_zotero_directory`].
#[derive(Clone, Default)]
pub struct ZoteroImportOptions {
    /// Zotero's linked-attachment base directory, for linked files stored relative to it
    /// (`attachments:` paths). Without it those files are listed but not resolved.
    pub linked_base_dir: Option<PathBuf>,
    /// Progress reports (optional).
    pub progress: Option<ZoteroProgressFn>,
    /// The user's answers to conflicts of an earlier import ("Use Zotero's version" or "Keep
    /// Folio's"), applied by this one.
    pub choices: Vec<ZoteroFieldChoice>,
}

/// The user's answer to one conflicting field of one item, from the import report.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct ZoteroFieldChoice {
    /// Zotero's library ID of the item.
    pub library_id: i64,
    /// Zotero's item key.
    pub key: String,
    /// The field's hash key, as in [`ConflictField::fields`].
    pub field: String,
    /// True: use Zotero's version. False: keep Folio's (until Zotero changes it again).
    pub take_zotero: bool,
}

impl std::fmt::Debug for ZoteroImportOptions {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("ZoteroImportOptions")
            .field("linked_base_dir", &self.linked_base_dir)
            .field("progress", &self.progress.is_some())
            .field("choices", &self.choices)
            .finish()
    }
}

/// A Zotero value that changed since the last import while Folio's copy was edited too: Folio's
/// copy is kept, and the import report lists it.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct ImportConflict {
    /// "item", "note" or "annotation".
    pub kind: String,
    pub key: String,
    pub title: String,
    /// The fields kept as they are in Folio, as labels (e.g. "title", "abstract", "volume").
    pub fields: Vec<String>,
    /// Zotero's library ID of the item (for [`ZoteroFieldChoice`]).
    #[serde(default)]
    pub library_id: i64,
    /// Each kept field with its hash keys and why it was kept.
    #[serde(default)]
    pub details: Vec<ConflictField>,
}

/// One field of an [`ImportConflict`].
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct ConflictField {
    /// Hash keys ("title", "csl.volume", …): what a [`ZoteroFieldChoice`] names.
    pub fields: Vec<String>,
    /// For the report.
    pub label: String,
    /// "edited" (changed in Folio and in Zotero since the last import) or "no_fingerprint"
    /// (imported before Folio kept import fingerprints, so who changed it cannot be told).
    pub reason: String,
}

/// Something the import left out, and why.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct SkippedEntry {
    /// "item", "attachment", "note", "annotation", "collection".
    pub kind: String,
    pub key: String,
    pub title: String,
    pub reason: String,
}

/// Counts for the import report dialog.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ZoteroImportReport {
    /// New documents.
    pub documents_imported: usize,
    /// Documents that were already imported (matched by Zotero item key) and were updated.
    pub documents_updated: usize,
    /// Documents that were already imported and had nothing new.
    #[serde(default)]
    pub documents_unchanged: usize,
    /// Values changed in Zotero and in Folio since the last import (Folio's copy was kept).
    #[serde(default)]
    pub conflicts: Vec<ImportConflict>,
    pub attachments_linked: usize,
    /// Attachments beyond each item's primary PDF/EPUB (listed in `extra_attachments`).
    pub extra_attachments: usize,
    /// Linked files stored relative to Zotero's base directory that could not be resolved.
    pub unresolved_linked_files: usize,
    pub tags_applied: usize,
    pub automatic_tags: usize,
    pub coloured_tags: usize,
    pub citation_keys: usize,
    pub collections_created: usize,
    pub collections_updated: usize,
    pub collection_memberships: usize,
    pub saved_searches_imported: usize,
    pub saved_searches_skipped: Vec<SkippedSearch>,
    pub notes_imported: usize,
    pub annotations_imported: usize,
    pub annotations_skipped: usize,
    pub relations_linked: usize,
    pub items_trashed: usize,
    pub skipped: Vec<SkippedEntry>,
    /// `skipped.len()`, kept for older callers.
    pub skipped_items: usize,
}

/// A child note converted to Markdown. Stored by the desktop app in its notes vault.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ImportedNote {
    /// Stable id (`zotero-note-<libraryID>-<key>`), so a re-import updates the note.
    pub id: String,
    /// The Folio document it belongs to (None for a standalone note).
    pub doc_id: Option<String>,
    pub zotero_key: String,
    pub title: String,
    pub markdown: String,
    pub tags: Vec<String>,
    pub created_at: String,
    pub updated_at: String,
}

/// Ink strokes from one Zotero ink annotation.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct InkImport {
    /// `zotero:<key>`, remembered by the reader so a re-import does not draw it twice.
    pub key: String,
    pub page: u32,
    pub strokes: Vec<Value>,
}

/// One document's annotations in the reader's stored shapes (`folio_qiqqa_doc_extra_v5`).
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct DocAnnotations {
    pub doc_id: String,
    pub highlights: Vec<Value>,
    pub boxes: Vec<Value>,
    pub ink: Vec<InkImport>,
}

/// An attachment that is not imported yet (only each item's primary PDF/EPUB is), with where its
/// file is, so it can be attached later.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ExtraAttachment {
    pub doc_id: String,
    pub item_key: String,
    pub attachment_key: String,
    pub title: String,
    /// imported_file, imported_url, linked_file, linked_url, embedded_image.
    pub link_mode: String,
    pub content_type: String,
    /// The path as Zotero stores it (`storage:…`, `attachments:…` or absolute).
    pub stored_path: String,
    /// The file's full path when it could be worked out.
    pub resolved_path: Option<String>,
    pub file_exists: bool,
    pub url: String,
}

/// A coloured tag (position 1–9).
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct TagColor {
    pub name: String,
    pub color: String,
    pub position: usize,
}

/// Everything an import produced. The documents and tags are already in the store; the rest is
/// applied by the caller: `ops` go through the op-log (collections, memberships, relations,
/// documents and tags for sync), `trash_*` are moved to the trash, and the notes, annotations,
/// coloured tags and smart collections are stored by the desktop app.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ZoteroImportOutcome {
    pub report: ZoteroImportReport,
    pub notes: Vec<ImportedNote>,
    pub annotations: Vec<DocAnnotations>,
    pub tag_colors: Vec<TagColor>,
    /// Folio smart collections (`SmartLibraryCollection` JSON).
    pub smart_collections: Vec<Value>,
    pub extra_attachments: Vec<ExtraAttachment>,
    pub linked_base_dir: Option<String>,
    /// Where the attachments list was saved as JSON (set by the app after the import).
    pub attachments_sidecar_path: Option<String>,
    /// The optional automatic list could not be written; its entries remain in this outcome.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub attachments_sidecar_error: Option<String>,
    #[serde(skip)]
    pub ops: Vec<OpPayload>,
    #[serde(skip)]
    pub trash_doc_ids: Vec<String>,
    #[serde(skip)]
    pub trash_collection_ids: Vec<String>,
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
