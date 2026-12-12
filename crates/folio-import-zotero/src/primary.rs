//! Which attachment becomes a document's primary file (the first PDF, else EPUB, whose file is
//! here and can be read), and where Zotero keeps each attachment's file.

use std::collections::HashMap;
use std::path::{Path, PathBuf};

use folio_model::{DocKind, Document};

use crate::annotations::PdfPages;
use crate::files::ingest_file;
use crate::import::Ctx;
use crate::snapshot::{
    LINK_IMPORTED_FILE, LINK_IMPORTED_URL, LINK_LINKED_FILE, ZAttachment, ZItem, ZSnapshot,
};

/// Where an attachment's file is, when it has one.
pub(crate) fn attachment_file(
    a: &ZAttachment,
    storage: &Path,
    base: Option<&Path>,
) -> (Option<PathBuf>, bool) {
    let p = a.path.trim();
    match a.link_mode {
        LINK_IMPORTED_FILE | LINK_IMPORTED_URL => {
            let rel = p.strip_prefix("storage:").unwrap_or(p);
            if rel.is_empty() {
                return (None, false);
            }
            (Some(storage.join(&a.key).join(rel)), false)
        }
        LINK_LINKED_FILE => {
            if let Some(rel) = p.strip_prefix("attachments:") {
                match base {
                    Some(b) => (Some(b.join(rel)), true),
                    None => (None, true),
                }
            } else if p.is_empty() {
                (None, false)
            } else {
                (Some(PathBuf::from(p)), false)
            }
        }
        _ => (None, false),
    }
}

pub(crate) fn file_kind(a: &ZAttachment, path: &Path) -> Option<(DocKind, &'static str)> {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if ext == "pdf" || a.content_type.contains("pdf") {
        Some((DocKind::Pdf, "pdf"))
    } else if ext == "epub" || a.content_type.contains("epub") {
        Some((DocKind::EpubReflow, "epub"))
    } else {
        None
    }
}

/// Every Folio document candidate: regular items, then standalone attachments as "document"s.
pub(crate) fn document_items(snap: &ZSnapshot) -> Vec<ZItem> {
    let standalone = snap
        .attachments
        .iter()
        .filter(|a| a.parent_id.is_none())
        .map(|a| ZItem {
            item_id: a.item_id,
            key: a.key.clone(),
            library_id: a.library_id,
            type_name: "document".into(),
            date_added: a.date_added.clone(),
            fields: vec![(
                "title".into(),
                if a.title.is_empty() {
                    a.path.clone()
                } else {
                    a.title.clone()
                },
            )],
            deleted: a.deleted,
            ..Default::default()
        });
    snap.items.iter().cloned().chain(standalone).collect()
}

pub(crate) fn is_standalone_attachment(snap: &ZSnapshot, item: &ZItem) -> bool {
    item.type_name == "document" && snap.attachments.iter().any(|a| a.item_id == item.item_id)
}

pub(crate) fn own_attachments<'s>(
    snap: &'s ZSnapshot,
    item: &ZItem,
    by_parent: &HashMap<i64, Vec<&'s ZAttachment>>,
) -> Vec<&'s ZAttachment> {
    if is_standalone_attachment(snap, item) {
        snap.attachments
            .iter()
            .filter(|a| a.item_id == item.item_id)
            .collect()
    } else {
        by_parent.get(&item.item_id).cloned().unwrap_or_default()
    }
}

/// An item's possible primary files: live attachments, PDFs first.
pub(crate) fn ranked<'s>(atts: &[&'s ZAttachment]) -> Vec<&'s ZAttachment> {
    let mut r: Vec<&ZAttachment> = atts.iter().copied().filter(|a| !a.deleted).collect();
    r.sort_by_key(|a| {
        let pdf = a.content_type.contains("pdf") || a.path.to_ascii_lowercase().ends_with(".pdf");
        (!pdf, a.item_id)
    });
    r
}

/// The attachment's file, its kind and extension, when it is a PDF or EPUB that exists.
pub(crate) fn candidate_file(
    a: &ZAttachment,
    storage: &Path,
    base: Option<&Path>,
) -> Option<(PathBuf, DocKind, &'static str)> {
    let (path, _) = attachment_file(a, storage, base);
    let path = path?;
    let (kind, ext) = file_kind(a, &path)?;
    path.is_file().then_some((path, kind, ext))
}

/// Sets `doc`'s primary file: the first ranked attachment whose file can be copied into the
/// store and is not already another document's file. Returns that attachment's itemID.
pub(crate) fn choose_primary(
    cx: &mut Ctx<'_>,
    doc: &mut Document,
    item: &ZItem,
    atts: &[&ZAttachment],
    primary_att: &mut HashMap<i64, (i64, Option<PdfPages>)>,
) -> Option<i64> {
    let mut chosen: Option<i64> = None;
    for a in ranked(atts) {
        let Some((path, kind, ext)) = candidate_file(a, &cx.storage, cx.base.as_deref()) else {
            continue;
        };
        if !cx.files.contains_key(&a.item_id) {
            let annotated = cx.annotated.contains(&a.item_id);
            let got = ingest_file(cx.cas, &path, kind, ext, annotated);
            cx.files.insert(a.item_id, got);
        }
        let info = match &cx.files[&a.item_id] {
            Ok(info) => info.clone(),
            Err(reason) => {
                let reason = reason.clone();
                cx.skip("attachment", &a.key, &a.title, reason);
                continue;
            }
        };
        // Folio keeps one copy of a file per library: the same PDF under two Zotero items stays
        // with the first one.
        let owner: Option<String> = cx
            .store
            .connection()
            .query_row(
                "SELECT title FROM documents WHERE library_id = ?1 AND content_blake3 = ?2 AND id != ?3",
                rusqlite::params![cx.library_id, info.hash, doc.id],
                |r| r.get(0),
            )
            .ok();
        if let Some(other) = owner {
            cx.skip(
                "attachment",
                &a.key,
                &a.title,
                format!("the same file is already attached to \"{other}\""),
            );
            continue;
        }
        if doc.content_blake3.as_deref() != Some(info.hash.as_str()) {
            doc.doc_kind = info.kind;
            doc.content_blake3 = Some(info.hash.clone());
            doc.file_size_bytes = info.size;
        }
        if let Some(n) = info.page_count.filter(|n| *n > 0) {
            doc.page_or_spine_cnt = n;
        }
        cx.out.report.attachments_linked += 1;
        chosen = Some(a.item_id);
        primary_att.insert(item.item_id, (a.item_id, info.pages));
        break;
    }
    chosen
}
