//! Citation edges, systematic-review projects and decisions, audio recordings and pivot counts.

use super::*;

impl StudioStore {
    pub fn upsert_citation_edge(&self, edge: &CitationEdge) -> Result<()> {
        self.conn.execute(
            "INSERT INTO citation_edges (library_id, citing_work_key, cited_work_key, source_api)
             VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(library_id, citing_work_key, cited_work_key) DO NOTHING",
            params![
                edge.library_id,
                edge.citing_work_key,
                edge.cited_work_key,
                edge.source_api
            ],
        )?;
        Ok(())
    }

    pub fn list_citation_edges(&self, library_id: &str) -> Result<Vec<CitationEdge>> {
        let mut stmt = self.conn.prepare(
            "SELECT library_id, citing_work_key, cited_work_key, source_api
             FROM citation_edges WHERE library_id = ?1",
        )?;
        let rows = stmt.query_map(params![library_id], |r| {
            Ok(CitationEdge {
                library_id: r.get(0)?,
                citing_work_key: r.get(1)?,
                cited_work_key: r.get(2)?,
                source_api: r.get(3)?,
            })
        })?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        Ok(out)
    }

    pub fn upsert_review_project(&self, proj: &ReviewProject) -> Result<()> {
        self.conn.execute(
            "INSERT INTO review_projects (id, library_id, name, model_preset, created_at_ms)
             VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(id) DO UPDATE SET name = excluded.name, model_preset = excluded.model_preset",
            params![proj.id, proj.library_id, proj.name, proj.model_preset, proj.created_at_ms],
        )?;
        Ok(())
    }

    /// Creates the review project a synced decision belongs to when this device has never opened
    /// screening (projects are created locally, not synced). Leaves an existing project alone.
    pub fn ensure_review_project(&self, project_id: &str, doc_id: &str, now_ms: i64) -> Result<()> {
        let library_id: Option<String> = self
            .conn
            .query_row(
                "SELECT library_id FROM documents WHERE id = ?1",
                params![doc_id],
                |r| r.get(0),
            )
            .optional()?;
        let library_id = library_id.unwrap_or_else(|| {
            project_id
                .strip_prefix("review-")
                .unwrap_or(project_id)
                .to_string()
        });
        self.conn.execute(
            "INSERT OR IGNORE INTO review_projects (id, library_id, name, model_preset, created_at_ms)
             VALUES (?1, ?2, 'Primary Systematic Review', 'elas_ultra_svm', ?3)",
            params![project_id, library_id, now_ms],
        )?;
        Ok(())
    }

    pub fn upsert_review_decision(&self, dec: &ReviewDecision) -> Result<()> {
        self.conn.execute(
            "INSERT INTO review_decisions (project_id, doc_id, decision, predicted_score, decided_at_ms, reason)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(project_id, doc_id) DO UPDATE SET
                decision = excluded.decision,
                predicted_score = excluded.predicted_score,
                decided_at_ms = excluded.decided_at_ms,
                reason = excluded.reason",
            params![
                dec.project_id,
                dec.doc_id,
                dec.decision as i64,
                dec.predicted_score as f64,
                dec.decided_at_ms,
                dec.reason,
            ],
        )?;
        Ok(())
    }

    pub fn list_review_decisions(&self, project_id: &str) -> Result<Vec<ReviewDecision>> {
        let mut stmt = self.conn.prepare(
            "SELECT project_id, doc_id, decision, predicted_score, decided_at_ms, reason
             FROM review_decisions WHERE project_id = ?1 ORDER BY decided_at_ms DESC",
        )?;
        let rows = stmt.query_map(params![project_id], |r| {
            Ok(ReviewDecision {
                project_id: r.get(0)?,
                doc_id: r.get(1)?,
                decision: r.get::<_, i64>(2)? as i8,
                predicted_score: r.get::<_, f64>(3)? as f32,
                decided_at_ms: r.get(4)?,
                reason: r.get(5)?,
            })
        })?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    }

    pub fn upsert_audio_recording(&self, rec: &AudioRecording) -> Result<()> {
        self.conn.execute(
            "INSERT INTO audio_recordings (id, library_id, blob_blake3, duration_ms, transcript_json, created_at_ms, deleted_hlc)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(id) DO UPDATE SET transcript_json = excluded.transcript_json, deleted_hlc = excluded.deleted_hlc",
            params![
                rec.id,
                rec.library_id,
                rec.blob_blake3,
                rec.duration_ms as i64,
                rec.transcript_json,
                rec.created_at_ms,
                rec.deleted_hlc,
            ],
        )?;
        Ok(())
    }

