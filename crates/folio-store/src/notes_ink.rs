//! Portals, ink notebooks and strokes, notes, canvases and the backlink graph.

use super::*;

impl StudioStore {
    pub fn upsert_portal(&self, portal: &Portal) -> Result<()> {
        self.conn.execute(
            "INSERT INTO portals (id, library_id, source_anchor_id, target_anchor_id, label, auto_generated, created_at_ms, deleted_hlc)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
             ON CONFLICT(id) DO UPDATE SET label = excluded.label, deleted_hlc = excluded.deleted_hlc",
            params![
                portal.id,
                portal.library_id,
                portal.source_anchor_id,
                portal.target_anchor_id,
                portal.label,
                i32::from(portal.auto_generated),
                portal.created_at_ms,
                portal.deleted_hlc,
            ],
        )?;
        Ok(())
    }

    pub fn list_portals_for_document(&self, doc_id: &str) -> Result<Vec<Portal>> {
        let mut stmt = self.conn.prepare(
            "SELECT p.id, p.library_id, p.source_anchor_id, p.target_anchor_id, p.label, p.auto_generated, p.created_at_ms, p.deleted_hlc
             FROM portals p
             JOIN anchors a ON a.id = p.source_anchor_id
             WHERE a.target_id = ?1 AND p.deleted_hlc IS NULL
             ORDER BY p.created_at_ms ASC",
        )?;
        let rows = stmt.query_map(params![doc_id], |r| {
            Ok(Portal {
                id: r.get(0)?,
                library_id: r.get(1)?,
                source_anchor_id: r.get(2)?,
                target_anchor_id: r.get(3)?,
                label: r.get(4)?,
                auto_generated: r.get::<_, i32>(5)? != 0,
                created_at_ms: r.get(6)?,
                deleted_hlc: r.get(7)?,
            })
        })?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    }

    pub fn upsert_notebook(&self, nb: &InkNotebook) -> Result<()> {
        let tpl = serde_json::to_string(&nb.template)?;
        self.conn.execute(
            "INSERT INTO ink_notebooks (id, library_id, attached_doc_id, title, paper_mode, template_json, created_at_ms, modified_at_ms, deleted_hlc)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
             ON CONFLICT(id) DO UPDATE SET attached_doc_id = excluded.attached_doc_id, title = excluded.title, template_json = excluded.template_json, modified_at_ms = excluded.modified_at_ms, deleted_hlc = excluded.deleted_hlc",
            params![
                nb.id,
                nb.library_id,
                nb.attached_doc_id,
                nb.title,
                nb.paper_mode.as_str(),
                tpl,
                nb.created_at_ms,
                nb.modified_at_ms,
                nb.deleted_hlc,
            ],
        )?;
        Ok(())
    }

    /// Updates a notebook's record (attached document, title, template) only if it is already
    /// here (ink strokes don't sync yet, so a notebook can't be created from a peer).
    pub fn update_notebook_if_present(&self, nb: &InkNotebook) -> Result<()> {
        let tpl = serde_json::to_string(&nb.template)?;
        self.conn.execute(
            "UPDATE ink_notebooks SET attached_doc_id = ?2, title = ?3, template_json = ?4,
                modified_at_ms = ?5, deleted_hlc = ?6
             WHERE id = ?1",
            params![
                nb.id,
                nb.attached_doc_id,
                nb.title,
                tpl,
                nb.modified_at_ms,
                nb.deleted_hlc
            ],
        )?;
        Ok(())
    }

