//! Browser connector settings and capture, plus Classic Qiqqa and Zotero imports.

use super::*;

/// Returns the browser connector token and options, for the Settings panel.
#[tauri::command]
pub(crate) fn get_connector_settings(
    state: State<'_, AppState>,
) -> Result<folio_app::connector::ConnectorSettings, String> {
    Ok(state.connector.lock().map_err(|e| e.to_string())?.clone())
}

/// Replaces the connector token; extensions holding the old token can no longer save.
#[tauri::command]
pub(crate) fn regenerate_connector_token(
    state: State<'_, AppState>,
) -> Result<folio_app::connector::ConnectorSettings, String> {
    let mut s = state.connector.lock().map_err(|e| e.to_string())?;
    s.regenerate_token();
    s.save(&state.data_dir).map_err(|e| e.to_string())?;
    Ok(s.clone())
}

/// Turns on or off saving from the Zotero Connector, which cannot send the token.
#[tauri::command]
pub(crate) fn set_connector_allow_zotero(
    state: State<'_, AppState>,
    allow: bool,
) -> Result<folio_app::connector::ConnectorSettings, String> {
    let mut s = state.connector.lock().map_err(|e| e.to_string())?;
    s.allow_zotero_connector = allow;
    s.save(&state.data_dir).map_err(|e| e.to_string())?;
    Ok(s.clone())
}

/// Checks the running connector on 127.0.0.1:23119 the way the extension does; saves nothing.
#[tauri::command]
pub(crate) fn ping_browser_connector(
    state: State<'_, AppState>,
) -> Result<folio_app::connector::ConnectorPing, String> {
    let token = state
        .connector
        .lock()
        .map_err(|e| e.to_string())?
        .token
        .clone();
    Ok(folio_app::connector::ping_connector(
        "127.0.0.1:23119",
        &token,
    ))
}

#[tauri::command]
pub(crate) fn capture_browser_json(
    state: State<'_, AppState>,
    library_id: String,
    payload: serde_json::Value,
) -> Result<folio_app::connector::CaptureResult, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    folio_app::connector::capture_browser_items(&mut engine, &library_id, &payload)
        .map_err(|e| e.to_string())
}

/// Atomically checks the pending item's pinned library and saves any new reference.
#[tauri::command]
pub(crate) fn connector_save_raw_reference(
    state: State<'_, AppState>,
    session_id: String,
    key: String,
    reference: folio_app::connector_hub::RawCaptureReference,
) -> Result<folio_app::connector_hub::RawCaptureOutcome, String> {
    let mut hub = state.connector_hub.lock().map_err(|e| e.to_string())?;
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    hub.save_raw_reference(&mut engine, &session_id, &key, reference)
        .map_err(|e| e.to_string())
}

/// Records the library records the app made from raw items of a browser save session
/// (`folio://connector-items`), attaching any PDF that was waiting for them. Returns the
/// session's progress.
#[tauri::command]
pub(crate) fn connector_bind_items(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    session_id: String,
    bindings: Vec<folio_app::connector_hub::Binding>,
) -> Result<serde_json::Value, String> {
    let (progress, events) = {
        let mut hub = state.connector_hub.lock().map_err(|e| e.to_string())?;
        let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
        hub.bind_with_events(&mut engine, &session_id, &bindings)
            .map_err(|e| e.to_string())?
    };
    // Waiting PDFs attached on bind are named with the file-name template like any other.
    for ev in events {
        let _ = app.emit(ev.name, ev.payload);
    }
    Ok(progress)
}

/// Tells the connector the collection selected in the library (the default target of the
/// extension's picker and of Zotero Connector saves) and the records marked "not duplicates".
#[tauri::command]
pub(crate) fn connector_set_library_hints(
    state: State<'_, AppState>,
    library_id: Option<String>,
    selected_collection_id: Option<String>,
    not_duplicate_doc_ids: Vec<String>,
) -> Result<(), String> {
    let mut hub = state.connector_hub.lock().map_err(|e| e.to_string())?;
    if let Some(library_id) = library_id {
        hub.set_active_library(library_id);
    }
    hub.set_library_hints(selected_collection_id, not_duplicate_doc_ids);
    Ok(())
}

#[derive(serde::Serialize)]
pub(crate) struct ZoteroImportDocument {
    id: String,
    title: String,
    citekey: String,
    venue: String,
    doc_kind: &'static str,
}

/// Reads just the destination records needed to attach imported annotations and notes.
#[tauri::command]
pub(crate) fn get_zotero_import_documents(
    state: State<'_, AppState>,
    library_id: String,
    doc_ids: Vec<String>,
) -> Result<Vec<ZoteroImportDocument>, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    let store = engine.store();
    let mut documents = Vec::new();
    for id in doc_ids {
        let Some(doc) = store.get_document(&id).map_err(|e| e.to_string())? else {
            continue;
        };
        if doc.library_id == library_id {
            documents.push(ZoteroImportDocument {
                id: doc.id,
                title: doc.title,
                citekey: doc.citekey.unwrap_or_default(),
                venue: doc.venue,
                doc_kind: doc.doc_kind.as_str(),
            });
        }
    }
    Ok(documents)
}

/// Library proxies (EZproxy, OpenAthens) the browser extension learned, for DOI links.
#[tauri::command]
pub(crate) fn get_connector_proxies(
    state: State<'_, AppState>,
) -> Result<Vec<folio_app::connector_hub::ProxyRule>, String> {
    Ok(state
        .connector_hub
        .lock()
        .map_err(|e| e.to_string())?
        .proxies()
        .to_vec())
}

#[tauri::command]
pub(crate) fn import_classic_qiqqa(
    state: State<'_, AppState>,
    qiqqa_dir: String,
    library_id: String,
) -> Result<folio_import_qiqqa::QiqqaImportReport, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .import_qiqqa(&qiqqa_dir, &library_id)
        .map_err(|e| e.to_string())
}

/// Imports a Zotero data directory without freezing the window: Zotero's database is read
/// from a copy and the PDFs are copied into the store on a worker thread, without the engine
/// lock; the engine is locked only to write the records. Progress is sent as
/// `folio://zotero-import-progress` events (`{phase, done, total}`). `choices` are the user's
/// answers to an earlier report's conflicts ("Use Zotero's version" / "Keep Folio's"). A second
/// import into the same library while one runs is refused.
#[tauri::command]
pub(crate) async fn import_zotero_local(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    zotero_dir: String,
    library_id: String,
    linked_base_dir: Option<String>,
    choices: Option<Vec<folio_import_zotero::ZoteroFieldChoice>>,
) -> Result<folio_import_zotero::ZoteroImportOutcome, String> {
    let engine = state.engine.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let cas = engine.lock().map_err(|e| e.to_string())?.cas().clone();
        let handle = app.clone();
        let options = folio_import_zotero::ZoteroImportOptions {
            linked_base_dir: linked_base_dir
                .filter(|s| !s.trim().is_empty())
                .map(std::path::PathBuf::from),
            progress: Some(std::sync::Arc::new(
                move |p: &folio_import_zotero::ZoteroImportProgress| {
                    let _ = handle.emit("folio://zotero-import-progress", p);
                },
            )),
            choices: choices.unwrap_or_default(),
        };
        let prepared = folio_import_zotero::prepare_zotero_import(&zotero_dir, &cas, &options)
            .map_err(|e| e.to_string())?;
        let mut engine = engine.lock().map_err(|e| e.to_string())?;
        engine
            .import_zotero_prepared(prepared, &library_id)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}
