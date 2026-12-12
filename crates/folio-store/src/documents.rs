//! Document rows: upserts, lookups, near-duplicate search, keyset paging, tags and reading metadata.

use super::*;

const DOCUMENT_COLUMNS: &str =
    "id, library_id, doc_kind, content_blake3, legacy_qiqqa_fp, simhash64,
     file_size_bytes, page_or_spine_cnt, title, authors_display, year, venue,
     doi, arxiv_id, isbn, openalex_id, citekey, csl_json, bibtex_raw,
     abstract_text, reading_stage, rating, is_favourite, have_hardcopy,
     color_argb, last_location_json, ocr_status, index_generation,
     added_at_ms, modified_at_ms, last_read_at_ms, deleted_hlc";

type DocumentTags = Vec<(String, TagKind, f32)>;

fn map_document(r: &rusqlite::Row<'_>) -> rusqlite::Result<Document> {
    let kind_s: String = r.get(2)?;
    let csl_s: String = r.get(17)?;
    let ocr_s: String = r.get(26)?;
    Ok(Document {
        id: r.get(0)?,
        library_id: r.get(1)?,
        doc_kind: DocKind::parse(&kind_s).unwrap_or(DocKind::Pdf),
        content_blake3: r.get(3)?,
        legacy_qiqqa_fp: r.get(4)?,
        simhash64: r.get::<_, Option<i64>>(5)?.map(|v| v as u64),
        file_size_bytes: r.get::<_, i64>(6)? as u64,
        page_or_spine_cnt: r.get::<_, i64>(7)? as u32,
        title: r.get(8)?,
        authors_display: r.get(9)?,
        year: r.get(10)?,
        venue: r.get(11)?,
        doi: r.get(12)?,
        arxiv_id: r.get(13)?,
        isbn: r.get(14)?,
        openalex_id: r.get(15)?,
        citekey: r.get(16)?,
        csl_json: serde_json::from_str(&csl_s).unwrap_or(serde_json::json!({})),
        bibtex_raw: r.get(18)?,
        abstract_text: r.get(19)?,
        reading_stage: r.get(20)?,
        rating: r.get::<_, i64>(21)? as u8,
        is_favourite: r.get::<_, i32>(22)? != 0,
        have_hardcopy: r.get::<_, i32>(23)? != 0,
        color_argb: r.get::<_, Option<i64>>(24)?.map(|v| v as u32),
        last_location_json: r.get(25)?,
        ocr_status: OcrStatus::parse(&ocr_s),
        index_generation: r.get(27)?,
        added_at_ms: r.get(28)?,
        modified_at_ms: r.get(29)?,
        last_read_at_ms: r.get(30)?,
        deleted_hlc: r.get(31)?,
    })
}

