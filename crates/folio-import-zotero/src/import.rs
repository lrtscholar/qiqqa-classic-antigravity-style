//! The import itself: reads the snapshot, writes documents (with their primary file) and tags
//! to the store, and returns the rest for the caller to apply (see [`ZoteroImportOutcome`]).

use std::collections::{HashMap, HashSet};

use std::path::{Path, PathBuf};

use folio_model::{Collection, DocKind, Document, OpPayload, TagKind, now_ms};
use folio_store::{BlobCas, StudioStore};
use serde_json::{Value, json};

use crate::annotations::{Mapped, PdfPages, iso_of, map_annotation};
use crate::csl_map::map_item;
use crate::files::{FileInfo, ingest_file, read_snapshot_from_copy};
use crate::merge::{comparable, merge_fields};
use crate::note_html::{html_to_markdown, note_title};
use crate::primary::{
    attachment_file, candidate_file, choose_primary, document_items, file_kind,
    is_standalone_attachment, own_attachments, ranked,
};
use crate::searches::{SkippedSearch, translate_search};
use crate::snapshot::{LINK_LINKED_URL, ZAttachment, ZItem, ZSnapshot, link_mode_name};
use crate::{
    DocAnnotations, ExtraAttachment, ImportConflict, ImportedNote, InkImport, Result, SkippedEntry,
    TagColor, ZoteroImportError, ZoteroImportOptions, ZoteroImportOutcome, ZoteroImportProgress,
    ZoteroProgressFn,
};

/// The user's conflict choices by item: (Zotero library, key) → field → take Zotero's.
type Choices = HashMap<(i64, String), HashMap<String, bool>>;

/// Stores that an import is writing into right now (by their blob folder), so a second import
/// into the same store cannot start while the first runs.
static RUNNING: std::sync::Mutex<Vec<PathBuf>> = std::sync::Mutex::new(Vec::new());

/// Shown when an import is started while another one into the same library store runs.
pub const ALREADY_RUNNING: &str = "A Zotero import is already running. Wait for it to finish.";

/// Held for the whole of one import (prepare and write); frees the store when dropped.
struct RunningImport(PathBuf);

impl RunningImport {
    fn start(cas: &BlobCas) -> Result<Self> {
        let key = cas.root().to_path_buf();
        let mut running = RUNNING.lock().unwrap_or_else(|e| e.into_inner());
        if running.contains(&key) {
            return Err(ZoteroImportError::Unavailable(ALREADY_RUNNING.into()));
        }
        running.push(key.clone());
        Ok(Self(key))
    }
}

impl Drop for RunningImport {
    fn drop(&mut self) {
        let mut running = RUNNING.lock().unwrap_or_else(|e| e.into_inner());
        running.retain(|p| p != &self.0);
    }
}

