//! Duplicate merge on the desktop store: the kept record takes the other copy's file when it has
//! none, and the annotations, ink notebooks and notes follow the file so nothing is lost when the
//! copy is deleted. Annotations and ink made on a different file can't be re-anchored: their
//! text is returned for the caller to keep in the record's comments, and they stay with the copy
//! (soft-deleted, so a restore brings them back). The copy's extra attachments (supplements,
//! snapshots, linked files) move to the kept record, and a primary file of the copy that differs
//! from the kept record's own is kept on it as a stored attachment, so emptying the trash never
//! purges a merged file. Every store change runs in one transaction; sync ops are written only
//! after it commits.

use super::*;
use folio_model::{Attachment, AttachmentKind};

/// What a merge moved onto the kept record.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct DuplicateMergeOutcome {
    /// The kept record had no file and now holds the merged copy's PDF/EPUB.
    pub file_moved: bool,
    /// Annotations (with their anchors) now on the kept record.
    pub annotations_moved: usize,
    /// Notes re-attached to the kept record.
    pub notes_moved: usize,
    /// Ink notebooks re-attached to the kept record.
    pub ink_notebooks_moved: usize,
    /// Ink notebooks drawn over a different file, left with the deleted copy.
    pub ink_notebooks_left: usize,
    /// Annotations from a copy with a different file, as text lines ("p.3: quote — note").
    pub unanchored: Vec<String>,
    /// Extra attachments (stored, linked, snapshots) moved to the kept record.
    #[serde(default)]
    pub attachments_moved: usize,
    /// The copy's own file differed from the kept record's and is now a stored attachment of it.
    #[serde(default)]
    pub file_kept_as_attachment: bool,
}

fn file_ext(kind: DocKind) -> Option<&'static str> {
    match kind {
        DocKind::Pdf => Some("pdf"),
        DocKind::EpubReflow | DocKind::EpubFixed => Some("epub"),
        DocKind::Vanilla => None,
    }
}

fn annotation_line(a: &Annotation, anchor: &Anchor) -> String {
    let page = match &anchor.locator {
        AnchorLocator::PdfRegion { page, .. } | AnchorLocator::PdfRect { page, .. } => {
            format!("p.{page}: ")
        }
        _ => String::new(),
    };
    let quote = anchor.quote.as_ref().map(|q| q.exact.trim()).unwrap_or("");
    let body = a.body_md.trim();
    match (quote.is_empty(), body.is_empty()) {
        (false, false) => format!("{page}\u{201c}{quote}\u{201d} \u{2014} {body}"),
        (false, true) => format!("{page}\u{201c}{quote}\u{201d}"),
        _ => format!("{page}{body}"),
    }
}

/// Store changes made inside the merge transaction, turned into sync ops after commit.
struct MergeChanges {
    attached: Option<(Document, String)>,
    anchors: Vec<Anchor>,
    note_ids: Vec<String>,
    notebook_ids: Vec<String>,
    /// Attachments now on the kept record (moved ones, and the copy's file when it differed).
    attachments: Vec<Attachment>,
    file_kept_as_attachment: bool,
}

/// The copy's primary file as a stored attachment of the kept record (the blob is already in
/// the content store, so nothing is copied).
fn primary_as_attachment(keep: &Document, from: &Document, ext: &str, now: i64) -> Attachment {
    let title: String = if from.title.trim().is_empty() {
        "File from merged duplicate".to_string()
    } else {
        from.title.trim().chars().take(300).collect()
    };
    Attachment {
        id: new_id(),
        library_id: keep.library_id.clone(),
        doc_id: keep.id.clone(),
        kind: AttachmentKind::Stored,
        file_name: crate::engine_attachments::safe_file_name(&title, ext),
        title,
        content_blake3: from.content_blake3.clone(),
        ext: ext.to_string(),
        link_path: None,
        link_relative: false,
        mime: crate::engine_attachments::mime_of(ext).to_string(),
        size_bytes: from.file_size_bytes,
        source_url: String::new(),
        highlights: Vec::new(),
        added_at_ms: now,
        modified_at_ms: now,
        deleted_hlc: None,
    }
}

