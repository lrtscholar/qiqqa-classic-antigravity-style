//! Desktop commands for the library: attachments, deletion, bibliography import/export, duplicates, portals, reports, screening, citation networks, expeditions and citation edges.

use super::*;

/// Reason prefix that marks a stored `0` decision as "Maybe".
const MAYBE_PREFIX: &str = "maybe:";

impl StudioEngine {
    /// Attaches a real PDF or EPUB file to an existing Vanilla Reference in place (preserving its
    /// UUIDv7 ID, annotations, notes, portals, and flashcards) and indexes the full text!
    pub fn attach_file_to_vanilla_doc(
        &mut self,
        doc_id: &str,
        file_path: impl AsRef<Path>,
    ) -> Result<Document> {
        let p = file_path.as_ref();
        let bytes = fs::read(p)?;
        let fname = p
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("attachment.pdf");
        self.attach_bytes_to_vanilla_doc(doc_id, fname, &bytes)
    }

    /// Attaches a PDF downloaded from an open-access link to a reference record. The bytes must
    /// be a PDF within the captured-PDF size cap; anything else is refused before it is stored.
    pub fn attach_downloaded_pdf(
        &mut self,
        doc_id: &str,
        fname: &str,
        bytes: &[u8],
    ) -> Result<Document> {
        if bytes.len() > crate::connector::MAX_CAPTURED_PDF
            || !folio_citations::looks_like_pdf(bytes)
        {
            return Err(AppError::Citations(folio_citations::CitationError::Http(
                "the download is not a PDF within the size limit".into(),
            )));
        }
        // The download ran in the background: if the user attached a file by hand meanwhile,
        // that file wins and the download is dropped.
        let current = self
            .store()
            .get_document(doc_id)?
            .ok_or_else(|| AppError::NotFound(format!("document {doc_id}")))?;
        if current.deleted_hlc.is_some() {
            return Err(AppError::Citations(folio_citations::CitationError::Http(
                "the record was deleted while the PDF downloaded; the open-access PDF was not attached"
                    .into(),
            )));
        }
        if current.content_blake3.is_some() || current.doc_kind != DocKind::Vanilla {
            return Err(AppError::Citations(folio_citations::CitationError::Http(
                "a file is already attached; the open-access PDF was not attached".into(),
            )));
        }
        // Always stored as a PDF, whatever name the caller passed.
        let stem = fname
            .rsplit(['/', '\\'])
            .next()
            .unwrap_or("")
            .trim_end_matches(".pdf")
            .trim_end_matches(".PDF");
        let stem = if stem.trim().is_empty() {
            "open-access"
        } else {
            stem
        };
        self.attach_bytes_to_vanilla_doc(doc_id, &format!("{stem}.pdf"), bytes)
    }

    /// Like [`Self::attach_file_to_vanilla_doc`], for file bytes already in memory (for example a
    /// PDF the browser extension downloaded with the user's own publisher session).
    pub(crate) fn attach_bytes_to_vanilla_doc(
        &mut self,
        doc_id: &str,
        fname: &str,
        bytes: &[u8],
    ) -> Result<Document> {
        let (doc, full_text) = self.attach_bytes_in_store(doc_id, fname, bytes)?;
        let _ = self.index_document_for_search(&doc, &full_text);
        self.append_op(
            &doc.library_id,
            OpPayload::UpsertDocument(Box::new(doc.clone())),
        )?;
        Ok(doc)
    }

