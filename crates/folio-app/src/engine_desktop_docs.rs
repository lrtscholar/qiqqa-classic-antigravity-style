//! Desktop commands for documents: bootstrap, metadata, annotations, notes, ink, audio, flashcards, watch folders, enrichment, BibTeX, Typst, read-aloud and model packs.

use super::*;
use std::collections::HashSet;

/// Complete read-only bibliography input for one explicit library.
#[derive(Debug, Serialize)]
pub struct CitationExportSnapshot {
    pub library_id: String,
    pub documents: Vec<HydratedDocSummary>,
    pub collections: Vec<folio_model::Collection>,
    pub memberships: Vec<(String, String)>,
}

impl StudioEngine {
    /// Reads live metadata and tags for a batch of explicit IDs in one library.
    pub fn read_library_document_summaries(
        &self,
        library_id: &str,
        doc_ids: &[&str],
    ) -> Result<Vec<HydratedDocSummary>> {
        if doc_ids.len() > 200 {
            return Err(AppError::InvalidInput(
                "Request up to 200 document IDs at a time".into(),
            ));
        }
        let mut seen = HashSet::new();
        let mut documents = Vec::new();
        for &id in doc_ids {
            if !seen.insert(id) {
                continue;
            }
            let Some(document) = self
                .store
                .get_document(id)?
                .filter(|doc| doc.library_id == library_id && doc.deleted_hlc.is_none())
            else {
                continue;
            };
            let tags = self.store.list_document_tags(id)?;
            documents.push(HydratedDocSummary { document, tags });
        }
        Ok(documents)
    }

    /// Adds a manual tag to live records in one library without rewriting their metadata.
    /// Returns the matching IDs on which the tag is now saved, including earlier successful calls.
    pub fn tag_library_documents(
        &mut self,
        library_id: &str,
        doc_ids: &[String],
        tag: &str,
    ) -> Result<Vec<String>> {
        let tag = tag.trim();
        if tag.is_empty() {
            return Err(AppError::InvalidInput("A tag is required".into()));
        }
        self.store.begin()?;
        let saved = (|| -> Result<_> {
            let mut seen = HashSet::new();
            let mut ids = Vec::new();
            let mut ops = Vec::new();
            for id in doc_ids {
                if !seen.insert(id) {
                    continue;
                }
                let live = self
                    .store
                    .get_document(id)?
                    .is_some_and(|doc| doc.library_id == library_id && doc.deleted_hlc.is_none());
                if !live {
                    continue;
                }
                ids.push(id.clone());
                if self
                    .store
                    .list_document_tags(id)?
                    .iter()
                    .any(|(name, kind, _)| name == tag && *kind == TagKind::Manual)
                {
                    continue;
                }
                self.store
                    .add_document_tag(library_id, id, tag, TagKind::Manual, 1.0)?;
                ops.push(OpPayload::AddTag {
                    doc_id: id.clone(),
                    name: tag.into(),
                    kind: TagKind::Manual,
                    score: 1.0,
                });
            }
            let entries = self.op_entries(library_id, ops);
            self.record_op_entries(&entries)?;
            self.append_then_commit(&entries)?;
            Ok(ids)
        })();
        if saved.is_err() && !self.store.connection().is_autocommit() {
            self.store.rollback()?;
        }
        saved
    }

    /// Reads all live library metadata and tags from one SQLite read snapshot.
    pub fn read_library_catalog(&self, library_id: &str) -> Result<Vec<HydratedDocSummary>> {
        let transaction = self
            .store
            .connection()
            .unchecked_transaction()
            .map_err(folio_store::StoreError::from)?;
        if !self
            .store
            .list_libraries()?
            .iter()
            .any(|lib| lib.id == library_id)
        {
            return Err(AppError::NotFound(format!("library {library_id}")));
        }
        let documents = self.store.list_library_documents(library_id)?;
        let mut tags = self.store.list_library_document_tags(library_id)?;
        transaction
            .commit()
            .map_err(folio_store::StoreError::from)?;
        Ok(documents
            .into_iter()
            .map(|document| {
                let tags = tags.remove(&document.id).unwrap_or_default();
                HydratedDocSummary { document, tags }
            })
            .collect())
    }