/// "2024-01-02 03:04:05" (UTC) → epoch milliseconds.
fn sql_time_ms(s: &str) -> Option<i64> {
    let s = s.trim();
    if s.len() < 10 {
        return None;
    }
    let y: i64 = s.get(0..4)?.parse().ok()?;
    let m: i64 = s.get(5..7)?.parse().ok()?;
    let d: i64 = s.get(8..10)?.parse().ok()?;
    let (hh, mm, ss) = if s.len() >= 19 {
        (
            s.get(11..13)?.parse().ok()?,
            s.get(14..16)?.parse().ok()?,
            s.get(17..19)?.parse().ok()?,
        )
    } else {
        (0i64, 0i64, 0i64)
    };
    // Days from the civil date (proleptic Gregorian).
    let y2 = if m <= 2 { y - 1 } else { y };
    let era = if y2 >= 0 { y2 } else { y2 - 399 } / 400;
    let yoe = y2 - era * 400;
    let mp = (m + 9) % 12;
    let doy = (153 * mp + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146_097 + doe - 719_468;
    Some(((days * 86_400) + hh * 3600 + mm * 60 + ss) * 1000)
}

/// The last path segment of a Zotero item URI (`…/items/KEY`).
fn key_of_uri(uri: &str) -> Option<&str> {
    let (head, key) = uri.trim_end_matches('/').rsplit_once('/')?;
    head.ends_with("/items").then_some(key)
}

/// Existing documents of the library that came from Zotero: (zotero libraryID, key) → doc.
fn existing_zotero_docs(
    store: &StudioStore,
    library_id: &str,
) -> Result<HashMap<(i64, String), Document>> {
    let mut stmt = store.connection().prepare(
        "SELECT id, csl_json FROM documents WHERE library_id = ?1 AND csl_json LIKE '%zoteroKey%'",
    )?;
    let rows = stmt.query_map([library_id], |r| {
        Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
    })?;
    let mut out = HashMap::new();
    for r in rows {
        let (id, csl) = r?;
        let Ok(v) = serde_json::from_str::<Value>(&csl) else {
            continue;
        };
        let Some(key) = v.pointer("/custom/zoteroKey").and_then(Value::as_str) else {
            continue;
        };
        let lib = v
            .pointer("/custom/zoteroLibraryID")
            .and_then(Value::as_i64)
            .unwrap_or(1);
        if let Some(doc) = store.get_document(&id)? {
            out.insert((lib, key.to_string()), doc);
        }
    }
    Ok(out)
}

pub(crate) struct Ctx<'a> {
    pub(crate) store: &'a StudioStore,
    pub(crate) cas: &'a BlobCas,
    pub(crate) library_id: &'a str,
    pub(crate) storage: PathBuf,
    pub(crate) base: Option<PathBuf>,
    /// Attachments that carry Zotero annotations (their PDFs' page geometry is read).
    pub(crate) annotated: HashSet<i64>,
    /// Attachment itemID → its file copied into the store (or why it could not be).
    pub(crate) files: HashMap<i64, std::result::Result<FileInfo, String>>,
    progress: Option<ZoteroProgressFn>,
    choices: Choices,
    pub(crate) out: ZoteroImportOutcome,
}

impl Ctx<'_> {
    pub(crate) fn skip(&mut self, kind: &str, key: &str, title: &str, reason: impl Into<String>) {
        self.out.report.skipped.push(SkippedEntry {
            kind: kind.into(),
            key: key.into(),
            title: title.into(),
            reason: reason.into(),
        });
    }
}

fn report(progress: &Option<ZoteroProgressFn>, phase: &str, done: usize, total: usize) {
    if let Some(f) = progress {
        f(&ZoteroImportProgress {
            phase: phase.into(),
            done,
            total,
        });
    }
}

/// A Zotero library read from a copy of its database, with its primary files already copied
/// into Folio's store. Made without the library store, so an app can prepare it without holding
/// its engine, then finish with [`import_prepared`].
pub struct PreparedZoteroImport {
    snap: ZSnapshot,
    storage: PathBuf,
    base: Option<PathBuf>,
    annotated: HashSet<i64>,
    files: HashMap<i64, std::result::Result<FileInfo, String>>,
    progress: Option<ZoteroProgressFn>,
    choices: Choices,
    /// Keeps a second import into the same store out until this one is written or dropped.
    _running: RunningImport,
}

fn db_path_of(dir: &Path) -> PathBuf {
    if dir.is_file() {
        dir.to_path_buf()
    } else {
        dir.join("zotero.sqlite")
    }
}

