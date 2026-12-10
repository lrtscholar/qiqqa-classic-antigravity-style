//! Library organisation: nested collections, collection membership, two-way related items, and
//! the trash (listing, restoring and purging soft-deleted documents).
//!
//! Every change carries the HLC of the op that made it. A change is applied only when its HLC is
//! newer than the one already stored, so ops replayed from other devices in any order converge
//! (last writer wins per collection field, membership pair and relation pair).
//! Permanent collection deletion retires the collection's ID across all devices.

use super::*;

/// Orders a related-items pair so (a, b) and (b, a) are one row.
pub fn relation_key<'a>(a: &'a str, b: &'a str) -> (&'a str, &'a str) {
    if a <= b { (a, b) } else { (b, a) }
}

fn row_to_collection(r: &rusqlite::Row<'_>) -> rusqlite::Result<Collection> {
    Ok(Collection {
        id: r.get(0)?,
        library_id: r.get(1)?,
        parent_id: r.get(2)?,
        name: r.get(3)?,
        sort_order: r.get(4)?,
        created_at_ms: r.get(5)?,
        modified_at_ms: r.get(6)?,
        deleted_hlc: r.get(7)?,
        changed: Vec::new(),
    })
}

const COLLECTION_COLS: &str =
    "id, library_id, parent_id, name, sort_order, created_at_ms, modified_at_ms, deleted_hlc";