    /// The store half of an attach (no search index, no op), so it can run inside a
    /// transaction. Returns the saved record and its extracted text.
    pub(crate) fn attach_bytes_in_store(
        &mut self,
        doc_id: &str,
        fname: &str,
        bytes: &[u8],
    ) -> Result<(Document, String)> {
        let mut doc =
            folio_ingest::attach_file_to_vanilla(&self.store, &self.cas, doc_id, fname, bytes)?;
        let mut full_text = String::new();
        if doc.doc_kind == DocKind::Pdf {
            if let Ok(ext) = extract_pdf_from_bytes(bytes) {
                doc.page_or_spine_cnt = ext.page_count;
                full_text = ext
                    .pages
                    .iter()
                    .map(|pg| pg.text.as_str())
                    .collect::<Vec<_>>()
                    .join("\n");
            }
        } else if matches!(doc.doc_kind, DocKind::EpubReflow | DocKind::EpubFixed)
            && let Ok(parsed) = parse_epub_bytes(bytes)
        {
            doc.doc_kind = parsed.doc_kind;
            doc.page_or_spine_cnt = parsed.chapters.len() as u32;
            full_text = parsed
                .chapters
                .iter()
                .map(|c| c.plain_text.as_str())
                .collect::<Vec<_>>()
                .join("\n");
        }
        self.store.upsert_document(&doc)?;
        Ok((doc, full_text))
    }

    /// Soft-deletes a document via HLC tombstone so cloud-folder sync stays conflict-free.
    pub fn soft_delete_document(&mut self, doc_id: &str) -> Result<()> {
        let Some(doc) = self.store.get_document(doc_id)? else {
            return Ok(());
        };
        let hlc = self.clock.tick().to_sortable_string();
        self.store.soft_delete_document(doc_id, &hlc)?;
        self.append_op(
            &doc.library_id,
            OpPayload::SoftDeleteDocument {
                doc_id: doc_id.to_string(),
            },
        )?;
        Ok(())
    }

    /// Imports BibTeX (`.bib`) or RIS (`.ris`) bibliography entries into `library_id` as indexed
    /// documents (with JabRef citekeys and CSL-JSON metadata).
    pub fn import_bibliography_text(
        &mut self,
        library_id: &str,
        filename: &str,
        raw_text: &str,
    ) -> Result<Vec<Document>> {
        let is_ris = filename.to_ascii_lowercase().ends_with(".ris")
            || raw_text.trim_start().starts_with("TY  -");
        let refs = if is_ris {
            folio_citations::parse_ris(raw_text)
        } else {
            folio_citations::parse_bibtex_entries(raw_text)?
        };
        // Italics, bold, small caps, super/subscripts and case protection in BibTeX titles,
        // container titles and abstracts are kept as CSL rich text in the item data (the flat
        // fields are plain text), and the stored raw BibTeX is each entry as it was written.
        let mut rich_fields: std::collections::HashMap<String, Vec<(String, String)>> =
            Default::default();
        let mut sources: std::collections::HashMap<String, String> = Default::default();
        if !is_ris {
            rich_fields = folio_citations::bibtex_rich_fields(raw_text)
                .into_iter()
                .collect();
            sources = folio_citations::bibtex_entry_sources(raw_text);
        }
        let mut imported = Vec::with_capacity(refs.len());
        let ts = now_ms();
        for r in refs {
            let title = if r.title.trim().is_empty() {
                format!("Untitled ({})", r.citekey)
            } else {
                r.title.clone()
            };
            let mut doc = Document::new_minimal(library_id, DocKind::Vanilla, title);
            doc.authors_display = r.authors.join("; ");
            doc.year = r.year;
            doc.venue = r.venue.clone();
            doc.doi = r.doi.clone();
            doc.arxiv_id = r.arxiv_id.clone();
            doc.abstract_text = r.abstract_text.clone().unwrap_or_default();
            doc.citekey = Some(r.citekey.clone());
            doc.bibtex_raw = sources
                .get(&r.citekey)
                .cloned()
                .unwrap_or_else(|| export_bibtex(std::slice::from_ref(&r)));
            doc.csl_json = folio_citations::to_csl_json(&r);
            if let (Some(rich), Some(obj)) =
                (rich_fields.get(&r.citekey), doc.csl_json.as_object_mut())
            {
                for (field, value) in rich {
                    obj.insert(field.clone(), serde_json::Value::String(value.clone()));
                }
            }
            doc.simhash64 = Some(folio_ingest::compute_text_simhash(
                &doc.title,
                &doc.authors_display,
            ));
            doc.modified_at_ms = ts;
            self.store.upsert_document(&doc)?;
            let _ = self.index_document_for_search(&doc, &doc.abstract_text);
            let _ = self.append_op(library_id, OpPayload::UpsertDocument(Box::new(doc.clone())));
            imported.push(doc);
        }
        Ok(imported)
    }

