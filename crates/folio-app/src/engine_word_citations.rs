//! Quick Word renders selected source ranges before creating OOXML. A marked
//! quotation, table cell or a second occurrence of identical text is never
//! found by replacing strings in document.xml.
use super::*;
use folio_citations::{CslCiteRef, CslRenderRequest, render_csl_items};
use std::collections::HashSet;

/// One citation selected in the editor. Offsets count UTF-16 code units, as
/// do text selections and the source ranges in the desktop editor.
#[derive(Clone, Debug, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WordCitationSpan {
    pub block: usize,
    pub start: usize,
    pub text: String,
    pub keys: Vec<String>,
    pub doc_ids: Vec<String>,
    /// A generated InCite label with custom pages, affixes or narrative wording.
    /// Must be an exact prefix of the original, followed by its citation markers.
    pub keep_label: Option<String>,
}

impl WordCitationSpan {
    pub(crate) fn single(key: &str) -> Self {
        Self {
            keys: vec![key.to_owned()],
            ..Default::default()
        }
    }
}

fn invalid(message: &str) -> AppError {
    AppError::InvalidInput(format!(
        "Quick Word: {message}. Review the citations and try again."
    ))
}

fn bad_range() -> AppError {
    invalid("the document text no longer matches the selected citation")
}

/// Non-editor API for plain, structured Word documents. Only the explicit
/// bracket form opts in. The desktop uses its own verified ranges instead.
pub(crate) fn plain_word_spans(doc: &WordDocumentModel) -> Vec<WordCitationSpan> {
    let mut spans = Vec::new();
    for (block, part) in doc.blocks.iter().enumerate() {
        let text = match part {
            WordBlock::Heading { text, .. }
            | WordBlock::Paragraph { text, .. }
            | WordBlock::Bullet { text } => text,
            WordBlock::Table { .. } | WordBlock::Quote { .. } => continue,
        };
        let mut at = 0;
        let mut from = 0;
        for (offset, _) in text.match_indices("[@") {
            at += text[from..offset].encode_utf16().count();
            from = offset;
            if text[..offset].ends_with('\\') {
                continue;
            }
            let Some((key, _)) = text[offset + 2..].split_once(']') else {
                break;
            };
            if key.is_empty()
                || !key
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || b"_:-".contains(&c))
            {
                continue;
            }
            spans.push(WordCitationSpan {
                block,
                start: at,
                text: format!("[@{key}]"),
                ..WordCitationSpan::single(key)
            });
        }
    }
    spans
}

/// Consume the prefix once, rejecting offsets into a surrogate pair.
fn split_utf16(input: &str, count: usize) -> Result<(&str, &str)> {
    let mut rest = count;
    for (i, ch) in input.char_indices() {
        if rest == 0 {
            return Ok(input.split_at(i));
        }
        rest = rest.checked_sub(ch.len_utf16()).ok_or_else(bad_range)?;
    }
    if rest == 0 {
        Ok((input, ""))
    } else {
        Err(bad_range())
    }
}

// Accept the editor's exact bare marker, bracketed cluster or generated
// label followed by separate markers. A matching offset alone is insufficient
// if the requested key is not the one the author actually wrote.
fn carries_keys(span: &WordCitationSpan) -> bool {
    if span.keys.is_empty()
        || span.keys.iter().any(|key| {
            key.is_empty()
                || !key
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || b"_:-".contains(&c))
        })
    {
        return false;
    }
    // The display prefix in a generated label may begin with @. It is
    // checked against the exact saved label plus ordered markers below.
    if let Some(key) = span
        .text
        .strip_prefix('@')
        .filter(|_| span.keep_label.is_none())
    {
        return span.keys.len() == 1 && span.keys[0] == key;
    }
    if let Some(group) = span
        .text
        .strip_prefix('[')
        .and_then(|s| s.strip_suffix(']'))
    {
        let mut keys = group.split([',', ';']).map(|s| s.trim().strip_prefix('@'));
        if span
            .keys
            .iter()
            .all(|key| keys.next() == Some(Some(key.as_str())))
            && keys.next().is_none()
        {
            return true;
        }
    }
    let markers = span
        .keys
        .iter()
        .map(|key| format!("[@{key}]"))
        .collect::<Vec<_>>()
        .join(" ");
    span.text.strip_suffix(&markers).is_some_and(|label| {
        label.is_empty()
            || label.ends_with(' ') && !label.contains("[@") && !label.contains(['\n', '\r'])
    })
}