impl StudioStore {
    /// Reuses an enclosing transaction, such as the Zotero import's transaction.
    fn collection_write_transaction(&self) -> Result<Option<rusqlite::Transaction<'_>>> {
        self.conn
            .is_autocommit()
            .then(|| {
                rusqlite::Transaction::new_unchecked(
                    &self.conn,
                    rusqlite::TransactionBehavior::Immediate,
                )
            })
            .transpose()
            .map_err(Into::into)
    }

    /// Applies a collection change field by field: each of name, place (parent and position)
    /// and trash state is last-writer-wins on its own clock, and a change only touches the
    /// fields it sets ([`Collection::changed`]). Returns whether any field changed.
    pub fn apply_collection_upsert(&self, c: &Collection, hlc: &str) -> Result<bool> {
        let tx = self.collection_write_transaction()?;
        if self.collection_is_purged(&c.id)? {
            return Ok(false);
        }
        let row: Option<(Collection, String)> = self
            .conn
            .query_row(
                &format!("SELECT {COLLECTION_COLS}, hlc FROM collections WHERE id = ?1"),
                params![c.id],
                |r| Ok((row_to_collection(r)?, r.get::<_, String>(8)?)),
            )
            .optional()?;
        let clocks = self.collection_field_clocks(&c.id)?;
        let clock_of = |f: &str| -> String {
            clocks
                .get(f)
                .cloned()
                .or_else(|| row.as_ref().map(|(_, h)| h.clone()))
                .unwrap_or_default()
        };
        let wins: Vec<&str> = Collection::FIELDS
            .into_iter()
            .filter(|f| c.sets(f) && hlc > clock_of(f).as_str())
            .collect();
        if wins.is_empty() {
            return Ok(false);
        }
        let (mut next, row_hlc) = match &row {
            Some((cur, h)) => (cur.clone(), h.clone().max(hlc.to_string())),
            None => (c.clone(), hlc.to_string()),
        };
        for f in &wins {
            match *f {
                Collection::FIELD_NAME => next.name = c.name.clone(),
                Collection::FIELD_PARENT => {
                    next.parent_id = c.parent_id.clone();
                    next.sort_order = c.sort_order;
                }
                _ => next.deleted_hlc = c.deleted_hlc.clone(),
            }
        }
        next.modified_at_ms = next.modified_at_ms.max(c.modified_at_ms);
        self.conn.execute(
            "INSERT INTO collections (id, library_id, parent_id, name, sort_order, created_at_ms,
                                      modified_at_ms, deleted_hlc, hlc)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
             ON CONFLICT(id) DO UPDATE SET
                parent_id = excluded.parent_id,
                name = excluded.name,
                sort_order = excluded.sort_order,
                modified_at_ms = excluded.modified_at_ms,
                deleted_hlc = excluded.deleted_hlc,
                hlc = excluded.hlc",
            params![
                next.id,
                next.library_id,
                next.parent_id,
                next.name,
                next.sort_order,
                next.created_at_ms,
                next.modified_at_ms,
                next.deleted_hlc,
                row_hlc
            ],
        )?;
        // Every field gets its own clock row now, so the row clock moving on can't make an
        // untouched field look newer than it is.
        for f in Collection::FIELDS {
            let h = if wins.contains(&f) {
                hlc.to_string()
            } else if row.is_some() {
                clock_of(f)
            } else {
                String::new()
            };
            self.conn.execute(
                "INSERT INTO collection_field_clock (collection_id, field, hlc) VALUES (?1, ?2, ?3)
                 ON CONFLICT(collection_id, field) DO UPDATE SET hlc = excluded.hlc",
                params![c.id, f, h],
            )?;
        }
        if let Some(tx) = tx {
            tx.commit()?;
        }
        Ok(true)
    }

    fn collection_field_clocks(
        &self,
        collection_id: &str,
    ) -> Result<std::collections::HashMap<String, String>> {
        let mut stmt = self
            .conn
            .prepare("SELECT field, hlc FROM collection_field_clock WHERE collection_id = ?1")?;
        let rows = stmt.query_map(params![collection_id], |r| Ok((r.get(0)?, r.get(1)?)))?;
        rows.collect::<std::result::Result<_, _>>()
            .map_err(Into::into)
    }

    /// The HLC of the last change to a collection's place (its parent), for cutting loops.
    fn collection_parent_clock(&self, collection_id: &str) -> Result<String> {
        Ok(self
            .conn
            .query_row(
                "SELECT COALESCE(
                    (SELECT hlc FROM collection_field_clock WHERE collection_id = ?1 AND field = 'parent'),
                    (SELECT hlc FROM collections WHERE id = ?1), '')",
                params![collection_id],
                |r| r.get(0),
            )
            .optional()?
            .unwrap_or_default())
    }

    /// Whether this stable collection ID was permanently deleted.
    pub fn collection_is_purged(&self, id: &str) -> Result<bool> {
        Ok(self.conn.query_row(
            "SELECT EXISTS (SELECT 1 FROM purged_collections WHERE collection_id = ?1)",
            params![id],
            |r| r.get(0),
        )?)
    }

    pub fn get_collection(&self, id: &str) -> Result<Option<Collection>> {
        self.conn
            .query_row(
                &format!("SELECT {COLLECTION_COLS} FROM collections WHERE id = ?1"),
                params![id],
                row_to_collection,
            )
            .optional()
            .map_err(Into::into)
    }

    /// Every collection of a library, trashed ones included (the caller filters).
    ///
    /// Two devices can each move a collection under the other at the same time; both moves
    /// win their own last-writer-wins, which leaves a loop. Loops are cut here, the same way on
    /// every device: in each loop, the collection whose place changed last (by HLC; then the
    /// larger id) goes to the top level. Every reader (the tree, trashing a subtree, "show items
    /// from subcollections") sees the cut tree.
    pub fn list_collections(&self, library_id: &str) -> Result<Vec<Collection>> {
        let mut stmt = self.conn.prepare(&format!(
            "SELECT {COLLECTION_COLS} FROM collections WHERE library_id = ?1
             ORDER BY sort_order ASC, name COLLATE NOCASE ASC"
        ))?;
        let rows = stmt.query_map(params![library_id], row_to_collection)?;
        let mut cols = rows.collect::<std::result::Result<Vec<_>, _>>()?;
        let ids: std::collections::HashSet<_> = cols.iter().map(|c| c.id.clone()).collect();
        for c in &mut cols {
            if c.parent_id.as_ref().is_some_and(|id| !ids.contains(id)) {
                c.parent_id = None;
            }
        }
        while let Some(cycle) = find_parent_cycle(&cols) {
            let mut victim: Option<(String, String)> = None;
            for id in cycle {
                let clock = self.collection_parent_clock(&id)?;
                if victim
                    .as_ref()
                    .is_none_or(|(vc, vid)| (&clock, &id) > (vc, vid))
                {
                    victim = Some((clock, id));
                }
            }
            let Some((_, vid)) = victim else { break };
            if let Some(c) = cols.iter_mut().find(|c| c.id == vid) {
                c.parent_id = None;
            }
        }
        Ok(cols)
    }

    /// Puts a document in (or takes it out of) a collection if `hlc` is newer than the last change.
    pub fn apply_collection_membership(
        &self,
        collection_id: &str,
        doc_id: &str,
        present: bool,
        hlc: &str,
    ) -> Result<bool> {
        let n = self.conn.execute(
            "INSERT INTO collection_items (collection_id, doc_id, present, hlc)
             SELECT ?1, ?2, ?3, ?4 WHERE NOT EXISTS
                 (SELECT 1 FROM purged_collections WHERE collection_id = ?1)
             ON CONFLICT(collection_id, doc_id) DO UPDATE SET present = excluded.present, hlc = excluded.hlc
             WHERE excluded.hlc > collection_items.hlc",
            params![collection_id, doc_id, i32::from(present), hlc],
        )?;
        Ok(n > 0)
    }

    /// (collection id, document id) for every current membership in a library's collections.
    pub fn list_collection_memberships(&self, library_id: &str) -> Result<Vec<(String, String)>> {
        let mut stmt = self.conn.prepare(
            "SELECT ci.collection_id, ci.doc_id FROM collection_items ci
             JOIN collections c ON c.id = ci.collection_id
             WHERE c.library_id = ?1 AND ci.present = 1
             ORDER BY ci.collection_id, ci.doc_id",
        )?;
        let rows = stmt.query_map(params![library_id], |r| Ok((r.get(0)?, r.get(1)?)))?;
        rows.collect::<std::result::Result<Vec<_>, _>>()
            .map_err(Into::into)
    }

    /// Adds or removes a two-way related link if `hlc` is newer than the last change to the pair.
    pub fn apply_item_relation(&self, a: &str, b: &str, present: bool, hlc: &str) -> Result<bool> {
        if a == b {
            return Ok(false);
        }
        let (x, y) = relation_key(a, b);
        let n = self.conn.execute(
            "INSERT INTO item_relations (doc_a, doc_b, present, hlc) VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(doc_a, doc_b) DO UPDATE SET present = excluded.present, hlc = excluded.hlc
             WHERE excluded.hlc > item_relations.hlc",
            params![x, y, i32::from(present), hlc],
        )?;
        Ok(n > 0)
    }

    /// Current related pairs whose first document belongs to the library.
    pub fn list_item_relations(&self, library_id: &str) -> Result<Vec<(String, String)>> {
        let mut stmt = self.conn.prepare(
            "SELECT r.doc_a, r.doc_b FROM item_relations r
             WHERE r.present = 1 AND (
                EXISTS (SELECT 1 FROM documents d WHERE d.id = r.doc_a AND d.library_id = ?1) OR
                EXISTS (SELECT 1 FROM documents d WHERE d.id = r.doc_b AND d.library_id = ?1))
             ORDER BY r.doc_a, r.doc_b",
        )?;
        let rows = stmt.query_map(params![library_id], |r| Ok((r.get(0)?, r.get(1)?)))?;
        rows.collect::<std::result::Result<Vec<_>, _>>()
            .map_err(Into::into)
    }

    /// Ids of the library's soft-deleted documents, most recently deleted first.
    pub fn list_trashed_document_ids(&self, library_id: &str) -> Result<Vec<String>> {
        let mut stmt = self.conn.prepare(
            "SELECT id FROM documents WHERE library_id = ?1 AND deleted_hlc IS NOT NULL
             ORDER BY deleted_hlc DESC",
        )?;
        let rows = stmt.query_map(params![library_id], |r| r.get(0))?;
        rows.collect::<std::result::Result<Vec<_>, _>>()
            .map_err(Into::into)
    }

    /// Removes a document for good, with its annotations, tags, memberships, relations and
    /// extra attachments. Returns whether a row was deleted. Files in the content store are left
    /// to the engine, which removes each one no other record still uses.
    pub fn purge_document(&self, doc_id: &str) -> Result<bool> {
        self.conn
            .execute("DELETE FROM attachments WHERE doc_id = ?1", params![doc_id])?;
        self.conn
            .execute("DELETE FROM anchors WHERE target_id = ?1", params![doc_id])?;
        self.conn.execute(
            "DELETE FROM collection_items WHERE doc_id = ?1",
            params![doc_id],
        )?;
        self.conn.execute(
            "DELETE FROM item_relations WHERE doc_a = ?1 OR doc_b = ?1",
            params![doc_id],
        )?;
        self.conn.execute(
            "DELETE FROM tag_membership_clock WHERE doc_id = ?1",
            params![doc_id],
        )?;
        self.conn.execute(
            "DELETE FROM document_clock WHERE doc_id = ?1",
            params![doc_id],
        )?;
        self.conn.execute(
            "DELETE FROM document_content_clock WHERE doc_id = ?1",
            params![doc_id],
        )?;
        self.conn.execute(
            "DELETE FROM document_pending_trash WHERE doc_id = ?1",
            params![doc_id],
        )?;
        let n = self
            .conn
            .execute("DELETE FROM documents WHERE id = ?1", params![doc_id])?;
        Ok(n > 0)
    }

    /// Records that a document was deleted for good at `hlc` (kept if a newer purge is stored).
    pub fn record_document_purge(&self, doc_id: &str, hlc: &str) -> Result<()> {
        self.conn.execute(
            "INSERT INTO purged_documents (doc_id, hlc) VALUES (?1, ?2)
             ON CONFLICT(doc_id) DO UPDATE SET hlc = excluded.hlc WHERE excluded.hlc > purged_documents.hlc",
            params![doc_id, hlc],
        )?;
        Ok(())
    }

    /// The HLC at which the document was deleted for good, if it was.
    pub fn document_purge_hlc(&self, doc_id: &str) -> Result<Option<String>> {
        Ok(self
            .conn
            .query_row(
                "SELECT hlc FROM purged_documents WHERE doc_id = ?1",
                params![doc_id],
                |r| r.get(0),
            )
            .optional()?)
    }

    /// Records a synced change to a document's record (edit, trash, restore) at `hlc`.
    pub fn record_document_change(&self, doc_id: &str, hlc: &str) -> Result<()> {
        self.conn.execute(
            "INSERT INTO document_clock (doc_id, hlc) VALUES (?1, ?2)
             ON CONFLICT(doc_id) DO UPDATE SET hlc = excluded.hlc WHERE excluded.hlc > document_clock.hlc",
            params![doc_id, hlc],
        )?;
        Ok(())
    }

    /// The newest HLC of a synced change to the document's record (None for records this
    /// build has not seen change through the op-log).
    pub fn document_change_hlc(&self, doc_id: &str) -> Result<Option<String>> {
        Ok(self
            .conn
            .query_row(
                "SELECT hlc FROM document_clock WHERE doc_id = ?1",
                params![doc_id],
                |r| r.get(0),
            )
            .optional()?)
    }

    /// Records a synced edit of the document's content (an upsert) at `hlc`.
    pub fn record_document_content_change(&self, doc_id: &str, hlc: &str) -> Result<()> {
        self.conn.execute(
            "INSERT INTO document_content_clock (doc_id, hlc) VALUES (?1, ?2)
             ON CONFLICT(doc_id) DO UPDATE SET hlc = excluded.hlc WHERE excluded.hlc > document_content_clock.hlc",
            params![doc_id, hlc],
        )?;
        Ok(())
    }

    /// The newest HLC of a synced edit of the document's content (None when unknown).
    pub fn document_content_hlc(&self, doc_id: &str) -> Result<Option<String>> {
        Ok(self
            .conn
            .query_row(
                "SELECT hlc FROM document_content_clock WHERE doc_id = ?1",
                params![doc_id],
                |r| r.get(0),
            )
            .optional()?)
    }

    /// Keeps a move to the trash at `hlc` for a record that is not here yet (the newest kept).
    pub fn record_pending_trash(&self, doc_id: &str, hlc: &str) -> Result<()> {
        self.conn.execute(
            "INSERT INTO document_pending_trash (doc_id, hlc) VALUES (?1, ?2)
             ON CONFLICT(doc_id) DO UPDATE SET hlc = excluded.hlc WHERE excluded.hlc > document_pending_trash.hlc",
            params![doc_id, hlc],
        )?;
        Ok(())
    }

    /// Takes the move to the trash kept for a record that was not here yet, if any.
    pub fn take_pending_trash(&self, doc_id: &str) -> Result<Option<String>> {
        let hlc: Option<String> = self
            .conn
            .query_row(
                "SELECT hlc FROM document_pending_trash WHERE doc_id = ?1",
                params![doc_id],
                |r| r.get(0),
            )
            .optional()?;
        if hlc.is_some() {
            self.conn.execute(
                "DELETE FROM document_pending_trash WHERE doc_id = ?1",
                params![doc_id],
            )?;
        }
        Ok(hlc)
    }

    /// Whether a purge at `hlc` removes the document here. With a known change clock it is
    /// last writer wins (a restore or edit made after the purge keeps the record, a purge made
    /// after the last change removes it); without one, only a trashed document is removed.
    pub fn purge_applies(&self, doc: &Document, hlc: &str) -> Result<bool> {
        Ok(match self.document_change_hlc(&doc.id)? {
            Some(changed) => changed.as_str() < hlc,
            None => doc.deleted_hlc.is_some(),
        })
    }

    /// Puts a mark on (or takes it off) a library key if `hlc` is newer than the last change.
    pub fn apply_library_mark(
        &self,
        library_id: &str,
        mark: &str,
        key: &str,
        present: bool,
        hlc: &str,
    ) -> Result<bool> {
        let n = self.conn.execute(
            "INSERT INTO library_marks (library_id, mark, key, present, hlc) VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(library_id, mark, key) DO UPDATE SET present = excluded.present, hlc = excluded.hlc
             WHERE excluded.hlc > library_marks.hlc",
            params![library_id, mark, key, i32::from(present), hlc],
        )?;
        Ok(n > 0)
    }

    /// (mark, key) for every mark currently on in a library.
    pub fn list_library_marks(&self, library_id: &str) -> Result<Vec<(String, String)>> {
        let mut stmt = self.conn.prepare(
            "SELECT mark, key FROM library_marks WHERE library_id = ?1 AND present = 1
             ORDER BY mark, key",
        )?;
        let rows = stmt.query_map(params![library_id], |r| Ok((r.get(0)?, r.get(1)?)))?;
        rows.collect::<std::result::Result<Vec<_>, _>>()
            .map_err(Into::into)
    }

    /// Retires a collection ID and removes its metadata and memberships atomically.
    /// Older ops are applied only when the receiver can see the collection in the trash.
    fn purge_collection(&self, collection_id: &str, confirmed_trashed: bool) -> Result<bool> {
        let tx = self.collection_write_transaction()?;
        if !confirmed_trashed {
            let trashed: bool = self.conn.query_row(
                "SELECT EXISTS (SELECT 1 FROM collections WHERE id = ?1 AND deleted_hlc IS NOT NULL)",
                params![collection_id],
                |r| r.get(0),
            )?;
            if !trashed {
                return Ok(false);
            }
        }
        self.conn.execute(
            "INSERT OR IGNORE INTO purged_collections (collection_id) VALUES (?1)",
            params![collection_id],
        )?;
        self.conn.execute(
            "DELETE FROM collection_items WHERE collection_id = ?1",
            params![collection_id],
        )?;
        self.conn.execute(
            "DELETE FROM collection_field_clock WHERE collection_id = ?1",
            params![collection_id],
        )?;
        let n = self.conn.execute(
            "DELETE FROM collections WHERE id = ?1",
            params![collection_id],
        )?;
        if let Some(tx) = tx {
            tx.commit()?;
        }
        Ok(n > 0)
    }
}

