//! The connector's collection endpoints (the extension's collection picker and the Zotero
//! Connector's "selected collection"), and the collection tree they list. A child of
//! `connector_hub`, so it shares its private state.

use super::*;

impl HubBackend<'_> {
    /// `GET /connector/getSelectedCollection`.
    pub(super) fn selected_collection_reply(&mut self) -> Result<Reply> {
        // The Zotero Connector asks where it is saving before it uploads anything: the
        // collection selected in the app, else the library.
        let (list, selected) = self.live_collections()?;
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
    pub(super) fn collections_reply(&mut self, session_id: Option<&str>) -> Result<Reply> {
        let (list, selected) = if let Some(id) = session_id {
            let mut hub = self.hub.lock().map_err(|_| poisoned())?;
            hub.expire(now_ms());
            let Some(session) = hub.session(id) else {
                return Ok(Reply::error("404 Not Found", "SESSION_NOT_FOUND"));
            };
            let engine = self.engine.lock().map_err(|_| poisoned())?;
            let all = engine.store().list_collections(&session.library_id)?;
            (collection_tree(&all), session.target.collection_id.clone())
        } else {
            self.live_collections()?
        };
        let selected = selected.filter(|id| list.iter().any(|c| &c.0 == id));
        let collections: Vec<Value> = list
            .into_iter()
            .map(|(id, name, parent, level)| json!({ "id": id, "name": name, "parentId": parent, "level": level }))
            .collect();
        Ok(Reply::ok(
            json!({ "collections": collections, "selectedId": selected, "sessionID": session_id }),
        ))
    }

    pub(super) fn reserve_capture_session(&mut self, body: &Value) -> Result<Reply> {
        let Some(sid) = Self::session_id_of(body) else {
            return Ok(Reply::error("400 Bad Request", "SESSION_NOT_FOUND"));
        };
        let mut hub = self.hub.lock().map_err(|_| poisoned())?;
        let now = now_ms();
        hub.expire(now);
        if let Some(session) = hub.sessions.get_mut(&sid) {
            session.touched_ms = now;
            return Ok(Reply::ok(
                json!({ "sessionID": sid, "target": session.target }),
            ));
        }
        let library_id = hub.active_library(self.library_id).to_owned();
        let target = SessionTarget::from_json(&body["target"]);
        let engine = self.engine.lock().map_err(|_| poisoned())?;
        if !validate_capture_collection(&engine, &library_id, target.collection_id.as_deref())? {
            return Ok(no_capture_collection());
        }
        hub.touch(&sid, &library_id, now).target = target.clone();
        Ok(Reply::ok(json!({ "sessionID": sid, "target": target })))
    }

    pub(super) fn update_session_target(&mut self, body: &Value) -> Result<Reply> {
        let Some(sid) = Self::session_id_of(body) else {
            return Ok(Reply::error("400 Bad Request", "SESSION_NOT_FOUND"));
        };
        let mut hub = self.hub.lock().map_err(|_| poisoned())?;
        let now = now_ms();
        hub.expire(now);
        let session = hub.session(&sid);
        // A Folio job can be retargeted before the first save reaches the desktop. Reserve
        // that target so a record already in flight can't create the session with stale options.
        if session.is_none()
            && (!body["target"].is_object() || body["reservedSession"].as_bool() == Some(true))
        {
            return Ok(Reply::error("400 Bad Request", "SESSION_NOT_FOUND"));
        }
        let library_id = session
            .map_or(hub.active_library(self.library_id), |s| {
                s.library_id.as_str()
            })
            .to_owned();
        let previous = session.map(|s| s.target.clone()).unwrap_or_default();
        // Folio sends {target:{tags, readingStage, note, collectionId}}; the Zotero Connector
        // sends tags and note at the top level, with target naming one of its own collections.
        let target = if body["target"].is_object() {
            SessionTarget::from_json(&body["target"])
        } else {
            let mut t = SessionTarget::from_json(body);
            // Zotero names a target "L1" (the library) or "C<collection id>".
            t.collection_id = match body["target"].as_str() {
                Some(z) if z.starts_with('C') && z.len() > 1 => {
                    Some(z[1..].chars().take(200).collect())
                }
                Some(z) if z.starts_with('L') => None,
                _ => previous.collection_id.clone(),
            };
            t.reading_stage = previous.reading_stage.clone();
            t
        };
        let doc_ids = session.map(Session::saved_doc_ids).unwrap_or_default();
        let mut engine = self.engine.lock().map_err(|_| poisoned())?;
        if !validate_capture_collection(&engine, &library_id, target.collection_id.as_deref())? {
            return Ok(no_capture_collection());
        }
        if let Err(e) = engine.move_connector_collection(
            &library_id,
            &doc_ids,
            previous.collection_id.as_deref(),
            target.collection_id.as_deref(),
        ) {
            return Ok(Reply::error(
                "409 Conflict",
                &format!("Could not move the saved items: {e}"),
            ));
        }
        let session = hub.touch(&sid, &library_id, now);
        session.target = target.clone();
        for item in session.items.values_mut() {
            item.filing_error = None;
        }
        let progress = session.progress_json();
        drop(engine);
        drop(hub);
        self.emit(
            "folio://connector-session-updated",
            json!({ "sessionId": sid, "previous": previous, "target": target, "docIds": doc_ids }),
        );
        Ok(Reply::ok(progress))
    }

    /// Collections not in the trash, in tree order: (id, name, parent id, depth).
    fn live_collections(&self) -> Result<(Vec<CollectionRow>, Option<String>)> {
        let hub = self.hub.lock().map_err(|_| poisoned())?;
        let engine = self.engine.lock().map_err(|_| poisoned())?;
        let all = engine
            .store()
            .list_collections(hub.active_library(self.library_id))?;
        Ok((collection_tree(&all), hub.selected_collection.clone()))
    }
}

pub(super) fn validate_capture_collection(
    engine: &StudioEngine,
    library_id: &str,
    collection_id: Option<&str>,
) -> Result<bool> {
    let Some(id) = collection_id else {
        return Ok(true);
    };
    Ok(engine
        .store()
        .get_collection(id)?
        .is_some_and(|c| c.library_id == library_id && c.deleted_hlc.is_none()))
}

pub(super) fn no_capture_collection() -> Reply {
    Reply::error(
        "409 Conflict",
        "The collection is no longer available in this save's library.",
    )
}

pub(super) fn library_not_duplicates(
    engine: &StudioEngine,
    library_id: &str,
) -> Result<HashSet<String>> {
    Ok(engine
        .store()
        .list_library_marks(library_id)?
        .into_iter()
        .filter(|(mark, _)| mark == folio_model::LIBRARY_MARK_NOT_DUPLICATE)
        .flat_map(|(_, pair)| pair.split('|').map(str::to_owned).collect::<Vec<_>>())
        .collect())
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
