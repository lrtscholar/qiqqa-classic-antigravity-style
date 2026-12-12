//! Library organisation: nested collections, membership, related items, the trash and
//! structured item data (CSL-JSON). Every change is synced through the op-log.

use super::*;
use folio_app::{LibraryModelState, TrashedDocument};
use folio_model::Collection;

#[tauri::command]
pub(crate) fn get_library_model_state(
    state: State<'_, AppState>,
    library_id: String,
) -> Result<LibraryModelState, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .library_model_state(&library_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn create_collection(
    state: State<'_, AppState>,
    library_id: String,
    parent_id: Option<String>,
    name: String,
) -> Result<Collection, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .create_collection(&library_id, parent_id.as_deref(), &name)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn rename_collection(
    state: State<'_, AppState>,
    collection_id: String,
    name: String,
) -> Result<Collection, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .rename_collection(&collection_id, &name)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn move_collection(
    state: State<'_, AppState>,
    collection_id: String,
    parent_id: Option<String>,
    sort_order: Option<i32>,
) -> Result<Collection, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .move_collection(&collection_id, parent_id.as_deref(), sort_order)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn trash_collection(
    state: State<'_, AppState>,
    collection_id: String,
) -> Result<usize, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .trash_collection(&collection_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn restore_collection(
    state: State<'_, AppState>,
    collection_id: String,
) -> Result<usize, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .restore_collection(&collection_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn purge_collection(
    state: State<'_, AppState>,
    collection_id: String,
) -> Result<usize, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .purge_collection(&collection_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn set_collection_membership(
    state: State<'_, AppState>,
    collection_id: String,
    doc_ids: Vec<String>,
    present: bool,
) -> Result<usize, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .set_collection_membership(&collection_id, &doc_ids, present)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn set_item_relation(
    state: State<'_, AppState>,
    doc_a: String,
    doc_b: String,
    present: bool,
) -> Result<(), String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .set_item_relation(&doc_a, &doc_b, present)
        .map_err(|e| e.to_string())
}

/// Puts a library mark ("my-publication" on document ids, "not-duplicate" on "a|b" pairs) on
/// or off. Returns how many keys changed.
#[tauri::command]
pub(crate) fn set_library_marks(
    state: State<'_, AppState>,
    library_id: String,
    mark: String,
    keys: Vec<String>,
    present: bool,
) -> Result<usize, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .set_library_marks(&library_id, &mark, &keys, present)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn library_records_present(
    state: State<'_, AppState>,
    library_id: String,
    ids: Vec<String>,
) -> Result<Vec<String>, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .library_records_present(&library_id, &ids)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn list_trashed_documents(
    state: State<'_, AppState>,
    library_id: String,
) -> Result<Vec<TrashedDocument>, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .list_trashed_documents(&library_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn restore_document(
    state: State<'_, AppState>,
    doc_id: String,
) -> Result<Document, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine.restore_document(&doc_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn purge_document(state: State<'_, AppState>, doc_id: String) -> Result<bool, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine.purge_document(&doc_id).map_err(|e| e.to_string())
}

/// Empties the trash; with `older_than_ms` only what was deleted before that time (auto-empty).
/// Returns (documents, collections) removed.
#[tauri::command]
pub(crate) fn empty_trash(
    state: State<'_, AppState>,
    library_id: String,
    older_than_ms: Option<i64>,
) -> Result<(usize, usize), String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .empty_trash(&library_id, older_than_ms)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn update_document_csl(
    state: State<'_, AppState>,
    doc_id: String,
    csl_json: serde_json::Value,
    authors_display: String,
    year: Option<i32>,
    venue: String,
) -> Result<Document, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .update_document_csl(&doc_id, csl_json, &authors_display, year, &venue)
        .map_err(|e| e.to_string())
}
