//! Desktop commands for library organisation: nested collections, membership, related items,
//! the trash (restore, delete permanently, empty, auto-empty) and structured item data (CSL).
//!
//! Every change goes through the op-log as an extension op, so it syncs to other devices.

use super::*;

/// Collections, memberships and related pairs of one library, for the library sidebar.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LibraryModelState {
    /// Every collection, trashed ones included (`deleted_hlc` set).
    pub collections: Vec<Collection>,
    /// (collection id, document id).
    pub memberships: Vec<(String, String)>,
    /// Two-way related pairs (doc_a < doc_b).
    pub relations: Vec<(String, String)>,
    /// (mark, key) for every library mark that is on ("my-publication": a document id;
    /// "not-duplicate": "a|b" with a < b).
    #[serde(default)]
    pub marks: Vec<(String, String)>,
}

/// A document in the trash and when it was deleted (milliseconds since the epoch).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TrashedDocument {
    pub document: Document,
    pub deleted_at_ms: i64,
}

/// Wall time of a stored sortable HLC. One that cannot be read counts as now, so a trash
/// cut-off ("older than 30 days") never removes an item whose deletion time is unknown (the
/// browser build reads it the same way).
fn hlc_wall_ms(hlc: &str) -> i64 {
    folio_model::HlcTimestamp::parse(hlc)
        .map(|h| h.wall_ms as i64)
        .filter(|ms| *ms > 0)
        .unwrap_or_else(now_ms)
}

impl StudioEngine {
    pub fn library_model_state(&self, library_id: &str) -> Result<LibraryModelState> {
        Ok(LibraryModelState {
            collections: self.store.list_collections(library_id)?,
            memberships: self.store.list_collection_memberships(library_id)?,
            relations: self.store.list_item_relations(library_id)?,
            marks: self.store.list_library_marks(library_id)?,
        })
    }

    /// The ids among `ids` of records stored in `library_id` (trashed ones included), in the
    /// order given. Marks an older build kept in the window's local storage name records of any
    /// library; only these move into this library.
    pub fn library_records_present(&self, library_id: &str, ids: &[String]) -> Result<Vec<String>> {
        let mut out = Vec::new();
        for id in ids {
            if self
                .store
                .get_document(id)?
                .is_some_and(|d| d.library_id == library_id)
                && !out.contains(id)
            {
                out.push(id.clone());
            }
        }
        Ok(out)
    }

    /// Puts a library mark on (`present`) or off keys: "my-publication" on document ids,
    /// "not-duplicate" on pairs written "a|b" (either order). Each key is its own op, so marks
    /// made on two devices at once all survive. Returns how many keys changed.
    pub fn set_library_marks(
        &mut self,
        library_id: &str,
        mark: &str,
        keys: &[String],
        present: bool,
    ) -> Result<usize> {
        let pair = match mark {
            folio_model::LIBRARY_MARK_MY_PUBLICATION => false,
            folio_model::LIBRARY_MARK_NOT_DUPLICATE => true,
            other => {
                return Err(AppError::InvalidInput(format!(
                    "unknown library mark \"{other}\""
                )));
            }
        };
        let mut wanted: Vec<String> = Vec::new();
        for raw in keys {
            let key = if pair {
                let Some((a, b)) = raw.split_once('|') else {
                    return Err(AppError::InvalidInput(format!("\"{raw}\" is not a pair")));
                };
                let (a, b) = (a.trim(), b.trim());
                if a.is_empty() || b.is_empty() || a == b || b.contains('|') {
                    return Err(AppError::InvalidInput(format!("\"{raw}\" is not a pair")));
                }
                let (x, y) = if a <= b { (a, b) } else { (b, a) };
                format!("{x}|{y}")
            } else {
                let k = raw.trim();
                if k.is_empty() || k.contains('|') {
                    return Err(AppError::InvalidInput("a record id is missing".into()));
                }
                k.to_string()
            };
            if !wanted.contains(&key) {
                wanted.push(key);
            }
        }
        let current: std::collections::HashSet<String> = self
            .store
            .list_library_marks(library_id)?
            .into_iter()
            .filter(|(m, _)| m == mark)
            .map(|(_, k)| k)
            .collect();
        let ops: Vec<OpPayload> = wanted
            .into_iter()
            .filter(|k| current.contains(k) != present)
            .map(|key| OpPayload::SetLibraryMark {
                mark: mark.to_string(),
                key,
                present,
            })
            .collect();
        let n = ops.len();
        self.append_ops(library_id, ops)?;
        Ok(n)
    }

    fn live_collection(&self, id: &str) -> Result<Collection> {
        self.store
            .get_collection(id)?
            .filter(|c| c.deleted_hlc.is_none())
            .ok_or_else(|| AppError::NotFound(format!("collection {id}")))
    }

