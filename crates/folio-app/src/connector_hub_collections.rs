//! The connector's collection endpoints (the extension's collection picker and the Zotero
//! Connector's "selected collection"), and the collection tree they list. A child of
//! `connector_hub`, so it shares its private state.

use super::*;

impl HubBackend<'_> {
    /// `GET /connector/getSelectedCollection`.
    pub(super) fn selected_collection_reply(&mut self) -> Result<Reply> {
        // The Zotero Connector asks where it is saving before it uploads anything: the
        // collection selected in the app, else the library.
        let selected = self
            .hub
            .lock()
            .map_err(|_| poisoned())?
            .selected_collection
            .clone();
        let list = self.live_collections()?;
        let current = selected.and_then(|id| list.iter().find(|c| c.0 == id).cloned());
        let mut targets = vec![
            json!({ "id": "L1", "name": "Folio Studio library", "level": 0, "filesEditable": true }),
        ];
        for (id, name, _, level) in &list {
            targets.push(json!({ "id": format!("C{id}"), "name": name, "level": level + 1, "filesEditable": true }));
        }
        Ok(Reply::ok(json!({
            "libraryID": 1,
            "libraryName": "Folio Studio",
            "libraryEditable": true,
            "filesEditable": true,
            "editable": true,
            "id": current.as_ref().map(|c| c.0.clone()),
            "name": current.as_ref().map(|c| c.1.clone()).unwrap_or_else(|| "Folio Studio library".into()),
            "targets": targets,
            "tags": {},
        })))
    }

    /// `GET /connector/collections`.
    pub(super) fn collections_reply(&mut self) -> Result<Reply> {
        let selected = self
            .hub
            .lock()
            .map_err(|_| poisoned())?
            .selected_collection
            .clone();
        let list = self.live_collections()?;
        let selected = selected.filter(|id| list.iter().any(|c| &c.0 == id));
        let collections: Vec<Value> = list
            .into_iter()
            .map(|(id, name, parent, level)| json!({ "id": id, "name": name, "parentId": parent, "level": level }))
            .collect();
        Ok(Reply::ok(
            json!({ "collections": collections, "selectedId": selected }),
        ))
    }

    /// Collections not in the trash, in tree order: (id, name, parent id, depth).
    fn live_collections(&self) -> Result<Vec<CollectionRow>> {
        let all = {
            let engine = self.engine.lock().map_err(|_| poisoned())?;
            engine.store().list_collections(self.library_id)?
        };
        Ok(collection_tree(&all))
    }
}

/// (id, name, parent id, depth) of a collection in the connector's list.
pub type CollectionRow = (String, String, Option<String>, usize);

/// Live collections in tree order (siblings by sort order, then name), each with its depth.
/// A collection under a trashed or missing parent is left out, as in the app's tree.
pub fn collection_tree(
    all: &[folio_model::Collection],
) -> Vec<(String, String, Option<String>, usize)> {
    let live: Vec<&folio_model::Collection> =
        all.iter().filter(|c| c.deleted_hlc.is_none()).collect();
    let mut out = Vec::new();
    fn walk(
        live: &[&folio_model::Collection],
        parent: Option<&str>,
        depth: usize,
        out: &mut Vec<CollectionRow>,
    ) {
        if depth > 32 {
            return;
        }
        let mut kids: Vec<&&folio_model::Collection> = live
            .iter()
            .filter(|c| c.parent_id.as_deref() == parent)
            .collect();
        kids.sort_by(|a, b| {
            a.sort_order
                .cmp(&b.sort_order)
                .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
        });
        for c in kids {
            out.push((c.id.clone(), c.name.clone(), c.parent_id.clone(), depth));
            walk(live, Some(&c.id), depth + 1, out);
        }
    }
    walk(&live, None, 0, &mut out);
    out
}