/// The ids of one parent loop among `cols` (parents that are missing end a chain), if any.
fn find_parent_cycle(cols: &[Collection]) -> Option<Vec<String>> {
    let parent: std::collections::HashMap<&str, &str> = cols
        .iter()
        .filter_map(|c| c.parent_id.as_deref().map(|p| (c.id.as_str(), p)))
        .collect();
    let mut done: std::collections::HashSet<&str> = std::collections::HashSet::new();
    for c in cols {
        let mut path: Vec<&str> = Vec::new();
        let mut at = Some(c.id.as_str());
        while let Some(id) = at {
            if done.contains(id) {
                break;
            }
            if let Some(pos) = path.iter().position(|x| *x == id) {
                return Some(path[pos..].iter().map(|s| s.to_string()).collect());
            }
            path.push(id);
            at = parent.get(id).copied();
        }
        done.extend(path);
    }
    None
}

impl StudioStore {
    /// Applies one library-organisation op (collections, membership, relations, purges) with
    /// its HLC. Used both for this device's own changes and for ops replayed from other devices,
    /// so both paths resolve conflicts the same way. Other ops are ignored.
    pub fn apply_library_model_op(
        &self,
        payload: &folio_model::OpPayload,
        hlc: &str,
    ) -> Result<()> {
        use folio_model::OpPayload as P;
        match payload {
            P::UpsertCollection(c) => {
                self.apply_collection_upsert(c, hlc)?;
            }
            P::SetCollectionMembership {
                collection_id,
                doc_id,
                present,
            } => {
                self.apply_collection_membership(collection_id, doc_id, *present, hlc)?;
            }
            P::SetItemRelation {
                doc_a,
                doc_b,
                present,
            } => {
                self.apply_item_relation(doc_a, doc_b, *present, hlc)?;
            }
            P::PurgeDocument { doc_id } => match self.get_document(doc_id)? {
                // The record hasn't arrived (or is gone already): the tombstone keeps an older
                // copy that arrives later from coming back.
                None => self.record_document_purge(doc_id, hlc)?,
                // A restore or edit made after the purge keeps the record (see purge_applies).
                Some(doc) => {
                    if self.purge_applies(&doc, hlc)? {
                        self.purge_document(doc_id)?;
                        self.record_document_purge(doc_id, hlc)?;
                    }
                }
            },

            P::PurgeCollection {
                collection_id,
                confirmed_trashed,
            } => {
                self.purge_collection(collection_id, *confirmed_trashed)?;
            }
            _ => {}
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn store_with_doc(id: &str) -> StudioStore {
        let s = StudioStore::open_in_memory().unwrap();
        let mut d = Document::new_minimal("lib", DocKind::Vanilla, "A paper");
        d.id = id.to_string();
        s.upsert_document(&d).unwrap();
        s
    }

    #[test]
    fn collection_upsert_is_last_writer_wins() {
        let s = StudioStore::open_in_memory().unwrap();
        let mut c = Collection::new("lib", None, "First");
        assert!(s.apply_collection_upsert(&c, "0002").unwrap());
        c.name = "Older".into();
        assert!(!s.apply_collection_upsert(&c, "0001").unwrap());
        assert_eq!(s.get_collection(&c.id).unwrap().unwrap().name, "First");
        c.name = "Newer".into();
        assert!(s.apply_collection_upsert(&c, "0003").unwrap());
        assert_eq!(s.list_collections("lib").unwrap()[0].name, "Newer");
    }

    #[test]
    fn membership_and_relations_converge_in_any_order() {
        let s = store_with_doc("d1");
        let c = Collection::new("lib", None, "C");
        s.apply_collection_upsert(&c, "0001").unwrap();
        // A removal at t3 arrives before the add at t2: the item stays out.
        s.apply_collection_membership(&c.id, "d1", false, "0003")
            .unwrap();
        s.apply_collection_membership(&c.id, "d1", true, "0002")
            .unwrap();
        assert!(s.list_collection_memberships("lib").unwrap().is_empty());
        s.apply_collection_membership(&c.id, "d1", true, "0004")
            .unwrap();
        assert_eq!(
            s.list_collection_memberships("lib").unwrap(),
            vec![(c.id.clone(), "d1".to_string())]
        );

        assert!(s.apply_item_relation("d1", "d0", true, "0005").unwrap());
        assert!(!s.apply_item_relation("d0", "d1", false, "0004").unwrap());
        assert_eq!(
            s.list_item_relations("lib").unwrap(),
            vec![("d0".to_string(), "d1".to_string())]
        );
        assert!(!s.apply_item_relation("d1", "d1", true, "0009").unwrap());
    }

    #[test]
    fn trash_listing_and_purge() {
        let s = store_with_doc("d1");
        let c = Collection::new("lib", None, "C");
        s.apply_collection_upsert(&c, "0001").unwrap();
        s.apply_collection_membership(&c.id, "d1", true, "0002")
            .unwrap();
        s.apply_item_relation("d1", "d2", true, "0002").unwrap();
        assert!(s.list_trashed_document_ids("lib").unwrap().is_empty());
        s.soft_delete_document("d1", "0003").unwrap();
        assert_eq!(
            s.list_trashed_document_ids("lib").unwrap(),
            vec!["d1".to_string()]
        );
        assert!(s.purge_document("d1").unwrap());
        assert!(s.get_document("d1").unwrap().is_none());
        assert!(s.list_collection_memberships("lib").unwrap().is_empty());
        assert!(s.list_item_relations("lib").unwrap().is_empty());
        assert!(!s.purge_collection(&c.id, false).unwrap());
        assert!(s.get_collection(&c.id).unwrap().is_some());
        assert!(s.purge_collection(&c.id, true).unwrap());
        assert!(s.list_collections("lib").unwrap().is_empty());
    }

    #[test]
    fn collection_fields_merge_one_by_one_in_any_order() {
        // Device A trashes and device B renames the same collection at about the same time;
        // device C moves it. Every order of arrival ends with all three changes.
        let base = Collection::new("lib", None, "Methods");
        let parent = Collection::new("lib", None, "Parent");
        let mut trashed = base.clone().changing(&[Collection::FIELD_TRASH]);
        trashed.deleted_hlc = Some("0003".into());
        trashed.name = "Methods".into();
        let mut renamed = base.clone().changing(&[Collection::FIELD_NAME]);
        renamed.name = "Methods (old)".into();
        let mut moved = base.clone().changing(&[Collection::FIELD_PARENT]);
        moved.parent_id = Some(parent.id.clone());
        moved.sort_order = 7;
        let ops: Vec<(&Collection, &str)> = vec![
            (&base, "0001"),
            (&trashed, "0003"),
            (&renamed, "0004"),
            (&moved, "0002"),
        ];
        let orders: [[usize; 4]; 4] = [[0, 1, 2, 3], [2, 1, 3, 0], [3, 2, 0, 1], [1, 3, 2, 0]];
        for order in orders {
            let s = StudioStore::open_in_memory().unwrap();
            s.apply_collection_upsert(&parent, "0000").unwrap();
            for i in order {
                s.apply_collection_upsert(ops[i].0, ops[i].1).unwrap();
            }
            let c = s.get_collection(&base.id).unwrap().unwrap();
            assert_eq!(c.name, "Methods (old)", "{order:?}");
            assert_eq!(c.deleted_hlc.as_deref(), Some("0003"), "{order:?}");
            assert_eq!(
                c.parent_id.as_deref(),
                Some(parent.id.as_str()),
                "{order:?}"
            );
            assert_eq!(c.sort_order, 7, "{order:?}");
        }
        // An older change to a field loses; a newer one wins.
        let s = StudioStore::open_in_memory().unwrap();
        s.apply_collection_upsert(&renamed, "0004").unwrap();
        let mut late = base.clone().changing(&[Collection::FIELD_NAME]);
        late.name = "Stale".into();
        assert!(!s.apply_collection_upsert(&late, "0003").unwrap());
        late.name = "Fresh".into();
        assert!(s.apply_collection_upsert(&late, "0005").unwrap());
        assert_eq!(s.get_collection(&base.id).unwrap().unwrap().name, "Fresh");
    }

    #[test]
    fn concurrent_moves_into_each_other_are_cut_the_same_way_everywhere() {
        let a = Collection::new("lib", None, "A");
        let b = Collection::new("lib", None, "B");
        let c = Collection::new("lib", None, "C");
        let mut a_in_b = a.clone().changing(&[Collection::FIELD_PARENT]);
        a_in_b.parent_id = Some(b.id.clone());
        let mut b_in_a = b.clone().changing(&[Collection::FIELD_PARENT]);
        b_in_a.parent_id = Some(a.id.clone());
        let mut c_in_b = c.clone().changing(&[Collection::FIELD_PARENT]);
        c_in_b.parent_id = Some(b.id.clone());
        for flip in [false, true] {
            let s = StudioStore::open_in_memory().unwrap();
            for (col, h) in [(&a, "0001"), (&b, "0001"), (&c, "0001"), (&c_in_b, "0002")] {
                s.apply_collection_upsert(col, h).unwrap();
            }
            let moves = [(&a_in_b, "0005"), (&b_in_a, "0006")];
            let seq: Vec<_> = if flip {
                moves.iter().rev().collect()
            } else {
                moves.iter().collect()
            };
            for (col, h) in seq {
                s.apply_collection_upsert(col, h).unwrap();
            }
            let cols = s.list_collections("lib").unwrap();
            let get = |id: &str| cols.iter().find(|x| x.id == id).unwrap().parent_id.clone();
            // B moved last (0006), so B loses its move and goes to the top; A stays in B.
            assert_eq!(get(&b.id), None);
            assert_eq!(get(&a.id).as_deref(), Some(b.id.as_str()));
            assert_eq!(get(&c.id).as_deref(), Some(b.id.as_str()));
            assert!(find_parent_cycle(&cols).is_none());
        }
    }

    #[test]
    fn purge_tombstones_and_change_clocks() {
        let s = store_with_doc("d1");
        // A purge whose record hasn't arrived leaves a tombstone.
        s.apply_library_model_op(
            &folio_model::OpPayload::PurgeDocument {
                doc_id: "d9".into(),
            },
            "0005",
        )
        .unwrap();
        assert_eq!(s.document_purge_hlc("d9").unwrap().as_deref(), Some("0005"));
        // A live record with no change clock is kept; one changed before the purge is removed.
        let purge = folio_model::OpPayload::PurgeDocument {
            doc_id: "d1".into(),
        };
        s.apply_library_model_op(&purge, "0003").unwrap();
        assert!(s.get_document("d1").unwrap().is_some());
        s.record_document_change("d1", "0004").unwrap();
        s.apply_library_model_op(&purge, "0003").unwrap();
        assert!(
            s.get_document("d1").unwrap().is_some(),
            "restored after the purge"
        );
        s.apply_library_model_op(&purge, "0006").unwrap();
        assert!(s.get_document("d1").unwrap().is_none());
        assert_eq!(s.document_purge_hlc("d1").unwrap().as_deref(), Some("0006"));
        assert!(s.document_change_hlc("d1").unwrap().is_none());
    }

    #[test]
    fn library_marks_are_last_writer_wins_per_key() {
        let s = StudioStore::open_in_memory().unwrap();
        assert!(
            s.apply_library_mark("lib", "my-publication", "d1", true, "0002")
                .unwrap()
        );
        assert!(
            s.apply_library_mark("lib", "my-publication", "d2", true, "0001")
                .unwrap()
        );
        assert!(
            !s.apply_library_mark("lib", "my-publication", "d1", false, "0001")
                .unwrap()
        );
        assert!(
            s.apply_library_mark("lib", "not-duplicate", "d1|d2", true, "0003")
                .unwrap()
        );
        assert!(
            s.apply_library_mark("lib", "my-publication", "d2", false, "0004")
                .unwrap()
        );
        assert_eq!(
            s.list_library_marks("lib").unwrap(),
            vec![
                ("my-publication".to_string(), "d1".to_string()),
                ("not-duplicate".to_string(), "d1|d2".to_string())
            ]
        );
        assert!(s.list_library_marks("other").unwrap().is_empty());
    }
}
