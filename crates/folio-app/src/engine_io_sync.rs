//! Grounded Q&A, rendering and exports, DOCX formatting, LAN sync, Qiqqa/Zotero import, model packs and AnkiConnect.

use super::*;

impl StudioEngine {
    /// 3-stage offline CPU retrieval + zero-hallucination grounded extractive QA:
    /// Tantivy BM25F -> Static Vector RRF -> CPU Cross-Signal Rerank -> Verbatim Grounded Excerpts.
    pub fn search_and_answer_grounded(
        &self,
        library_id: &str,
        question: &str,
        max_excerpts: usize,
    ) -> Result<(Vec<SearchHit>, Vec<GroundedExcerpt>)> {
        let mut hits =
            self.search_hybrid(library_id, question, max_excerpts.saturating_mul(3).max(8))?;
        let cands: Vec<RerankCandidate> = hits
            .iter()
            .map(|h| RerankCandidate {
                id: h.chunk_id.clone(),
                text: format!("{} {}", h.title, h.snippet_html),
                prior_score: h.score,
            })
            .collect();
        let reranked = rerank_passages_cpu(question, &cands, &self.embedder);
        let score_map: HashMap<String, f32> = reranked
            .into_iter()
            .map(|r| (r.id, r.combined_score))
            .collect();
        for h in &mut hits {
            if let Some(&s) = score_map.get(&h.chunk_id) {
                h.score = s;
            }
        }
        hits.sort_by(|a, b| b.score.total_cmp(&a.score));

        let mut passages = Vec::new();
        for h in hits.iter().take(6) {
            let Some(doc) = self.store.get_document(&h.doc_id)? else {
                continue;
            };
            if doc.library_id != library_id || doc.deleted_hlc.is_some() {
                continue;
            }
            // Only a matching chunk can establish the page. A dense match or a
            // title-only hit must not lend its page to the document abstract.
            let (source, text) = if h.location != "semantic" && !h.snippet_html.trim().is_empty() {
                // Remove Tantivy match delimiters before decoding source text once.
                let text = h
                    .snippet_html
                    .replace("<b>", "")
                    .replace("</b>", "")
                    .replace("&lt;", "<")
                    .replace("&gt;", ">")
                    .replace("&quot;", "\"")
                    .replace("&#x27;", "'")
                    .replace("&#39;", "'")
                    .replace("&#x2F;", "/")
                    .replace("&amp;", "&");
                (h.location.as_str(), text)
            } else if !doc.abstract_text.trim().is_empty() {
                ("abstract", doc.abstract_text)
            } else {
                ("title", doc.title)
            };
            passages.push((h.doc_id.clone(), source.to_owned(), text));
        }
        let excerpts = grounded_extractive_answer(question, &passages, max_excerpts);
        Ok((hits, excerpts))
    }

    /// Renders a PDF document page from BLAKE3 CAS into a crisp offline SVG page tile.
    pub fn render_pdf_page_svg(
        &self,
        doc_id: &str,
        page_1based: u32,
        dark_mode: bool,
    ) -> Result<String> {
        let doc = self
            .store
            .get_document(doc_id)?
            .ok_or_else(|| AppError::NotFound(format!("document '{doc_id}'")))?;
        let hash = doc
            .content_blake3
            .ok_or_else(|| AppError::NotFound("document has no attached PDF blob".into()))?;
        let bytes = self.cas.get_verified(&hash, "pdf")?;
        Ok(FallbackTileRenderer.render_page_svg(&bytes, page_1based, dark_mode)?)
    }

