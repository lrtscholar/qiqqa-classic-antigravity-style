//! Library organisation: nested collections, collection membership, two-way related items, and
//! the trash (listing, restoring and purging soft-deleted documents).
//!
//! Every change carries the HLC of the op that made it. A change is applied only when its HLC is
//! newer than the one already stored, so ops replayed from other devices in any order converge
//! (last writer wins per collection, per membership pair and per relation pair).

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
    })
}

const COLLECTION_COLS: &str =
    "id, library_id, parent_id, name, sort_order, created_at_ms, modified_at_ms, deleted_hlc";

impl StudioStore {
    /// Writes a collection if `hlc` is newer than the stored change. Returns whether it applied.
    pub fn apply_collection_upsert(&self, c: &Collection, hlc: &str) -> Result<bool> {
        let n = self.conn.execute(
            "INSERT INTO collections (id, library_id, parent_id, name, sort_order, created_at_ms,
                                      modified_at_ms, deleted_hlc, hlc)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
             ON CONFLICT(id) DO UPDATE SET
                parent_id = excluded.parent_id,
                name = excluded.name,
                sort_order = excluded.sort_order,
                modified_at_ms = excluded.modified_at_ms,
                deleted_hlc = excluded.deleted_hlc,
                hlc = excluded.hlc
             WHERE excluded.hlc > collections.hlc",
            params![
                c.id,
                c.library_id,
                c.parent_id,
                c.name,
                c.sort_order,
                c.created_at_ms,
                c.modified_at_ms,
                c.deleted_hlc,
                hlc
            ],
        )?;
        Ok(n > 0)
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
    pub fn list_collections(&self, library_id: &str) -> Result<Vec<Collection>> {
        let mut stmt = self.conn.prepare(&format!(
            "SELECT {COLLECTION_COLS} FROM collections WHERE library_id = ?1
             ORDER BY sort_order ASC, name COLLATE NOCASE ASC"
        ))?;
        let rows = stmt.query_map(params![library_id], row_to_collection)?;
        rows.collect::<std::result::Result<Vec<_>, _>>()
            .map_err(Into::into)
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
            "INSERT INTO collection_items (collection_id, doc_id, present, hlc) VALUES (?1, ?2, ?3, ?4)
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
        let n = self
            .conn
            .execute("DELETE FROM documents WHERE id = ?1", params![doc_id])?;
        Ok(n > 0)
    }

    /// Removes a collection row and its memberships for good. Returns whether a row was deleted.
    pub fn purge_collection(&self, collection_id: &str) -> Result<bool> {
        self.conn.execute(
            "DELETE FROM collection_items WHERE collection_id = ?1",
            params![collection_id],
        )?;
        let n = self.conn.execute(
            "DELETE FROM collections WHERE id = ?1",
            params![collection_id],
        )?;
        Ok(n > 0)
    }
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
            P::PurgeDocument { doc_id } => {
                // Only a document that is in the trash here is purged: a restore made on this
                // device after the other device emptied its trash keeps the record.
                let trashed = self
                    .get_document(doc_id)?
                    .is_some_and(|d| d.deleted_hlc.is_some());
                if trashed {
                    self.purge_document(doc_id)?;
                }
            }
            P::PurgeCollection { collection_id } => {
                let trashed = self
                    .get_collection(collection_id)?
                    .is_some_and(|c| c.deleted_hlc.is_some());
                if trashed {
                    self.purge_collection(collection_id)?;
                }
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
        assert!(s.purge_collection(&c.id).unwrap());
        assert!(s.list_collections("lib").unwrap().is_empty());
    }
}