    fn write_collection(&mut self, c: Collection) -> Result<Collection> {
        let lib = c.library_id.clone();
        let id = c.id.clone();
        self.append_op(&lib, OpPayload::UpsertCollection(Box::new(c)))?;
        self.store
            .get_collection(&id)?
            .ok_or_else(|| AppError::NotFound(format!("collection {id}")))
    }

    /// Creates a collection under `parent_id` (or at the top level), placed after its siblings.
    pub fn create_collection(
        &mut self,
        library_id: &str,
        parent_id: Option<&str>,
        name: &str,
    ) -> Result<Collection> {
        let name = name.trim();
        if name.is_empty() {
            return Err(AppError::InvalidInput("a collection needs a name".into()));
        }
        if let Some(p) = parent_id {
            let parent = self.live_collection(p)?;
            if parent.library_id != library_id {
                return Err(AppError::InvalidInput(
                    "the parent collection is in another library".into(),
                ));
            }
        }
        let next = self
            .store
            .list_collections(library_id)?
            .iter()
            .filter(|c| c.parent_id.as_deref() == parent_id)
            .map(|c| c.sort_order)
            .max()
            .map_or(0, |m| m + 1);
        let mut c = Collection::new(library_id, parent_id.map(str::to_string), name);
        c.sort_order = next;
        self.write_collection(c)
    }

    /// Renames a collection.
    pub fn rename_collection(&mut self, id: &str, name: &str) -> Result<Collection> {
        let name = name.trim();
        if name.is_empty() {
            return Err(AppError::InvalidInput("a collection needs a name".into()));
        }
        let mut c = self.live_collection(id)?;
        c.name = name.to_string();
        c.modified_at_ms = now_ms();
        self.write_collection(c.changing(&[Collection::FIELD_NAME]))
    }

    /// Moves a collection under `new_parent` (None = top level), optionally to a sibling position.
    /// Refuses to move a collection into itself or one of its own subcollections.
    pub fn move_collection(
        &mut self,
        id: &str,
        new_parent: Option<&str>,
        sort_order: Option<i32>,
    ) -> Result<Collection> {
        let mut c = self.live_collection(id)?;
        if let Some(p) = new_parent {
            let parent = self.live_collection(p)?;
            if parent.library_id != c.library_id {
                return Err(AppError::InvalidInput(
                    "collections can only move within their library".into(),
                ));
            }
            let all = self.store.list_collections(&c.library_id)?;
            let by_id: HashMap<&str, &Collection> =
                all.iter().map(|x| (x.id.as_str(), x)).collect();
            let mut cur = Some(p);
            let mut steps = 0;
            while let Some(at) = cur {
                if at == id {
                    return Err(AppError::InvalidInput(
                        "a collection cannot go inside itself or one of its subcollections".into(),
                    ));
                }
                steps += 1;
                if steps > all.len() {
                    break;
                }
                cur = by_id.get(at).and_then(|x| x.parent_id.as_deref());
            }
        }
        c.parent_id = new_parent.map(str::to_string);
        if let Some(o) = sort_order {
            c.sort_order = o;
        }
        c.modified_at_ms = now_ms();
        self.write_collection(c.changing(&[Collection::FIELD_PARENT]))
    }

    /// Ids of `root` and every collection below it (live or trashed).
    pub(crate) fn collection_subtree(&self, library_id: &str, root: &str) -> Result<Vec<String>> {
        let all = self.store.list_collections(library_id)?;
        let mut out = vec![root.to_string()];
        let mut i = 0;
        while i < out.len() {
            let parent = out[i].clone();
            for c in &all {
                if c.parent_id.as_deref() == Some(parent.as_str()) && !out.contains(&c.id) {
                    out.push(c.id.clone());
                }
            }
            i += 1;
        }
        Ok(out)
    }

    /// Moves a collection and its subcollections to the trash. Their items stay in the library.
    /// Returns how many collections were trashed.
    pub fn trash_collection(&mut self, id: &str) -> Result<usize> {
        let root = self.live_collection(id)?;
        let mut n = 0;
        for cid in self.collection_subtree(&root.library_id, id)? {
            let Some(mut c) = self.store.get_collection(&cid)? else {
                continue;
            };
            if c.deleted_hlc.is_some() {
                continue;
            }
            c.deleted_hlc = Some(self.clock.tick().to_sortable_string());
            c.modified_at_ms = now_ms();
            self.write_collection(c.changing(&[Collection::FIELD_TRASH]))?;
            n += 1;
        }
        Ok(n)
    }