    /// Exports an `InkNotebook` (all recorded vector ink strokes) into a valid PDF 1.7 file.
    pub fn export_notebook_pdf(
        &self,
        notebook_id: &str,
        title: &str,
        page_count: u32,
    ) -> Result<Vec<u8>> {
        let mut pages = Vec::new();
        for p in 0..page_count.max(1) {
            let strokes = self.store.list_ink_strokes(notebook_id, p)?;
            let mut vec_strokes = Vec::with_capacity(strokes.len());
            for s in strokes {
                if let Ok(pts) = decode_points_zstd(&s.points_zstd) {
                    let r = ((s.color_argb >> 16) & 0xFF) as f32 / 255.0;
                    let g = ((s.color_argb >> 8) & 0xFF) as f32 / 255.0;
                    let b = (s.color_argb & 0xFF) as f32 / 255.0;
                    vec_strokes.push(PdfVectorStroke {
                        rgb: [r, g, b],
                        width_pt: s.base_width,
                        points_pt: pts.into_iter().map(|pt| (pt.x, pt.y)).collect(),
                    });
                }
            }
            pages.push(vec_strokes);
        }
        Ok(export_ink_notebook_pdf(title, 595.0, 842.0, &pages)?)
    }

    /// Formats inline citations & appends a Hayagriva CSL 1.0.2 Bibliography inside a `.docx` file.
    pub fn format_docx_with_csl(
        &self,
        library_id: &str,
        docx_bytes: &[u8],
        citekeys: &[String],
        numeric_style: bool,
    ) -> Result<(Vec<u8>, usize)> {
        self.format_docx_with_csl_ids(library_id, docx_bytes, citekeys, None, numeric_style)
    }

    /// Check the papers selected before the file dialogs in the same transaction
    /// used to render them. Key-only callers (including the CLI) remain supported.
    pub fn format_docx_with_csl_ids(
        &self,
        library_id: &str,
        docx_bytes: &[u8],
        citekeys: &[String],
        doc_ids: Option<&[String]>,
        numeric_style: bool,
    ) -> Result<(Vec<u8>, usize)> {
        let (inlines, bib_entries) = if let Some(ids) = doc_ids {
            if ids.len() != citekeys.len() {
                return Err(AppError::InvalidInput(
                    "The library changed. Choose the Word file again.".into(),
                ));
            }
            let spans: Vec<_> = citekeys
                .iter()
                .zip(ids)
                .map(|(key, id)| WordCitationSpan {
                    doc_ids: vec![id.clone()],
                    ..WordCitationSpan::single(key)
                })
                .collect();
            self.render_word_clusters(library_id, &spans, numeric_style)?
        } else {
            self.render_library_csl_preview(library_id, citekeys, numeric_style)?
        };
        let mut inline_map = HashMap::new();
        for (k, formatted) in citekeys.iter().zip(inlines) {
            inline_map.insert(k.clone(), formatted);
        }
        Ok(process_docx_incite_citations(
            docx_bytes,
            &inline_map,
            &bib_entries,
        )?)
    }

    /// Serves one incoming Local LAN P2P sync peer over TCP.
    pub fn serve_lan_sync_once(
        &self,
        listener: &std::net::TcpListener,
        library_id: &str,
        pairing_code: &str,
    ) -> Result<String> {
        Ok(serve_lan_sync_once(
            listener,
            library_id,
            pairing_code,
            self.clock.device_id(),
            &self.ops,
            &self.cas,
        )?)
    }

    /// Serves an already-accepted LAN P2P peer TCP stream (used by the desktop daemon).
    pub fn serve_lan_sync_stream(
        &self,
        stream: std::net::TcpStream,
        library_id: &str,
        pairing_code: &str,
    ) -> Result<String> {
        Ok(folio_sync::serve_lan_sync_stream(
            stream,
            library_id,
            pairing_code,
            self.clock.device_id(),
            &self.ops,
            &self.cas,
        )?)
    }

    /// This device's id in the op logs (needed for the LAN handshake outside the engine lock).
    pub fn lan_device_id(&self) -> String {
        self.clock.device_id().to_string()
    }

    /// The op-log folder and blob store a LAN peer reads from. Serving a peer from these
    /// needs no engine lock: the files are append-only and readers skip a partial last frame.
    pub fn lan_serve_sources(&self) -> LanServeSources {
        LanServeSources {
            ops: self.ops.clone(),
            cas: self.cas.clone(),
        }
    }

