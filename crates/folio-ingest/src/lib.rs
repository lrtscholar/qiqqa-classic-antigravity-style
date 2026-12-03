//! Large-scale document ingestion, Watch Folders, exact (BLAKE3) & near-duplicate
//! (64-bit SimHash LSH) detection, and Vanilla Reference workflows.

use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::mpsc;

use folio_model::{DocKind, Document, EntityId, TagKind, WatchFolderSpec, new_id, now_ms};
use folio_store::{BlobCas, StoreError, StudioStore};
use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum IngestError {
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
    #[error("store error: {0}")]
    Store(#[from] StoreError),
    #[error("watch error: {0}")]
    Watch(#[from] notify::Error),
    #[error("unsupported file type: {0}")]
    UnsupportedExtension(String),
    #[error("file too small or empty ({0} bytes)")]
    FileTooSmall(u64),
}

pub type Result<T> = std::result::Result<T, IngestError>;

/// Computes a deterministic 64-bit SimHash over normalized title + text for O(1) LSH dedup.
pub fn compute_text_simhash(title: &str, extra_text: &str) -> u64 {
    let normalized: String = format!("{title} {extra_text}")
        .to_lowercase()
        .chars()
        .map(|c| if c.is_alphanumeric() { c } else { ' ' })
        .collect();
    simhash::simhash(&normalized)
}

/// Parses Classic Qiqqa watch-folder specifications (`path;tag1;tag2` per line).
pub fn parse_watch_folder_lines(config: &str) -> Vec<WatchFolderSpec> {
    config
        .lines()
        .filter_map(|line| {
            let trimmed = line.trim();
            if trimmed.is_empty() || trimmed.starts_with('#') {
                return None;
            }
            let mut parts = trimmed.split(';');
            let path = parts.next()?.trim();
            if path.is_empty() {
                return None;
            }
            let auto_tags: Vec<String> = parts
                .map(|t| t.trim().to_string())
                .filter(|t| !t.is_empty())
                .collect();
            Some(WatchFolderSpec {
                path: path.to_string(),
                auto_tags,
                recursive: true,
            })
        })
        .collect()
}

/// Outcome of ingesting a single PDF or EPUB file.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct IngestOutcome {
    pub doc_id: EntityId,
    pub doc_kind: DocKind,
    pub blake3: String,
    pub was_exact_duplicate: bool,
    pub near_duplicate_ids: Vec<(EntityId, u32)>,
}

/// Minimum valid file length (matches Classic Qiqqa's `> 66` byte guard).
const MIN_DOCUMENT_BYTES: u64 = 67;

/// Ingests raw bytes of a PDF or EPUB into the BLAKE3 CAS and `StudioStore` with exact & near dedup.
#[allow(clippy::too_many_arguments)]
pub fn ingest_bytes(
    store: &StudioStore,
    cas: &BlobCas,
    library_id: &str,
    filename: &str,
    bytes: &[u8],
    title_hint: Option<String>,
    abstract_hint: Option<String>,
    auto_tags: &[String],
) -> Result<IngestOutcome> {
    if (bytes.len() as u64) < MIN_DOCUMENT_BYTES {
        return Err(IngestError::FileTooSmall(bytes.len() as u64));
    }

    let ext = Path::new(filename)
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_lowercase())
        .unwrap_or_default();

    let doc_kind = match ext.as_str() {
        "pdf" => DocKind::Pdf,
        "epub" => DocKind::EpubReflow,
        _ => return Err(IngestError::UnsupportedExtension(ext)),
    };

    let (blake3_hex, _) = cas.put_bytes(bytes, &ext)?;

    // Exact binary deduplication via BLAKE3
    if let Some(existing_id) = store.find_by_blake3(library_id, &blake3_hex)? {
        for tag in auto_tags {
            store.add_document_tag(library_id, &existing_id, tag, TagKind::Manual, 1.0)?;
        }
        return Ok(IngestOutcome {
            doc_id: existing_id,
            doc_kind,
            blake3: blake3_hex,
            was_exact_duplicate: true,
            near_duplicate_ids: Vec::new(),
        });
    }

    let fallback_title = Path::new(filename)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("Untitled Document")
        .replace('_', " ");
    let title = title_hint
        .filter(|t| !t.trim().is_empty())
        .unwrap_or(fallback_title);
    let abs = abstract_hint.unwrap_or_default();
    let simhash64 = compute_text_simhash(&title, &abs);

    // O(1) near-duplicate LSH candidate scan (Hamming distance <= 3)
    let near_dups = store.find_simhash_near_duplicates(library_id, simhash64, 3, None)?;

    let mut doc = Document::new_minimal(library_id, doc_kind, title);
    doc.content_blake3 = Some(blake3_hex.clone());
    doc.simhash64 = Some(simhash64);
    doc.file_size_bytes = bytes.len() as u64;
    doc.abstract_text = abs;

    store.upsert_document(&doc)?;
    for tag in auto_tags {
        store.add_document_tag(library_id, &doc.id, tag, TagKind::Manual, 1.0)?;
    }

    Ok(IngestOutcome {
        doc_id: doc.id,
        doc_kind,
        blake3: blake3_hex,
        was_exact_duplicate: false,
        near_duplicate_ids: near_dups,
    })
}

