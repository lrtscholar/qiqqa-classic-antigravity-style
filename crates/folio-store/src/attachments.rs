//! Extra attachments of documents (stored files, linked files, web snapshots).
//!
//! A document's own file (`documents.content_blake3`) stays its primary attachment, so every
//! existing reader, search and sync path keeps working; this table holds the others. Changes
//! carry the HLC of the op that made them and apply only when newer than the stored one, so
//! replays from other devices converge in any order (last writer wins per attachment).

use super::*;
use folio_model::{Attachment, AttachmentKind, SnapshotHighlight};

const ATTACHMENT_COLS: &str = "id, library_id, doc_id, kind, title, file_name, content_blake3, ext, link_path, \
     link_relative, mime, size_bytes, source_url, highlights_json, added_at_ms, modified_at_ms, deleted_hlc";

fn row_to_attachment(r: &rusqlite::Row<'_>) -> rusqlite::Result<Attachment> {
    let kind: String = r.get(3)?;
    let highlights: String = r.get(13)?;
    let size: i64 = r.get(11)?;
    Ok(Attachment {
        id: r.get(0)?,
        library_id: r.get(1)?,
        doc_id: r.get(2)?,
        kind: AttachmentKind::parse(&kind).unwrap_or(AttachmentKind::Stored),
        title: r.get(4)?,
        file_name: r.get(5)?,
        content_blake3: r.get(6)?,
        ext: r.get(7)?,
        link_path: r.get(8)?,
        link_relative: r.get::<_, i64>(9)? != 0,
        mime: r.get(10)?,
        size_bytes: size.max(0) as u64,
        source_url: r.get(12)?,
        highlights: serde_json::from_str::<Vec<SnapshotHighlight>>(&highlights).unwrap_or_default(),
        added_at_ms: r.get(14)?,
        modified_at_ms: r.get(15)?,
        deleted_hlc: r.get(16)?,
    })
}

/// `(document id, hash, ext, size, title)` of a document's primary file.
pub type PrimaryFileRow = (String, String, String, u64, String);

/// File extension of a document's primary file in the content store.
pub fn primary_blob_ext(kind: DocKind) -> Option<&'static str> {
    match kind {
        DocKind::Pdf => Some("pdf"),
        DocKind::EpubReflow | DocKind::EpubFixed => Some("epub"),
        DocKind::Vanilla => None,
    }
}