    /// Serves a LAN peer that already passed `folio_sync::lan_server_handshake`.
    pub fn serve_lan_after_handshake(
        &self,
        stream: std::net::TcpStream,
        hello: folio_sync::LanPeerHello,
    ) -> Result<String> {
        Ok(folio_sync::serve_lan_sync_after_handshake(
            stream, hello, &self.ops, &self.cas,
        )?)
    }

    /// Syncs op-logs & requested BLAKE3 CAS blobs from a Local LAN peer over TCP.
    pub fn sync_with_lan_peer(
        &mut self,
        peer_addr: std::net::SocketAddr,
        library_id: &str,
        pairing_code: &str,
        missing_blobs: &[(String, String)],
    ) -> Result<LanSyncSummary> {
        Ok(sync_with_lan_peer(
            peer_addr,
            library_id,
            pairing_code,
            &self.ops,
            &self.store,
            &self.cas,
            &mut self.clock,
            missing_blobs,
        )?)
    }

    /// Migrates a Classic Qiqqa library directory into this Folio Studio library.
    pub fn import_qiqqa(
        &mut self,
        qiqqa_dir: impl AsRef<Path>,
        library_id: &str,
    ) -> Result<QiqqaImportReport> {
        Ok(import_qiqqa_library(
            qiqqa_dir,
            library_id,
            &self.store,
            &self.cas,
        )?)
    }

    /// Imports (or re-imports) a local Zotero data directory (`zotero.sqlite` + `storage/`) into
    /// this library. See [`Self::import_zotero_prepared`].
    pub fn import_zotero(
        &mut self,
        zotero_dir: impl AsRef<Path>,
        library_id: &str,
        linked_base_dir: Option<&Path>,
    ) -> Result<ZoteroImportOutcome> {
        let opts = ZoteroImportOptions {
            linked_base_dir: linked_base_dir.map(Path::to_path_buf),
            ..Default::default()
        };
        let prepared = prepare_zotero_import(zotero_dir, &self.cas, &opts)?;
        self.import_zotero_prepared(prepared, library_id)
    }

    /// Finishes a Zotero import whose database was read and files copied by
    /// [`folio_import_zotero::prepare_zotero_import`] (which needs no engine, so an app can run
    /// it without holding the engine). Rows and ops succeed or fail together: inside one store
    /// transaction the documents, tags, collections, memberships, related items and trash moves
    /// are written and every op for them is collected; the ops are then appended to the op-log
    /// once, just before the commit. If that append fails, or the commit does, the store is
    /// rolled back and the op-log is cut back to its length before the import, so no row is
    /// left that never syncs and no op is sent for a row that is not here. Items and collections
    /// in Zotero's trash go to Folio's trash. The list of attachments not imported yet is saved
    /// as JSON under `<studio>/imports/`.
    pub fn import_zotero_prepared(
        &mut self,
        prepared: PreparedZoteroImport,
        library_id: &str,
    ) -> Result<ZoteroImportOutcome> {
        self.store.begin()?;
        let written = self
            .import_zotero_in_transaction(prepared, library_id)
            .and_then(|(out, entries)| {
                self.append_then_commit(&entries)?;
                Ok(out)
            });
        let mut out = match written {
            Ok(o) => o,
            Err(e) => {
                if !self.store.connection().is_autocommit() {
                    self.store.rollback()?;
                }
                return Err(e);
            }
        };
        if !out.extra_attachments.is_empty() {
            // The library transaction has committed. A failed convenience export must still
            // return the notes, annotations and attachment list for the caller to handle.
            let sidecar = (|| -> Result<_> {
                let dir = self.root.join("imports");
                std::fs::create_dir_all(&dir)?;
                let path = dir.join(format!("zotero-attachments-{}.json", now_ms()));
                let body = serde_json::json!({
                    "source": "zotero",
                    "library_id": library_id,
                    "linked_base_dir": out.linked_base_dir,
                    "attachments": out.extra_attachments,
                });
                let bytes = serde_json::to_vec_pretty(&body)
                    .map_err(|e| AppError::InvalidInput(e.to_string()))?;
                folio_citations::write_file_atomically(&path, &bytes)?;
                Ok(path.display().to_string())
            })();
            match sidecar {
                Ok(path) => out.attachments_sidecar_path = Some(path),
                Err(error) => out.attachments_sidecar_error = Some(error.to_string()),
            }
        }
        Ok(out)
    }