/// Reads Zotero's database from a private copy (Zotero may be running) and copies each item's
/// primary PDF or EPUB into `cas`, one file at a time. Needs no library store.
pub fn prepare_zotero_import(
    zotero_dir: impl AsRef<Path>,
    cas: &BlobCas,
    options: &ZoteroImportOptions,
) -> Result<PreparedZoteroImport> {
    let running = RunningImport::start(cas)?;
    let dir = zotero_dir.as_ref();
    let db_path = db_path_of(dir);
    let storage = db_path
        .parent()
        .map(|p| p.join("storage"))
        .unwrap_or_else(|| dir.join("storage"));
    let progress = options.progress.clone();
    report(&progress, "reading", 0, 1);
    let snap = read_snapshot_from_copy(&db_path)?;
    let base = options.linked_base_dir.clone();
    let annotated: HashSet<i64> = snap
        .annotations
        .iter()
        .filter(|a| !a.deleted)
        .map(|a| a.parent_item_id)
        .collect();
    let mut by_parent: HashMap<i64, Vec<&ZAttachment>> = HashMap::new();
    for a in &snap.attachments {
        if let Some(p) = a.parent_id {
            by_parent.entry(p).or_default().push(a);
        }
    }
    let items = document_items(&snap);
    let mut files = HashMap::new();
    for (i, item) in items.iter().enumerate() {
        if i % 10 == 0 {
            report(&progress, "files", i, items.len());
        }
        if is_feed(&snap, item.library_id) {
            continue;
        }
        // The first file that can be copied; the rest are copied only if the import needs them.
        for a in ranked(&own_attachments(&snap, item, &by_parent)) {
            let Some((path, kind, ext)) = candidate_file(a, &storage, base.as_deref()) else {
                continue;
            };
            let got = ingest_file(cas, &path, kind, ext, annotated.contains(&a.item_id));
            let ok = got.is_ok();
            files.insert(a.item_id, got);
            if ok {
                break;
            }
        }
    }
    report(&progress, "files", items.len(), items.len());
    let mut choices: Choices = HashMap::new();
    for c in &options.choices {
        choices
            .entry((c.library_id, c.key.clone()))
            .or_default()
            .insert(c.field.clone(), c.take_zotero);
    }
    Ok(PreparedZoteroImport {
        snap,
        storage,
        base,
        annotated,
        files,
        progress,
        choices,
        _running: running,
    })
}

/// Imports a Zotero data directory (or a `zotero.sqlite` path) into `library_id`. Zotero's
/// database is read from a private copy, so a running Zotero is never locked or changed.
/// Running it again updates what it imported before (see [`import_prepared`]).
pub fn import_zotero_directory(
    zotero_dir: impl AsRef<Path>,
    library_id: &str,
    store: &StudioStore,
    cas: &BlobCas,
    options: &ZoteroImportOptions,
) -> Result<ZoteroImportOutcome> {
    let prepared = prepare_zotero_import(zotero_dir, cas, options)?;
    import_prepared(prepared, library_id, store, cas)
}

/// Writes a prepared import's documents and tags to `store` and returns the rest for the
/// caller (see [`ZoteroImportOutcome`]). A document already imported is updated only where
/// Folio's copy is unchanged since that import; ops are produced only for real changes.
pub fn import_prepared(
    prepared: PreparedZoteroImport,
    library_id: &str,
    store: &StudioStore,
    cas: &BlobCas,
) -> Result<ZoteroImportOutcome> {
    let PreparedZoteroImport {
        snap,
        storage,
        base,
        annotated,
        files,
        progress,
        choices,
        _running,
    } = prepared;
    let mut cx = Ctx {
        store,
        cas,
        library_id,
        storage,
        out: ZoteroImportOutcome {
            linked_base_dir: base.as_ref().map(|p| p.display().to_string()),
            ..Default::default()
        },
        base,
        annotated,
        files,
        progress,
        choices,
    };
    run(&mut cx, &snap)?;
    report(&cx.progress, "done", 1, 1);
    let mut out = cx.out;
    out.report.skipped_items = out.report.skipped.len();
    Ok(out)
}

fn is_feed(snap: &ZSnapshot, lib: i64) -> bool {
    snap.libraries.get(&lib).is_some_and(|l| l.kind == "feed")
}