    /// Restores a trashed collection with its subcollections and any trashed parents above it.
    pub fn restore_collection(&mut self, id: &str) -> Result<usize> {
        let root = self
            .store
            .get_collection(id)?
            .ok_or_else(|| AppError::NotFound(format!("collection {id}")))?;
        let mut ids = self.collection_subtree(&root.library_id, id)?;
        // Parents come from the listing, where loops from concurrent moves are already cut.
        let all = self.store.list_collections(&root.library_id)?;
        let parent_of = |cid: &str| {
            all.iter()
                .find(|c| c.id == cid)
                .and_then(|c| c.parent_id.clone())
        };
        let mut up = parent_of(id);
        while let Some(p) = up {
            if ids.contains(&p) {
                break;
            }
            up = parent_of(&p);
            ids.push(p);
        }
        let mut n = 0;
        for cid in ids {
            let Some(mut c) = self.store.get_collection(&cid)? else {
                continue;
            };
            if c.deleted_hlc.is_none() {
                continue;
            }
            c.deleted_hlc = None;
            c.modified_at_ms = now_ms();
            self.write_collection(c.changing(&[Collection::FIELD_TRASH]))?;
            n += 1;
        }
        Ok(n)
    }

    /// Deletes a trashed collection and its subcollections for good (items are not touched).
    pub fn purge_collection(&mut self, id: &str) -> Result<usize> {
        let Some(root) = self.store.get_collection(id)? else {
            return Ok(0);
        };
        if root.deleted_hlc.is_none() {
            return Err(AppError::InvalidInput(
                "move the collection to the trash before deleting it permanently".into(),
            ));
        }
        let ids = self.collection_subtree(&root.library_id, id)?;
        self.purge_trashed_collections(&root.library_id, ids, None)
    }

    fn purge_trashed_collections(
        &mut self,
        library_id: &str,
        ids: Vec<String>,
        older_than_ms: Option<i64>,
    ) -> Result<usize> {
        if ids.is_empty() {
            return Ok(0);
        }
        self.store.begin()?;
        let result = (|| {
            let mut ops = Vec::new();
            for collection_id in ids {
                let Some(c) = self.store.get_collection(&collection_id)? else {
                    continue;
                };
                let old_enough = c
                    .deleted_hlc
                    .as_deref()
                    .is_some_and(|hlc| older_than_ms.is_none_or(|cut| hlc_wall_ms(hlc) < cut));
                if c.library_id == library_id && old_enough {
                    ops.push(OpPayload::PurgeCollection {
                        collection_id,
                        confirmed_trashed: true,
                    });
                }
            }
            let entries = self.op_entries(library_id, ops);
            self.record_op_entries(&entries)?;
            self.append_then_commit(&entries)?;
            Ok(entries.len())
        })();
        if result.is_err() && !self.store.connection().is_autocommit() {
            self.store.rollback()?;
        }
        result
    }

    /// Adds documents to (`present`) or removes them from a collection. Returns how many changed.
    pub fn set_collection_membership(
        &mut self,
        collection_id: &str,
        doc_ids: &[String],
        present: bool,
    ) -> Result<usize> {
        let c = self.live_collection(collection_id)?;
        if present {
            for id in doc_ids {
                let doc = self
                    .store
                    .get_document(id)?
                    .ok_or_else(|| AppError::NotFound(format!("document {id}")))?;
                if doc.library_id != c.library_id || doc.deleted_hlc.is_some() {
                    return Err(AppError::InvalidInput(
                        "only live items from this library can be filed in this collection".into(),
                    ));
                }
            }
        }
        let current: std::collections::HashSet<String> = self
            .store
            .list_collection_memberships(&c.library_id)?
            .into_iter()
            .filter(|(cid, _)| cid == collection_id)
            .map(|(_, d)| d)
            .collect();
        let ops: Vec<OpPayload> = doc_ids
            .iter()
            .filter(|d| current.contains(*d) != present)
            .map(|d| OpPayload::SetCollectionMembership {
                collection_id: collection_id.to_string(),
                doc_id: d.clone(),
                present,
            })
            .collect();
        let n = ops.len();
        self.append_ops(&c.library_id, ops)?;
        Ok(n)
    }

    /// Applies a connector session's collection change and its sync log as one operation.
    pub(crate) fn move_connector_collection(
        &mut self,
        library_id: &str,
        doc_ids: &[String],
        previous: Option<&str>,
        target: Option<&str>,
    ) -> Result<()> {
        let previous = previous.filter(|id| Some(*id) != target);
        if previous.is_none() && target.is_none() {
            return Ok(());
        }
        self.store.begin()?;
        let result =
            (|| {
                if let Some(id) = target {
                    let c = self.live_collection(id)?;
                    if c.library_id != library_id {
                        return Err(AppError::InvalidInput(
                            "the selected collection is in another library".into(),
                        ));
                    }
                }
                let memberships: std::collections::HashSet<_> = self
                    .store
                    .list_collection_memberships(library_id)?
                    .into_iter()
                    .collect();
                let mut ops = Vec::new();
                for doc_id in doc_ids {
                    if !self.store.get_document(doc_id)?.is_some_and(|doc| {
                        doc.library_id == library_id && doc.deleted_hlc.is_none()
                    }) {
                        continue;
                    }
                    for (collection_id, present) in [(target, true), (previous, false)] {
                        if let Some(collection_id) = collection_id
                            && memberships.contains(&(collection_id.to_owned(), doc_id.clone()))
                                != present
                        {
                            ops.push(OpPayload::SetCollectionMembership {
                                collection_id: collection_id.to_owned(),
                                doc_id: doc_id.clone(),
                                present,
                            });
                        }
                    }
                }
                let entries = self.op_entries(library_id, ops);
                self.record_op_entries(&entries)?;
                self.append_then_commit(&entries)
            })();
        if result.is_err() && !self.store.connection().is_autocommit() {
            self.store.rollback()?;
        }
        result
    }