impl StudioStore {
    /// Writes an attachment if `hlc` is newer than the stored change. Returns whether it applied.
    pub fn apply_attachment_upsert(&self, a: &Attachment, hlc: &str) -> Result<bool> {
        let highlights = serde_json::to_string(&a.highlights)?;
        let n = self.conn.execute(
            "INSERT INTO attachments (id, library_id, doc_id, kind, title, file_name, content_blake3,
                 ext, link_path, link_relative, mime, size_bytes, source_url, highlights_json,
                 added_at_ms, modified_at_ms, deleted_hlc, hlc)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18)
             ON CONFLICT(id) DO UPDATE SET
                doc_id = excluded.doc_id,
                kind = excluded.kind,
                title = excluded.title,
                file_name = excluded.file_name,
                content_blake3 = excluded.content_blake3,
                ext = excluded.ext,
                link_path = excluded.link_path,
                link_relative = excluded.link_relative,
                mime = excluded.mime,
                size_bytes = excluded.size_bytes,
                source_url = excluded.source_url,
                highlights_json = excluded.highlights_json,
                modified_at_ms = excluded.modified_at_ms,
                deleted_hlc = excluded.deleted_hlc,
                hlc = excluded.hlc
             WHERE excluded.hlc > attachments.hlc",
            params![
                a.id,
                a.library_id,
                a.doc_id,
                a.kind.as_str(),
                a.title,
                a.file_name,
                a.content_blake3,
                a.ext,
                a.link_path,
                i64::from(a.link_relative),
                a.mime,
                a.size_bytes as i64,
                a.source_url,
                highlights,
                a.added_at_ms,
                a.modified_at_ms,
                a.deleted_hlc,
                hlc
            ],
        )?;
        Ok(n > 0)
    }

    pub fn get_attachment(&self, id: &str) -> Result<Option<Attachment>> {
        self.conn
            .query_row(
                &format!("SELECT {ATTACHMENT_COLS} FROM attachments WHERE id = ?1"),
                params![id],
                row_to_attachment,
            )
            .optional()
            .map_err(Into::into)
    }

    /// A document's attachments, oldest first; trashed ones only when asked.
    pub fn list_attachments_for_doc(
        &self,
        doc_id: &str,
        include_trashed: bool,
    ) -> Result<Vec<Attachment>> {
        let mut stmt = self.conn.prepare(&format!(
            "SELECT {ATTACHMENT_COLS} FROM attachments WHERE doc_id = ?1
               AND (?2 OR deleted_hlc IS NULL)
             ORDER BY added_at_ms ASC, id ASC"
        ))?;
        let rows = stmt.query_map(params![doc_id, include_trashed], row_to_attachment)?;
        rows.collect::<std::result::Result<Vec<_>, _>>()
            .map_err(Into::into)
    }

    /// Every attachment of a library, trashed ones included (the caller filters).
    pub fn list_library_attachments(&self, library_id: &str) -> Result<Vec<Attachment>> {
        let mut stmt = self.conn.prepare(&format!(
            "SELECT {ATTACHMENT_COLS} FROM attachments WHERE library_id = ?1
             ORDER BY doc_id, added_at_ms ASC, id ASC"
        ))?;
        let rows = stmt.query_map(params![library_id], row_to_attachment)?;
        rows.collect::<std::result::Result<Vec<_>, _>>()
            .map_err(Into::into)
    }

    /// Deletes an attachment row for good. Returns whether a row was deleted. The file in the
    /// content store is left to the caller, which checks that nothing else still uses it.
    pub fn purge_attachment(&self, id: &str) -> Result<bool> {
        let n = self
            .conn
            .execute("DELETE FROM attachments WHERE id = ?1", params![id])?;
        Ok(n > 0)
    }

    /// Content-store keys `(hash, ext)` of a library's stored attachments and snapshots, so LAN
    /// sync can fetch the files it lacks (trashed ones too: they can still be restored).
    pub fn attachment_blob_keys(&self, library_id: &str) -> Result<Vec<(String, String)>> {
        let mut stmt = self.conn.prepare(
            "SELECT DISTINCT content_blake3, ext FROM attachments
             WHERE library_id = ?1 AND content_blake3 IS NOT NULL AND kind != 'linked'",
        )?;
        let rows = stmt.query_map(params![library_id], |r| Ok((r.get(0)?, r.get(1)?)))?;
        rows.collect::<std::result::Result<Vec<_>, _>>()
            .map_err(Into::into)
    }

    /// How many records (documents, attachments, audio recordings, in any library, trashed or
    /// not) still use the content-store file with this hash.
    pub fn blob_reference_count(&self, hash: &str) -> Result<i64> {
        let n: i64 = self.conn.query_row(
            "SELECT (SELECT COUNT(*) FROM documents WHERE content_blake3 = ?1)
                  + (SELECT COUNT(*) FROM attachments WHERE content_blake3 = ?1)
                  + (SELECT COUNT(*) FROM audio_recordings WHERE blob_blake3 = ?1)",
            params![hash],
            |r| r.get(0),
        )?;
        Ok(n)
    }

    /// Every hash any record refers to (documents, attachments, audio), for the orphan scan.
    pub fn referenced_blob_hashes(&self) -> Result<std::collections::HashSet<String>> {
        let mut out = std::collections::HashSet::new();
        for sql in [
            "SELECT content_blake3 FROM documents WHERE content_blake3 IS NOT NULL",
            "SELECT content_blake3 FROM attachments WHERE content_blake3 IS NOT NULL",
            "SELECT blob_blake3 FROM audio_recordings",
        ] {
            let mut stmt = self.conn.prepare(sql)?;
            let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
            for h in rows {
                out.insert(h?);
            }
        }
        Ok(out)
    }

    /// `(document id, file size)` of every live document with a primary file.
    pub fn list_primary_file_sizes(&self, library_id: &str) -> Result<Vec<(String, u64)>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, file_size_bytes FROM documents
             WHERE library_id = ?1 AND deleted_hlc IS NULL AND content_blake3 IS NOT NULL",
        )?;
        let rows = stmt.query_map(params![library_id], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?.max(0) as u64))
        })?;
        rows.collect::<std::result::Result<Vec<_>, _>>()
            .map_err(Into::into)
    }

    /// `(document id, hash, ext, size, title)` of every live document's primary file.
    pub fn list_primary_files(&self, library_id: &str) -> Result<Vec<PrimaryFileRow>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, content_blake3, doc_kind, file_size_bytes, title FROM documents
             WHERE library_id = ?1 AND deleted_hlc IS NULL AND content_blake3 IS NOT NULL
               AND doc_kind != 'vanilla'",
        )?;
        let rows = stmt.query_map(params![library_id], |r| {
            let kind: String = r.get(2)?;
            let ext = if kind.starts_with("epub") {
                "epub"
            } else {
                "pdf"
            };
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                ext.to_string(),
                r.get::<_, i64>(3)?.max(0) as u64,
                r.get::<_, String>(4)?,
            ))
        })?;
        rows.collect::<std::result::Result<Vec<_>, _>>()
            .map_err(Into::into)
    }

    /// Applies one attachment op with its HLC (this device's own change or a replayed one).
    pub fn apply_attachment_op(&self, payload: &folio_model::OpPayload, hlc: &str) -> Result<()> {
        use folio_model::OpPayload as P;
        match payload {
            P::UpsertAttachment(a) => {
                self.apply_attachment_upsert(a, hlc)?;
            }
            P::PurgeAttachment { attachment_id } => {
                self.purge_attachment(attachment_id)?;
            }
            _ => {}
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn att(doc: &str, kind: AttachmentKind) -> Attachment {
        Attachment {
            id: folio_model::new_id(),
            library_id: "lib".into(),
            doc_id: doc.into(),
            kind,
            title: "Supplement".into(),
            file_name: "supp.pdf".into(),
            content_blake3: Some("ab".repeat(32)),
            ext: "pdf".into(),
            link_path: None,
            link_relative: false,
            mime: "application/pdf".into(),
            size_bytes: 10,
            source_url: String::new(),
            highlights: vec![],
            added_at_ms: 1,
            modified_at_ms: 1,
            deleted_hlc: None,
        }
    }

    #[test]
    fn upsert_is_last_writer_wins_and_lists_by_doc() {
        let s = StudioStore::open_in_memory().unwrap();
        let mut a = att("d1", AttachmentKind::Stored);
        assert!(s.apply_attachment_upsert(&a, "0002").unwrap());
        a.title = "Older".into();
        assert!(!s.apply_attachment_upsert(&a, "0001").unwrap());
        assert_eq!(
            s.get_attachment(&a.id).unwrap().unwrap().title,
            "Supplement"
        );
        a.title = "Data".into();
        a.highlights.push(SnapshotHighlight {
            id: "h1".into(),
            exact: "quoted".into(),
            prefix: "a ".into(),
            suffix: " b".into(),
            color: "yellow".into(),
            comment: String::new(),
            created_at_ms: 5,
        });
        assert!(s.apply_attachment_upsert(&a, "0003").unwrap());
        let got = s.list_attachments_for_doc("d1", false).unwrap();
        assert_eq!(got.len(), 1);
        assert_eq!(got[0], a);
        // Trash hides it unless asked.
        a.deleted_hlc = Some("0004".into());
        s.apply_attachment_upsert(&a, "0004").unwrap();
        assert!(s.list_attachments_for_doc("d1", false).unwrap().is_empty());
        assert_eq!(s.list_attachments_for_doc("d1", true).unwrap().len(), 1);
        assert!(s.purge_attachment(&a.id).unwrap());
        assert!(s.get_attachment(&a.id).unwrap().is_none());
    }

    #[test]
    fn blob_references_count_documents_and_attachments() {
        let s = StudioStore::open_in_memory().unwrap();
        let hash = "ab".repeat(32);
        let mut d = Document::new_minimal("lib", DocKind::Pdf, "P");
        d.content_blake3 = Some(hash.clone());
        s.upsert_document(&d).unwrap();
        assert_eq!(s.blob_reference_count(&hash).unwrap(), 1);
        let a = att(&d.id, AttachmentKind::Stored);
        s.apply_attachment_upsert(&a, "0001").unwrap();
        assert_eq!(s.blob_reference_count(&hash).unwrap(), 2);
        let mut linked = att(&d.id, AttachmentKind::Linked);
        linked.content_blake3 = None;
        linked.link_path = Some("papers/x.pdf".into());
        s.apply_attachment_upsert(&linked, "0002").unwrap();
        assert_eq!(
            s.attachment_blob_keys("lib").unwrap(),
            vec![(hash.clone(), "pdf".to_string())]
        );
        assert!(s.referenced_blob_hashes().unwrap().contains(&hash));
        // Purging the document removes its attachments too.
        s.soft_delete_document(&d.id, "0003").unwrap();
        s.purge_document(&d.id).unwrap();
        assert_eq!(s.blob_reference_count(&hash).unwrap(), 0);
        assert!(s.list_attachments_for_doc(&d.id, true).unwrap().is_empty());
    }

    #[test]
    fn ops_apply_through_the_store() {
        let s = StudioStore::open_in_memory().unwrap();
        let a = att("d1", AttachmentKind::Snapshot);
        s.apply_attachment_op(
            &folio_model::OpPayload::UpsertAttachment(Box::new(a.clone())),
            "0001",
        )
        .unwrap();
        assert!(s.get_attachment(&a.id).unwrap().is_some());
        s.apply_attachment_op(
            &folio_model::OpPayload::PurgeAttachment {
                attachment_id: a.id.clone(),
            },
            "0002",
        )
        .unwrap();
        assert!(s.get_attachment(&a.id).unwrap().is_none());
    }
}