fn run(cx: &mut Ctx<'_>, snap: &ZSnapshot) -> Result<()> {
    let existing = existing_zotero_docs(cx.store, cx.library_id)?;
    // (zotero library, key) → Folio doc id, and Zotero itemID → Folio doc id.
    let mut by_item: HashMap<i64, String> = HashMap::new();
    let mut by_key: HashMap<(i64, String), String> = HashMap::new();
    // item → (its primary attachment, that PDF's page geometry when it has annotations)
    let mut primary_att: HashMap<i64, (i64, Option<PdfPages>)> = HashMap::new();

    let mut atts_by_parent: HashMap<i64, Vec<&ZAttachment>> = HashMap::new();
    for a in &snap.attachments {
        if let Some(p) = a.parent_id {
            atts_by_parent.entry(p).or_default().push(a);
        }
    }

    // Documents: regular items, and standalone attachments with a PDF or EPUB.
    let items = document_items(snap);
    for (i, item) in items.iter().enumerate() {
        if i % 25 == 0 {
            report(&cx.progress, "items", i, items.len());
        }
        if is_feed(snap, item.library_id) {
            cx.skip(
                "item",
                &item.key,
                item.field("title").unwrap_or(""),
                "in a feed (feeds are not imported)",
            );
            continue;
        }
        let own_atts = own_attachments(snap, item, &atts_by_parent);
        if is_standalone_attachment(snap, item) {
            // A standalone link or a file Folio cannot read is not a paper.
            let a = own_atts[0];
            let (path, _) = attachment_file(a, &cx.storage, cx.base.as_deref());
            if path.as_ref().and_then(|p| file_kind(a, p)).is_none() {
                cx.skip(
                    "attachment",
                    &a.key,
                    &a.title,
                    "a standalone attachment that is not a PDF or EPUB",
                );
                continue;
            }
        }
        let doc_id = import_document(cx, snap, item, &own_atts, &existing, &mut primary_att)?;
        if item.deleted
            && cx
                .store
                .get_document(&doc_id)?
                .is_some_and(|d| d.deleted_hlc.is_none())
        {
            cx.out.trash_doc_ids.push(doc_id.clone());
            cx.out.report.items_trashed += 1;
        }
        by_item.insert(item.item_id, doc_id.clone());
        by_key.insert((item.library_id, item.key.clone()), doc_id);
    }
    report(&cx.progress, "items", items.len(), items.len());

    import_collections(cx, snap, &by_item)?;
    import_notes(cx, snap, &by_item);
    import_annotations(cx, snap, &by_item, primary_att);
    import_relations(cx, snap, &by_item, &by_key)?;
    import_searches_and_colours(cx, snap);
    Ok(())
}

fn import_document(
    cx: &mut Ctx<'_>,
    snap: &ZSnapshot,
    item: &ZItem,
    atts: &[&ZAttachment],
    existing: &HashMap<(i64, String), Document>,
    primary_att: &mut HashMap<i64, (i64, Option<PdfPages>)>,
) -> Result<String> {
    let mapped = map_item(&item.type_name, &item.fields, &item.creators);
    let prior = existing.get(&(item.library_id, item.key.clone()));
    let title = if mapped.title.trim().is_empty() {
        format!("Untitled Zotero item {}", item.key)
    } else {
        mapped.title.clone()
    };
    let mut doc = prior
        .cloned()
        .unwrap_or_else(|| Document::new_minimal(cx.library_id, DocKind::Vanilla, title.clone()));
    let mut csl = mapped.csl.clone();
    csl.insert("id".into(), json!(item.key));
    csl.insert("title".into(), json!(title));
    let lib_name = snap
        .libraries
        .get(&item.library_id)
        .map(|l| l.name.clone())
        .unwrap_or_default();
    let custom = json!({
        "zoteroKey": item.key,
        "zoteroLibraryID": item.library_id,
        "zoteroItemType": item.type_name,
        "zoteroLibraryName": lib_name,
    });
    let conflicts = merge_fields(
        &mut doc,
        prior.is_none(),
        &mapped,
        &title,
        &csl,
        custom.as_object().expect("an object"),
        cx.choices.get(&(item.library_id, item.key.clone())),
    );
    if !conflicts.is_empty() {
        cx.out.report.conflicts.push(ImportConflict {
            kind: "item".into(),
            key: item.key.clone(),
            title: doc.title.clone(),
            fields: conflicts.iter().map(|c| c.label.clone()).collect(),
            library_id: item.library_id,
            details: conflicts,
        });
    }
    if mapped.citekey.is_some() {
        cx.out.report.citation_keys += 1;
    }
    if prior.is_none()
        && let Some(ms) = sql_time_ms(&item.date_added)
    {
        doc.added_at_ms = ms;
    }

    let chosen = choose_primary(cx, &mut doc, item, atts, primary_att);

    let changed = prior.is_none_or(|p| comparable(p) != comparable(&doc));
    if changed {
        doc.modified_at_ms = now_ms();
        cx.store.upsert_document(&doc)?;
        cx.out
            .ops
            .push(OpPayload::UpsertDocument(Box::new(doc.clone())));
    }
    match (prior.is_some(), changed) {
        (false, _) => cx.out.report.documents_imported += 1,
        (true, true) => cx.out.report.documents_updated += 1,
        (true, false) => cx.out.report.documents_unchanged += 1,
    }

    // Every other attachment is listed for later.
    for a in atts.iter().filter(|a| Some(a.item_id) != chosen) {
        let (path, base_relative) = attachment_file(a, &cx.storage, cx.base.as_deref());
        if a.deleted {
            cx.skip("attachment", &a.key, &a.title, "in the Zotero trash");
            continue;
        }
        let exists = path.as_ref().is_some_and(|p| p.is_file());
        if base_relative && path.is_none() {
            cx.out.report.unresolved_linked_files += 1;
        }
        cx.out.extra_attachments.push(ExtraAttachment {
            doc_id: doc.id.clone(),
            item_key: item.key.clone(),
            attachment_key: a.key.clone(),
            title: a.title.clone(),
            link_mode: link_mode_name(a.link_mode).into(),
            content_type: a.content_type.clone(),
            stored_path: a.path.clone(),
            resolved_path: path.map(|p| p.display().to_string()),
            file_exists: exists,
            url: if a.link_mode == LINK_LINKED_URL || !a.url.is_empty() {
                a.url.clone()
            } else {
                String::new()
            },
        });
        cx.out.report.extra_attachments += 1;
    }

    // Tags: manual (type 0) and automatic (type 1).
    let have: HashSet<(String, TagKind)> = cx
        .store
        .list_document_tags(&doc.id)?
        .into_iter()
        .map(|(n, k, _)| (n, k))
        .collect();
    for (name, ty) in &item.tags {
        let kind = if *ty == 1 {
            TagKind::Auto
        } else {
            TagKind::Manual
        };
        if kind == TagKind::Auto {
            cx.out.report.automatic_tags += 1;
        } else {
            cx.out.report.tags_applied += 1;
        }
        if have.contains(&(name.trim().to_string(), kind)) {
            continue;
        }
        cx.store
            .add_document_tag(cx.library_id, &doc.id, name, kind, 1.0)?;
        cx.out.ops.push(OpPayload::AddTag {
            doc_id: doc.id.clone(),
            name: name.trim().to_string(),
            kind,
            score: 1.0,
        });
    }
    Ok(doc.id)
}