    pub fn list_notebooks(&self, library_id: &str) -> Result<Vec<InkNotebook>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, library_id, attached_doc_id, title, paper_mode, template_json, created_at_ms, modified_at_ms, deleted_hlc
             FROM ink_notebooks WHERE library_id = ?1 AND deleted_hlc IS NULL ORDER BY modified_at_ms DESC",
        )?;
        let rows = stmt.query_map(params![library_id], |r| {
            let pm: String = r.get(4)?;
            let tj: String = r.get(5)?;
            Ok(InkNotebook {
                id: r.get(0)?,
                library_id: r.get(1)?,
                attached_doc_id: r.get(2)?,
                title: r.get(3)?,
                paper_mode: PaperMode::parse(&pm),
                template: serde_json::from_str::<PaperTemplate>(&tj).unwrap_or_default(),
                created_at_ms: r.get(6)?,
                modified_at_ms: r.get(7)?,
                deleted_hlc: r.get(8)?,
            })
        })?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        Ok(out)
    }

    pub fn upsert_ink_stroke(&self, stroke: &InkStrokeRecord) -> Result<()> {
        self.conn.execute(
            "INSERT INTO ink_strokes (
                id, notebook_id, page_index, layer_id, tool_kind, color_argb, base_width,
                bbox_min_x, bbox_min_y, bbox_max_x, bbox_max_y, points_zstd,
                recording_id, audio_offset_ms, legacy_isf_blob, created_at_ms, deleted_hlc
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17)
             ON CONFLICT(id) DO UPDATE SET deleted_hlc = excluded.deleted_hlc",
            params![
                stroke.id,
                stroke.notebook_id,
                stroke.page_index as i64,
                stroke.layer_id,
                stroke.tool_kind.as_str(),
                stroke.color_argb as i64,
                stroke.base_width as f64,
                stroke.bbox[0] as f64,
                stroke.bbox[1] as f64,
                stroke.bbox[2] as f64,
                stroke.bbox[3] as f64,
                stroke.points_zstd,
                stroke.recording_id,
                stroke.audio_offset_ms,
                stroke.legacy_isf_blob,
                stroke.created_at_ms,
                stroke.deleted_hlc,
            ],
        )?;
        Ok(())
    }

    pub fn list_ink_strokes(
        &self,
        notebook_id: &str,
        page_index: u32,
    ) -> Result<Vec<InkStrokeRecord>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, notebook_id, page_index, layer_id, tool_kind, color_argb, base_width,
                    bbox_min_x, bbox_min_y, bbox_max_x, bbox_max_y, points_zstd,
                    recording_id, audio_offset_ms, legacy_isf_blob, created_at_ms, deleted_hlc
             FROM ink_strokes
             WHERE notebook_id = ?1 AND page_index = ?2 AND deleted_hlc IS NULL
             ORDER BY created_at_ms ASC",
        )?;
        let rows = stmt.query_map(params![notebook_id, page_index as i64], |r| {
            let tk: String = r.get(4)?;
            Ok(InkStrokeRecord {
                id: r.get(0)?,
                notebook_id: r.get(1)?,
                page_index: r.get::<_, i64>(2)? as u32,
                layer_id: r.get(3)?,
                tool_kind: StrokeTool::parse(&tk),
                color_argb: r.get::<_, i64>(5)? as u32,
                base_width: r.get::<_, f64>(6)? as f32,
                bbox: [
                    r.get::<_, f64>(7)? as f32,
                    r.get::<_, f64>(8)? as f32,
                    r.get::<_, f64>(9)? as f32,
                    r.get::<_, f64>(10)? as f32,
                ],
                points_zstd: r.get(11)?,
                recording_id: r.get(12)?,
                audio_offset_ms: r.get(13)?,
                legacy_isf_blob: r.get(14)?,
                created_at_ms: r.get(15)?,
                deleted_hlc: r.get(16)?,
            })
        })?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        Ok(out)
    }

    pub fn soft_delete_ink_stroke(&self, stroke_id: &str, hlc: &str) -> Result<()> {
        self.conn.execute(
            "UPDATE ink_strokes SET deleted_hlc = ?2 WHERE id = ?1",
            params![stroke_id, hlc],
        )?;
        Ok(())
    }

    pub fn upsert_note(&self, note: &Note) -> Result<()> {
        self.conn.execute(
            "INSERT INTO notes (id, library_id, attached_doc_id, title, markdown_cache, yrs_state, created_at_ms, modified_at_ms, deleted_hlc)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
             ON CONFLICT(id) DO UPDATE SET
                attached_doc_id = excluded.attached_doc_id,
                title = excluded.title,
                markdown_cache = excluded.markdown_cache,
                yrs_state = excluded.yrs_state,
                modified_at_ms = excluded.modified_at_ms,
                deleted_hlc = excluded.deleted_hlc",
            params![
                note.id,
                note.library_id,
                note.attached_doc_id,
                note.title,
                note.markdown_cache,
                note.yrs_state,
                note.created_at_ms,
                note.modified_at_ms,
                note.deleted_hlc,
            ],
        )?;
        Ok(())
    }

    pub fn list_notes(&self, library_id: &str) -> Result<Vec<Note>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, library_id, attached_doc_id, title, markdown_cache, yrs_state, created_at_ms, modified_at_ms, deleted_hlc
             FROM notes WHERE library_id = ?1 AND deleted_hlc IS NULL ORDER BY modified_at_ms DESC",
        )?;
        let rows = stmt.query_map(params![library_id], |r| {
            Ok(Note {
                id: r.get(0)?,
                library_id: r.get(1)?,
                attached_doc_id: r.get(2)?,
                title: r.get(3)?,
                markdown_cache: r.get(4)?,
                yrs_state: r.get(5)?,
                created_at_ms: r.get(6)?,
                modified_at_ms: r.get(7)?,
                deleted_hlc: r.get(8)?,
            })
        })?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    }

    pub fn get_note(&self, note_id: &str) -> Result<Option<Note>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, library_id, attached_doc_id, title, markdown_cache, yrs_state, created_at_ms, modified_at_ms, deleted_hlc
             FROM notes WHERE id = ?1 AND deleted_hlc IS NULL",
        )?;
        let mut rows = stmt.query_map(params![note_id], |r| {
            Ok(Note {
                id: r.get(0)?,
                library_id: r.get(1)?,
                attached_doc_id: r.get(2)?,
                title: r.get(3)?,
                markdown_cache: r.get(4)?,
                yrs_state: r.get(5)?,
                created_at_ms: r.get(6)?,
                modified_at_ms: r.get(7)?,
                deleted_hlc: r.get(8)?,
            })
        })?;
        match rows.next() {
            Some(row) => Ok(Some(row?)),
            None => Ok(None),
        }
    }

    pub fn upsert_canvas(&self, canvas: &CanvasRecord) -> Result<()> {
        self.conn.execute(
            "INSERT INTO canvases (id, library_id, title, jsoncanvas_blob, created_at_ms, modified_at_ms, deleted_hlc)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(id) DO UPDATE SET
                title = excluded.title,
                jsoncanvas_blob = excluded.jsoncanvas_blob,
                modified_at_ms = excluded.modified_at_ms,
                deleted_hlc = excluded.deleted_hlc",
            params![
                canvas.id,
                canvas.library_id,
                canvas.title,
                canvas.jsoncanvas_blob,
                canvas.created_at_ms,
                canvas.modified_at_ms,
                canvas.deleted_hlc,
            ],
        )?;
        Ok(())
    }

    pub fn list_canvases(&self, library_id: &str) -> Result<Vec<CanvasRecord>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, library_id, title, jsoncanvas_blob, created_at_ms, modified_at_ms, deleted_hlc
             FROM canvases WHERE library_id = ?1 AND deleted_hlc IS NULL ORDER BY modified_at_ms DESC",
        )?;
        let rows = stmt.query_map(params![library_id], |r| {
            Ok(CanvasRecord {
                id: r.get(0)?,
                library_id: r.get(1)?,
                title: r.get(2)?,
                jsoncanvas_blob: r.get(3)?,
                created_at_ms: r.get(4)?,
                modified_at_ms: r.get(5)?,
                deleted_hlc: r.get(6)?,
            })
        })?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    }

    pub fn upsert_graph_edge(&self, edge: &GraphEdge) -> Result<()> {
        self.conn.execute(
            "INSERT INTO graph_edges (id, library_id, src_kind, src_id, dst_kind, dst_id, relation, created_at_ms, deleted_hlc)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
             ON CONFLICT(id) DO UPDATE SET deleted_hlc = excluded.deleted_hlc",
            params![
                edge.id,
                edge.library_id,
                edge.src_kind,
                edge.src_id,
                edge.dst_kind,
                edge.dst_id,
                edge.relation,
                edge.created_at_ms,
                edge.deleted_hlc,
            ],
        )?;
        Ok(())
    }

    pub fn list_backlinks(&self, dst_id: &str) -> Result<Vec<GraphEdge>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, library_id, src_kind, src_id, dst_kind, dst_id, relation, created_at_ms, deleted_hlc
             FROM graph_edges WHERE dst_id = ?1 AND deleted_hlc IS NULL",
        )?;
        let rows = stmt.query_map(params![dst_id], |r| {
            Ok(GraphEdge {
                id: r.get(0)?,
                library_id: r.get(1)?,
                src_kind: r.get(2)?,
                src_id: r.get(3)?,
                dst_kind: r.get(4)?,
                dst_id: r.get(5)?,
                relation: r.get(6)?,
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
}

#[cfg(test)]
mod tests {
    use super::*;

    fn note(id: &str, title: &str) -> Note {
        Note {
            id: id.into(),
            library_id: "lib1".into(),
            attached_doc_id: None,
            title: title.into(),
            markdown_cache: format!("# {title}"),
            yrs_state: None,
            created_at_ms: 1,
            modified_at_ms: 2,
            deleted_hlc: None,
        }
    }

    fn edge(id: &str, src: &str, dst: &str) -> GraphEdge {
        GraphEdge {
            id: id.into(),
            library_id: "lib1".into(),
            src_kind: "note".into(),
            src_id: src.into(),
            dst_kind: "note".into(),
            dst_id: dst.into(),
            relation: "wikilink".into(),
            created_at_ms: 3,
            deleted_hlc: None,
        }
    }

    #[test]
    fn notes_round_trip_and_list_by_library() {
        let store = StudioStore::open_in_memory().unwrap();
        store.upsert_note(&note("n1", "Trust repair")).unwrap();
        store.upsert_note(&note("n2", "Voice")).unwrap();
        let got = store.get_note("n1").unwrap().unwrap();
        assert_eq!(got.title, "Trust repair");
        assert_eq!(got.markdown_cache, "# Trust repair");
        assert!(store.get_note("missing").unwrap().is_none());
        assert_eq!(store.list_notes("lib1").unwrap().len(), 2);
        assert!(store.list_notes("other").unwrap().is_empty());
    }

    #[test]
    fn backlinks_list_edges_that_point_at_a_note() {
        let store = StudioStore::open_in_memory().unwrap();
        store.upsert_graph_edge(&edge("e1", "n1", "n3")).unwrap();
        store.upsert_graph_edge(&edge("e2", "n2", "n3")).unwrap();
        store.upsert_graph_edge(&edge("e3", "n3", "n1")).unwrap();
        let mut srcs: Vec<String> = store
            .list_backlinks("n3")
            .unwrap()
            .into_iter()
            .map(|e| e.src_id)
            .collect();
        srcs.sort();
        assert_eq!(srcs, vec!["n1".to_string(), "n2".to_string()]);
    }
}