    /// Links (or unlinks) two documents as related, both ways.
    pub fn set_item_relation(&mut self, doc_a: &str, doc_b: &str, present: bool) -> Result<()> {
        if doc_a == doc_b {
            return Err(AppError::InvalidInput(
                "an item cannot be related to itself".into(),
            ));
        }
        let a = self
            .store
            .get_document(doc_a)?
            .ok_or_else(|| AppError::NotFound(format!("document {doc_a}")))?;
        self.append_op(
            &a.library_id,
            OpPayload::SetItemRelation {
                doc_a: doc_a.to_string(),
                doc_b: doc_b.to_string(),
                present,
            },
        )
    }

    /// Documents in the trash, most recently deleted first.
    pub fn list_trashed_documents(&self, library_id: &str) -> Result<Vec<TrashedDocument>> {
        let mut out = Vec::new();
        for id in self.store.list_trashed_document_ids(library_id)? {
            if let Some(doc) = self.store.get_document(&id)? {
                let deleted_at_ms = doc.deleted_hlc.as_deref().map_or(0, hlc_wall_ms);
                out.push(TrashedDocument {
                    document: doc,
                    deleted_at_ms,
                });
            }
        }
        Ok(out)
    }

    /// Takes a document out of the trash and back into the library.
    pub fn restore_document(&mut self, doc_id: &str) -> Result<Document> {
        let mut doc = self
            .store
            .get_document(doc_id)?
            .ok_or_else(|| AppError::NotFound(format!("document {doc_id}")))?;
        if doc.deleted_hlc.is_none() {
            return Ok(doc);
        }
        doc.deleted_hlc = None;
        doc.modified_at_ms = now_ms();
        self.store.upsert_document(&doc).map_err(|e| {
            match e {
            folio_store::StoreError::Sqlite(rusqlite_err)
                if rusqlite_err.to_string().contains("UNIQUE") =>
            {
                AppError::InvalidInput(
                    "the same file is already in the library again, so this copy cannot be restored"
                        .into(),
                )
            }
            other => AppError::Store(other),
        }
        })?;
        let _ = self.index_document_for_search(&doc, &doc.abstract_text);
        self.append_op(
            &doc.library_id,
            OpPayload::UpsertDocument(Box::new(doc.clone())),
        )?;
        Ok(doc)
    }

    /// Deletes a trashed document for good. Refuses a document that is not in the trash.
    pub fn purge_document(&mut self, doc_id: &str) -> Result<bool> {
        let Some(doc) = self.store.get_document(doc_id)? else {
            return Ok(false);
        };
        if doc.deleted_hlc.is_none() {
            return Err(AppError::InvalidInput(
                "move the item to the trash before deleting it permanently".into(),
            ));
        }
        // The item's files (primary and stored attachments) go too, each one only when no
        // other record still uses it. Linked files on disk are never deleted.
        let blobs = self.document_blob_keys(doc_id)?;
        self.append_op(
            &doc.library_id,
            OpPayload::PurgeDocument {
                doc_id: doc_id.to_string(),
            },
        )?;
        let gone = self.store.get_document(doc_id)?.is_none();
        if gone {
            self.remove_unused_blobs(&blobs)?;
        }
        Ok(gone)
    }

    /// Empties the trash: every trashed document and collection, or only those deleted before
    /// `older_than_ms` (the auto-empty rule). Returns (documents, collections) removed.
    pub fn empty_trash(
        &mut self,
        library_id: &str,
        older_than_ms: Option<i64>,
    ) -> Result<(usize, usize)> {
        let old_enough = |hlc: &str| older_than_ms.is_none_or(|cut| hlc_wall_ms(hlc) < cut);
        let mut docs = 0;
        for t in self.list_trashed_documents(library_id)? {
            if t.document.deleted_hlc.as_deref().is_some_and(old_enough)
                && self.purge_document(&t.document.id)?
            {
                docs += 1;
            }
        }
        // Attachments removed from items that stay in the library.
        for a in self.store.list_library_attachments(library_id)? {
            if a.deleted_hlc.as_deref().is_some_and(old_enough) {
                self.purge_attachment(&a.id)?;
            }
        }
        let collection_ids = self
            .store
            .list_collections(library_id)?
            .into_iter()
            .filter(|c| c.deleted_hlc.as_deref().is_some_and(old_enough))
            .map(|c| c.id)
            .collect();
        let cols = self.purge_trashed_collections(library_id, collection_ids, older_than_ms)?;
        Ok((docs, cols))
    }