impl StudioEngine {
    /// Merges `from_id` into `keep_id` and soft-deletes `from_id`. Both must be live records of
    /// the same library. Fails before changing anything when a check fails or the file to move
    /// can't be read, and rolls every store change back when a later step fails.
    pub fn merge_duplicate_into(
        &mut self,
        keep_id: &str,
        from_id: &str,
    ) -> Result<DuplicateMergeOutcome> {
        if keep_id == from_id {
            return Err(AppError::NotFound(format!(
                "a second record to merge into {keep_id}"
            )));
        }
        let live = |engine: &Self, id: &str| -> Result<Document> {
            engine
                .store
                .get_document(id)?
                .filter(|d| d.deleted_hlc.is_none())
                .ok_or_else(|| AppError::NotFound(format!("document {id}")))
        };
        let keep = live(self, keep_id)?;
        let from = live(self, from_id)?;
        if keep.library_id != from.library_id {
            return Err(AppError::NotFound(format!(
                "document {from_id} in the library of {keep_id}"
            )));
        }

        // Read and verify the file to move before anything changes.
        let moving = match (&keep.content_blake3, &from.content_blake3) {
            (None, Some(hash)) => {
                let ext = file_ext(from.doc_kind).ok_or_else(|| {
                    AppError::NotFound(format!("the file type of document {from_id}"))
                })?;
                Some((self.cas.get_verified(hash, ext)?, format!("merged.{ext}")))
            }
            _ => None,
        };
        let same_file = keep.content_blake3.is_some() && keep.content_blake3 == from.content_blake3;
        // A copy without a file has nothing page-bound, so its anchors always follow.
        let anchors_follow = same_file || moving.is_some() || from.content_blake3.is_none();
        let anns = self.store.list_annotations_for_document(from_id)?;
        let hlc = self.clock.tick().to_sortable_string();

        self.store.begin()?;
        // The copy's own file stays with the kept record when it differs from the kept one.
        let keep_copy_file = match (&keep.content_blake3, &from.content_blake3) {
            (Some(k), Some(f)) if k != f => file_ext(from.doc_kind)
                .map(|ext| primary_as_attachment(&keep, &from, ext, now_ms())),
            _ => None,
        };
        let changes = match self.merge_in_store(
            keep_id,
            from_id,
            &hlc,
            moving,
            anchors_follow,
            keep_copy_file,
        ) {
            Ok(c) => c,
            Err(e) => {
                self.store.rollback()?;
                return Err(e);
            }
        };
        if let Err(e) = self.store.commit() {
            self.store.rollback()?;
            return Err(e.into());
        }

        // Committed: index the moved file, then write every sync op in one batch. The delete
        // goes first: a peer replaying in order must free the file's hash (unique among live
        // records) before the kept record takes it.
        let mut out = DuplicateMergeOutcome::default();
        let lib = keep.library_id.clone();
        let mut ops = vec![OpPayload::SoftDeleteDocument {
            doc_id: from_id.to_string(),
        }];
        if let Some((doc, text)) = changes.attached {
            let _ = self.index_document_for_search(&doc, &text);
            ops.push(OpPayload::UpsertDocument(Box::new(doc)));
            out.file_moved = true;
        }
        ops.extend(
            changes
                .anchors
                .into_iter()
                .map(|a| OpPayload::UpsertAnchor(Box::new(a))),
        );
        if anchors_follow {
            out.annotations_moved = anns.len();
        } else {
            out.unanchored = anns
                .iter()
                .map(|(a, anchor)| annotation_line(a, anchor))
                .filter(|line| !line.trim().is_empty())
                .collect();
            out.ink_notebooks_left = self.store.ink_notebook_ids_for_document(from_id)?.len();
        }
        for id in &changes.note_ids {
            if let Some(note) = self.store.get_note(id)? {
                ops.push(OpPayload::UpsertNote(Box::new(note)));
            }
        }
        out.notes_moved = changes.note_ids.len();
        if !changes.notebook_ids.is_empty() {
            for nb in self.store.list_notebooks(&lib)? {
                if changes.notebook_ids.contains(&nb.id) {
                    ops.push(OpPayload::UpsertInkNotebook(Box::new(nb)));
                }
            }
        }
        out.ink_notebooks_moved = changes.notebook_ids.len();
        out.file_kept_as_attachment = changes.file_kept_as_attachment;
        out.attachments_moved =
            changes.attachments.len() - usize::from(changes.file_kept_as_attachment);
        ops.extend(
            changes
                .attachments
                .into_iter()
                .map(|a| OpPayload::UpsertAttachment(Box::new(a))),
        );
        self.append_ops(&lib, ops)?;
        Ok(out)
    }

    fn merge_in_store(
        &mut self,
        keep_id: &str,
        from_id: &str,
        hlc: &str,
        moving: Option<(Vec<u8>, String)>,
        anchors_follow: bool,
        keep_copy_file: Option<Attachment>,
    ) -> Result<MergeChanges> {
        // The CAS hash is unique among live records, so the copy is deleted before its file is
        // attached to the kept record.
        self.store.soft_delete_document(from_id, hlc)?;
        let attached = match &moving {
            Some((bytes, fname)) => Some(self.attach_bytes_in_store(keep_id, fname, bytes)?),
            None => None,
        };
        let (anchors, notebook_ids) = if anchors_follow {
            (
                self.store.retarget_document_anchors(from_id, keep_id)?,
                self.store.reattach_ink_notebooks(from_id, keep_id)?,
            )
        } else {
            (Vec::new(), Vec::new())
        };
        let note_ids = self.store.reattach_document_notes(from_id, keep_id)?;
        // Live attachments follow the record (trashed ones stay with the copy, as in its trash).
        let now = now_ms();
        let mut attachments = Vec::new();
        for mut a in self.store.list_attachments_for_doc(from_id, false)? {
            a.doc_id = keep_id.to_string();
            a.modified_at_ms = now;
            self.store.apply_attachment_upsert(&a, hlc)?;
            attachments.push(a);
        }
        let file_kept_as_attachment = keep_copy_file.is_some();
        if let Some(a) = keep_copy_file {
            self.store.apply_attachment_upsert(&a, hlc)?;
            attachments.push(a);
        }
        Ok(MergeChanges {
            attached,
            anchors,
            note_ids,
            notebook_ids,
            attachments,
            file_kept_as_attachment,
        })
    }
}