    pub fn list_audio_recordings(&self, library_id: &str) -> Result<Vec<AudioRecording>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, library_id, blob_blake3, duration_ms, transcript_json, created_at_ms, deleted_hlc
             FROM audio_recordings WHERE library_id = ?1 AND deleted_hlc IS NULL ORDER BY created_at_ms DESC",
        )?;
        let rows = stmt.query_map(params![library_id], |r| {
            Ok(AudioRecording {
                id: r.get(0)?,
                library_id: r.get(1)?,
                blob_blake3: r.get(2)?,
                duration_ms: r.get::<_, i64>(3)? as u64,
                transcript_json: r.get(4)?,
                created_at_ms: r.get(5)?,
                deleted_hlc: r.get(6)?,
            })
        })?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    }

    /// Classic Qiqqa Pivot: 2D document-count intersection matrix over reading_stage, rating, year, or doc_kind.
    pub fn pivot_counts(
        &self,
        library_id: &str,
        row_axis: &str,
        col_axis: &str,
    ) -> Result<BTreeMap<(String, String), u64>> {
        let axis_expr = |axis: &str| match axis {
            "reading_stage" => "reading_stage",
            "rating" => "CAST(rating AS TEXT)",
            "year" => "COALESCE(CAST(year AS TEXT), 'Unknown')",
            "doc_kind" => "doc_kind",
            "venue" => "CASE WHEN venue = '' THEN 'Unknown' ELSE venue END",
            _ => "reading_stage",
        };
        let r_expr = axis_expr(row_axis);
        let c_expr = axis_expr(col_axis);
        let sql = format!(
            "SELECT {r_expr} AS rk, {c_expr} AS ck, COUNT(*)
             FROM documents
             WHERE library_id = ?1 AND deleted_hlc IS NULL
             GROUP BY rk, ck"
        );
        let mut stmt = self.conn.prepare(&sql)?;
        let rows = stmt.query_map(params![library_id], |r| {
            Ok((
                (r.get::<_, String>(0)?, r.get::<_, String>(1)?),
                r.get::<_, i64>(2)? as u64,
            ))
        })?;
        let mut out = BTreeMap::new();
        for row in rows {
            let (k, cnt) = row?;
            out.insert(k, cnt);
        }
        Ok(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pivot_counts_group_live_documents_and_label_unknowns() {
        let store = StudioStore::open_in_memory().unwrap();
        let mut a = Document::new_minimal("lib1", DocKind::Pdf, "A");
        a.year = Some(2020);
        let mut b = Document::new_minimal("lib1", DocKind::Pdf, "B");
        b.year = Some(2020);
        let c = Document::new_minimal("lib1", DocKind::Pdf, "C");
        let mut gone = Document::new_minimal("lib1", DocKind::Pdf, "Deleted");
        gone.year = Some(2020);
        for d in [&a, &b, &c, &gone] {
            store.upsert_document(d).unwrap();
        }
        store.soft_delete_document(&gone.id, "hlc-1").unwrap();

        let counts = store.pivot_counts("lib1", "year", "doc_kind").unwrap();
        let kind = a.doc_kind.as_str().to_string();
        assert_eq!(counts.get(&("2020".to_string(), kind.clone())), Some(&2));
        assert_eq!(counts.get(&("Unknown".to_string(), kind)), Some(&1));
        assert_eq!(counts.values().sum::<u64>(), 3);
    }

    #[test]
    fn citation_edges_are_listed_per_library() {
        let store = StudioStore::open_in_memory().unwrap();
        for (lib, cited) in [("lib1", "w2"), ("lib1", "w3"), ("lib2", "w4")] {
            store
                .upsert_citation_edge(&CitationEdge {
                    library_id: lib.into(),
                    citing_work_key: "w1".into(),
                    cited_work_key: cited.into(),
                    source_api: "crossref".into(),
                })
                .unwrap();
        }
        let mut cited: Vec<String> = store
            .list_citation_edges("lib1")
            .unwrap()
            .into_iter()
            .map(|e| e.cited_work_key)
            .collect();
        cited.sort();
        assert_eq!(cited, vec!["w2".to_string(), "w3".to_string()]);
    }
}