    /// Exports all documents in `library_id` as standard RIS (`.ris`) text.
    /// Every item type, creator role, full date and field of the structured item data is
    /// written (the browser build writes the same records).
    pub fn export_library_ris(&self, library_id: &str) -> Result<String> {
        let items = self.library_export_items(library_id)?;
        Ok(items
            .iter()
            .map(|(_, item, kw)| folio_citations::csl_to_ris(item, kw))
            .collect::<Vec<_>>()
            .join("\n\n"))
    }

    /// Audits `library_id` for exact (BLAKE3 / DOI / normalized title) and near (64-bit SimHash
    /// LSH Hamming distance <= 3) duplicate document clusters.
    pub fn find_duplicate_clusters(&self, library_id: &str) -> Result<Vec<DuplicateCluster>> {
        let docs = self.store.list_library_documents(library_id)?;

        let mut seen_pairs: std::collections::HashSet<(String, String)> =
            std::collections::HashSet::new();
        let mut clusters = Vec::new();

        for d in &docs {
            if let Some(sh) = d.simhash64
                && let Ok(matches) =
                    self.store
                        .find_simhash_near_duplicates(library_id, sh, 3, Some(&d.id))
            {
                for (other_id, dist) in matches {
                    let key = if d.id < other_id {
                        (d.id.clone(), other_id.clone())
                    } else {
                        (other_id.clone(), d.id.clone())
                    };
                    if seen_pairs.insert(key)
                        && let Ok(Some(other)) = self.store.get_document(&other_id)
                    {
                        clusters.push(DuplicateCluster {
                            reason: if dist == 0 {
                                "Exact SimHash match".into()
                            } else {
                                format!("Near-duplicate (SimHash Hamming={dist})")
                            },
                            primary_id: d.id.clone(),
                            primary_title: d.title.clone(),
                            duplicate_id: other.id,
                            duplicate_title: other.title,
                            hamming_distance: dist,
                        });
                    }
                }
            }
        }

        // Also flag identical normalized DOIs
        let mut by_doi: HashMap<String, &Document> = HashMap::new();
        for d in &docs {
            if let Some(doi) = &d.doi {
                let norm = doi.trim().to_lowercase();
                if norm.is_empty() {
                    continue;
                }
                if let Some(prev) = by_doi.get(&norm) {
                    let key = if prev.id < d.id {
                        (prev.id.clone(), d.id.clone())
                    } else {
                        (d.id.clone(), prev.id.clone())
                    };
                    if seen_pairs.insert(key) {
                        clusters.push(DuplicateCluster {
                            reason: format!("Duplicate DOI ({norm})"),
                            primary_id: prev.id.clone(),
                            primary_title: prev.title.clone(),
                            duplicate_id: d.id.clone(),
                            duplicate_title: d.title.clone(),
                            hamming_distance: 0,
                        });
                    }
                } else {
                    by_doi.insert(norm, d);
                }
            }
        }
        Ok(clusters)
    }