    /// Appends `entries` to this device's op-logs in one batch, then commits the open store
    /// transaction. If either fails the logs are cut back to where they were (the caller rolls
    /// the store back).
    pub(crate) fn append_then_commit(&mut self, entries: &[OpLogEntry]) -> Result<()> {
        let dev_id = self.clock.device_id().to_string();
        let logs = [
            self.ops.device_log_path(&dev_id),
            self.ops.ext_log_path(&dev_id),
        ];
        let before: Vec<Option<u64>> = logs
            .iter()
            .map(|p| std::fs::metadata(p).ok().map(|m| m.len()))
            .collect();
        let done = if entries.is_empty() {
            Ok(())
        } else {
            self.ops
                .append_batch(&dev_id, entries)
                .map(|_| ())
                .map_err(AppError::from)
        }
        .and_then(|()| {
            #[cfg(test)]
            if FAIL_ZOTERO_COMMIT.with(|f| f.get()) {
                return Err(AppError::InvalidInput("injected commit failure".into()));
            }
            self.store.commit().map_err(AppError::from)
        });
        if done.is_err() {
            for (path, len) in logs.iter().zip(before) {
                cut_log_back(path, len);
            }
        }
        done
    }

    /// Writes the import's rows and trash moves and returns the outcome with every op for them
    /// (not yet in the op-log).
    fn import_zotero_in_transaction(
        &mut self,
        prepared: PreparedZoteroImport,
        library_id: &str,
    ) -> Result<(ZoteroImportOutcome, Vec<OpLogEntry>)> {
        let mut out = import_prepared(prepared, library_id, &self.store, &self.cas)?;
        let ops = std::mem::take(&mut out.ops);
        let mut entries = self.op_entries(library_id, ops);
        self.record_op_entries(&entries)?;
        for id in std::mem::take(&mut out.trash_doc_ids) {
            let Some(doc) = self.store.get_document(&id)? else {
                continue;
            };
            if doc.deleted_hlc.is_some() {
                continue;
            }
            let entry = OpLogEntry {
                hlc: self.clock.tick(),
                library_id: doc.library_id.clone(),
                payload: OpPayload::SoftDeleteDocument { doc_id: id.clone() },
            };
            self.store
                .soft_delete_document(&id, &entry.hlc.to_sortable_string())?;
            self.record_op_entries(std::slice::from_ref(&entry))?;
            entries.push(entry);
        }
        for id in std::mem::take(&mut out.trash_collection_ids) {
            // Already gone or trashed: nothing to do.
            let Some(root) = self.store.get_collection(&id)? else {
                continue;
            };
            if root.deleted_hlc.is_some() {
                continue;
            }
            for cid in self.collection_subtree(&root.library_id, &id)? {
                let Some(mut c) = self.store.get_collection(&cid)? else {
                    continue;
                };
                if c.deleted_hlc.is_some() {
                    continue;
                }
                let hlc = self.clock.tick();
                c.deleted_hlc = Some(hlc.to_sortable_string());
                c.modified_at_ms = now_ms();
                let entry = OpLogEntry {
                    hlc,
                    library_id: c.library_id.clone(),
                    payload: OpPayload::UpsertCollection(Box::new(
                        c.changing(&[Collection::FIELD_TRASH]),
                    )),
                };
                self.record_op_entries(std::slice::from_ref(&entry))?;
                entries.push(entry);
            }
        }
        Ok((out, entries))
    }

    /// Replays remote device op-logs synced via Dropbox/iCloud/OneDrive/Syncthing or LAN P2P.
    pub fn sync_replay_ops(&mut self) -> Result<SyncReport> {
        Ok(replay_ops_into_store(
            &self.ops,
            &self.store,
            &mut self.clock,
        )?)
    }