fn import_collections(
    cx: &mut Ctx<'_>,
    snap: &ZSnapshot,
    by_item: &HashMap<i64, String>,
) -> Result<()> {
    let flib = cx.library_id;
    let col_id = |lib: i64, key: &str| format!("zotero-{flib}-{lib}-{key}");
    let by_zid: HashMap<i64, &crate::snapshot::ZCollection> =
        snap.collections.iter().map(|c| (c.id, c)).collect();
    // Group libraries get a top-level collection of their own.
    let mut group_roots: HashMap<i64, String> = HashMap::new();
    let mut libs: Vec<i64> = snap
        .collections
        .iter()
        .map(|c| c.library_id)
        .chain(snap.items.iter().map(|i| i.library_id))
        .collect();
    libs.sort_unstable();
    libs.dedup();
    let mut wanted: Vec<Collection> = Vec::new();
    for lib in libs {
        if let Some(l) = snap.libraries.get(&lib)
            && l.kind == "group"
        {
            let id = col_id(lib, "group");
            let name = if l.name.trim().is_empty() {
                format!("Group library {lib}")
            } else {
                format!("{} (group library)", l.name.trim())
            };
            let mut c = Collection::new(cx.library_id, None, name);
            c.id = id.clone();
            c.sort_order = 10_000 + wanted.len() as i32;
            wanted.push(c);
            group_roots.insert(lib, id);
        }
    }
    let mut order: HashMap<Option<i64>, i32> = HashMap::new();
    for z in &snap.collections {
        if is_feed(snap, z.library_id) {
            continue;
        }
        let parent = match z.parent_id {
            Some(p) if by_zid.contains_key(&p) => {
                Some(col_id(by_zid[&p].library_id, &by_zid[&p].key))
            }
            _ => group_roots.get(&z.library_id).cloned(),
        };
        let n = order.entry(z.parent_id).or_insert(0);
        let mut c = Collection::new(cx.library_id, parent, z.name.trim());
        c.id = col_id(z.library_id, &z.key);
        c.sort_order = *n;
        *n += 1;
        if z.deleted {
            cx.out.trash_collection_ids.push(c.id.clone());
        }
        wanted.push(c);
    }
    let mut purged = HashSet::new();
    for c in &wanted {
        if cx.store.collection_is_purged(&c.id)? {
            purged.insert(c.id.clone());
            cx.skip(
                "collection",
                &c.id,
                &c.name,
                "already deleted permanently in Folio",
            );
        }
    }
    group_roots.retain(|_, id| !purged.contains(id));
    cx.out
        .trash_collection_ids
        .retain(|id| !purged.contains(id));
    for mut c in wanted {
        if purged.contains(&c.id) {
            continue;
        }
        if c.parent_id.as_ref().is_some_and(|id| purged.contains(id)) {
            c.parent_id = None;
        }
        match cx.store.get_collection(&c.id)? {
            Some(prev) => {
                if prev.library_id != cx.library_id {
                    cx.skip(
                        "collection",
                        &c.id,
                        &c.name,
                        "a collection with this id is in another library",
                    );
                    continue;
                }
                cx.out
                    .trash_collection_ids
                    .retain(|id| id != &c.id || prev.deleted_hlc.is_none());
                if prev.name != c.name || prev.parent_id != c.parent_id {
                    c.created_at_ms = prev.created_at_ms;
                    c.deleted_hlc = prev.deleted_hlc.clone();
                    c.modified_at_ms = now_ms();
                    cx.out.ops.push(OpPayload::UpsertCollection(Box::new(c)));
                    cx.out.report.collections_updated += 1;
                }
            }
            None => {
                cx.out.ops.push(OpPayload::UpsertCollection(Box::new(c)));
                cx.out.report.collections_created += 1;
            }
        }
    }
    // Memberships (an item may be in many collections).
    let present: HashSet<(String, String)> = cx
        .store
        .list_collection_memberships(cx.library_id)?
        .into_iter()
        .collect();
    let mut seen = HashSet::new();
    for (zc, zi) in &snap.collection_items {
        let (Some(c), Some(doc)) = (by_zid.get(zc), by_item.get(zi)) else {
            continue;
        };
        if is_feed(snap, c.library_id) {
            continue;
        }
        let cid = col_id(c.library_id, &c.key);
        if purged.contains(&cid) || !seen.insert((cid.clone(), doc.clone())) {
            continue;
        }
        cx.out.report.collection_memberships += 1;
        if !present.contains(&(cid.clone(), doc.clone())) {
            cx.out.ops.push(OpPayload::SetCollectionMembership {
                collection_id: cid,
                doc_id: doc.clone(),
                present: true,
            });
        }
    }
    // Items of a group library that are in none of its collections still belong to the group.
    for item in &snap.items {
        if let (Some(root), Some(doc)) = (
            group_roots.get(&item.library_id),
            by_item.get(&item.item_id),
        ) {
            let in_any = snap
                .collection_items
                .iter()
                .any(|(_, i)| *i == item.item_id);
            if !in_any
                && seen.insert((root.clone(), doc.clone()))
                && !present.contains(&(root.clone(), doc.clone()))
            {
                cx.out.ops.push(OpPayload::SetCollectionMembership {
                    collection_id: root.clone(),
                    doc_id: doc.clone(),
                    present: true,
                });
            }
        }
    }
    Ok(())
}