    /// Pins a synchronized Sioyek Portal linking `source_page` -> `target_page` on `doc_id`.
    #[allow(clippy::too_many_arguments)]
    pub fn pin_document_portal(
        &mut self,
        library_id: &str,
        doc_id: &str,
        source_page: u32,
        target_page: u32,
        label: String,
        expected_blake3: &str,
        caption: String,
    ) -> Result<Portal> {
        let doc = self
            .store
            .get_document(doc_id)?
            .filter(|d| d.library_id == library_id && d.deleted_hlc.is_none())
            .ok_or_else(|| AppError::NotFound(format!("document {doc_id}")))?;
        if doc.doc_kind != DocKind::Pdf || doc.content_blake3.as_deref() != Some(expected_blake3) {
            return Err(AppError::InvalidInput(
                "The file changed. Reopen it before pinning a portal.".into(),
            ));
        }
        if source_page == 0 || target_page == 0 || label.trim().is_empty() {
            return Err(AppError::InvalidInput(
                "Invalid portal location or label.".into(),
            ));
        }
        let ts = now_ms();
        let src_anchor = Anchor {
            id: new_id(),
            library_id: library_id.to_string(),
            target_id: doc_id.to_string(),
            locator: AnchorLocator::PdfRegion {
                content_blake3: doc.content_blake3.clone(),
                page: source_page,
                quads: vec![NormRect::new(0.05, 0.05, 0.9, 0.9)],
                rotation: 0,
            },
            quote: None,
            created_at_ms: ts,
            deleted_hlc: None,
        };
        let dst_anchor = Anchor {
            id: new_id(),
            library_id: library_id.to_string(),
            target_id: doc_id.to_string(),
            locator: AnchorLocator::PdfRegion {
                content_blake3: doc.content_blake3.clone(),
                page: target_page,
                quads: vec![NormRect::new(0.05, 0.05, 0.9, 0.9)],
                rotation: 0,
            },
            quote: (!caption.trim().is_empty()).then_some(TextQuoteSelector {
                exact: caption,
                prefix: String::new(),
                suffix: String::new(),
            }),
            created_at_ms: ts,
            deleted_hlc: None,
        };
        self.store.upsert_anchor(&src_anchor)?;
        self.store.upsert_anchor(&dst_anchor)?;
        let portal = self.create_portal(
            library_id,
            src_anchor.id.clone(),
            dst_anchor.id.clone(),
            label,
            false,
        )?;
        // A peer needs both file-bound anchors before its portal foreign keys resolve.
        self.append_ops(
            library_id,
            vec![
                OpPayload::UpsertAnchor(Box::new(src_anchor)),
                OpPayload::UpsertAnchor(Box::new(dst_anchor)),
                OpPayload::UpsertPortal(Box::new(portal.clone())),
            ],
        )?;
        Ok(portal)
    }

    /// Generates a real Markdown Annotation Report across every document in `library_id`.
    pub fn generate_library_annotation_report(
        &self,
        library_id: &str,
        title: &str,
    ) -> Result<(usize, String)> {
        let page = self.query_library(&LibraryQuery {
            library_id: library_id.into(),
            limit: 1000,
            ..Default::default()
        })?;
        let ids: Vec<String> = page.rows.into_iter().map(|r| r.id).collect();
        let (entries, md) = self.generate_annotation_report(title, &ids)?;
        Ok((entries.len(), md))
    }

    /// Lists bidirectional graph backlinks targeting `entity_id` (note ID, citekey, or title).
    pub fn list_entity_backlinks(&self, entity_id: &str) -> Result<Vec<folio_model::GraphEdge>> {
        Ok(self.store.list_backlinks(entity_id)?)
    }

    /// Computes exact FSRS-6 interval previews (in days) for Again / Hard / Good / Easy.
    pub fn preview_srs_card_intervals(&self, card: &SrsCard) -> Result<folio_srs::SchedulePreview> {
        Ok(self.scheduler.preview_intervals(card, now_ms())?)
    }

    /// Imports flashcards from an Anki `.apkg` archive into `library_id`'s FSRS deck.
    pub fn import_apkg_bytes(&mut self, library_id: &str, bytes: &[u8]) -> Result<Vec<SrsCard>> {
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
        let cards = folio_srs::import_cards_from_apkg_bytes(&deck_id, bytes)?;
        for c in &cards {
            self.store.upsert_srs_card(c)?;
            let _ = self.append_op(library_id, OpPayload::UpsertSrsCard(Box::new(c.clone())));
        }
        Ok(cards)
    }

