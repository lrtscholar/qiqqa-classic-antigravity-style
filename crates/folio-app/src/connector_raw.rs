//! Native check-and-create for the raw records parsed by the connector frontend.

use super::*;
use folio_model::{Document, OpPayload, TagKind};
use serde::{Deserialize, Serialize};
use unicode_normalization::UnicodeNormalization;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RawCaptureReference {
    title: String,
    authors: Vec<String>,
    year: Option<i32>,
    venue: String,
    doi: String,
    abstract_text: String,
    citekey: Option<String>,
    csl: Value,
    keywords: Vec<String>,
    tags: Vec<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RawCaptureOutcome {
    pub doc_id: String,
    pub status: ItemStatus,
}

impl ConnectorHub {
    /// Looks up or creates a raw reference in the library pinned to its pending session item.
    /// The caller holds the same hub and engine locks as structured captures.
    pub fn save_raw_reference(
        &mut self,
        engine: &mut StudioEngine,
        session_id: &str,
        key: &str,
        reference: RawCaptureReference,
    ) -> Result<RawCaptureOutcome> {
        let now = now_ms();
        self.expire(now);
        let session = self
            .sessions
            .get_mut(session_id)
            .ok_or_else(|| crate::AppError::NotFound("browser save session".into()))?;
        if !session
            .items
            .get(key)
            .is_some_and(|item| item.status == ItemStatus::Pending)
        {
            return Err(crate::AppError::NotFound(
                "pending browser save item".into(),
            ));
        }
        if reference.title.trim().is_empty() || !reference.csl.is_object() {
            return Err(crate::AppError::InvalidInput(
                "the captured reference has no usable title or item data".into(),
            ));
        }
        let library = &session.library_id;
        session.touched_ms = now;
        // The item remains pending until bind attaches any waiting PDF and files newly saved
        // records. This transaction only resolves or creates its reference.
        let doi = normalize_doi(&reference.doi);
        let authors = reference.authors.join("; ");
        engine.store.begin()?;
        let result = (|| {
            let existing = if !doi.is_empty() {
                find_existing_doi(&engine.store.list_identity_rows(library)?, &doi)
                    .map(str::to_owned)
            } else {
                let mut not_duplicates = library_not_duplicates(engine, library)?;
                if self.active_library.as_deref() == Some(library.as_str()) {
                    not_duplicates.extend(self.not_duplicate_ids.iter().cloned());
                }
                find_raw_reference_without_doi(
                    engine,
                    library,
                    &reference,
                    &authors,
                    &not_duplicates,
                )?
            };
            if let Some(doc_id) = existing {
                engine.store.commit()?;
                return Ok(RawCaptureOutcome {
                    doc_id,
                    status: ItemStatus::Duplicate,
                });
            }
            let doc = write_raw_reference(engine, library, reference, authors, doi)?;
            Ok(RawCaptureOutcome {
                doc_id: doc.id,
                status: ItemStatus::Saved,
            })
        })();
        if result.is_err() && !engine.store.connection().is_autocommit() {
            engine.store.rollback()?;
        }
        result
    }
}

/// Raw imports keep the stricter bibliography rule when no DOI is present. Titles, year, and
/// first family name must all agree so generic titles do not hide distinct papers.
fn find_raw_reference_without_doi(
    engine: &StudioEngine,
    library: &str,
    reference: &RawCaptureReference,
    authors: &str,
    not_duplicates: &HashSet<String>,
) -> Result<Option<String>> {
    let Some(year) = reference.year else {
        return Ok(None);
    };
    let family = first_family_name(authors);
    let title = folded_title(&reference.title);
    if title.is_empty() || family.is_empty() {
        return Ok(None);
    }
    Ok(engine
        .store
        .list_reference_authors_in_year(library, year)?
        .into_iter()
        .find(|(id, name, authors)| {
            !not_duplicates.contains(id)
                && folded_title(name) == title
                && first_family_name(authors) == family
        })
        .map(|(id, _, _)| id))
}

fn folded_title(title: &str) -> String {
    let decomposed: String = title
        .nfd()
        .filter(|c| !('\u{300}'..='\u{36f}').contains(c))
        .collect();
    normalize_title(&decomposed)
}

/// First author in the same display strings accepted by the bibliography import.
fn first_family_name(authors: &str) -> String {
    let primary = authors
        .split(';')
        .map(str::trim)
        .find(|a| !a.is_empty())
        .unwrap_or("");
    let before_list = if authors.contains(';') {
        primary.to_owned()
    } else {
        primary
            .split_whitespace()
            .take_while(|word| !word.eq_ignore_ascii_case("and") && *word != "&")
            .collect::<Vec<_>>()
            .join(" ")
    };
    let parts: Vec<_> = before_list
        .split(',')
        .map(str::trim)
        .filter(|p| !p.is_empty())
        .collect();
    let family = if parts.len() > 1 && !parts.iter().all(|p| p.split_whitespace().count() >= 2) {
        parts[0].to_string()
    } else {
        let words: Vec<_> = parts.first().unwrap_or(&"").split_whitespace().collect();
        let mut start = words.len().saturating_sub(1);
        while start > 0
            && matches!(
                words[start - 1].to_ascii_lowercase().as_str(),
                "van"
                    | "von"
                    | "der"
                    | "de"
                    | "den"
                    | "del"
                    | "della"
                    | "di"
                    | "da"
                    | "du"
                    | "la"
                    | "le"
            )
        {
            start -= 1;
        }
        words[start..].join("")
    };
    family
        .replace('ß', "ss")
        .replace(['ø', 'Ø'], "o")
        .nfd()
        .filter(char::is_ascii_alphanumeric)
        .collect::<String>()
        .to_ascii_lowercase()
}

/// Writes the complete reference, import tags and their sync entries together.
fn write_raw_reference(
    engine: &mut StudioEngine,
    library: &str,
    reference: RawCaptureReference,
    authors: String,
    doi: String,
) -> Result<Document> {
    let used: HashSet<String> = engine
        .store
        .list_reference_citekeys(library)?
        .into_iter()
        .map(|key| key.to_lowercase())
        .collect();
    let citekey = reference
        .citekey
        .filter(|key| {
            !key.is_empty()
                && key
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"_:.-".contains(&b))
                && !used.contains(&key.to_lowercase())
        })
        .unwrap_or_else(|| {
            folio_citations::generate_jabref_citekey(
                &folio_citations::ScholarlyReference {
                    title: reference.title.clone(),
                    authors: reference.authors,
                    year: reference.year,
                    ..Default::default()
                },
                &used,
            )
        });
    let bib = folio_citations::csl_to_bibtex(&reference.csl, &citekey, &reference.keywords);
    let mut doc = folio_ingest::create_vanilla_reference(
        &engine.store,
        library,
        reference.title.trim(),
        &authors,
        reference.year,
        &bib,
    )?;
    doc.venue = reference.venue.trim().to_string();
    doc.doi = (!doi.is_empty()).then_some(doi);
    doc.abstract_text = reference.abstract_text.trim().to_string();
    doc.citekey = Some(citekey);
    doc.csl_json = reference.csl;
    engine.store.upsert_document(&doc)?;
    let mut ops = vec![OpPayload::UpsertDocument(Box::new(doc.clone()))];
    for tag in reference.tags {
        engine
            .store
            .add_document_tag(library, &doc.id, &tag, TagKind::Manual, 1.0)?;
        ops.push(OpPayload::AddTag {
            doc_id: doc.id.clone(),
            name: tag,
            kind: TagKind::Manual,
            score: 1.0,
        });
    }
    let entries = engine.op_entries(library, ops);
    engine.record_op_entries(&entries)?;
    engine.append_then_commit(&entries)?;
    // A search-index error must not turn a committed native reference into a failed capture.
    let _ = engine.index_document_for_search(&doc, &doc.abstract_text);
    Ok(doc)
}