    /// Diagnoses all curated CPU-only Model Packs on disk under `<studio>/models/`.
    pub fn diagnose_model_packs(&self) -> Vec<ModelPackDiagnostic> {
        let cpu = CpuProfile::detect();
        let catalog = curated_model_catalog(&cpu);
        diagnose_installed_packs(&self.root.join("models"), &catalog, &cpu)
    }

    /// Returns the hardware-verified Kokoro-82M precision variant for this machine's CPU.
    pub fn recommended_kokoro_precision(&self) -> folio_ml::KokoroPrecision {
        folio_ml::select_kokoro_variant(&CpuProfile::detect())
    }

    /// Migrates a legacy Classic Qiqqa Microsoft Word `.docx` containing InCite `MERGEFIELD`
    /// instructions into portable `[@citekey]` markers using the library's imported fingerprints.
    pub fn migrate_qiqqa_docx(
        &self,
        library_id: &str,
        docx_bytes: &[u8],
    ) -> Result<(Vec<u8>, DocxInCiteMigrationReport)> {
        let page = self.query_library(&LibraryQuery {
            library_id: library_id.into(),
            limit: 100_000,
            ..Default::default()
        })?;
        let mut fp_map = HashMap::new();
        for row in page.rows {
            if let Ok(Some(doc)) = self.store.get_document(&row.id)
                && let Some(fp) = doc.legacy_qiqqa_fp
            {
                let ck = doc.citekey.unwrap_or(doc.id);
                fp_map.insert(fp, ck);
            }
        }
        Ok(migrate_legacy_qiqqa_docx(docx_bytes, &fp_map)?)
    }

    /// Pushes a card live into local Anki Desktop via AnkiConnect v6 (`127.0.0.1:8765`).
    pub fn push_card_ankiconnect(
        &self,
        addr: std::net::SocketAddr,
        deck_name: &str,
        card: &SrsCard,
    ) -> Result<i64> {
        Ok(folio_srs::push_card_to_ankiconnect(addr, deck_name, card)?)
    }
}

/// Cuts an op-log back to `len` bytes (or removes it when it did not exist), undoing an append
/// whose store writes were rolled back. Best effort: a log that cannot be cut keeps a frame
/// whose rows are gone, which replay treats like any op for a record this device does not have.
fn cut_log_back(path: &std::path::Path, len: Option<u64>) {
    match len {
        Some(len) => {
            if std::fs::metadata(path).is_ok_and(|m| m.len() > len)
                && let Ok(f) = std::fs::OpenOptions::new().write(true).open(path)
            {
                // Best effort, see above.
                let _ = f.set_len(len).and_then(|()| f.sync_all());
            }
        }
        None => {
            // Best effort, see above.
            let _ = std::fs::remove_file(path);
        }
    }
}

#[cfg(test)]
#[test]
fn docx_formatter_rejects_reassigned_papers_before_processing_the_file() {
    let dir = tempfile::tempdir().unwrap();
    let mut engine = StudioEngine::open(dir.path()).unwrap();
    let lib = engine.ensure_default_library().unwrap().id;
    let mut paper = engine
        .create_vanilla_reference(&lib, "Current paper", "Test, A", Some(2020), "", None, "")
        .unwrap();
    paper.citekey = Some("key".into());
    engine.store.upsert_document(&paper).unwrap();
    let err = engine
        .format_docx_with_csl_ids(&lib, &[], &["key".into()], Some(&["old".into()]), true)
        .unwrap_err();
    assert!(err.to_string().contains("different source"));
    assert!(matches!(
        engine.format_docx_with_csl_ids(&lib, &[], &["key".into()], Some(&[]), true),
        Err(AppError::InvalidInput(_))
    ));
}

#[cfg(test)]
thread_local! {
    /// Makes the next Zotero import's commit fail after its ops were appended (tests only).
    pub(crate) static FAIL_ZOTERO_COMMIT: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