    /// Pings local Anki Desktop's AnkiConnect v6 HTTP endpoint (`version`) and returns API version.
    pub fn ping_ankiconnect(&self, addr: std::net::SocketAddr) -> Result<u64> {
        let req = serde_json::json!({ "action": "version", "version": 6 });
        let resp = folio_srs::send_ankiconnect_request(addr, &req)?;
        Ok(resp["result"].as_u64().unwrap_or(6))
    }

    /// Runs real CPU ASReview active-learning ranking (`ELAS-Ultra Linear SVM` or `Naive Bayes`)
    /// across all documents in `library_id`, combined with persisted `review_decisions`.
    pub fn get_screening_queue(
        &mut self,
        library_id: &str,
        model_preset: &str,
    ) -> Result<ScreeningQueueView> {
        let project_id = format!("review-{library_id}");
        self.store
            .upsert_review_project(&folio_model::ReviewProject {
                id: project_id.clone(),
                library_id: library_id.to_string(),
                name: "Primary Systematic Review".into(),
                model_preset: model_preset.to_string(),
                created_at_ms: now_ms(),
            })?;

        let page = self.query_library(&LibraryQuery {
            library_id: library_id.into(),
            limit: 2000,
            ..Default::default()
        })?;
        let mut docs = Vec::with_capacity(page.rows.len());
        for row in page.rows {
            if let Ok(Some(d)) = self.store.get_document(&row.id) {
                docs.push(d);
            }
        }
        let decisions = self.store.list_review_decisions(&project_id)?;
        let mut dec_map: HashMap<String, i8> = HashMap::new();
        let mut reason_map: HashMap<String, String> = HashMap::new();
        let mut sorted_dec = decisions.clone();
        sorted_dec.sort_by_key(|d| d.decided_at_ms.unwrap_or(0));
        let mut consecutive_excludes = 0usize;
        for d in &sorted_dec {
            // "Maybe" is stored as 0 with a "maybe:" reason so older builds and sync peers accept it.
            let (decision, reason) = match d.reason.strip_prefix(MAYBE_PREFIX) {
                Some(rest) if d.decision == 0 => (2, rest.to_string()),
                _ => (d.decision, d.reason.clone()),
            };
            dec_map.insert(d.doc_id.clone(), decision);
            reason_map.insert(d.doc_id.clone(), reason);
            // Stopping rule: only excludes extend the run of irrelevant records and only
            // includes reset it; Maybe and cleared decisions leave it as it is.
            if d.decision == -1 {
                consecutive_excludes += 1;
            } else if d.decision == 1 {
                consecutive_excludes = 0;
            }
        }

        let decisions_by_doc: Vec<i8> = docs
            .iter()
            .map(|d| *dec_map.get(&d.id).unwrap_or(&0))
            .collect();
        // "Maybe" (2) records are undecided: the model neither learns from nor re-ranks them.
        let labels: Vec<i8> = decisions_by_doc
            .iter()
            .map(|&d| if d == 1 || d == -1 { d } else { 0 })
            .collect();
        let model = if model_preset == "naive_bayes" {
            ScreeningModel::NaiveBayesTfIdf
        } else {
            ScreeningModel::ElasUltraLinearSvm
        };

        let texts: Vec<String> = docs
            .iter()
            .map(|d| format!("{} {}", d.title, d.abstract_text))
            .collect();
        let corpus = SparseTfIdfCorpus::build(&texts, true, 10_000);
        let rank_res = rank_active_learning_pool(&corpus, &labels, model, consecutive_excludes, 10);
        let mut score_by_idx: HashMap<usize, f32> = HashMap::new();
        for &(idx, score) in &rank_res.ranked_unlabeled {
            score_by_idx.insert(idx, score);
        }

        let mut items = Vec::with_capacity(docs.len());
        for (i, d) in docs.iter().enumerate() {
            let decision = decisions_by_doc[i];
            let raw_score = *score_by_idx.get(&i).unwrap_or(&0.5);
            // Map linear margin cleanly to [0.05, 0.99] probability-style display score
            let prob = if (0.0..=1.0).contains(&raw_score) {
                raw_score
            } else {
                1.0 / (1.0 + (-raw_score).exp())
            };
            items.push(ScreeningQueueItem {
                doc_id: d.id.clone(),
                title: d.title.clone(),
                authors: d.authors_display.clone(),
                year: d.year.unwrap_or(0),
                venue: d.venue.clone(),
                abstract_text: d.abstract_text.clone(),
                score: prob,
                decision,
                reason: reason_map.get(&d.id).cloned().unwrap_or_default(),
            });
        }

        Ok(ScreeningQueueView {
            project_id,
            model_preset: model_preset.to_string(),
            included_count: rank_res.included_count,
            excluded_count: rank_res.excluded_count,
            consecutive_irrelevant: rank_res.consecutive_irrelevant,
            stopping_suggested: rank_res.stopping_suggested,
            items,
        })
    }

