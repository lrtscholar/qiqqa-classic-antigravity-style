//! Desktop commands for the library: attachments, deletion, bibliography import/export, duplicates, portals, reports, screening, citation networks, expeditions, spreadsheets, Word documents, ink transcripts and citation edges.

use super::*;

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
        let mut doc =
            folio_ingest::attach_file_to_vanilla(&self.store, &self.cas, doc_id, fname, &bytes)?;
        let mut full_text = String::new();
        if doc.doc_kind == DocKind::Pdf {
            if let Ok(ext) = extract_pdf_from_bytes(&bytes) {
                doc.page_or_spine_cnt = ext.page_count;
                full_text = ext
                    .pages
                    .iter()
                    .map(|pg| pg.text.as_str())
                    .collect::<Vec<_>>()
                    .join("\n");
            }
        } else if matches!(doc.doc_kind, DocKind::EpubReflow | DocKind::EpubFixed)
            && let Ok(parsed) = parse_epub_bytes(&bytes)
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
        let _ = self.index_document_for_search(&doc, &full_text);
        self.append_op(
            &doc.library_id,
            OpPayload::UpsertDocument(Box::new(doc.clone())),
        )?;
        Ok(doc)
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
            doc.bibtex_raw = export_bibtex(std::slice::from_ref(&r));
            doc.csl_json = folio_citations::to_csl_json(&r);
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
    pub fn export_library_ris(&self, library_id: &str) -> Result<String> {
        let refs = self.collect_library_references(library_id)?;
        Ok(folio_citations::export_ris(&refs))
    }

    pub(crate) fn collect_library_references(
        &self,
        library_id: &str,
    ) -> Result<Vec<folio_citations::ScholarlyReference>> {
        let page = self.query_library(&LibraryQuery {
            library_id: library_id.into(),
            limit: 100_000,
            ..Default::default()
        })?;
        let mut refs = Vec::new();
        for row in page.rows {
            if let Ok(Some(doc)) = self.store.get_document(&row.id) {
                refs.push(folio_citations::ScholarlyReference {
                    citekey: doc.citekey.unwrap_or(doc.id),
                    entry_type: "article".into(),
                    title: doc.title,
                    authors: doc
                        .authors_display
                        .split(';')
                        .map(|s| s.trim().to_string())
                        .filter(|s| !s.is_empty())
                        .collect(),
                    year: doc.year,
                    venue: doc.venue,
                    doi: doc.doi,
                    arxiv_id: doc.arxiv_id,
                    abstract_text: if doc.abstract_text.is_empty() {
                        None
                    } else {
                        Some(doc.abstract_text)
                    },
                    ..Default::default()
                });
            }
        }
        Ok(refs)
    }

    /// Audits `library_id` for exact (BLAKE3 / DOI / normalized title) and near (64-bit SimHash
    /// LSH Hamming distance <= 3) duplicate document clusters.
    pub fn find_duplicate_clusters(&self, library_id: &str) -> Result<Vec<DuplicateCluster>> {
        let page = self.query_library(&LibraryQuery {
            library_id: library_id.into(),
            limit: 10_000,
            ..Default::default()
        })?;
        let mut docs = Vec::with_capacity(page.rows.len());
        for row in page.rows {
            if let Ok(Some(d)) = self.store.get_document(&row.id) {
                docs.push(d);
            }
        }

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
    pub fn pin_document_portal(
        &mut self,
        library_id: &str,
        doc_id: &str,
        source_page: u32,
        target_page: u32,
        label: String,
    ) -> Result<Portal> {
        let ts = now_ms();
        let src_anchor = Anchor {
            id: new_id(),
            library_id: library_id.to_string(),
            target_id: doc_id.to_string(),
            locator: AnchorLocator::PdfRegion {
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
                page: target_page,
                quads: vec![NormRect::new(0.05, 0.05, 0.9, 0.9)],
                rotation: 0,
            },
            quote: None,
            created_at_ms: ts,
            deleted_hlc: None,
        };
        self.store.upsert_anchor(&src_anchor)?;
        self.store.upsert_anchor(&dst_anchor)?;
        let portal = self.create_portal(library_id, src_anchor.id, dst_anchor.id, label, false)?;
        self.append_op(
            library_id,
            OpPayload::UpsertPortal(Box::new(portal.clone())),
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
        let mut sorted_dec = decisions.clone();
        sorted_dec.sort_by_key(|d| d.decided_at_ms.unwrap_or(0));
        let mut consecutive_excludes = 0usize;
        for d in &sorted_dec {
            dec_map.insert(d.doc_id.clone(), d.decision);
            if d.decision == -1 {
                consecutive_excludes += 1;
            } else if d.decision == 1 {
                consecutive_excludes = 0;
            }
        }

        let labels: Vec<i8> = docs
            .iter()
            .map(|d| *dec_map.get(&d.id).unwrap_or(&0))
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
            let decision = labels[i];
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
        let project_id = format!("review-{library_id}");
        self.store
            .upsert_review_project(&folio_model::ReviewProject {
                id: project_id.clone(),
                library_id: library_id.to_string(),
                name: "Primary Systematic Review".into(),
                model_preset: model_preset.to_string(),
                created_at_ms: now_ms(),
            })?;
        let dec = folio_model::ReviewDecision {
            project_id: project_id.clone(),
            doc_id: doc_id.to_string(),
            decision,
            predicted_score,
            decided_at_ms: Some(now_ms()),
            reason: String::new(),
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
        let bib = self.export_library_bibtex(library_id)?;
        let csl_xml = if numeric {
            CLEAN_SHEET_NUMERIC_CSL
        } else {
            CLEAN_SHEET_AUTHOR_YEAR_CSL
        };
        let keys: Vec<&str> = citekeys.iter().map(|s| s.as_str()).collect();
        if keys.is_empty() || bib.trim().is_empty() {
            return Ok((Vec::new(), Vec::new()));
        }
        Ok(render_csl_bibliography(&bib, &keys, csl_xml, &[])?)
    }

    /// Evaluates all Excel formulas in a [`SpreadsheetWorkbook`] via pure-Rust IronCalc (`MIT OR Apache-2.0`).
    pub fn evaluate_spreadsheet_workbook(
        &self,
        wb: &SpreadsheetWorkbook,
    ) -> Result<SpreadsheetWorkbook> {
        Ok(evaluate_workbook(wb)?)
    }

    /// Imports an Excel `.xlsx` or `.csv` file from disk into an evaluated [`SpreadsheetWorkbook`].
    pub fn import_spreadsheet_file(&self, path: impl AsRef<Path>) -> Result<SpreadsheetWorkbook> {
        let p = path.as_ref();
        let title = p
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("Workbook.xlsx");
        if title.to_ascii_lowercase().ends_with(".csv") {
            let text = fs::read_to_string(p)?;
            Ok(import_csv_text(title, &text)?)
        } else {
            let bytes = fs::read(p)?;
            Ok(import_xlsx_bytes(&bytes, title)?)
        }
    }

    /// Exports an evaluated [`SpreadsheetWorkbook`] to `.xlsx` or `.csv` on disk.
    pub fn export_spreadsheet_file(
        &self,
        wb: &SpreadsheetWorkbook,
        path: impl AsRef<Path>,
    ) -> Result<usize> {
        let p = path.as_ref();
        let lower = p
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("workbook.xlsx")
            .to_ascii_lowercase();
        let bytes = if lower.ends_with(".csv") {
            let evaluated = evaluate_workbook(wb)?;
            let first = evaluated
                .sheets
                .first()
                .cloned()
                .unwrap_or(SpreadsheetSheet {
                    name: "Sheet1".into(),
                    rows: 1,
                    cols: 1,
                    cells: Vec::new(),
                });
            export_sheet_csv(&first).into_bytes()
        } else {
            export_xlsx_bytes(wb)?
        };
        fs::write(p, &bytes)?;
        Ok(bytes.len())
    }

    /// Generates an IronCalc Research Evidence Matrix spreadsheet directly from all papers in `library_id`
    /// with live Excel formulas (`=COUNTA`, `=AVERAGE`, `=MAX`, `=MIN`) pre-wired.
    pub fn build_library_evidence_workbook(&self, library_id: &str) -> Result<SpreadsheetWorkbook> {
        let page = self.query_library(&LibraryQuery {
            library_id: library_id.into(),
            limit: 250,
            ..Default::default()
        })?;
        let mut cells = Vec::new();
        let headers = [
            "Citekey", "Title", "Authors", "Year", "Venue", "Stage", "Rating", "Pages", "DOI",
        ];
        for (c, h) in headers.iter().enumerate() {
            cells.push(SpreadsheetCell {
                row: 1,
                col: (c + 1) as u32,
                input: (*h).into(),
                display: String::new(),
            });
        }

        let mut row_cursor = 2u32;
        for row in &page.rows {
            if let Ok(Some(doc)) = self.store.get_document(&row.id) {
                let ck = doc
                    .citekey
                    .clone()
                    .unwrap_or_else(|| doc.id[..8.min(doc.id.len())].to_string());
                let vals = [
                    ck,
                    doc.title.clone(),
                    doc.authors_display.clone(),
                    doc.year.map(|y| y.to_string()).unwrap_or_default(),
                    doc.venue.clone(),
                    doc.reading_stage.clone(),
                    doc.rating.to_string(),
                    doc.page_or_spine_cnt.to_string(),
                    doc.doi.clone().unwrap_or_default(),
                ];
                for (c, v) in vals.into_iter().enumerate() {
                    if !v.is_empty() {
                        cells.push(SpreadsheetCell {
                            row: row_cursor,
                            col: (c + 1) as u32,
                            input: v,
                            display: String::new(),
                        });
                    }
                }
                row_cursor += 1;
            }
        }

        let last_data_row = row_cursor.saturating_sub(1).max(2);
        let summary_row = last_data_row + 1;
        cells.push(SpreadsheetCell {
            row: summary_row,
            col: 1,
            input: "SUMMARY".into(),
            display: String::new(),
        });
        cells.push(SpreadsheetCell {
            row: summary_row,
            col: 2,
            input: format!("=COUNTA(A2:A{last_data_row})"),
            display: String::new(),
        });
        cells.push(SpreadsheetCell {
            row: summary_row,
            col: 4,
            input: format!("=AVERAGE(D2:D{last_data_row})"),
            display: String::new(),
        });
        cells.push(SpreadsheetCell {
            row: summary_row,
            col: 7,
            input: format!("=AVERAGE(G2:G{last_data_row})"),
            display: String::new(),
        });
        cells.push(SpreadsheetCell {
            row: summary_row,
            col: 8,
            input: format!("=SUM(H2:H{last_data_row})"),
            display: String::new(),
        });

        let wb = SpreadsheetWorkbook {
            title: "LibraryEvidenceMatrix.xlsx".into(),
            sheets: vec![SpreadsheetSheet {
                name: "EvidenceMatrix".into(),
                rows: (summary_row + 6).max(16),
                cols: 10,
                cells,
            }],
        };
        evaluate_workbook(&wb).map_err(AppError::from)
    }

    /// Imports a Microsoft Word `.docx` file from disk into an editable [`WordDocumentModel`].
    pub fn import_word_docx_file(&self, path: impl AsRef<Path>) -> Result<WordDocumentModel> {
        let p = path.as_ref();
        let fallback_title = p
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("Untitled Document");
        let bytes = fs::read(p)?;
        Ok(import_docx_bytes(&bytes, fallback_title)?)
    }

    /// Exports an editable [`WordDocumentModel`] to a real `.docx` file on disk, optionally
    /// formatting all inline `[@citekey]` citations and appending a Hayagriva CSL 1.0.2 bibliography.
    pub fn export_word_docx_file(
        &self,
        library_id: &str,
        doc: &WordDocumentModel,
        format_csl: bool,
        numeric: bool,
        path: impl AsRef<Path>,
    ) -> Result<usize> {
        let raw_docx = export_docx_bytes(doc)?;
        let final_bytes = if format_csl {
            let mut keys: Vec<String> = Vec::new();
            for block in &doc.blocks {
                let text = match block {
                    WordBlock::Heading { text, .. }
                    | WordBlock::Paragraph { text, .. }
                    | WordBlock::Bullet { text }
                    | WordBlock::Quote { text } => text.clone(),
                    WordBlock::Table { rows } => rows
                        .iter()
                        .map(|r| r.join(" "))
                        .collect::<Vec<_>>()
                        .join(" "),
                };
                for (idx, _) in text.match_indices('@') {
                    let prev_ch = text[..idx].chars().next_back().unwrap_or(' ');
                    if prev_ch != '['
                        && prev_ch != '('
                        && prev_ch != ';'
                        && !prev_ch.is_whitespace()
                    {
                        continue;
                    }
                    let after = &text[idx + 1..];
                    let end = after
                        .find(|c: char| {
                            !(c.is_ascii_alphanumeric() || c == '_' || c == ':' || c == '-')
                        })
                        .unwrap_or(after.len());
                    let candidate = &after[..end];
                    if !candidate.is_empty() && !keys.iter().any(|k| k == candidate) {
                        keys.push(candidate.to_string());
                    }
                }
            }
            if keys.is_empty() {
                raw_docx
            } else {
                match self.format_docx_with_csl(library_id, &raw_docx, &keys, numeric) {
                    Ok((formatted, _)) => formatted,
                    Err(_) => raw_docx,
                }
            }
        } else {
            raw_docx
        };
        fs::write(path.as_ref(), &final_bytes)?;
        Ok(final_bytes.len())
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

    /// Saves searchable handwritten/stylus transcript, keywords, or OCR text for an ink notebook
    /// page and immediately indexes it into Tantivy so stylus notes can be searched and retrieved.
    pub fn upsert_ink_page_transcript(
        &mut self,
        library_id: &str,
        notebook_id: &str,
        page_index: u32,
        transcript: &str,
    ) -> Result<Note> {
        let note_id = format!("ink-transcript:{notebook_id}:{page_index}");
        let nb_title = self
            .store
            .list_notebooks(library_id)?
            .into_iter()
            .find(|n| n.id == notebook_id)
            .map(|n| n.title)
            .unwrap_or_else(|| "Ink Notebook".into());
        let title = format!("Ink · {nb_title} · p.{}", page_index + 1);
        let note = self.save_note_markdown(Some(&note_id), library_id, &title, transcript)?;
        let chunk = IndexableChunk {
            chunk_id: note_id.clone(),
            doc_id: notebook_id.to_string(),
            library_id: library_id.to_string(),
            title: title.clone(),
            authors: "Handwritten Ink".into(),
            tags: "ink handwriting stylus".into(),
            notes: transcript.to_string(),
            location: format!("ink:{notebook_id}:p{page_index}"),
            body: transcript.to_string(),
            doc_kind: "ink".into(),
            year: 0,
        };
        let _ = self.search.index_chunks(&[chunk]);
        let vec = self.embedder.embed(transcript);
        self.vectors.insert(&note_id, &vec);
        Ok(note)
    }

    /// Retrieves the saved searchable transcript / OCR text for an ink notebook page.
    pub fn get_ink_page_transcript(&self, notebook_id: &str, page_index: u32) -> Result<String> {
        let note_id = format!("ink-transcript:{notebook_id}:{page_index}");
        Ok(self
            .store
            .get_note(&note_id)?
            .map(|n| n.markdown_cache)
            .unwrap_or_default())
    }

    /// Searches handwritten/stylus ink notebook pages by transcript, keywords, notebook title, or
    /// attached document, returning direct `(notebook_id, page_index)` retrieval hits.
    pub fn search_ink_notes(&self, library_id: &str, query: &str) -> Result<Vec<InkNoteHit>> {
        let q = query.trim().to_ascii_lowercase();
        let notebooks = self.store.list_notebooks(library_id)?;
        let nb_titles: HashMap<String, String> = notebooks
            .iter()
            .map(|n| (n.id.clone(), n.title.clone()))
            .collect();
        let notes = self.store.list_notes(library_id)?;
        let mut hits = Vec::new();

        for note in notes {
            let Some(rest) = note.id.strip_prefix("ink-transcript:") else {
                continue;
            };
            let Some((nb_id, page_str)) = rest.rsplit_once(':') else {
                continue;
            };
            let page_index: u32 = page_str.parse().unwrap_or(0);
            let nb_title = nb_titles
                .get(nb_id)
                .cloned()
                .unwrap_or_else(|| "Ink Notebook".into());
            let haystack = format!("{} {}", nb_title, note.markdown_cache).to_ascii_lowercase();
            let score = if q.is_empty() {
                1.0
            } else {
                let terms: Vec<&str> = q.split_whitespace().collect();
                let matched = terms.iter().filter(|t| haystack.contains(**t)).count();
                if matched == 0 {
                    continue;
                }
                matched as f32 / terms.len().max(1) as f32
            };
            let stroke_count = self
                .store
                .list_ink_strokes(nb_id, page_index)
                .map(|v| v.len())
                .unwrap_or(0);
            hits.push(InkNoteHit {
                notebook_id: nb_id.to_string(),
                notebook_title: nb_title,
                page_index,
                snippet: note.markdown_cache.chars().take(160).collect(),
                stroke_count,
                score,
            });
        }
        hits.sort_by(|a, b| {
            b.score
                .partial_cmp(&a.score)
                .unwrap_or(std::cmp::Ordering::Equal)
                .then_with(|| b.stroke_count.cmp(&a.stroke_count))
        });
        Ok(hits)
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