fn import_notes(cx: &mut Ctx<'_>, snap: &ZSnapshot, by_item: &HashMap<i64, String>) {
    for n in &snap.notes {
        let title_hint = if n.title.is_empty() {
            n.key.clone()
        } else {
            n.title.clone()
        };
        if is_feed(snap, n.library_id) {
            continue;
        }
        if n.deleted {
            cx.skip("note", &n.key, &title_hint, "in the Zotero trash");
            continue;
        }
        let doc_id = match n.parent_id {
            Some(p) => match by_item.get(&p) {
                Some(d) => Some(d.clone()),
                None => {
                    cx.skip(
                        "note",
                        &n.key,
                        &title_hint,
                        "its parent item was not imported",
                    );
                    continue;
                }
            },
            None => None,
        };
        let markdown = html_to_markdown(&n.html);
        if markdown.trim().is_empty() {
            cx.skip("note", &n.key, &title_hint, "the note is empty");
            continue;
        }
        cx.out.notes.push(ImportedNote {
            id: format!("zotero-note-{}-{}", n.library_id, n.key),
            doc_id,
            zotero_key: n.key.clone(),
            title: note_title(&n.title, &markdown),
            markdown,
            tags: n.tags.clone(),
            created_at: iso_of(&n.date_added),
            updated_at: iso_of(if n.date_modified.is_empty() {
                &n.date_added
            } else {
                &n.date_modified
            }),
        });
        cx.out.report.notes_imported += 1;
    }
}