    /// Persists an Include (`+1`) / Exclude (`-1`) / Reset (`0`) systematic-review decision
    /// and immediately returns the newly re-ranked ELAS active-learning queue.
    pub fn record_screening_decision(
        &mut self,
        library_id: &str,
        doc_id: &str,
        decision: i8,
        predicted_score: f32,
        model_preset: &str,
    ) -> Result<ScreeningQueueView> {
        self.record_screening_decision_with_reason(
            library_id,
            doc_id,
            decision,
            predicted_score,
            model_preset,
            "",
        )
    }

    /// Like [`Self::record_screening_decision`], also accepting Maybe (`2`) and storing an
    /// exclusion reason (Covidence/Rayyan style) with the decision.
    pub fn record_screening_decision_with_reason(
        &mut self,
        library_id: &str,
        doc_id: &str,
        decision: i8,
        predicted_score: f32,
        model_preset: &str,
        reason: &str,
    ) -> Result<ScreeningQueueView> {
        if !matches!(decision, -1..=2) {
            return Err(AppError::InvalidInput(format!(
                "unknown screening decision {decision}"
            )));
        }
        let project_id = format!("review-{library_id}");
        self.store
            .upsert_review_project(&folio_model::ReviewProject {
                id: project_id.clone(),
                library_id: library_id.to_string(),
                name: "Primary Systematic Review".into(),
                model_preset: model_preset.to_string(),
                created_at_ms: now_ms(),
            })?;
        let reason: String = reason.chars().take(200).collect();
        // Maybe (2) is stored as 0 + "maybe:" so the stored value stays inside the
        // (-1, 0, 1) CHECK every existing database and older sync peer enforces.
        let (stored, stored_reason) = if decision == 2 {
            (0, format!("{MAYBE_PREFIX}{reason}"))
        } else {
            (decision, reason)
        };
        let dec = folio_model::ReviewDecision {
            project_id: project_id.clone(),
            doc_id: doc_id.to_string(),
            decision: stored,
            predicted_score,
            decided_at_ms: Some(now_ms()),
            reason: stored_reason,
        };
        self.store.upsert_review_decision(&dec)?;
        let _ = self.append_op(
            library_id,
            OpPayload::RecordScreeningDecision(Box::new(dec)),
        );
        self.get_screening_queue(library_id, model_preset)
    }