    pub fn citation_export_snapshot(&self, library_id: &str) -> Result<CitationExportSnapshot> {
        // All pages and collection memberships share one read snapshot, even if a
        // background capture or sync writes to the WAL through a separate connection.
        let transaction = self
            .store
            .connection()
            .unchecked_transaction()
            .map_err(folio_store::StoreError::from)?;
        if !self
            .store
            .list_libraries()?
            .iter()
            .any(|lib| lib.id == library_id)
        {
            return Err(AppError::NotFound(format!("library {library_id}")));
        }
        let documents = self.read_citation_documents(library_id)?;
        let collections = self.store.list_collections(library_id)?;
        let memberships = self.store.list_collection_memberships(library_id)?;
        transaction
            .commit()
            .map_err(folio_store::StoreError::from)?;
        Ok(CitationExportSnapshot {
            library_id: library_id.into(),
            documents,
            collections,
            memberships,
        })
    }

    /// Reads every live document and its tags inside the caller's read transaction.
    fn read_citation_documents(&self, library_id: &str) -> Result<Vec<HydratedDocSummary>> {
        let mut query = LibraryQuery {
            library_id: library_id.into(),
            limit: 500,
            ..Default::default()
        };
        let mut documents = Vec::new();
        loop {
            let page = self.query_library(&query)?;
            for row in page.rows {
                let document = self
                    .store
                    .get_document(&row.id)?
                    .ok_or_else(|| AppError::NotFound(format!("document {}", row.id)))?;
                let tags = self.store.list_document_tags(&row.id)?;
                documents.push(HydratedDocSummary { document, tags });
            }
            if documents.len() as u64 == page.total_matching {
                break;
            }
            match (page.next_sort_value, page.next_id) {
                (Some(sort), Some(id)) if Some(&id) != query.after_id.as_ref() => {
                    query.after_sort_value = Some(sort);
                    query.after_id = Some(id);
                }
                _ => {
                    return Err(AppError::InvalidInput(
                        "Could not read the complete library export".into(),
                    ));
                }
            }
        }
        Ok(documents)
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
            document_count: page.total_matching,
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

    /// Updates only the supplied reading fields, preserving current values when adding tags.
    pub fn patch_document_reading_meta(
        &mut self,
        doc_id: &str,
        reading_stage: Option<&str>,
        rating: Option<u8>,
        is_favourite: Option<bool>,
        add_tags: &[String],
    ) -> Result<Document> {
        let current = self
            .store
            .get_document(doc_id)?
            .filter(|doc| doc.deleted_hlc.is_none())
            .ok_or_else(|| AppError::NotFound(format!("document {doc_id}")))?;
        if reading_stage.is_none()
            && rating.is_none()
            && is_favourite.is_none()
            && add_tags.is_empty()
        {
            return Ok(current);
        }
        self.update_document_meta(
            doc_id,
            reading_stage.unwrap_or(&current.reading_stage),
            rating.unwrap_or(current.rating),
            is_favourite.unwrap_or(current.is_favourite),
            add_tags,
        )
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
        let had: std::collections::HashSet<String> = self
            .store
            .list_document_tags(doc_id)?
            .into_iter()
            .filter(|(_, k, _)| *k == TagKind::Manual)
            .map(|(n, _, _)| n)
            .collect();
        let mut ops = vec![OpPayload::UpsertDocument(Box::new(doc.clone()))];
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
                // Newly added tags sync as AddTag (their HLC also settles races with removals
                // made on other devices).
                if !had.contains(trimmed) {
                    ops.push(OpPayload::AddTag {
                        doc_id: doc_id.to_string(),
                        name: trimmed.to_string(),
                        kind: TagKind::Manual,
                        score: 1.0,
                    });
                }
            }
        }
        let _ = self.append_ops(&doc.library_id, ops);
        Ok(doc)
    }

    /// Removes manual tags from a document; returns how many were removed.
    pub fn remove_document_tags(&mut self, doc_id: &str, tags: &[String]) -> Result<usize> {
        let doc = self
            .store
            .get_document(doc_id)?
            .ok_or_else(|| AppError::NotFound(format!("document {doc_id}")))?;
        let mut removed = 0;
        for t in tags {
            let n = self.store.remove_document_tag(doc_id, t)?;
            if n > 0 {
                self.append_op(
                    &doc.library_id,
                    OpPayload::RemoveTag {
                        doc_id: doc_id.to_string(),
                        name: t.trim().to_string(),
                    },
                )?;
            }
            removed += n;
        }
        Ok(removed)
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
        // Stored item data follows the edit, so exports, citations and other devices see the
        // corrected title, authors, year, venue and DOI.
        if doc
            .csl_json
            .get("type")
            .and_then(|t| t.as_str())
            .is_some_and(|t| !t.is_empty())
        {
            doc.csl_json = csl_item_for_doc(&doc);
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

    /// Report reads need the document identity and complete annotation anchors.
    /// Do not open or parse the PDF/EPUB for each selected paper.
    pub fn get_document_annotation_detail(
        &self,
        doc_id: &str,
    ) -> Result<Option<DocumentDetailPayload>> {
        let Some(doc) = self.store.get_document(doc_id)? else {
            return Ok(None);
        };
        Ok(Some(DocumentDetailPayload {
            document: doc,
            tags: self.store.list_document_tags(doc_id)?,
            annotations: self.store.list_annotations_for_document(doc_id)?,
            portals: Vec::new(),
            portal_targets: Vec::new(),
            epub_chapters: Vec::new(),
            smart_jumps: Vec::new(),
        }))
    }

    /// Fetches full document details including annotations, portals, tags, PDF smart jumps, and EPUB spine.
    pub fn get_document_detail(&self, doc_id: &str) -> Result<Option<DocumentDetailPayload>> {
        let Some(detail) = self.get_document_annotation_detail(doc_id)? else {
            return Ok(None);
        };
        let doc = &detail.document;
        let mut portals = self.store.list_portals_for_document(doc_id)?;
        let mut portal_targets = Vec::new();
        if !portals.is_empty() {
            let anchors: HashMap<_, _> = self
                .store
                .list_anchors_for_target(doc_id)?
                .into_iter()
                .filter(|a| {
                    a.library_id == doc.library_id
                        && a.deleted_hlc.is_none()
                        && a.locator.matches_document_file(doc)
                })
                .map(|a| (a.id.clone(), a))
                .collect();
            portals.retain(|p| {
                if p.library_id == doc.library_id
                    && anchors.contains_key(&p.source_anchor_id)
                    && let Some(target) = anchors.get(&p.target_anchor_id)
                {
                    portal_targets.push(target.clone());
                    return true;
                }
                false
            });
        }
        let mut epub_chapters = Vec::new();
        let mut smart_jumps = Vec::new();
        if matches!(doc.doc_kind, DocKind::EpubReflow | DocKind::EpubFixed)
            && let Some(hash) = &doc.content_blake3
            && let Ok(raw) = self.cas.get_verified(hash, "epub")
            && let Ok(parsed) = folio_epub::parse_epub_for_reader(&raw)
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
            portals,
            portal_targets,
            epub_chapters,
            smart_jumps,
            ..detail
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
        let file = self
            .store
            .get_document(doc_id)?
            .and_then(|doc| doc.content_blake3);
        self.add_document_annotation_for_file(
            doc_id,
            kind,
            page_1based,
            epub_cfi,
            quote,
            comment,
            color_argb,
            file,
            Vec::new(),
        )
    }

    /// Compare the displayed file with the current primary under the same engine lock as the save.
    #[allow(clippy::too_many_arguments)]
    pub fn add_document_annotation_for_file(
        &mut self,
        doc_id: &str,
        kind: AnnotationKind,
        page_or_spine: Option<u32>,
        epub_cfi: Option<String>,
        quote: String,
        comment: String,
        color_argb: u32,
        expected_blake3: Option<String>,
        quads: Vec<NormRect>,
    ) -> Result<Annotation> {
        let doc = self
            .store
            .get_document(doc_id)?
            .filter(|doc| doc.deleted_hlc.is_none())
            .ok_or_else(|| AppError::NotFound(format!("document {doc_id}")))?;
        if doc.content_blake3 != expected_blake3 {
            return Err(AppError::InvalidInput(
                "The file changed. Reopen it before highlighting.".into(),
            ));
        }
        if quads.iter().any(|rect| !rect.is_valid()) {
            return Err(AppError::InvalidInput("Invalid highlight geometry.".into()));
        }
        let locator = if let Some(cfi) = epub_cfi {
            if !matches!(doc.doc_kind, DocKind::EpubReflow | DocKind::EpubFixed)
                || !cfi.starts_with("epubcfi(")
                || !cfi.ends_with(')')
            {
                return Err(AppError::InvalidInput(
                    "Invalid EPUB highlight location.".into(),
                ));
            }
            AnchorLocator::EpubCfi {
                cfi,
                spine_idx: page_or_spine
                    .ok_or_else(|| AppError::InvalidInput("Missing EPUB spine index.".into()))?,
            }
        } else {
            if page_or_spine == Some(0)
                || matches!(doc.doc_kind, DocKind::EpubReflow | DocKind::EpubFixed)
            {
                return Err(AppError::InvalidInput(
                    "Invalid PDF highlight location.".into(),
                ));
            }
            AnchorLocator::PdfRegion {
                content_blake3: doc.content_blake3.clone(),
                page: page_or_spine.unwrap_or(1),
                quads,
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
        let (_, ann, _) = self.create_annotation(
            &doc.library_id,
            doc_id,
            locator,
            quote_sel,
            kind,
            color_argb,
            comment,
            Vec::new(),
            None,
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

    /// Every live desktop card (suspended ones too) with its deck name, for the one-time move into
    /// the Anki studio.
    pub fn list_srs_cards_for_migration(&self) -> Result<Vec<(SrsCard, Option<String>)>> {
        Ok(self.store.list_srs_cards_with_deck_names()?)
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

    /// Exports all documents in `library_id` as BibTeX/BibLaTeX: every item type, creator role,
    /// full date and field of the structured item data, with the flat fields winning where they
    /// were edited since (the browser build writes the same entries).
    pub fn export_library_bibtex(&self, library_id: &str) -> Result<String> {
        let items = self.library_export_items(library_id)?;
        Ok(items
            .iter()
            .map(|(key, item, kw)| folio_citations::csl_to_bibtex(item, key, kw))
            .collect::<Vec<_>>()
            .join("\n\n"))
    }

    /// (citekey, CSL item, manual tags) for every live document of a library, in library order.
    pub(crate) fn library_export_items(
        &self,
        library_id: &str,
    ) -> Result<Vec<(String, serde_json::Value, Vec<String>)>> {
        let transaction = self
            .store
            .connection()
            .unchecked_transaction()
            .map_err(folio_store::StoreError::from)?;
        let documents = self.read_citation_documents(library_id)?;
        transaction
            .commit()
            .map_err(folio_store::StoreError::from)?;
        let mut out = Vec::with_capacity(documents.len());
        let mut seen = std::collections::HashSet::new();
        for HydratedDocSummary {
            document: doc,
            tags,
        } in documents
        {
            let item = csl_item_for_doc(&doc);
            let mut key = doc
                .citekey
                .clone()
                .filter(|k| !k.trim().is_empty())
                .unwrap_or_else(|| doc.id.clone());
            // Two records with one key would make the second unreachable in a .bib file.
            if !seen.insert(key.clone()) {
                key = format!("{key}-{}", &doc.id[..doc.id.len().min(8)]);
                seen.insert(key.clone());
            }
            let keywords: Vec<String> = tags
                .into_iter()
                .filter(|(_, kind, _)| *kind == TagKind::Manual)
                .map(|(n, _, _)| n)
                .collect();
            out.push((key, item, keywords));
        }
        Ok(out)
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
}

/// A document's item data for export and citation: its stored CSL item brought in step with
/// its flat fields (which win where they differ), or one built from the flat fields.
pub(crate) fn csl_item_for_doc(doc: &Document) -> serde_json::Value {
    folio_citations::csl_item_for_record(
        &doc.csl_json,
        &folio_citations::FlatRecord {
            title: &doc.title,
            authors_display: &doc.authors_display,
            year: doc.year,
            venue: &doc.venue,
            doi: doc.doi.as_deref(),
            abstract_text: &doc.abstract_text,
        },
    )
}
