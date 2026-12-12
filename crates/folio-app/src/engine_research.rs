//! Annotations, portals, ink, notes, canvases, SRS, systematic review, expeditions, reports and manuscripts.

use super::*;

/// Optimistic identity returned to a Reader for one native highlight. Undo
/// refers to the exact version deleted, even when two passages are identical.
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct ReaderHighlightRef {
    pub id: String,
    pub anchor_id: String,
    pub modified_at_ms: i64,
}

impl From<&Annotation> for ReaderHighlightRef {
    fn from(mark: &Annotation) -> Self {
        Self {
            id: mark.id.clone(),
            anchor_id: mark.anchor_id.clone(),
            modified_at_ms: mark.modified_at_ms,
        }
    }
}

impl StudioEngine {
    /// Keep the store and replay log in step for insert, erase and undo.
    fn annotation_transaction<T>(
        &mut self,
        library_id: &str,
        save: impl FnOnce(&mut Self) -> Result<(T, Vec<OpPayload>)>,
    ) -> Result<T> {
        self.store.begin()?;
        let saved = (|| {
            let (result, ops) = save(self)?;
            let entries = self.op_entries(library_id, ops);
            self.record_op_entries(&entries)?;
            self.append_then_commit(&entries)?;
            Ok(result)
        })();
        if saved.is_err() && !self.store.connection().is_autocommit() {
            self.store.rollback()?;
        }
        saved
    }

    /// A batch is all-or-nothing. Tombstone the annotations, leaving their
    /// anchors intact for flashcards and other independent references.
    pub fn set_document_annotations_deleted(
        &mut self,
        library_id: &str,
        doc_id: &str,
        expected_blake3: &str,
        marks: &[ReaderHighlightRef],
        deleted: bool,
    ) -> Result<Vec<ReaderHighlightRef>> {
        let changed = || {
            AppError::InvalidInput(
                "The highlights or file changed. Reopen the document before editing them.".into(),
            )
        };
        self.annotation_transaction(library_id, |engine| {
            let doc = engine
                .store
                .get_document(doc_id)?
                .filter(|doc| {
                    doc.library_id == library_id
                        && doc.deleted_hlc.is_none()
                        && doc.content_blake3.as_deref() == Some(expected_blake3)
                })
                .ok_or_else(changed)?;
            let wanted: HashMap<_, _> = marks.iter().map(|mark| (mark.id.as_str(), mark)).collect();
            if wanted.is_empty() || wanted.len() != marks.len() {
                return Err(changed());
            }
            let mut updates = Vec::with_capacity(marks.len());
            let mut ops = Vec::with_capacity(marks.len());
            let now = now_ms();
            for (mut mark, anchor) in engine.store.document_annotations(doc_id, !deleted)? {
                let Some(expected) = wanted.get(mark.id.as_str()) else {
                    continue;
                };
                if mark.library_id != library_id
                    || mark.ann_kind != AnnotationKind::Highlight
                    || mark.anchor_id != expected.anchor_id
                    || mark.modified_at_ms != expected.modified_at_ms
                    || !matches!(
                        anchor.locator,
                        AnchorLocator::PdfRegion { .. } | AnchorLocator::EpubCfi { .. }
                    )
                    || !anchor.locator.matches_document_file(&doc)
                {
                    return Err(changed());
                }
                mark.deleted_hlc = deleted.then(|| engine.clock.tick().to_sortable_string());
                mark.modified_at_ms = now.max(mark.modified_at_ms.saturating_add(1));
                engine.store.upsert_annotation(&mark)?;
                updates.push(ReaderHighlightRef::from(&mark));
                ops.push(OpPayload::UpsertAnnotation(Box::new(mark)));
            }
            if updates.len() != marks.len() {
                return Err(changed());
            }
            Ok((updates, ops))
        })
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
            Some(c)
        } else {
            None
        };
        self.annotation_transaction(library_id, |engine| {
            engine.store.upsert_anchor(&anchor)?;
            engine.store.upsert_annotation(&ann)?;
            if let Some(card) = &card {
                engine.store.upsert_srs_card(card)?;
            }
            let ops = vec![
                OpPayload::UpsertAnchor(Box::new(anchor.clone())),
                OpPayload::UpsertAnnotation(Box::new(ann.clone())),
            ];
            Ok(((anchor, ann, card), ops))
        })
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
}