/// Scans a Watch Folder recursively for new `.pdf` and `.epub` files not yet in `seen_paths`.
pub fn scan_watch_folder(
    store: &StudioStore,
    cas: &BlobCas,
    library_id: &str,
    spec: &WatchFolderSpec,
    seen_paths: &mut HashSet<PathBuf>,
) -> Result<Vec<IngestOutcome>> {
    let mut stack = vec![PathBuf::from(&spec.path)];
    let mut outcomes = Vec::new();

    while let Some(dir) = stack.pop() {
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                if spec.recursive {
                    stack.push(path);
                }
                continue;
            }
            if seen_paths.contains(&path) {
                continue;
            }
            let ext = path
                .extension()
                .and_then(|e| e.to_str())
                .map(|e| e.to_lowercase())
                .unwrap_or_default();
            if ext != "pdf" && ext != "epub" {
                continue;
            }
            let bytes = match fs::read(&path) {
                Ok(b) if (b.len() as u64) >= MIN_DOCUMENT_BYTES => b,
                _ => continue,
            };
            let fname = path
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or("doc.pdf");
            let outcome = ingest_bytes(
                store,
                cas,
                library_id,
                fname,
                &bytes,
                None,
                None,
                &spec.auto_tags,
            )?;
            seen_paths.insert(path);
            outcomes.push(outcome);
        }
    }
    Ok(outcomes)
}

/// Creates a Classic Qiqqa-style metadata-only Vanilla Reference (no backing PDF/EPUB yet).
pub fn create_vanilla_reference(
    store: &StudioStore,
    library_id: &str,
    title: &str,
    authors: &str,
    year: Option<i32>,
    bibtex_raw: &str,
) -> Result<Document> {
    let mut doc = Document::new_minimal(library_id, DocKind::Vanilla, title);
    doc.authors_display = authors.to_string();
    doc.year = year;
    doc.bibtex_raw = bibtex_raw.to_string();
    doc.simhash64 = Some(compute_text_simhash(title, authors));
    doc.legacy_qiqqa_fp = Some(format!("{}_REF", new_id().replace('-', "").to_uppercase()));
    store.upsert_document(&doc)?;
    Ok(doc)
}

/// Upgrades an existing Vanilla Reference in-place when a PDF/EPUB file is attached later,
/// preserving its UUIDv7 identity and all linked annotations, notes, portals, and flashcards!
pub fn attach_file_to_vanilla(
    store: &StudioStore,
    cas: &BlobCas,
    vanilla_doc_id: &str,
    filename: &str,
    bytes: &[u8],
) -> Result<Document> {
    let mut doc = store
        .get_document(vanilla_doc_id)?
        .ok_or_else(|| IngestError::UnsupportedExtension("vanilla document not found".into()))?;
    let ext = Path::new(filename)
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_lowercase())
        .unwrap_or_default();
    doc.doc_kind = match ext.as_str() {
        "pdf" => DocKind::Pdf,
        "epub" => DocKind::EpubReflow,
        _ => return Err(IngestError::UnsupportedExtension(ext)),
    };
    let (blake3_hex, _) = cas.put_bytes(bytes, &ext)?;
    doc.content_blake3 = Some(blake3_hex);
    doc.file_size_bytes = bytes.len() as u64;
    doc.modified_at_ms = now_ms();
    store.upsert_document(&doc)?;
    Ok(doc)
}