    /// Saves structured item data (CSL-JSON: item type, creators with roles, full date, the
    /// type-specific fields) with the display fields derived from it, and syncs the record.
    pub fn update_document_csl(
        &mut self,
        doc_id: &str,
        csl_json: serde_json::Value,
        authors_display: &str,
        year: Option<i32>,
        venue: &str,
    ) -> Result<Document> {
        if !csl_json.is_object() {
            return Err(AppError::InvalidInput(
                "the item data must be a CSL-JSON object".into(),
            ));
        }
        let mut doc = self
            .store
            .get_document(doc_id)?
            .ok_or_else(|| AppError::NotFound(format!("document {doc_id}")))?;
        doc.csl_json = csl_json;
        doc.authors_display = authors_display.trim().to_string();
        doc.year = year;
        doc.venue = venue.trim().to_string();
        doc.modified_at_ms = now_ms();
        self.store.upsert_document(&doc)?;
        let _ = self.index_document_for_search(&doc, &doc.abstract_text);
        self.append_op(
            &doc.library_id,
            OpPayload::UpsertDocument(Box::new(doc.clone())),
        )?;
        Ok(doc)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn engine() -> (tempfile::TempDir, StudioEngine, String) {
        let dir = tempfile::tempdir().unwrap();
        let mut engine = StudioEngine::open(dir.path()).unwrap();
        let lib = engine.ensure_default_library().unwrap().id;
        (dir, engine, lib)
    }

    fn vanilla(engine: &mut StudioEngine, lib: &str, title: &str) -> String {
        engine
            .create_vanilla_reference_with_abstract(
                lib,
                title,
                "Doe, Jane",
                Some(2020),
                "",
                None,
                "",
                None,
            )
            .unwrap()
            .id
    }

    #[test]
    fn citation_export_snapshot_includes_older_records_and_only_its_library() {
        let (_dir, mut e, library) = engine();
        let other = e.create_library("Another library", "").unwrap().id;
        let other_doc = vanilla(&mut e, &other, "Outside this export");
        let section = e.create_collection(&library, None, "Thesis").unwrap();
        let mut older = Document::new_minimal(&library, DocKind::Vanilla, "First paper");
        older.added_at_ms = 1;
        e.store().upsert_document(&older).unwrap();
        e.store()
            .add_document_tag(&library, &older.id, "thesis", TagKind::Manual, 1.0)
            .unwrap();
        e.set_collection_membership(&section.id, std::slice::from_ref(&older.id), true)
            .unwrap();
        for i in 0..502 {
            let mut doc = Document::new_minimal(&library, DocKind::Vanilla, format!("Paper {i}"));
            doc.added_at_ms = 2;
            e.store().upsert_document(&doc).unwrap();
        }
        let discarded = vanilla(&mut e, &library, "Trashed record");
        e.soft_delete_document(&discarded).unwrap();

        let snapshot = e.citation_export_snapshot(&library).unwrap();
        assert_eq!(snapshot.library_id, library);
        assert_eq!(snapshot.documents.len(), 503);
        assert!(
            snapshot
                .documents
                .iter()
                .all(|row| row.document.library_id == library)
        );
        let last = snapshot.documents.last().unwrap();
        assert_eq!(last.document.id, older.id);
        assert_eq!(last.tags, vec![("thesis".into(), TagKind::Manual, 1.0)]);
        assert_eq!(snapshot.memberships, vec![(section.id, older.id)]);
        assert_eq!(
            e.citation_export_snapshot(&other).unwrap().documents[0]
                .document
                .id,
            other_doc
        );
        assert!(e.citation_export_snapshot("missing-library").is_err());

        let bib = e.export_library_bibtex(&library).unwrap();
        assert_eq!(
            bib.lines().filter(|line| line.starts_with('@')).count(),
            503
        );
        assert!(bib.contains("First paper"));
        let ris = e.export_library_ris(&library).unwrap();
        assert_eq!(
            ris.lines()
                .filter(|line| line.starts_with("TY  - "))
                .count(),
            503
        );
        assert!(ris.contains("First paper"));
        assert!(!ris.contains("Trashed record") && !ris.contains("Outside this export"));
    }

    #[test]
    fn nested_collections_create_move_and_refuse_cycles() {
        let (_d, mut e, lib) = engine();
        let a = e.create_collection(&lib, None, "Theory").unwrap();
        let b = e.create_collection(&lib, Some(&a.id), "Trust").unwrap();
        let c = e.create_collection(&lib, Some(&b.id), "Repair").unwrap();
        assert!(e.create_collection(&lib, None, "  ").is_err());
        assert!(e.move_collection(&a.id, Some(&c.id), None).is_err());
        assert!(e.move_collection(&a.id, Some(&a.id), None).is_err());
        let moved = e.move_collection(&c.id, None, Some(5)).unwrap();
        assert_eq!(moved.parent_id, None);
        assert_eq!(moved.sort_order, 5);
        let renamed = e.rename_collection(&b.id, "Trust repair").unwrap();
        assert_eq!(renamed.name, "Trust repair");
        assert_eq!(e.library_model_state(&lib).unwrap().collections.len(), 3);
    }

    #[test]
    fn membership_relations_and_trash_round_trip() {
        let (_d, mut e, lib) = engine();
        let d1 = vanilla(&mut e, &lib, "One");
        let d2 = vanilla(&mut e, &lib, "Two");
        let top = e.create_collection(&lib, None, "Top").unwrap();
        let sub = e.create_collection(&lib, Some(&top.id), "Sub").unwrap();
        assert_eq!(
            e.set_collection_membership(&sub.id, &[d1.clone(), d2.clone()], true)
                .unwrap(),
            2
        );
        assert_eq!(
            e.set_collection_membership(&sub.id, std::slice::from_ref(&d1), true)
                .unwrap(),
            0
        );
        assert_eq!(
            e.set_collection_membership(&sub.id, std::slice::from_ref(&d2), false)
                .unwrap(),
            1
        );
        e.set_item_relation(&d2, &d1, true).unwrap();
        assert!(e.set_item_relation(&d1, &d1, true).is_err());
        let st = e.library_model_state(&lib).unwrap();
        assert_eq!(st.memberships, vec![(sub.id.clone(), d1.clone())]);
        assert_eq!(st.relations.len(), 1);

        // Trashing the parent trashes the child; restoring the child restores the parent.
        assert_eq!(e.trash_collection(&top.id).unwrap(), 2);
        assert_eq!(e.restore_collection(&sub.id).unwrap(), 2);
        assert!(e.purge_collection(&top.id).is_err());

        e.soft_delete_document(&d1).unwrap();
        let trash = e.list_trashed_documents(&lib).unwrap();
        assert_eq!(trash.len(), 1);
        assert!(trash[0].deleted_at_ms > 0);
        let back = e.restore_document(&d1).unwrap();
        assert!(back.deleted_hlc.is_none());
        assert!(e.purge_document(&d1).is_err());

        e.soft_delete_document(&d1).unwrap();
        e.trash_collection(&top.id).unwrap();
        // Auto-empty with a cut-off in the past removes nothing; a full empty removes all.
        assert_eq!(e.empty_trash(&lib, Some(1)).unwrap(), (0, 0));
        assert_eq!(e.empty_trash(&lib, None).unwrap(), (1, 2));
        assert!(e.list_trashed_documents(&lib).unwrap().is_empty());
        let st = e.library_model_state(&lib).unwrap();
        assert!(st.collections.is_empty() && st.memberships.is_empty() && st.relations.is_empty());
    }

    #[test]
    fn a_collection_purge_can_retry_after_its_log_append_fails() {
        let (_dir, mut engine, lib) = engine();
        let collection = engine.create_collection(&lib, None, "Reading").unwrap();
        let paper = vanilla(&mut engine, &lib, "Filed");
        engine
            .set_collection_membership(&collection.id, std::slice::from_ref(&paper), true)
            .unwrap();
        engine.trash_collection(&collection.id).unwrap();

        let log = engine.ops.ext_log_path(engine.clock.device_id());
        let backup = log.with_extension("backup");
        std::fs::rename(&log, &backup).unwrap();
        std::fs::create_dir(&log).unwrap();
        assert!(engine.purge_collection(&collection.id).is_err());
        let state = engine.library_model_state(&lib).unwrap();
        assert!(state.collections[0].deleted_hlc.is_some());
        assert_eq!(
            state.memberships,
            vec![(collection.id.clone(), paper.clone())]
        );

        std::fs::remove_dir(&log).unwrap();
        std::fs::rename(&backup, &log).unwrap();
        assert_eq!(engine.purge_collection(&collection.id).unwrap(), 1);
        assert!(
            engine
                .store
                .get_collection(&collection.id)
                .unwrap()
                .is_none()
        );
        assert!(engine.store.get_document(&paper).unwrap().is_some());
    }

    #[test]
    fn auto_empty_keeps_a_younger_trashed_child_and_its_membership() {
        let (_dir, mut engine, lib) = engine();
        let parent = engine.create_collection(&lib, None, "Parent").unwrap();
        let child = engine
            .create_collection(&lib, Some(&parent.id), "Child")
            .unwrap();
        let paper = vanilla(&mut engine, &lib, "Filed");
        engine
            .set_collection_membership(&child.id, std::slice::from_ref(&paper), true)
            .unwrap();

        for (mut collection, wall_ms) in [(parent.clone(), 1), (child.clone(), 3)] {
            collection.deleted_hlc = Some(format!("{wall_ms:016x}-0000-DEV"));
            let hlc = engine.clock.tick().to_sortable_string();
            engine
                .store
                .apply_collection_upsert(&collection.changing(&[Collection::FIELD_TRASH]), &hlc)
                .unwrap();
        }

        assert_eq!(engine.empty_trash(&lib, Some(2)).unwrap(), (0, 1));
        assert!(engine.store.get_collection(&parent.id).unwrap().is_none());
        assert_eq!(engine.restore_collection(&child.id).unwrap(), 1);
        let state = engine.library_model_state(&lib).unwrap();
        assert_eq!(state.collections.len(), 1);
        assert_eq!(state.collections[0].id, child.id);
        assert_eq!(state.collections[0].parent_id, None);
        assert_eq!(state.memberships, vec![(child.id, paper)]);
    }

    #[test]
    fn csl_update_keeps_display_fields_in_sync() {
        let (_d, mut e, lib) = engine();
        let d = vanilla(&mut e, &lib, "Book");
        let csl = serde_json::json!({"type": "book", "author": [{"family": "Roe", "given": "Ann"}],
            "editor": [{"family": "Poe", "given": "Ed"}], "issued": {"date-parts": [[2019, 4]]}});
        let doc = e
            .update_document_csl(&d, csl.clone(), "Roe, Ann", Some(2019), "Press")
            .unwrap();
        assert_eq!(doc.csl_json, csl);
        assert_eq!(doc.year, Some(2019));
        assert!(
            e.update_document_csl(&d, serde_json::json!([1]), "", None, "")
                .is_err()
        );
        // The bibliography exporters write the structured item data.
        let bib = e.export_library_bibtex(&lib).unwrap();
        assert!(bib.contains("@book{"), "{bib}");
        assert!(bib.contains("author = {Roe, Ann}"), "{bib}");
        let ris = e.export_library_ris(&lib).unwrap();
        assert!(
            ris.contains("TY  - BOOK") && ris.contains("AU  - Roe, Ann"),
            "{ris}"
        );
    }

    #[test]
    fn exports_follow_edits_to_the_flat_fields() {
        let (_d, mut e, lib) = engine();
        let d = vanilla(&mut e, &lib, "Old title");
        let csl = serde_json::json!({"type": "chapter", "title": "Old title",
            "author": [{"family": "Doe", "given": "Jane"}],
            "editor": [{"family": "Poe", "given": "Ed"}],
            "issued": {"date-parts": [[2020, 6, 1]]}, "container-title": "The book",
            "publisher": "Press", "page": "3-9"});
        e.update_document_csl(&d, csl, "Doe, Jane", Some(2020), "The book")
            .unwrap();
        // The usual edit path (item pane, metadata lookup) changes the flat fields only.
        let doc = e
            .update_document_bibliographic_fields(
                &d,
                "Corrected title",
                "Doe, Jane; Roe, Ann",
                Some(2021),
                "The book",
                Some("10.1000/fixed".into()),
                Some("doe2021".into()),
                "",
                None,
            )
            .unwrap();
        assert_eq!(
            doc.csl_json["title"], "Corrected title",
            "item data patched"
        );
        assert_eq!(
            doc.csl_json["editor"],
            serde_json::json!([{"family": "Poe", "given": "Ed"}])
        );
        let bib = e.export_library_bibtex(&lib).unwrap();
        for want in [
            "@incollection{doe2021,",
            "title = {Corrected title}",
            "author = {Doe, Jane and Roe, Ann}",
            "editor = {Poe, Ed}",
            "booktitle = {The book}",
            "publisher = {Press}",
            "pages = {3--9}",
            "doi = {10.1000/fixed}",
            "year = {2021}",
        ] {
            assert!(bib.contains(want), "{want} missing in\n{bib}");
        }
        assert!(!bib.contains("Old title"), "{bib}");
        let ris = e.export_library_ris(&lib).unwrap();
        for want in [
            "TY  - CHAP",
            "TI  - Corrected title",
            "A2  - Poe, Ed",
            "DO  - 10.1000/fixed",
            "PY  - 2021",
        ] {
            assert!(ris.contains(want), "{want} missing in\n{ris}");
        }
    }

    #[test]
    fn an_edited_book_exports_its_editors_and_book_fields() {
        let (_d, mut e, lib) = engine();
        let d = vanilla(&mut e, &lib, "Edited volume");
        let csl = serde_json::json!({"type": "book", "title": "Edited volume",
            "editor": [{"family": "Poe", "given": "Ed"}],
            "translator": [{"family": "Tran", "given": "Sue"}],
            "container-author": [{"family": "Roe", "given": "Ann"}],
            "publisher": "Press", "publisher-place": "Oslo", "edition": "3",
            "ISBN": "978-3-16-148410-0", "issued": {"date-parts": [[2018, 2]]}});
        e.update_document_csl(&d, csl, "Poe, Ed", Some(2018), "Press")
            .unwrap();
        let bib = e.export_library_bibtex(&lib).unwrap();
        for want in [
            "@book{",
            "editor = {Poe, Ed}",
            "translator = {Tran, Sue}",
            "bookauthor = {Roe, Ann}",
            "publisher = {Press}",
            "address = {Oslo}",
            "edition = {3}",
            "isbn = {978-3-16-148410-0}",
            "date = {2018-02}",
        ] {
            assert!(bib.contains(want), "{want} missing in\n{bib}");
        }
        assert!(!bib.contains("  author = "), "no authors invented: {bib}");
        let ris = e.export_library_ris(&lib).unwrap();
        for want in [
            "A2  - Poe, Ed",
            "A4  - Tran, Sue",
            "PB  - Press",
            "CY  - Oslo",
            "SN  - 978-3-16-148410-0",
            "DA  - 2018-02",
        ] {
            assert!(ris.contains(want), "{want} missing in\n{ris}");
        }
    }

    #[test]
    fn an_unreadable_deletion_time_is_never_old_enough_to_purge() {
        let now = now_ms();
        assert!(hlc_wall_ms("garbage") >= now);
        assert!(hlc_wall_ms("") >= now);
        let h = folio_model::HlcTimestamp::new(1_000, 0, "D").to_sortable_string();
        assert_eq!(hlc_wall_ms(&h), 1_000);
    }

    #[test]
    fn library_marks_round_trip_and_validate() {
        let (_d, mut e, lib) = engine();
        let pubs = folio_model::LIBRARY_MARK_MY_PUBLICATION;
        let nd = folio_model::LIBRARY_MARK_NOT_DUPLICATE;
        assert_eq!(
            e.set_library_marks(&lib, pubs, &["d1".into(), "d1".into()], true)
                .unwrap(),
            1
        );
        assert_eq!(
            e.set_library_marks(&lib, pubs, &["d1".into()], true)
                .unwrap(),
            0
        );
        assert_eq!(
            e.set_library_marks(&lib, nd, &["b|a".into()], true)
                .unwrap(),
            1
        );
        assert!(
            e.set_library_marks(&lib, nd, &["a|a".into()], true)
                .is_err()
        );
        assert!(e.set_library_marks(&lib, nd, &["a".into()], true).is_err());
        assert!(
            e.set_library_marks(&lib, "other", &["a".into()], true)
                .is_err()
        );
        let st = e.library_model_state(&lib).unwrap();
        assert_eq!(
            st.marks,
            vec![
                (pubs.to_string(), "d1".to_string()),
                (nd.to_string(), "a|b".to_string())
            ]
        );
        assert_eq!(
            e.set_library_marks(&lib, nd, &["a|b".into()], false)
                .unwrap(),
            1
        );
        assert_eq!(e.library_model_state(&lib).unwrap().marks.len(), 1);
    }

    #[test]
    fn a_rename_does_not_undo_a_trash_or_move() {
        let (_d, mut e, lib) = engine();
        let a = e.create_collection(&lib, None, "A").unwrap();
        let p = e.create_collection(&lib, None, "P").unwrap();
        // The rename op carries the record as it was before the move and trash.
        let stale = e.store.get_collection(&a.id).unwrap().unwrap();
        e.move_collection(&a.id, Some(&p.id), None).unwrap();
        e.trash_collection(&a.id).unwrap();
        let mut renamed = stale.changing(&[Collection::FIELD_NAME]);
        renamed.name = "A renamed".into();
        e.append_op(&lib, OpPayload::UpsertCollection(Box::new(renamed)))
            .unwrap();
        let c = e.store.get_collection(&a.id).unwrap().unwrap();
        assert_eq!(c.name, "A renamed");
        assert_eq!(c.parent_id.as_deref(), Some(p.id.as_str()));
        assert!(c.deleted_hlc.is_some());
    }

    #[test]
    fn only_records_of_the_library_are_present() {
        let (_d, mut e, lib) = engine();
        let here = vanilla(&mut e, &lib, "Here");
        let other_lib = e.create_library("Other", "").unwrap().id;
        let there = vanilla(&mut e, &other_lib, "There");
        let ids = vec![
            there.clone(),
            here.clone(),
            "missing".to_string(),
            here.clone(),
        ];
        assert_eq!(e.library_records_present(&lib, &ids).unwrap(), vec![here]);
        assert_eq!(
            e.library_records_present(&other_lib, &ids).unwrap(),
            vec![there]
        );
    }
}