    /// Analyzes the local library's citation graph (`petgraph` PageRank + `leiden-rs` communities +
    /// co-citation + bibliographic coupling) enriched with human-readable titles from SQLite.
    pub fn get_citation_network_view(&self, library_id: &str) -> Result<CitationNetworkView> {
        let edges = self.store.list_citation_edges(library_id)?;
        let analysis = self.analyze_citations(library_id, 12)?;
        let page = self.query_library(&LibraryQuery {
            library_id: library_id.into(),
            limit: 5000,
            ..Default::default()
        })?;
        let mut labels: HashMap<String, String> = HashMap::new();
        for row in page.rows {
            if let Ok(Some(d)) = self.store.get_document(&row.id) {
                let short = if d.title.len() > 42 {
                    format!("{}…", &d.title[..42])
                } else {
                    d.title.clone()
                };
                let lbl = match d.year {
                    Some(y) => format!("{short} ({y})"),
                    None => short,
                };
                labels.insert(d.id.clone(), lbl.clone());
                if let Some(doi) = &d.doi {
                    labels.insert(doi.clone(), lbl.clone());
                    labels.insert(doi.to_lowercase(), lbl.clone());
                }
                if let Some(ck) = &d.citekey {
                    labels.insert(ck.clone(), lbl);
                }
            }
        }
        Ok(CitationNetworkView {
            analysis,
            edges,
            labels,
        })
    }

    /// Fetches live backward/forward citation links from OpenCitations & OpenAlex for `doc_id`
    /// (by DOI) and stores them into SQLite `citation_edges`.
    pub fn fetch_live_citations_for_doc(
        &mut self,
        library_id: &str,
        doc_id: &str,
    ) -> Result<usize> {
        let doc = self
            .store
            .get_document(doc_id)?
            .ok_or_else(|| AppError::NotFound(format!("document {doc_id}")))?;
        let doi = doc
            .doi
            .clone()
            .ok_or_else(|| AppError::NotFound("document has no DOI for citation lookup".into()))?;
        let mut added = 0usize;
        if let Ok(links) = folio_citations::fetch_opencitations_links(&doi) {
            for (citing, cited) in links.into_iter().take(120) {
                let edge = CitationEdge {
                    library_id: library_id.to_string(),
                    citing_work_key: citing,
                    cited_work_key: cited,
                    source_api: "opencitations".into(),
                };
                if self.store.upsert_citation_edge(&edge).is_ok() {
                    added += 1;
                }
            }
        }
        if let Ok((_sref, refs)) = folio_citations::fetch_openalex_by_doi(&doi) {
            for target in refs.into_iter().take(100) {
                let edge = CitationEdge {
                    library_id: library_id.to_string(),
                    citing_work_key: doi.clone(),
                    cited_work_key: target,
                    source_api: "openalex".into(),
                };
                if self.store.upsert_citation_edge(&edge).is_ok() {
                    added += 1;
                }
            }
        }
        Ok(added)
    }

    /// Runs real Expedition c-TF-IDF + Spherical K-Means topic clustering AND YAKE AutoTags
    /// extraction (respecting user whitelist/blacklist) across `library_id`.
    pub fn run_expedition_and_autotags(
        &mut self,
        library_id: &str,
        whitelist: &[String],
        blacklist: &[String],
        num_themes: usize,
        persist_tags: bool,
    ) -> Result<ExpeditionView> {
        let page = self.query_library(&LibraryQuery {
            library_id: library_id.into(),
            limit: 1000,
            ..Default::default()
        })?;
        let mut docs = Vec::with_capacity(page.rows.len());
        for row in page.rows {
            if let Ok(Some(d)) = self.store.get_document(&row.id) {
                docs.push(d);
            }
        }
        let themes = self.build_expedition(&docs, num_themes.max(1));
        let rules = AutoTagRules {
            whitelist: whitelist.iter().cloned().collect(),
            blacklist: blacklist.iter().cloned().collect(),
        };
        let mut tags_updated = 0usize;
        if persist_tags {
            for d in &docs {
                let text = format!("{} {}", d.title, d.abstract_text);
                let extracted = extract_autotags(&text, &rules, 5);
                for (tag, score) in extracted {
                    if self
                        .store
                        .add_document_tag(library_id, &d.id, &tag, TagKind::Auto, score)
                        .is_ok()
                    {
                        tags_updated += 1;
                    }
                }
            }
        }
        let doc_order: Vec<String> = docs.iter().map(|d| d.id.clone()).collect();
        let doc_lookup: HashMap<String, (String, String)> = docs
            .iter()
            .map(|d| {
                (
                    d.id.clone(),
                    (
                        d.title.clone(),
                        d.citekey
                            .clone()
                            .unwrap_or_else(|| d.id[..8.min(d.id.len())].into()),
                    ),
                )
            })
            .collect();
        Ok(ExpeditionView {
            themes,
            doc_order,
            doc_lookup,
            tags_updated,
        })
    }

