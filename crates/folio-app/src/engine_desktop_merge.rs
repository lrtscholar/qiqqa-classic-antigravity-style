//! Duplicate merge on the desktop store: the kept record takes the other copy's file when it has
//! none, and the annotations, ink and notes follow the file so nothing is lost when the copy is
//! deleted. Annotations made on a different file can't be re-anchored, so their text is returned
//! for the caller to keep in the record's comments; that copy goes to the trash with its file.

use super::*;

/// What a merge moved onto the kept record.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct DuplicateMergeOutcome {
    /// The kept record had no file and now holds the merged copy's PDF/EPUB.
    pub file_moved: bool,
    /// Annotations (with their anchors) now on the kept record.
    pub annotations_moved: usize,
    /// Notes re-attached to the kept record.
    pub notes_moved: usize,
    /// Annotations from a copy with a different file, as text lines ("p.3: quote — note").
    pub unanchored: Vec<String>,
}

fn file_ext(kind: DocKind) -> Option<&'static str> {
    match kind {
        DocKind::Pdf => Some("pdf"),
        DocKind::EpubReflow | DocKind::EpubFixed => Some("epub"),
        DocKind::Vanilla => None,
    }
}

impl StudioEngine {
    /// Merges `from_id` into `keep_id` and soft-deletes `from_id`. Fails before changing
    /// anything when either record is missing or the file to move can't be read.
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
        let keep = self
            .store
            .get_document(keep_id)?
            .ok_or_else(|| AppError::NotFound(format!("document {keep_id}")))?;
        let from = self
            .store
            .get_document(from_id)?
            .ok_or_else(|| AppError::NotFound(format!("document {from_id}")))?;
        let mut out = DuplicateMergeOutcome::default();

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

        // The CAS hash is unique among live records, so the copy is deleted before its file is
        // attached to the kept record; a failed attach restores it.
        let hlc = self.clock.tick().to_sortable_string();
        self.store.soft_delete_document(from_id, &hlc)?;
        if let Some((bytes, fname)) = &moving {
            if let Err(e) = self.attach_bytes_to_vanilla_doc(keep_id, fname, bytes) {
                self.store.restore_document(from_id)?;
                return Err(e);
            }
            out.file_moved = true;
        }

        let anns = self.store.list_annotations_for_document(from_id)?;
        if anchors_follow {
            for anchor in self.store.retarget_document_anchors(from_id, keep_id)? {
                self.append_op(&keep.library_id, OpPayload::UpsertAnchor(Box::new(anchor)))?;
            }
            out.annotations_moved = anns.len();
        } else {
            out.unanchored = anns
                .iter()
                .map(|(a, anchor)| {
                    let page = match &anchor.locator {
                        AnchorLocator::PdfRegion { page, .. }
                        | AnchorLocator::PdfRect { page, .. } => {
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
                })
                .filter(|line| !line.trim().is_empty())
                .collect();
        }
        out.notes_moved = self.store.reattach_document_notes(from_id, keep_id)?;
        self.append_op(
            &from.library_id,
            OpPayload::SoftDeleteDocument {
                doc_id: from_id.to_string(),
            },
        )?;
        Ok(out)
    }
}
