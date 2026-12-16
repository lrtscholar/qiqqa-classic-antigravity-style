//! Anchors and annotations.

use super::*;

impl StudioStore {
    pub fn upsert_anchor(&self, anchor: &Anchor) -> Result<()> {
        let loc_json = serde_json::to_string(&anchor.locator)?;
        let (qe, qp, qs) = match &anchor.quote {
            Some(q) => (
                Some(q.exact.as_str()),
                Some(q.prefix.as_str()),
                Some(q.suffix.as_str()),
            ),
            None => (None, None, None),
        };
        self.conn.execute(
            "INSERT INTO anchors (
                id, library_id, anchor_kind, target_id, page_or_idx,
                locator_json, quote_exact, quote_prefix, quote_suffix, created_at_ms, deleted_hlc
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
             ON CONFLICT(id) DO UPDATE SET
                target_id = excluded.target_id,
                page_or_idx = excluded.page_or_idx,
                locator_json = excluded.locator_json,
                quote_exact = excluded.quote_exact,
                deleted_hlc = excluded.deleted_hlc",
            params![
                anchor.id,
                anchor.library_id,
                anchor.locator.kind_str(),
                anchor.target_id,
                anchor.locator.page_or_index(),
                loc_json,
                qe,
                qp,
                qs,
                anchor.created_at_ms,
                anchor.deleted_hlc,
            ],
        )?;
        Ok(())
    }

    pub fn list_anchors_for_target(&self, target_id: &str) -> Result<Vec<Anchor>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, library_id, target_id, locator_json, quote_exact, quote_prefix,
                    quote_suffix, created_at_ms, deleted_hlc
             FROM anchors WHERE target_id = ?1 AND deleted_hlc IS NULL
             ORDER BY page_or_idx ASC, created_at_ms ASC",
        )?;
        let rows = stmt.query_map(params![target_id], |r| {
            let loc_s: String = r.get(3)?;
            let qe: Option<String> = r.get(4)?;
            let qp: Option<String> = r.get(5)?;
            let qs: Option<String> = r.get(6)?;
            let quote = qe.map(|exact| TextQuoteSelector {
                exact,
                prefix: qp.unwrap_or_default(),
                suffix: qs.unwrap_or_default(),
            });
            let locator: AnchorLocator = serde_json::from_str(&loc_s).map_err(|e| {
                rusqlite::Error::FromSqlConversionFailure(
                    3,
                    rusqlite::types::Type::Text,
                    Box::new(e),
                )
            })?;
            Ok(Anchor {
                id: r.get(0)?,
                library_id: r.get(1)?,
                target_id: r.get(2)?,
                locator,
                quote,
                created_at_ms: r.get(7)?,
                deleted_hlc: r.get(8)?,
            })
        })?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        Ok(out)
    }

    pub fn upsert_annotation(&self, ann: &Annotation) -> Result<()> {
        let tags_json = serde_json::to_string(&ann.tags)?;
        self.conn.execute(
            "INSERT INTO annotations (
                id, library_id, anchor_id, ann_kind, color_argb, body_md, tags_json,
                rating, follow_up_ms, suppress_in_report, legacy_pdf_native,
                created_at_ms, modified_at_ms, deleted_hlc
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)
             ON CONFLICT(id) DO UPDATE SET
                color_argb = excluded.color_argb,
                body_md = excluded.body_md,
                tags_json = excluded.tags_json,
                rating = excluded.rating,
                follow_up_ms = excluded.follow_up_ms,
                suppress_in_report = excluded.suppress_in_report,
                modified_at_ms = excluded.modified_at_ms,
                deleted_hlc = excluded.deleted_hlc",
            params![
                ann.id,
                ann.library_id,
                ann.anchor_id,
                ann.ann_kind.as_str(),
                ann.color_argb as i64,
                ann.body_md,
                tags_json,
                ann.rating as i64,
                ann.follow_up_ms,
                i32::from(ann.suppress_in_report),
                i32::from(ann.legacy_pdf_native),
                ann.created_at_ms,
                ann.modified_at_ms,
                ann.deleted_hlc,
            ],
        )?;
        Ok(())
    }

    pub fn list_annotations_for_document(&self, doc_id: &str) -> Result<Vec<(Annotation, Anchor)>> {
        self.document_annotations(doc_id, false)
    }

    /// Only the Reader's explicit undo path needs deleted annotations.
    /// Reports, exports and document detail always use the live view.
    pub fn document_annotations(
        &self,
        doc_id: &str,
        deleted: bool,
    ) -> Result<Vec<(Annotation, Anchor)>> {
        let mut stmt = self.conn.prepare(
            "SELECT a.id, a.library_id, a.anchor_id, a.ann_kind, a.color_argb, a.body_md,
                    a.tags_json, a.rating, a.follow_up_ms, a.suppress_in_report,
                    a.legacy_pdf_native, a.created_at_ms, a.modified_at_ms, a.deleted_hlc,
                    n.target_id, n.locator_json, n.quote_exact, n.quote_prefix, n.quote_suffix,
                    n.created_at_ms
             FROM annotations a
             JOIN anchors n ON n.id = a.anchor_id AND n.library_id = a.library_id
             WHERE n.target_id = ?1 AND (a.deleted_hlc IS NOT NULL) = ?2 AND n.deleted_hlc IS NULL
             ORDER BY n.page_or_idx ASC, a.created_at_ms ASC",
        )?;
        let rows = stmt.query_map(params![doc_id, deleted], |r| {
            let kind_s: String = r.get(3)?;
            let tags_s: String = r.get(6)?;
            let loc_s: String = r.get(15)?;
            let qe: Option<String> = r.get(16)?;
            let qp: Option<String> = r.get(17)?;
            let qs: Option<String> = r.get(18)?;
            let locator: AnchorLocator = serde_json::from_str(&loc_s).map_err(|e| {
                rusqlite::Error::FromSqlConversionFailure(
                    15,
                    rusqlite::types::Type::Text,
                    Box::new(e),
                )
            })?;
            let ann = Annotation {
                id: r.get(0)?,
                library_id: r.get(1)?,
                anchor_id: r.get(2)?,
                ann_kind: AnnotationKind::parse(&kind_s),
                color_argb: r.get::<_, i64>(4)? as u32,
                body_md: r.get(5)?,
                tags: serde_json::from_str(&tags_s).unwrap_or_default(),
                rating: r.get::<_, i64>(7)? as u8,
                follow_up_ms: r.get(8)?,
                suppress_in_report: r.get::<_, i32>(9)? != 0,
                legacy_pdf_native: r.get::<_, i32>(10)? != 0,
                created_at_ms: r.get(11)?,
                modified_at_ms: r.get(12)?,
                deleted_hlc: r.get(13)?,
            };
            let anchor = Anchor {
                id: ann.anchor_id.clone(),
                library_id: ann.library_id.clone(),
                target_id: r.get(14)?,
                locator,
                quote: qe.map(|exact| TextQuoteSelector {
                    exact,
                    prefix: qp.unwrap_or_default(),
                    suffix: qs.unwrap_or_default(),
                }),
                created_at_ms: r.get(19)?,
                deleted_hlc: None,
            };
            Ok((ann, anchor))
        })?;
        let mut out = Vec::new();
        for item in rows {
            out.push(item?);
        }
        Ok(out)
    }
}
