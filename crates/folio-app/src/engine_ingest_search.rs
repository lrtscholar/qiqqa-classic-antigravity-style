//! Ingestion, watch folders, search indexing, hybrid search and pivot queries.

use std::collections::HashSet;

use super::*;

impl StudioEngine {
    /// Ingests raw PDF or EPUB bytes, runs real PDF (`folio-pdf`) or EPUB 2/3 (`folio-epub`)
    /// extraction, indexes every page/chapter chunk into Tantivy + static vectors, auto-generates
    /// Sioyek Smart Jump Portals, extracts YAKE AutoTags, and appends a CRDT op-log entry.
    pub fn ingest_document_bytes(
        &mut self,
        library_id: &str,
        filename: &str,
        bytes: &[u8],
        tags: &[String],
    ) -> Result<IngestOutcome> {
        let outcome = ingest_bytes(
            &self.store,
            &self.cas,
            library_id,
            filename,
            bytes,
            None,
            None,
            tags,
        )?;
        if let Some(mut doc) = self.store.get_document(&outcome.doc_id)? {
            let mut full_text = String::new();
            let mut chunks = Vec::new();

            if doc.doc_kind == DocKind::Pdf {
                if let Ok(pdf) = extract_pdf_from_bytes(bytes) {
                    if let Some(t) = pdf.title.filter(|s| !s.trim().is_empty()) {
                        doc.title = t;
                    }
                    if let Some(a) = pdf.author.filter(|s| !s.trim().is_empty()) {
                        doc.authors_display = a;
                    }
                    doc.doi = pdf.doi.or(doc.doi);
                    doc.arxiv_id = pdf.arxiv_id.or(doc.arxiv_id);
                    doc.page_or_spine_cnt = pdf.page_count;
                    doc.ocr_status = if pdf.needs_ocr {
                        OcrStatus::None
                    } else {
                        OcrStatus::Embedded
                    };
                    for page in &pdf.pages {
                        full_text.push_str(&page.text);
                        full_text.push('\n');
                        chunks.push(IndexableChunk {
                            chunk_id: format!("{}:p{}", doc.id, page.page),
                            doc_id: doc.id.clone(),
                            library_id: doc.library_id.clone(),
                            doc_kind: doc.doc_kind.as_str().into(),
                            title: doc.title.clone(),
                            authors: doc.authors_display.clone(),
                            tags: tags.join(" "),
                            notes: String::new(),
                            body: page.text.clone(),
                            location: format!("page:{}", page.page),
                            year: doc.year.unwrap_or(0) as i64,
                        });
                    }
                    // Auto-create Sioyek Smart Jump Portals for figures, tables & equations
                    for link in detect_smart_jump_links(&pdf.pages) {
                        let now = now_ms();
                        let src_a = Anchor {
                            id: new_id(),
                            library_id: library_id.to_string(),
                            target_id: doc.id.clone(),
                            locator: AnchorLocator::PdfRect {
                                content_blake3: doc.content_blake3.clone(),
                                page: link.source_page,
                                rect: NormRect::new(0.1, 0.1, 0.8, 0.05),
                                region_type: "smart_jump_src".into(),
                            },
                            quote: None,
                            created_at_ms: now,
                            deleted_hlc: None,
                        };
                        let dst_a = Anchor {
                            id: new_id(),
                            library_id: library_id.to_string(),
                            target_id: doc.id.clone(),
                            locator: AnchorLocator::PdfRect {
                                content_blake3: doc.content_blake3.clone(),
                                page: link.target_page,
                                rect: NormRect::new(0.08, 0.1, 0.84, 0.35),
                                region_type: link.kind.to_lowercase(),
                            },
                            quote: Some(TextQuoteSelector {
                                exact: link.target_snippet,
                                prefix: String::new(),
                                suffix: String::new(),
                            }),
                            created_at_ms: now,
                            deleted_hlc: None,
                        };
                        let _ = self.store.upsert_anchor(&src_a);
                        let _ = self.store.upsert_anchor(&dst_a);
                        let _ =
                            self.create_portal(library_id, src_a.id, dst_a.id, link.label, true);
                    }
                }
            } else if matches!(doc.doc_kind, DocKind::EpubReflow | DocKind::EpubFixed)
                && let Ok(epub) = parse_epub_bytes(bytes)
            {
                if !epub.title.trim().is_empty() {
                    doc.title = epub.title;
                }
                if !epub.authors.is_empty() {
                    doc.authors_display = epub.authors.join("; ");
                }
                doc.doc_kind = epub.doc_kind;
                doc.page_or_spine_cnt = epub.chapters.len() as u32;
                doc.ocr_status = OcrStatus::Embedded;
                for ch in &epub.chapters {
                    full_text.push_str(&ch.plain_text);
                    full_text.push('\n');
                    chunks.push(IndexableChunk {
                        chunk_id: format!("{}:s{}", doc.id, ch.spine_index),
                        doc_id: doc.id.clone(),
                        library_id: doc.library_id.clone(),
                        doc_kind: doc.doc_kind.as_str().into(),
                        title: doc.title.clone(),
                        authors: doc.authors_display.clone(),
                        tags: tags.join(" "),
                        notes: String::new(),
                        body: ch.plain_text.clone(),
                        location: format!("epubcfi(/6/{}!/4)", (ch.spine_index + 1) * 2),
                        year: doc.year.unwrap_or(0) as i64,
                    });
                }
            }

            if doc.abstract_text.is_empty() && !full_text.trim().is_empty() {
                doc.abstract_text = full_text.trim().chars().take(500).collect();
            }
            self.store.upsert_document(&doc)?;

            if chunks.is_empty() {
                self.index_document_for_search(&doc, &doc.abstract_text)?;
            } else {
                self.search.index_chunks(&chunks)?;
                for c in &chunks {
                    let v = self.embedder.embed(&format!("{} {}", c.title, c.body));
                    self.vectors.insert(c.chunk_id.clone(), &v);
                }
            }

            let auto = extract_autotags(
                &format!("{} {}", doc.title, full_text),
                &AutoTagRules::default(),
                6,
            );
            for (kw, score) in auto {
                self.store
                    .add_document_tag(library_id, &doc.id, &kw, TagKind::Auto, score)?;
            }
            self.append_op(library_id, OpPayload::UpsertDocument(Box::new(doc)))?;
            self.enqueue_job(
                JobPriority::P3DiscoveryGraph,
                "extract_citations",
                outcome.doc_id.clone(),
            );
        }
        Ok(outcome)
    }