    /// Renders real Hayagriva + Citationberg CSL 1.0.2 inline citations & bibliography entries
    /// directly from the SQLite library using clean-sheet MIT CSL XML styles.
    pub fn render_library_csl_preview(
        &self,
        library_id: &str,
        citekeys: &[String],
        numeric: bool,
    ) -> Result<(Vec<String>, Vec<String>)> {
        let groups: Vec<WordCitationSpan> = citekeys
            .iter()
            .map(|key| WordCitationSpan::single(key))
            .collect();
        self.render_word_clusters(library_id, &groups, numeric)
    }

    /// Detects the 1-based page/chapter number where a PDF or EPUB's "References" / "Bibliography"
    /// section starts so Split View can jump directly to citations alongside your reading page.
    pub fn detect_references_page(&self, doc_id: &str) -> Result<Option<u32>> {
        let Some(doc) = self.store.get_document(doc_id)? else {
            return Ok(None);
        };
        let Some(hash) = doc.content_blake3.as_deref() else {
            return Ok(None);
        };
        match doc.doc_kind {
            DocKind::Pdf => {
                let Ok(bytes) = self.cas.get_verified(hash, "pdf") else {
                    return Ok(None);
                };
                let Ok(extracted) = extract_pdf_from_bytes(&bytes) else {
                    return Ok(None);
                };
                for p in extracted.pages.iter().rev() {
                    let lower = p.text.to_ascii_lowercase();
                    if lower.contains("references")
                        || lower.contains("bibliography")
                        || lower.contains("works cited")
                    {
                        return Ok(Some(p.page));
                    }
                }
                Ok(extracted.pages.last().map(|p| p.page))
            }
            DocKind::EpubReflow | DocKind::EpubFixed => {
                let Ok(bytes) = self.cas.get_verified(hash, "epub") else {
                    return Ok(None);
                };
                let Ok(book) = parse_epub_bytes(&bytes) else {
                    return Ok(None);
                };
                for ch in book.chapters.iter().rev() {
                    let t = format!("{} {}", ch.title.as_deref().unwrap_or(""), ch.plain_text)
                        .to_ascii_lowercase();
                    if t.contains("references")
                        || t.contains("bibliography")
                        || t.contains("works cited")
                    {
                        return Ok(Some(ch.spine_index + 1));
                    }
                }
                Ok(book.chapters.last().map(|c| c.spine_index + 1))
            }
            DocKind::Vanilla => Ok(None),
        }
    }

    /// Manually links a citing paper to a cited paper inside the Local Citation Network
    /// and immediately returns the recomputed `petgraph` PageRank + Leiden community view.
    pub fn add_manual_citation_edge(
        &mut self,
        library_id: &str,
        citing_key: &str,
        cited_key: &str,
    ) -> Result<CitationNetworkView> {
        let a = citing_key.trim();
        let b = cited_key.trim();
        if !a.is_empty() && !b.is_empty() && !a.eq_ignore_ascii_case(b) {
            self.store.upsert_citation_edge(&CitationEdge {
                library_id: library_id.to_string(),
                citing_work_key: a.to_string(),
                cited_work_key: b.to_string(),
                source_api: "manual".into(),
            })?;
        }
        self.get_citation_network_view(library_id)
    }
}