fn replace_spans(input: &str, spans: &[WordCitationSpan], labels: &[String]) -> Result<String> {
    let mut result = String::with_capacity(input.len());
    let mut remaining = input;
    let mut cursor = 0usize;
    for (span, rendered) in spans.iter().zip(labels) {
        let delta = span.start.checked_sub(cursor).ok_or_else(bad_range)?;
        let (prefix, tail) = split_utf16(remaining, delta)?;
        if !carries_keys(span) {
            return Err(bad_range());
        }
        remaining = tail.strip_prefix(&span.text).ok_or_else(bad_range)?;
        result.push_str(prefix);
        if let Some(label) = &span.keep_label {
            let suffix = span
                .keys
                .iter()
                .map(|key| format!("[@{key}]"))
                .collect::<Vec<_>>()
                .join(" ");
            if label.is_empty() || span.text != format!("{label} {suffix}") {
                return Err(bad_range());
            }
            result.push_str(label);
        } else {
            result.push_str(rendered);
        }
        cursor = span
            .start
            .checked_add(span.text.encode_utf16().count())
            .ok_or_else(bad_range)?;
    }
    result.push_str(remaining);
    Ok(result)
}

impl StudioEngine {
    /// Resolve keys and immutable ids from the same live snapshot. An unknown
    /// key must not shift every following reference onto the preceding one.
    pub fn render_word_clusters(
        &self,
        library_id: &str,
        spans: &[WordCitationSpan],
        numeric: bool,
    ) -> Result<(Vec<String>, Vec<String>)> {
        if spans.is_empty() {
            return Ok((Vec::new(), Vec::new()));
        }
        let wanted: HashSet<String> = spans
            .iter()
            .flat_map(|span| span.keys.iter())
            .map(|key| key.to_ascii_lowercase())
            .collect();
        let tx = self
            .store
            .connection()
            .unchecked_transaction()
            .map_err(folio_store::StoreError::from)?;
        let mut ids = HashMap::new();
        for (id, key) in self.store.live_citation_identities(library_id)? {
            let normalized = key.to_ascii_lowercase();
            if wanted.contains(&normalized) && ids.insert(normalized, id).is_some() {
                return Err(invalid(&format!("more than one source uses @{key}")));
            }
        }
        let mut request = CslRenderRequest {
            style_xml: if numeric {
                CLEAN_SHEET_NUMERIC_CSL
            } else {
                CLEAN_SHEET_AUTHOR_YEAR_CSL
            }
            .to_owned(),
            bibliography: true,
            ..Default::default()
        };
        let mut added = HashSet::new();
        for span in spans {
            if span.keys.is_empty()
                || (!span.doc_ids.is_empty() && span.doc_ids.len() != span.keys.len())
            {
                return Err(bad_range());
            }
            let mut group = Vec::with_capacity(span.keys.len());
            for (i, key) in span.keys.iter().enumerate() {
                let id = ids
                    .get(&key.to_ascii_lowercase())
                    .ok_or_else(|| invalid(&format!("no live source for @{key}")))?;
                if span.doc_ids.get(i).is_some_and(|expected| expected != id) {
                    return Err(invalid(&format!(
                        "@{key} now identifies a different source"
                    )));
                }
                if added.insert(id) {
                    let doc = self.store.get_document(id)?.ok_or_else(bad_range)?;
                    let mut item = engine_desktop_docs::csl_item_for_doc(&doc);
                    item["id"] = serde_json::Value::String(id.clone());
                    request.items.push(item);
                }
                group.push(CslCiteRef {
                    id: id.clone(),
                    ..Default::default()
                });
            }
            request.clusters.push(group);
        }
        tx.commit().map_err(folio_store::StoreError::from)?;
        let out = render_csl_items(&request)?;
        if !out.missing_ids.is_empty()
            || out.citations.len() != spans.len()
            || out.bibliography.len() != added.len()
        {
            return Err(invalid("the style could not resolve every selected source"));
        }
        let citations = out.citations.into_iter().map(|c| c.text).collect();
        let references = out.bibliography.into_iter().map(|c| c.text).collect();
        Ok((citations, references))
    }