    /// Scans a Watch Folder (`path;tag1;tag2` semantics) and indexes all new PDF & EPUB documents.
    pub fn scan_watch_folder(
        &mut self,
        library_id: &str,
        spec: &WatchFolderSpec,
    ) -> Result<Vec<IngestOutcome>> {
        let mut seen = std::collections::HashSet::new();
        let outcomes = scan_watch_folder(&self.store, &self.cas, library_id, spec, &mut seen)?;
        for o in &outcomes {
            if let Some(doc) = self.store.get_document(&o.doc_id)? {
                self.index_document_for_search(&doc, &doc.abstract_text)?;
            }
        }
        Ok(outcomes)
    }

    /// Indexes a document into both Tantivy BM25F and quantized dense static vectors.
    pub fn index_document_for_search(&mut self, doc: &Document, body_text: &str) -> Result<()> {
        let chunk_id = format!("{}:0", doc.id);
        let chunk = IndexableChunk {
            chunk_id: chunk_id.clone(),
            doc_id: doc.id.clone(),
            library_id: doc.library_id.clone(),
            doc_kind: doc.doc_kind.as_str().to_string(),
            title: doc.title.clone(),
            authors: doc.authors_display.clone(),
            tags: String::new(),
            notes: String::new(),
            body: body_text.to_string(),
            location: "record".into(),
            year: doc.year.unwrap_or(0) as i64,
        };
        self.search.index_chunks(&[chunk])?;
        let vec = self.embedder.embed(&format!(
            "{} {} {}",
            doc.title, doc.authors_display, body_text
        ));
        self.vectors.insert(chunk_id, &vec);
        Ok(())
    }