impl StudioStore {
    pub fn upsert_document(&self, doc: &Document) -> Result<()> {
        let csl_str = serde_json::to_string(&doc.csl_json)?;
        let title_sort = doc.title_sort_key();
        let (sim_i64, b0, b1, b2, b3) = match doc.simhash64 {
            Some(s) => (
                Some(s as i64),
                Some((s & 0xFFFF) as i64),
                Some(((s >> 16) & 0xFFFF) as i64),
                Some(((s >> 32) & 0xFFFF) as i64),
                Some(((s >> 48) & 0xFFFF) as i64),
            ),
            None => (None, None, None, None, None),
        };
        self.conn.execute(
            "INSERT INTO documents (
                id, library_id, doc_kind, content_blake3, legacy_qiqqa_fp,
                simhash64, simhash_b0, simhash_b1, simhash_b2, simhash_b3,
                file_size_bytes, page_or_spine_cnt, title, title_sort, authors_display,
                year, venue, doi, arxiv_id, isbn, openalex_id, citekey, csl_json,
                bibtex_raw, abstract_text, reading_stage, rating, is_favourite,
                have_hardcopy, color_argb, last_location_json, ocr_status,
                index_generation, added_at_ms, modified_at_ms, last_read_at_ms, deleted_hlc
             ) VALUES (
                ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10,
                ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20,
                ?21, ?22, ?23, ?24, ?25, ?26, ?27, ?28, ?29, ?30,
                ?31, ?32, ?33, ?34, ?35, ?36, ?37
             )
             ON CONFLICT(id) DO UPDATE SET
                doc_kind = excluded.doc_kind,
                content_blake3 = excluded.content_blake3,
                legacy_qiqqa_fp = excluded.legacy_qiqqa_fp,
                simhash64 = excluded.simhash64,
                simhash_b0 = excluded.simhash_b0,
                simhash_b1 = excluded.simhash_b1,
                simhash_b2 = excluded.simhash_b2,
                simhash_b3 = excluded.simhash_b3,
                file_size_bytes = excluded.file_size_bytes,
                page_or_spine_cnt = excluded.page_or_spine_cnt,
                title = excluded.title,
                title_sort = excluded.title_sort,
                authors_display = excluded.authors_display,
                year = excluded.year,
                venue = excluded.venue,
                doi = excluded.doi,
                arxiv_id = excluded.arxiv_id,
                isbn = excluded.isbn,
                openalex_id = excluded.openalex_id,
                citekey = excluded.citekey,
                csl_json = excluded.csl_json,
                bibtex_raw = excluded.bibtex_raw,
                abstract_text = excluded.abstract_text,
                reading_stage = excluded.reading_stage,
                rating = excluded.rating,
                is_favourite = excluded.is_favourite,
                have_hardcopy = excluded.have_hardcopy,
                color_argb = excluded.color_argb,
                last_location_json = excluded.last_location_json,
                ocr_status = excluded.ocr_status,
                index_generation = excluded.index_generation,
                modified_at_ms = excluded.modified_at_ms,
                last_read_at_ms = excluded.last_read_at_ms,
                deleted_hlc = excluded.deleted_hlc",
            params![
                doc.id,
                doc.library_id,
                doc.doc_kind.as_str(),
                doc.content_blake3,
                doc.legacy_qiqqa_fp,
                sim_i64,
                b0,
                b1,
                b2,
                b3,
                doc.file_size_bytes as i64,
                doc.page_or_spine_cnt as i64,
                doc.title,
                title_sort,
                doc.authors_display,
                doc.year,
                doc.venue,
                doc.doi,
                doc.arxiv_id,
                doc.isbn,
                doc.openalex_id,
                doc.citekey,
                csl_str,
                doc.bibtex_raw,
                doc.abstract_text,
                doc.reading_stage,
                doc.rating as i64,
                i32::from(doc.is_favourite),
                i32::from(doc.have_hardcopy),
                doc.color_argb.map(|c| c as i64),
                doc.last_location_json,
                doc.ocr_status.as_str(),
                doc.index_generation,
                doc.added_at_ms,
                doc.modified_at_ms,
                doc.last_read_at_ms,
                doc.deleted_hlc,
            ],
        )?;
        Ok(())
    }

    /// Bulk-inserts documents inside a single ACID transaction (optimized for 100k ingestion).
    pub fn bulk_upsert_documents(&mut self, docs: &[Document]) -> Result<usize> {
        let tx = self.conn.transaction()?;
        {
            let mut stmt = tx.prepare_cached(
                "INSERT INTO documents (
                    id, library_id, doc_kind, content_blake3, legacy_qiqqa_fp,
                    simhash64, simhash_b0, simhash_b1, simhash_b2, simhash_b3,
                    file_size_bytes, page_or_spine_cnt, title, title_sort, authors_display,
                    year, venue, doi, arxiv_id, isbn, openalex_id, citekey, csl_json,
                    bibtex_raw, abstract_text, reading_stage, rating, is_favourite,
                    have_hardcopy, color_argb, last_location_json, ocr_status,
                    index_generation, added_at_ms, modified_at_ms, last_read_at_ms, deleted_hlc
                 ) VALUES (
                    ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10,
                    ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20,
                    ?21, ?22, ?23, ?24, ?25, ?26, ?27, ?28, ?29, ?30,
                    ?31, ?32, ?33, ?34, ?35, ?36, ?37
                 )
                 ON CONFLICT(id) DO UPDATE SET
                    title = excluded.title,
                    title_sort = excluded.title_sort,
                    modified_at_ms = excluded.modified_at_ms,
                    deleted_hlc = excluded.deleted_hlc",
            )?;
            for doc in docs {
                let csl_str = serde_json::to_string(&doc.csl_json)?;
                let title_sort = doc.title_sort_key();
                let (sim_i64, b0, b1, b2, b3) = match doc.simhash64 {
                    Some(s) => (
                        Some(s as i64),
                        Some((s & 0xFFFF) as i64),
                        Some(((s >> 16) & 0xFFFF) as i64),
                        Some(((s >> 32) & 0xFFFF) as i64),
                        Some(((s >> 48) & 0xFFFF) as i64),
                    ),
                    None => (None, None, None, None, None),
                };
                stmt.execute(params![
                    doc.id,
                    doc.library_id,
                    doc.doc_kind.as_str(),
                    doc.content_blake3,
                    doc.legacy_qiqqa_fp,
                    sim_i64,
                    b0,
                    b1,
                    b2,
                    b3,
                    doc.file_size_bytes as i64,
                    doc.page_or_spine_cnt as i64,
                    doc.title,
                    title_sort,
                    doc.authors_display,
                    doc.year,
                    doc.venue,
                    doc.doi,
                    doc.arxiv_id,
                    doc.isbn,
                    doc.openalex_id,
                    doc.citekey,
                    csl_str,
                    doc.bibtex_raw,
                    doc.abstract_text,
                    doc.reading_stage,
                    doc.rating as i64,
                    i32::from(doc.is_favourite),
                    i32::from(doc.have_hardcopy),
                    doc.color_argb.map(|c| c as i64),
                    doc.last_location_json,
                    doc.ocr_status.as_str(),
                    doc.index_generation,
                    doc.added_at_ms,
                    doc.modified_at_ms,
                    doc.last_read_at_ms,
                    doc.deleted_hlc,
                ])?;
            }
        }
        tx.commit()?;
        Ok(docs.len())
    }

    /// Restrict ranked index candidates without loading every document's text and metadata.
    pub fn live_search_document_ids(
        &self,
        library_id: &str,
    ) -> Result<std::collections::HashSet<String>> {
        let mut statement = self
            .conn
            .prepare("SELECT id FROM documents WHERE library_id = ?1 AND deleted_hlc IS NULL")?;
        let ids = statement.query_map(params![library_id], |row| row.get(0))?;
        Ok(ids.collect::<rusqlite::Result<_>>()?)
    }

    pub fn get_document(&self, id: &str) -> Result<Option<Document>> {
        self.conn
            .query_row(
                &format!("SELECT {DOCUMENT_COLUMNS} FROM documents WHERE id = ?1"),
                params![id],
                map_document,
            )
            .optional()
            .map_err(Into::into)
    }

    /// Fetches all live metadata in the same order as the startup page. CAS files stay on disk.
    pub fn list_library_documents(&self, library_id: &str) -> Result<Vec<Document>> {
        let mut stmt = self.conn.prepare(&format!(
            "SELECT {DOCUMENT_COLUMNS} FROM documents
             WHERE library_id = ?1 AND deleted_hlc IS NULL
             ORDER BY added_at_ms DESC, id DESC"
        ))?;
        let rows = stmt.query_map([library_id], map_document)?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// Fetches tags for the live records of one library in a single indexed read.
    pub fn list_library_document_tags(
        &self,
        library_id: &str,
    ) -> Result<BTreeMap<EntityId, DocumentTags>> {
        let mut stmt = self.conn.prepare(
            "SELECT dt.doc_id, t.name, t.tag_kind, dt.score
             FROM documents d
             JOIN document_tags dt ON dt.doc_id = d.id
             JOIN tags t ON t.id = dt.tag_id
             WHERE d.library_id = ?1 AND d.deleted_hlc IS NULL
             ORDER BY dt.doc_id, t.tag_kind, t.name",
        )?;
        let rows = stmt.query_map([library_id], |r| {
            let kind: String = r.get(2)?;
            Ok((
                r.get::<_, EntityId>(0)?,
                (r.get(1)?, TagKind::parse(&kind), r.get(3)?),
            ))
        })?;
        let mut tags = BTreeMap::<_, DocumentTags>::new();
        for row in rows {
            let (id, tag) = row?;
            tags.entry(id).or_default().push(tag);
        }
        Ok(tags)
    }

    pub fn find_by_blake3(&self, library_id: &str, blake3_hex: &str) -> Result<Option<EntityId>> {
        self.conn
            .query_row(
                "SELECT id FROM documents WHERE library_id = ?1 AND content_blake3 = ?2 AND deleted_hlc IS NULL",
                params![library_id, blake3_hex],
                |r| r.get(0),
            )
            .optional()
            .map_err(Into::into)
    }

    pub fn find_by_legacy_qiqqa_fp(&self, fp: &str) -> Result<Option<EntityId>> {
        self.conn
            .query_row(
                "SELECT id FROM documents WHERE legacy_qiqqa_fp = ?1 AND deleted_hlc IS NULL",
                params![fp],
                |r| r.get(0),
            )
            .optional()
            .map_err(Into::into)
    }

    pub fn soft_delete_document(&self, doc_id: &str, hlc: &str) -> Result<()> {
        self.conn.execute(
            "UPDATE documents SET deleted_hlc = ?2, modified_at_ms = ?3 WHERE id = ?1",
            params![doc_id, hlc, now_ms()],
        )?;
        Ok(())
    }

    /// O(1) LSH band lookup for near-duplicate detection across 100k+ documents (pigeonhole
    /// guarantee: any two 64-bit hashes within Hamming distance <= 3 MUST share at least one
    /// of the four 16-bit bands).
    pub fn find_simhash_near_duplicates(
        &self,
        library_id: &str,
        simhash: u64,
        max_hamming: u32,
        exclude_doc_id: Option<&str>,
    ) -> Result<Vec<(EntityId, u32)>> {
        let b0 = (simhash & 0xFFFF) as i64;
        let b1 = ((simhash >> 16) & 0xFFFF) as i64;
        let b2 = ((simhash >> 32) & 0xFFFF) as i64;
        let b3 = ((simhash >> 48) & 0xFFFF) as i64;
        let mut stmt = self.conn.prepare(
            "SELECT id, simhash64 FROM documents WHERE library_id = ?1 AND simhash_b0 = ?2 AND deleted_hlc IS NULL
             UNION
             SELECT id, simhash64 FROM documents WHERE library_id = ?1 AND simhash_b1 = ?3 AND deleted_hlc IS NULL
             UNION
             SELECT id, simhash64 FROM documents WHERE library_id = ?1 AND simhash_b2 = ?4 AND deleted_hlc IS NULL
             UNION
             SELECT id, simhash64 FROM documents WHERE library_id = ?1 AND simhash_b3 = ?5 AND deleted_hlc IS NULL",
        )?;
        let rows = stmt.query_map(params![library_id, b0, b1, b2, b3], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)? as u64))
        })?;
        let mut matches = Vec::new();
        for row in rows {
            let (id, other) = row?;
            if exclude_doc_id.is_some_and(|ex| ex == id) {
                continue;
            }
            let dist = (simhash ^ other).count_ones();
            if dist <= max_hamming {
                matches.push((id, dist));
            }
        }
        matches.sort_by_key(|(_, d)| *d);
        Ok(matches)
    }

    /// Content hashes and file kinds of every live document in a library (used to fetch missing files).
    pub fn list_content_hashes(&self, library_id: &str) -> Result<Vec<(String, String)>> {
        let mut stmt = self.conn.prepare(
            "SELECT content_blake3, doc_kind FROM documents
             WHERE library_id = ?1 AND content_blake3 IS NOT NULL AND deleted_hlc IS NULL",
        )?;
        let rows = stmt.query_map([library_id], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
        })?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    }

    /// Id, DOI, title and year of every live document in a library, for duplicate checks
    /// before a browser capture saves (the connector's "already in library" marks).
    pub fn list_identity_rows(&self, library_id: &str) -> Result<Vec<IdentityRow>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, doi, title, year FROM documents
             WHERE library_id = ?1 AND deleted_hlc IS NULL",
        )?;
        let rows = stmt.query_map([library_id], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, Option<String>>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, Option<i32>>(3)?,
            ))
        })?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    }

    /// The current library's live records in the candidate year, for strict reference matching.
    pub fn list_reference_authors_in_year(
        &self,
        library_id: &str,
        year: i32,
    ) -> Result<Vec<(String, String, String)>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, title, authors_display FROM documents
             WHERE library_id = ?1 AND year = ?2 AND deleted_hlc IS NULL
             ORDER BY id DESC",
        )?;
        let rows = stmt.query_map(params![library_id, year], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?))
        })?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }

    /// Small identity index for resolution of Word citations. Leave large
    /// metadata, PDFs and annotations alone unless an entry is actually cited.
    pub fn live_citation_identities(&self, library_id: &str) -> Result<Vec<(String, String)>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, COALESCE(NULLIF(TRIM(citekey), ''), id) FROM documents
             WHERE library_id = ?1 AND deleted_hlc IS NULL",
        )?;
        let rows = stmt.query_map([library_id], |r| Ok((r.get(0)?, r.get(1)?)))?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }

    /// Citekeys of every live record, used to preserve imported keys without collisions.
    pub fn list_reference_citekeys(&self, library_id: &str) -> Result<Vec<String>> {
        let mut stmt = self.conn.prepare(
            "SELECT citekey FROM documents
             WHERE library_id = ?1 AND citekey IS NOT NULL AND deleted_hlc IS NULL",
        )?;
        let rows = stmt.query_map([library_id], |r| r.get(0))?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }

    /// Keyset-paginated library query optimized for 100,000+ virtualized desktop rows.
    pub fn query_documents_keyset(&self, q: &LibraryQuery) -> Result<KeysetPage> {
        let limit = q.limit.clamp(1, 500) as i64;
        let sort_field = q.sort_field.unwrap_or(SortField::AddedAt);
        let sort_dir = q.sort_dir.unwrap_or(SortDir::Desc);

        let mut base_where = String::from("d.library_id = ?1 AND d.deleted_hlc IS NULL");
        let mut join_sql = String::new();
        let mut bind_vals: Vec<rusqlite::types::Value> = vec![q.library_id.clone().into()];

        if let Some(kind) = q.doc_kind {
            bind_vals.push(kind.as_str().to_string().into());
            base_where.push_str(&format!(" AND d.doc_kind = ?{}", bind_vals.len()));
        }
        if let Some(ref stage) = q.reading_stage {
            bind_vals.push(stage.clone().into());
            base_where.push_str(&format!(" AND d.reading_stage = ?{}", bind_vals.len()));
        }
        if let Some(min_r) = q.min_rating {
            bind_vals.push((min_r as i64).into());
            base_where.push_str(&format!(" AND d.rating >= ?{}", bind_vals.len()));
        }
        if let Some(ref tag) = q.tag_name {
            join_sql.push_str(
                " JOIN document_tags dt ON dt.doc_id = d.id JOIN tags t ON t.id = dt.tag_id",
            );
            bind_vals.push(tag.clone().into());
            base_where.push_str(&format!(" AND t.name = ?{}", bind_vals.len()));
        }

        let count_sql = format!("SELECT COUNT(*) FROM documents d{join_sql} WHERE {base_where}");
        let total_matching: i64 = self.conn.query_row(
            &count_sql,
            rusqlite::params_from_iter(bind_vals.iter()),
            |r| r.get(0),
        )?;

        let (col, is_numeric) = match sort_field {
            SortField::AddedAt => ("d.added_at_ms", true),
            SortField::Title => ("d.title_sort", false),
            SortField::Year => ("COALESCE(d.year, -9999)", true),
            SortField::Rating => ("d.rating", true),
        };
        let (dir_sql, cmp_op) = match sort_dir {
            SortDir::Asc => ("ASC", ">"),
            SortDir::Desc => ("DESC", "<"),
        };

        let mut page_where = base_where.clone();
        if let (Some(sv), Some(aid)) = (&q.after_sort_value, &q.after_id) {
            if is_numeric {
                let parsed: i64 = sv.parse().unwrap_or(0);
                bind_vals.push(parsed.into());
            } else {
                bind_vals.push(sv.clone().into());
            }
            let p_val = bind_vals.len();
            bind_vals.push(aid.clone().into());
            let p_id = bind_vals.len();
            page_where.push_str(&format!(
                " AND ({col} {cmp_op} ?{p_val} OR ({col} = ?{p_val} AND d.id {cmp_op} ?{p_id}))"
            ));
        }

        bind_vals.push(limit.into());
        let p_lim = bind_vals.len();

        let data_sql = format!(
            "SELECT d.id, d.doc_kind, d.title, d.authors_display, d.year, d.venue,
                    d.reading_stage, d.rating, d.is_favourite, d.page_or_spine_cnt,
                    d.added_at_ms, d.citekey, d.doi, d.title_sort
             FROM documents d{join_sql}
             WHERE {page_where}
             ORDER BY {col} {dir_sql}, d.id {dir_sql}
             LIMIT ?{p_lim}"
        );

        let mut stmt = self.conn.prepare(&data_sql)?;
        let mapped = stmt.query_map(rusqlite::params_from_iter(bind_vals.iter()), |r| {
            let kind_s: String = r.get(1)?;
            let row = DocumentRowSummary {
                id: r.get(0)?,
                doc_kind: DocKind::parse(&kind_s).unwrap_or(DocKind::Pdf),
                title: r.get(2)?,
                authors_display: r.get(3)?,
                year: r.get(4)?,
                venue: r.get(5)?,
                reading_stage: r.get(6)?,
                rating: r.get::<_, i64>(7)? as u8,
                is_favourite: r.get::<_, i32>(8)? != 0,
                page_or_spine_cnt: r.get::<_, i64>(9)? as u32,
                added_at_ms: r.get(10)?,
                citekey: r.get(11)?,
                doi: r.get(12)?,
            };
            let title_sort: String = r.get(13)?;
            Ok((row, title_sort))
        })?;

        let mut rows = Vec::new();
        let mut last_sort_val = None;
        let mut last_id = None;
        for item in mapped {
            let (row, title_sort) = item?;
            last_sort_val = Some(match sort_field {
                SortField::AddedAt => row.added_at_ms.to_string(),
                SortField::Title => title_sort,
                SortField::Year => row.year.unwrap_or(-9999).to_string(),
                SortField::Rating => row.rating.to_string(),
            });
            last_id = Some(row.id.clone());
            rows.push(row);
        }

        let has_more = (rows.len() as i64) == limit;
        Ok(KeysetPage {
            rows,
            total_matching: total_matching as u64,
            next_sort_value: if has_more { last_sort_val } else { None },
            next_id: if has_more { last_id } else { None },
        })
    }

    pub fn add_document_tag(
        &self,
        library_id: &str,
        doc_id: &str,
        tag_name: &str,
        kind: TagKind,
        score: f32,
    ) -> Result<()> {
        let trimmed = tag_name.trim();
        if trimmed.is_empty() {
            return Ok(());
        }
        let existing_id: Option<String> = self
            .conn
            .query_row(
                "SELECT id FROM tags WHERE library_id = ?1 AND name = ?2 AND tag_kind = ?3",
                params![library_id, trimmed, kind.as_str()],
                |r| r.get(0),
            )
            .optional()?;
        let tag_id = match existing_id {
            Some(id) => id,
            None => {
                let id = folio_model::new_id();
                self.conn.execute(
                    "INSERT INTO tags (id, library_id, name, tag_kind) VALUES (?1, ?2, ?3, ?4)",
                    params![id, library_id, trimmed, kind.as_str()],
                )?;
                id
            }
        };
        self.conn.execute(
            "INSERT INTO document_tags (doc_id, tag_id, score) VALUES (?1, ?2, ?3)
             ON CONFLICT(doc_id, tag_id) DO UPDATE SET score = excluded.score",
            params![doc_id, tag_id, score],
        )?;
        Ok(())
    }

    /// Starts a write transaction spanning several store calls (see `commit` / `rollback`).
    /// Store methods that open their own transaction must not be called inside it.
    pub fn begin(&self) -> Result<()> {
        self.conn.execute_batch("BEGIN IMMEDIATE")?;
        Ok(())
    }

    pub fn commit(&self) -> Result<()> {
        self.conn.execute_batch("COMMIT")?;
        Ok(())
    }

    /// Rolls back an open transaction; does nothing when none is open.
    pub fn rollback(&self) -> Result<()> {
        if !self.conn.is_autocommit() {
            self.conn.execute_batch("ROLLBACK")?;
        }
        Ok(())
    }

    /// Re-points the live anchors (and so the annotations on them) of `from_doc_id` to
    /// `to_doc_id`. Returns the anchors as they are after the move.
    pub fn retarget_document_anchors(
        &self,
        from_doc_id: &str,
        to_doc_id: &str,
    ) -> Result<Vec<Anchor>> {
        let ids: Vec<String> = self
            .list_anchors_for_target(from_doc_id)?
            .into_iter()
            .map(|a| a.id)
            .collect();
        self.conn.execute(
            "UPDATE anchors SET target_id = ?2 WHERE target_id = ?1 AND deleted_hlc IS NULL",
            params![from_doc_id, to_doc_id],
        )?;
        Ok(self
            .list_anchors_for_target(to_doc_id)?
            .into_iter()
            .filter(|a| ids.contains(&a.id))
            .collect())
    }

    /// Ids of the live ink notebooks drawn over a document.
    pub fn ink_notebook_ids_for_document(&self, doc_id: &str) -> Result<Vec<String>> {
        let mut stmt = self.conn.prepare(
            "SELECT id FROM ink_notebooks WHERE attached_doc_id = ?1 AND deleted_hlc IS NULL ORDER BY id",
        )?;
        let rows = stmt.query_map(params![doc_id], |r| r.get(0))?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }

    /// Re-attaches a document's ink notebooks to another; returns their ids.
    pub fn reattach_ink_notebooks(
        &self,
        from_doc_id: &str,
        to_doc_id: &str,
    ) -> Result<Vec<String>> {
        let ids = self.ink_notebook_ids_for_document(from_doc_id)?;
        self.conn.execute(
            "UPDATE ink_notebooks SET attached_doc_id = ?2, modified_at_ms = ?3
             WHERE attached_doc_id = ?1 AND deleted_hlc IS NULL",
            params![from_doc_id, to_doc_id, now_ms()],
        )?;
        Ok(ids)
    }

    /// Re-attaches notes written about `from_doc_id` to `to_doc_id`; returns their ids.
    pub fn reattach_document_notes(
        &self,
        from_doc_id: &str,
        to_doc_id: &str,
    ) -> Result<Vec<String>> {
        let ids: Vec<String> = {
            let mut stmt = self.conn.prepare(
                "SELECT id FROM notes WHERE attached_doc_id = ?1 AND deleted_hlc IS NULL ORDER BY id",
            )?;
            let rows = stmt.query_map(params![from_doc_id], |r| r.get(0))?;
            rows.collect::<std::result::Result<_, _>>()?
        };
        self.conn.execute(
            "UPDATE notes SET attached_doc_id = ?2, modified_at_ms = ?3
             WHERE attached_doc_id = ?1 AND deleted_hlc IS NULL",
            params![from_doc_id, to_doc_id, now_ms()],
        )?;
        Ok(ids)
    }

    /// True when `hlc` is later than the last recorded add/remove of this manual tag.
    pub fn tag_change_is_newer(&self, doc_id: &str, tag_name: &str, hlc: &str) -> Result<bool> {
        let last: Option<String> = self
            .conn
            .query_row(
                "SELECT hlc FROM tag_membership_clock WHERE doc_id = ?1 AND tag_name = ?2",
                params![doc_id, tag_name.trim()],
                |r| r.get(0),
            )
            .optional()?;
        Ok(last.is_none_or(|l| hlc > l.as_str()))
    }

    /// Records an add (`present`) or removal of a manual tag at `hlc`, if it is the latest.
    pub fn record_tag_change(
        &self,
        doc_id: &str,
        tag_name: &str,
        hlc: &str,
        present: bool,
    ) -> Result<()> {
        self.conn.execute(
            "INSERT INTO tag_membership_clock (doc_id, tag_name, hlc, present) VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(doc_id, tag_name) DO UPDATE SET hlc = excluded.hlc, present = excluded.present
             WHERE excluded.hlc > tag_membership_clock.hlc",
            params![doc_id, tag_name.trim(), hlc, i32::from(present)],
        )?;
        Ok(())
    }

    /// Removes a manual tag from a document (the tag itself stays for other documents).
    pub fn remove_document_tag(&self, doc_id: &str, tag_name: &str) -> Result<usize> {
        let n = self.conn.execute(
            "DELETE FROM document_tags WHERE doc_id = ?1 AND tag_id IN (
                 SELECT t.id FROM tags t JOIN documents d ON d.library_id = t.library_id
                 WHERE d.id = ?1 AND t.name = ?2 AND t.tag_kind = 'manual')",
            params![doc_id, tag_name.trim()],
        )?;
        Ok(n)
    }

    pub fn list_document_tags(&self, doc_id: &str) -> Result<Vec<(String, TagKind, f32)>> {
        let mut stmt = self.conn.prepare(
            "SELECT t.name, t.tag_kind, dt.score
             FROM document_tags dt
             JOIN tags t ON t.id = dt.tag_id
             WHERE dt.doc_id = ?1
             ORDER BY t.tag_kind, t.name",
        )?;
        let rows = stmt.query_map(params![doc_id], |r| {
            let ks: String = r.get(1)?;
            Ok((r.get(0)?, TagKind::parse(&ks), r.get(2)?))
        })?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        Ok(out)
    }

    /// Updates user reading stage, star rating, and favourite flag on an existing document.
    pub fn update_document_reading_meta(
        &self,
        doc_id: &str,
        reading_stage: &str,
        rating: u8,
        is_favourite: bool,
        modified_at_ms: i64,
    ) -> Result<()> {
        self.conn.execute(
            "UPDATE documents
             SET reading_stage = ?2, rating = ?3, is_favourite = ?4, modified_at_ms = ?5
             WHERE id = ?1",
            params![
                doc_id,
                reading_stage,
                rating.min(5) as i64,
                i32::from(is_favourite),
                modified_at_ms,
            ],
        )?;
        Ok(())
    }
}

/// Id, DOI, title and year of one document (see `list_identity_rows`).
pub type IdentityRow = (String, Option<String>, String, Option<i32>);