fn import_annotations(
    cx: &mut Ctx<'_>,
    snap: &ZSnapshot,
    by_item: &HashMap<i64, String>,
    primary_att: HashMap<i64, (i64, Option<PdfPages>)>,
) {
    // attachment itemID → (doc id, page geometry)
    let mut by_att: HashMap<i64, (String, Option<PdfPages>)> = HashMap::new();
    for (item, (att, pages)) in primary_att {
        if let Some(doc) = by_item.get(&item) {
            by_att.insert(att, (doc.clone(), pages));
        }
    }
    let mut per_doc: HashMap<String, DocAnnotations> = HashMap::new();
    for a in &snap.annotations {
        let label = if a.text.trim().is_empty() {
            a.comment.chars().take(60).collect::<String>()
        } else {
            a.text.chars().take(60).collect()
        };
        if a.deleted {
            cx.skip("annotation", &a.key, &label, "in the Zotero trash");
            cx.out.report.annotations_skipped += 1;
            continue;
        }
        let Some((doc_id, pages)) = by_att.get(&a.parent_item_id) else {
            let why = if snap
                .attachments
                .iter()
                .any(|x| x.item_id == a.parent_item_id)
            {
                "it is on an attachment that is not imported yet"
            } else {
                "its attachment was not found"
            };
            cx.skip("annotation", &a.key, &label, why);
            cx.out.report.annotations_skipped += 1;
            continue;
        };
        let Some(pages) = pages else {
            cx.skip(
                "annotation",
                &a.key,
                &label,
                "the PDF's pages could not be read (it is not a PDF Folio can parse)",
            );
            cx.out.report.annotations_skipped += 1;
            continue;
        };
        let entry = per_doc
            .entry(doc_id.clone())
            .or_insert_with(|| DocAnnotations {
                doc_id: doc_id.clone(),
                ..Default::default()
            });
        match map_annotation(a, pages) {
            Ok(Mapped::Highlight(v)) => entry.highlights.push(v),
            Ok(Mapped::Box(v)) => entry.boxes.push(v),
            Ok(Mapped::Ink(page, strokes)) => entry.ink.push(InkImport {
                key: format!("zotero:{}", a.key),
                page,
                strokes,
            }),
            Err(reason) => {
                cx.skip("annotation", &a.key, &label, reason);
                cx.out.report.annotations_skipped += 1;
                continue;
            }
        }
        cx.out.report.annotations_imported += 1;
    }
    let mut list: Vec<DocAnnotations> = per_doc.into_values().collect();
    list.sort_by(|a, b| a.doc_id.cmp(&b.doc_id));
    cx.out.annotations = list;
}

fn import_relations(
    cx: &mut Ctx<'_>,
    snap: &ZSnapshot,
    by_item: &HashMap<i64, String>,
    by_key: &HashMap<(i64, String), String>,
) -> Result<()> {
    let lib_of: HashMap<i64, i64> = snap
        .items
        .iter()
        .map(|i| (i.item_id, i.library_id))
        .collect();
    let existing: HashSet<(String, String)> = cx
        .store
        .list_item_relations(cx.library_id)?
        .into_iter()
        .collect();
    let mut seen = HashSet::new();
    for (item, pred, obj) in &snap.relations {
        if pred != "dc:relation" {
            continue;
        }
        let (Some(a), Some(key)) = (by_item.get(item), key_of_uri(obj)) else {
            continue;
        };
        let lib = lib_of.get(item).copied().unwrap_or(1);
        let b = by_key
            .get(&(lib, key.to_string()))
            .or_else(|| by_key.iter().find(|((_, k), _)| k == key).map(|(_, v)| v));
        let Some(b) = b else { continue };
        if a == b {
            continue;
        }
        let pair = if a <= b {
            (a.clone(), b.clone())
        } else {
            (b.clone(), a.clone())
        };
        if !seen.insert(pair.clone()) {
            continue;
        }
        cx.out.report.relations_linked += 1;
        if !existing.contains(&pair) {
            cx.out.ops.push(OpPayload::SetItemRelation {
                doc_a: pair.0,
                doc_b: pair.1,
                present: true,
            });
        }
    }
    Ok(())
}