    /// Runs hybrid BM25F + static vector Reciprocal Rank Fusion (RRF `k=60`) search.
    pub fn search_hybrid(
        &self,
        library_id: &str,
        query: &str,
        limit: usize,
    ) -> Result<Vec<SearchHit>> {
        if limit == 0 {
            return Ok(Vec::new());
        }
        let live = self.store.live_search_document_ids(library_id)?;
        if live.is_empty() {
            return Ok(Vec::new());
        }
        let candidates = limit.saturating_mul(2);
        // Stale chunks can remain after a paper is trashed. Widen the window
        // only when they displace live matches from the ranked result.
        let mut window = candidates;
        let mut bm25_hits = loop {
            let mut hits = self
                .search
                .search_bm25_in_library(library_id, query, window)?;
            let exhausted = hits.len() < window;
            hits.retain(|hit| live.contains(&hit.doc_id));
            if exhausted || hits.len() >= candidates {
                hits.truncate(candidates);
                break hits;
            }
            window = window.saturating_mul(2);
        };
        for hit in &mut bm25_hits {
            // Older indexes called document-level metadata "page:1".
            if hit.chunk_id.ends_with(":0") {
                hit.location = "record".into();
            }
        }
        if self.vectors.is_empty() {
            return Ok(bm25_hits.into_iter().take(limit).collect());
        }
        // Document chunks are <id>:0, <id>:pN or <id>:sN. Only the last
        // colon is structural. Ink transcripts have a separate search path.
        let q_vec = self.embedder.embed(query);
        let dense_hits = self.vectors.search_where(&q_vec, candidates, |key| {
            key.rsplit_once(':').is_some_and(|(id, suffix)| {
                (suffix == "0" || suffix.starts_with(['p', 's'])) && live.contains(id)
            })
        });
        let fused = reciprocal_rank_fusion(&bm25_hits, &dense_hits, 60.0);

        let mut by_chunk: BTreeMap<String, SearchHit> = BTreeMap::new();
        for hit in bm25_hits {
            by_chunk.entry(hit.chunk_id.clone()).or_insert(hit);
        }

        let mut out = Vec::with_capacity(limit.min(fused.len()));
        for (chunk_id, score) in fused.into_iter().take(limit) {
            if let Some(mut hit) = by_chunk.remove(&chunk_id) {
                hit.score = score;
                out.push(hit);
            } else {
                let Some((doc_id, _)) = chunk_id.rsplit_once(':') else {
                    continue;
                };
                if let Some(doc) = self.store.get_document(doc_id)?
                    && doc.library_id == library_id
                    && doc.deleted_hlc.is_none()
                {
                    out.push(SearchHit {
                        chunk_id,
                        doc_id: doc.id,
                        title: doc.title,
                        location: "semantic".into(),
                        snippet_html: doc.abstract_text.chars().take(180).collect(),
                        score,
                    });
                }
            }
        }
        Ok(out)
    }

    /// Everything search: rank passages within the active library, then fetch the matching
    /// live records and tags even when they are outside the initial library page.
    pub fn search_library_fulltext(
        &self,
        library_id: &str,
        query: &str,
    ) -> Result<(Vec<SearchHit>, Vec<HydratedDocSummary>)> {
        let mut hits = self.search.search_bm25_in_library(library_id, query, 200)?;
        let doc_ids: Vec<_> = hits.iter().map(|hit| hit.doc_id.as_str()).collect();
        let documents = self.read_library_document_summaries(library_id, &doc_ids)?;
        let live_ids: HashSet<_> = documents
            .iter()
            .map(|row| row.document.id.as_str())
            .collect();
        hits.retain(|hit| live_ids.contains(hit.doc_id.as_str()));
        Ok((hits, documents))
    }

    pub fn query_library(&self, query: &LibraryQuery) -> Result<KeysetPage> {
        Ok(self.store.query_documents_keyset(query)?)
    }