    /// Render each qualified range once and append only the cited sources.
    /// Finish all validation before touching a user's destination file.
    pub fn export_word_docx_selected(
        &self,
        library_id: &str,
        document: &WordDocumentModel,
        spans: &[WordCitationSpan],
        numeric: bool,
        path: impl AsRef<Path>,
    ) -> Result<usize> {
        let (labels, references) = self.render_word_clusters(library_id, spans, numeric)?;
        let mut doc = document.clone();
        let mut index = 0;
        for (block, part) in doc.blocks.iter_mut().enumerate() {
            let first = index;
            while spans.get(index).is_some_and(|s| s.block == block) {
                index += 1;
            }
            if first == index {
                continue;
            }
            let text = match part {
                WordBlock::Heading { text, .. }
                | WordBlock::Paragraph { text, .. }
                | WordBlock::Bullet { text } => text,
                WordBlock::Quote { .. } | WordBlock::Table { .. } => return Err(bad_range()),
            };
            *text = replace_spans(text, &spans[first..index], &labels[first..index])?;
        }
        if index != spans.len() {
            return Err(bad_range());
        }
        if !references.is_empty() {
            doc.blocks.push(WordBlock::Heading {
                level: 2,
                text: "References".into(),
            });
            doc.blocks
                .extend(references.into_iter().map(|text| WordBlock::Paragraph {
                    text,
                    bold: false,
                    italic: false,
                }));
        }
        let bytes = export_docx_bytes(&doc)?;
        folio_citations::write_file_atomically(path.as_ref(), &bytes)?;
        Ok(bytes.len())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn paragraph(text: &str) -> WordBlock {
        WordBlock::Paragraph {
            text: text.into(),
            bold: false,
            italic: false,
        }
    }

    fn span(block: usize, start: usize, key: &str, id: &str) -> WordCitationSpan {
        WordCitationSpan {
            block,
            start,
            text: format!("[@{key}]"),
            doc_ids: vec![id.into()],
            ..WordCitationSpan::single(key)
        }
    }

    #[test]
    fn selected_ranges_survive_utf16_and_do_not_replace_siblings() {
        let before = "📝 [@x] vs ";
        let text = format!("{before}[@x] plus [@x].");
        let at = before.encode_utf16().count();
        let spans = [span(0, at, "x", "doc"), span(0, at + 10, "x", "doc")];
        let labels = ["[1]".into(), "[1]".into()];
        assert_eq!(
            replace_spans(&text, &spans, &labels).unwrap(),
            format!("{before}[1] plus [1].")
        );
        for invalid in [1, at + 1, usize::MAX] {
            assert!(replace_spans(&text, &[span(0, invalid, "x", "doc")], &labels).is_err());
        }
        let custom = WordCitationSpan {
            text: "see [1, page 9] [@x]".into(),
            keep_label: Some("see [1, page 9]".into()),
            ..span(0, 0, "x", "doc")
        };
        assert_eq!(
            replace_spans(&custom.text, std::slice::from_ref(&custom), &labels).unwrap(),
            "see [1, page 9]"
        );
    }

    #[test]
    fn selected_text_must_match_the_ordered_citation_keys() {
        let cluster = |text: &str| WordCitationSpan {
            text: text.to_owned(),
            keys: vec!["alpha".into(), "beta".into()],
            ..Default::default()
        };
        for valid in [
            "[@alpha; @beta]",
            "[ @alpha, @beta ]",
            "[1, 2] [@alpha] [@beta]",
        ] {
            assert!(carries_keys(&cluster(valid)));
        }
        for invalid in [
            "[@beta, @alpha]",
            "note@alpha",
            "[@alpha; @beta; @c]",
            "[@c] [@alpha] [@beta]",
        ] {
            assert!(!carries_keys(&cluster(invalid)));
        }
        let mismatched = WordCitationSpan {
            text: "[@wrong]".into(),
            ..span(0, 0, "x", "doc")
        };
        assert!(replace_spans("[@wrong]", &[mismatched], &["[1]".into()]).is_err());
    }

    #[test]
    fn generated_prefix_cannot_contribute_its_own_citation_marker() {
        let label = "@editor “Results” [1, page 8]";
        let custom = WordCitationSpan {
            text: format!("{label} [@x]"),
            keep_label: Some(label.into()),
            ..span(0, 0, "x", "doc")
        };
        let labels = ["[1]".into()];
        assert_eq!(
            replace_spans(&custom.text, std::slice::from_ref(&custom), &labels).unwrap(),
            label
        );
        for bad in ["@editor [@other]", "@editor\n[1]", "@editor\r[1]"] {
            let invalid = WordCitationSpan {
                text: format!("{bad} [@x]"),
                keep_label: Some(bad.into()),
                ..span(0, 0, "x", "doc")
            };
            assert!(replace_spans(&invalid.text, std::slice::from_ref(&invalid), &labels).is_err());
        }
    }

    #[test]
    fn oversized_docx_is_rejected_at_the_file_boundary() {
        let dir = tempfile::tempdir().unwrap();
        let engine = StudioEngine::open(dir.path()).unwrap();
        let path = dir.path().join("oversize.docx");
        std::fs::File::create(&path)
            .unwrap()
            .set_len(64 * 1024 * 1024 + 1)
            .unwrap();
        let error = engine.import_word_docx_file(&path).unwrap_err();
        assert!(error.to_string().contains("64 MB"));
    }

    #[test]
    fn docx_round_trip_respects_protected_tokens_and_first_use() {
        let dir = tempfile::tempdir().unwrap();
        let mut engine = StudioEngine::open(dir.path()).unwrap();
        let lib = engine.ensure_default_library().unwrap().id;
        let mut make = |key: &str, title: &str| {
            let mut doc = engine
                .create_vanilla_reference(&lib, title, "Test, A", Some(2020), "Test", None, "")
                .unwrap();
            doc.citekey = Some(key.into());
            engine.store.upsert_document(&doc).unwrap();
            doc.id
        };
        let a = make("alpha", "First manuscript");
        let b = make("beta", "Second manuscript");
        make("unused", "Not in the paper");
        let original = "📝 [@beta] and ";
        let excerpt = "📝 Example [@alpha] as printed. ";
        let label = "@editor “Results” [1, page 8]";
        let clip = WordCitationSpan {
            text: format!("{label} [@beta]"),
            keep_label: Some(label.into()),
            ..span(5, excerpt.encode_utf16().count(), "beta", &b)
        };
        let document = WordDocumentModel {
            title: "Study".into(),
            blocks: vec![
                paragraph(&format!("{original}[@beta].")),
                WordBlock::Quote {
                    text: "Literal [@beta]".into(),
                },
                WordBlock::Table {
                    rows: vec![vec!["Example [@alpha]".into()]],
                },
                paragraph("[@alpha] then [@beta]"),
                paragraph("[@beta; @alpha]"),
                WordBlock::Bullet {
                    text: format!("{excerpt}{}", clip.text),
                },
            ],
        };
        let plan = vec![
            span(0, original.encode_utf16().count(), "beta", &b),
            span(3, 0, "alpha", &a),
            span(3, 14, "beta", &b),
            WordCitationSpan {
                block: 4,
                start: 0,
                text: "[@beta; @alpha]".into(),
                keys: vec!["beta".into(), "alpha".into()],
                doc_ids: vec![b.clone(), a.clone()],
                keep_label: None,
            },
            clip,
        ];
        let path = dir.path().join("word.docx");
        engine
            .export_word_docx_selected(&lib, &document, &plan, true, &path)
            .unwrap();
        let imported = engine.import_word_docx_file(&path).unwrap();
        assert_eq!(imported.title, document.title);
        let flat = |i| match &imported.blocks[i] {
            WordBlock::Heading { text, .. }
            | WordBlock::Paragraph { text, .. }
            | WordBlock::Bullet { text }
            | WordBlock::Quote { text } => text.clone(),
            WordBlock::Table { rows } => rows[0][0].clone(),
        };
        assert_eq!(imported.blocks.len(), 9);
        assert_eq!(flat(0), format!("{original}[1]."));
        assert!(flat(1).contains("Literal [@beta]"));
        assert!(flat(2).contains("Example [@alpha]"));
        assert_eq!(flat(3), "[2] then [1]");
        assert_eq!(flat(4), "[1, 2]");
        assert_eq!(flat(5), format!("{excerpt}{label}"));
        assert_eq!(flat(6), "References");
        assert!(
            flat(7).starts_with("[1]") && flat(7).contains("Second manuscript"),
            "{}",
            flat(7)
        );
        assert!(
            flat(8).starts_with("[2]") && flat(8).contains("First manuscript"),
            "{}",
            flat(8)
        );

        let previous = std::fs::read(&path).unwrap();
        for bad in [
            span(0, 0, "missing", &a),
            span(0, 3, "beta", &a),
            span(1, 8, "beta", &b),
            span(2, 8, "alpha", &a),
            span(99, 0, "alpha", &a),
        ] {
            assert!(
                engine
                    .export_word_docx_selected(&lib, &document, &[bad], true, &path)
                    .is_err()
            );
            assert_eq!(std::fs::read(&path).unwrap(), previous);
        }
        // An unresolved entry before a live one must not take its label.
        assert!(
            engine
                .render_library_csl_preview(&lib, &["unknown".into(), "alpha".into()], true)
                .is_err()
        );
        let mut other = engine.store.get_document(&b).unwrap().unwrap();
        other.citekey = Some("ALPHA".into());
        engine.store.upsert_document(&other).unwrap();
        assert!(
            engine
                .render_library_csl_preview(&lib, &["alpha".into()], true)
                .is_err()
        );
    }
}