/// Live OS filesystem watcher handle (`notify` v9) emitting newly created/modified PDF/EPUB paths.
pub struct LiveFolderWatcher {
    _watcher: RecommendedWatcher,
    pub rx: mpsc::Receiver<PathBuf>,
}

impl LiveFolderWatcher {
    pub fn start(specs: &[WatchFolderSpec]) -> Result<Self> {
        let (tx, rx) = mpsc::channel();
        let mut watcher = notify::recommended_watcher(move |res: notify::Result<Event>| {
            if let Ok(ev) = res
                && matches!(ev.kind, EventKind::Create(_) | EventKind::Modify(_))
            {
                for p in ev.paths {
                    if let Some(ext) = p.extension().and_then(|e| e.to_str()) {
                        let low = ext.to_lowercase();
                        if low == "pdf" || low == "epub" {
                            let _ = tx.send(p);
                        }
                    }
                }
            }
        })?;
        for spec in specs {
            let mode = if spec.recursive {
                RecursiveMode::Recursive
            } else {
                RecursiveMode::NonRecursive
            };
            if Path::new(&spec.path).exists() {
                watcher.watch(Path::new(&spec.path), mode)?;
            }
        }
        Ok(Self {
            _watcher: watcher,
            rx,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn watch_folder_and_dedup_parity_pdf_and_epub() {
        let tmp = tempfile::tempdir().unwrap();
        let watch_dir = tmp.path().join("incoming");
        fs::create_dir_all(&watch_dir).unwrap();

        let pdf_bytes = vec![b'P'; 256];
        let epub_bytes = vec![b'E'; 256];
        fs::write(watch_dir.join("Attention_Is_All_You_Need.pdf"), &pdf_bytes).unwrap();
        fs::write(watch_dir.join("Deep_Learning_Book.epub"), &epub_bytes).unwrap();
        fs::write(watch_dir.join("Copy_Of_Attention.pdf"), &pdf_bytes).unwrap();

        let cas = BlobCas::open(tmp.path().join("lib")).unwrap();
        let store = StudioStore::open_in_memory().unwrap();
        let specs = parse_watch_folder_lines(&format!("{};ml;transformers", watch_dir.display()));
        assert_eq!(specs.len(), 1);
        assert_eq!(specs[0].auto_tags, vec!["ml", "transformers"]);

        let mut seen = HashSet::new();
        let outcomes = scan_watch_folder(&store, &cas, "lib1", &specs[0], &mut seen).unwrap();
        assert_eq!(outcomes.len(), 3);
        // Exactly one of the two identical PDFs must be detected as an exact BLAKE3 duplicate
        assert_eq!(outcomes.iter().filter(|o| o.was_exact_duplicate).count(), 1);
        assert!(outcomes.iter().any(|o| o.doc_kind == DocKind::Pdf));
        assert!(outcomes.iter().any(|o| o.doc_kind == DocKind::EpubReflow));
    }

    #[test]
    fn vanilla_reference_upgrades_in_place_preserving_id() {
        let tmp = tempfile::tempdir().unwrap();
        let cas = BlobCas::open(tmp.path()).unwrap();
        let store = StudioStore::open_in_memory().unwrap();
        let v = create_vanilla_reference(
            &store,
            "lib1",
            "FSRS: Free Spaced Repetition Scheduler",
            "Jarrett Ye",
            Some(2024),
            "@article{ye2024fsrs, title={FSRS}}",
        )
        .unwrap();
        assert_eq!(v.doc_kind, DocKind::Vanilla);
        let upgraded =
            attach_file_to_vanilla(&store, &cas, &v.id, "fsrs.pdf", &[b'%'; 200]).unwrap();
        assert_eq!(upgraded.id, v.id);
        assert_eq!(upgraded.doc_kind, DocKind::Pdf);
        assert!(upgraded.content_blake3.is_some());
    }
}