    pub fn pivot_matrix(
        &self,
        library_id: &str,
        row_axis: &str,
        col_axis: &str,
    ) -> Result<BTreeMap<(String, String), u64>> {
        Ok(self.store.pivot_counts(library_id, row_axis, col_axis)?)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hybrid_results_and_excerpts_stay_in_the_live_library() {
        let dir = tempfile::tempdir().unwrap();
        let mut engine = StudioEngine::open(dir.path()).unwrap();
        let local = engine.ensure_default_library().unwrap();
        let other = engine.create_library("Second", "").unwrap();
        let mut paper = Document::new_minimal(&local.id, DocKind::Pdf, "Local paper");
        paper.id = "sample:local".into();
        paper.abstract_text = "A different sentence comes from this abstract.".into();
        engine.store.upsert_document(&paper).unwrap();
        let mut deleted = Document::new_minimal(&local.id, DocKind::Pdf, "Removed");
        deleted.deleted_hlc = Some("10:0:test".into());
        engine.store.upsert_document(&deleted).unwrap();
        let peer = Document::new_minimal(&other.id, DocKind::Pdf, "Foreign");
        engine.store.upsert_document(&peer).unwrap();
        let query = "cobaltsample";
        let chunk = |d: &Document, n: usize, text: &str| IndexableChunk {
            chunk_id: format!("{}:p{n}", d.id),
            doc_id: d.id.clone(),
            library_id: d.library_id.clone(),
            doc_kind: "pdf".into(),
            title: d.title.clone(),
            authors: String::new(),
            tags: String::new(),
            notes: String::new(),
            body: text.into(),
            location: format!("page:{n}"),
            year: 0,
        };
        let mut chunks: Vec<_> = (1..=52).map(|n| chunk(&peer, n, query)).collect();
        // More deleted chunks than the first result window must not hide page 9.
        chunks.extend((1..=40).map(|n| chunk(&deleted, n, query)));
        chunks.push(chunk(
            &paper,
            9,
            "A cobaltsample & another result share this page.",
        ));
        engine.search.index_chunks(&chunks).unwrap();

        let verify = |e: &StudioEngine| {
            let (hits, excerpts) = e.search_and_answer_grounded(&local.id, query, 3).unwrap();
            assert_eq!(hits.len(), 1);
            assert_eq!(hits[0].doc_id, paper.id);
            assert_eq!(excerpts.len(), 1);
            assert_eq!(excerpts[0].doc_id, paper.id);
            assert_eq!(excerpts[0].location, "page:9");
            assert!(excerpts[0].sentence.contains("cobaltsample & another"));
        };
        verify(&engine);
        let vector = engine.embedder.embed(query);
        for c in &chunks {
            engine.vectors.insert(c.chunk_id.clone(), &vector);
        }
        verify(&engine);
        let dense_only = engine.search_hybrid(&local.id, "unindexedterm", 1).unwrap();
        assert_eq!(dense_only.len(), 1);
        assert_eq!(dense_only[0].doc_id, paper.id);
        assert!(
            engine
                .search_hybrid("missing", query, 5)
                .unwrap()
                .is_empty()
        );
        let (hits, _) = engine
            .search_and_answer_grounded(&other.id, query, 3)
            .unwrap();
        assert!(!hits.is_empty() && hits.iter().all(|h| h.doc_id == peer.id));
    }

    #[test]
    fn everything_materializes_index_hits_beyond_the_initial_library_page() {
        let dir = tempfile::tempdir().unwrap();
        let mut engine = StudioEngine::open(dir.path()).unwrap();
        let library = engine.ensure_default_library().unwrap();
        let other = engine.create_library("Other library", "").unwrap();
        let mut old = Document::new_minimal(&library.id, DocKind::Pdf, "Original field notes");
        old.added_at_ms = 1;
        old.page_or_spine_cnt = 4;
        engine.store.upsert_document(&old).unwrap();
        engine
            .store
            .add_document_tag(&library.id, &old.id, "Archive", TagKind::Manual, 1.0)
            .unwrap();
        for n in 0..500 {
            let mut newer =
                Document::new_minimal(&library.id, DocKind::Vanilla, format!("New {n}"));
            newer.added_at_ms = 2 + n;
            engine.store.upsert_document(&newer).unwrap();
        }
        let foreign = Document::new_minimal(&other.id, DocKind::Pdf, "Quartzsample");
        engine.store.upsert_document(&foreign).unwrap();
        let mut deleted = Document::new_minimal(&library.id, DocKind::Pdf, "Quartzsample");
        deleted.deleted_hlc = Some("10:0:test".into());
        engine.store.upsert_document(&deleted).unwrap();
        let boot = engine.bootstrap_library_state(Some(&library.id)).unwrap();
        assert_eq!(boot.documents.len(), 500);
        assert!(boot.documents.iter().all(|d| d.document.id != old.id));

        let chunk = |doc: &Document, page| IndexableChunk {
            chunk_id: format!("{}:p{page}", doc.id),
            doc_id: doc.id.clone(),
            library_id: doc.library_id.clone(),
            doc_kind: doc.doc_kind.as_str().into(),
            title: doc.title.clone(),
            authors: String::new(),
            tags: String::new(),
            notes: String::new(),
            body: "A lone quartzsample from the archive".into(),
            location: format!("page:{page}"),
            year: 0,
        };
        let mut chunks: Vec<_> = (1..=205).map(|page| chunk(&foreign, page)).collect();
        chunks.extend([chunk(&old, 2), chunk(&old, 4), chunk(&deleted, 1)]);
        engine.search.index_chunks(&chunks).unwrap();

        let (hits, documents) = engine
            .search_library_fulltext(&library.id, "+quartzsample")
            .unwrap();
        assert_eq!(hits.len(), 2);
        assert!(hits.iter().all(|h| h.doc_id == old.id));
        assert!(hits.iter().any(|h| h.location == "page:4"));
        assert_eq!(documents.len(), 1);
        assert_eq!(documents[0].document.id, old.id);
        assert_eq!(
            documents[0].tags,
            vec![("Archive".into(), TagKind::Manual, 1.0)]
        );
    }
}