fn import_searches_and_colours(cx: &mut Ctx<'_>, snap: &ZSnapshot) {
    for s in &snap.searches {
        if is_feed(snap, s.library_id) {
            continue;
        }
        if s.deleted {
            cx.out.report.saved_searches_skipped.push(SkippedSearch {
                name: s.name.clone(),
                reason: "in the Zotero trash".into(),
            });
            continue;
        }
        let id = format!("zotero-search-{}-{}", s.library_id, s.key);
        match translate_search(&id, s.name.trim(), &s.conditions) {
            Ok(v) => {
                cx.out.smart_collections.push(v);
                cx.out.report.saved_searches_imported += 1;
            }
            Err(reason) => cx.out.report.saved_searches_skipped.push(SkippedSearch {
                name: s.name.clone(),
                reason,
            }),
        }
    }
    // The user library's colours first, then the groups'.
    let mut colours: Vec<&(i64, String, String)> = snap.tag_colors.iter().collect();
    let user_lib = |l: i64| snap.libraries.get(&l).is_none_or(|x| x.kind == "user");
    colours.sort_by_key(|(lib, _, _)| (!user_lib(*lib), *lib));
    for (_, name, color) in colours {
        let valid = color.len() == 7
            && color.starts_with('#')
            && color[1..].chars().all(|c| c.is_ascii_hexdigit());
        if !valid
            || cx
                .out
                .tag_colors
                .iter()
                .any(|t| t.name.eq_ignore_ascii_case(name))
        {
            continue;
        }
        if cx.out.tag_colors.len() == 9 {
            break;
        }
        let position = cx.out.tag_colors.len() + 1;
        cx.out.tag_colors.push(TagColor {
            name: name.clone(),
            color: color.clone(),
            position,
        });
    }
    cx.out.report.coloured_tags = cx.out.tag_colors.len();
}

/// Applies an outcome's library ops and trash moves straight to the store, without an op-log
/// (for callers outside the app engine, and for tests). The engine logs the ops instead.
pub fn apply_outcome_locally(store: &StudioStore, outcome: &ZoteroImportOutcome) -> Result<()> {
    let base = now_ms();
    for (i, op) in outcome.ops.iter().enumerate() {
        let hlc = format!("{:016x}-{:04x}-zotero-import", base as u64, i % 0xffff);
        store.apply_library_model_op(op, &hlc)?;
    }
    let hlc = format!("{:016x}-ffff-zotero-import", base as u64);
    for id in &outcome.trash_doc_ids {
        store.soft_delete_document(id, &hlc)?;
    }
    for id in &outcome.trash_collection_ids {
        if let Some(mut c) = store.get_collection(id)? {
            c.deleted_hlc = Some(hlc.clone());
            store.apply_collection_upsert(&c, &format!("{hlc}-trash"))?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod unit {
    use super::*;

    #[test]
    fn sql_times_and_uris() {
        assert_eq!(sql_time_ms("1970-01-02 00:00:01"), Some(86_401_000));
        assert_eq!(sql_time_ms("2024-03-01"), Some(1_709_251_200_000));
        assert_eq!(
            key_of_uri("http://zotero.org/users/12/items/ABCD1234"),
            Some("ABCD1234")
        );
        assert_eq!(
            key_of_uri("http://zotero.org/users/local/xyz/items/K2"),
            Some("K2")
        );
        assert_eq!(key_of_uri("http://example.org/x"), None);
    }
}
