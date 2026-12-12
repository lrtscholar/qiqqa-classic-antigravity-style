//! Extra attachments: stored and linked files, web snapshots, the linked-attachment base
//! directory, conversions, renaming, primary swaps, trash, "Show file" / "Open", and the
//! integrity scan. Every change is synced through the op-log (linked files' paths only).

use super::*;
use folio_app::{AttachmentIndex, AttachmentView, IntegrityReport, PrimarySelection};
use folio_model::{Attachment, SnapshotHighlight};
use std::path::Path;
use tauri_plugin_opener::OpenerExt;

fn base(base_dir: &Option<String>) -> Option<&Path> {
    base_dir
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .map(Path::new)
}

#[tauri::command]
pub(crate) fn list_doc_attachments(
    state: State<'_, AppState>,
    doc_id: String,
    include_trashed: bool,
    base_dir: Option<String>,
) -> Result<Vec<AttachmentView>, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .list_doc_attachments(&doc_id, include_trashed, base(&base_dir))
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn get_attachment_index(
    state: State<'_, AppState>,
    library_id: String,
) -> Result<AttachmentIndex, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .attachment_index(&library_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn add_attachment_file(
    state: State<'_, AppState>,
    doc_id: String,
    path: String,
    linked: bool,
    title: Option<String>,
    base_dir: Option<String>,
) -> Result<Attachment, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .add_attachment_file(
            &doc_id,
            Path::new(&path),
            linked,
            title.as_deref(),
            base(&base_dir),
        )
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn add_attachment_bytes(
    state: State<'_, AppState>,
    doc_id: String,
    file_name: String,
    bytes_base64: String,
    title: Option<String>,
    source_url: Option<String>,
) -> Result<Attachment, String> {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(bytes_base64.trim())
        .map_err(|e| e.to_string())?;
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .add_attachment_bytes(
            &doc_id,
            &file_name,
            &bytes,
            title.as_deref(),
            source_url.as_deref(),
        )
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn update_attachment_names(
    state: State<'_, AppState>,
    attachment_id: String,
    title: Option<String>,
    file_name: Option<String>,
) -> Result<Attachment, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .update_attachment_names(&attachment_id, title.as_deref(), file_name.as_deref())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn set_snapshot_highlights(
    state: State<'_, AppState>,
    attachment_id: String,
    highlights: Vec<SnapshotHighlight>,
) -> Result<Attachment, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .set_snapshot_highlights(&attachment_id, highlights)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn trash_attachment(
    state: State<'_, AppState>,
    attachment_id: String,
) -> Result<Attachment, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .trash_attachment(&attachment_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn restore_attachment(
    state: State<'_, AppState>,
    attachment_id: String,
) -> Result<Attachment, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .restore_attachment(&attachment_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn purge_attachment(
    state: State<'_, AppState>,
    attachment_id: String,
) -> Result<bool, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .purge_attachment(&attachment_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn relink_attachment(
    state: State<'_, AppState>,
    attachment_id: String,
    path: String,
    base_dir: Option<String>,
) -> Result<Attachment, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .relink_attachment(&attachment_id, Path::new(&path), base(&base_dir))
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn find_moved_linked_files(
    state: State<'_, AppState>,
    library_id: String,
    base_dir: String,
) -> Result<Vec<(String, String)>, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .find_moved_linked_files(&library_id, Path::new(&base_dir))
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn convert_linked_to_stored(
    state: State<'_, AppState>,
    attachment_id: String,
    base_dir: Option<String>,
) -> Result<Attachment, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .convert_linked_to_stored(&attachment_id, base(&base_dir))
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn convert_stored_to_linked(
    state: State<'_, AppState>,
    attachment_id: String,
    dest_path: String,
    base_dir: Option<String>,
) -> Result<Attachment, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .convert_stored_to_linked(&attachment_id, Path::new(&dest_path), base(&base_dir))
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn rename_linked_attachment_file(
    state: State<'_, AppState>,
    attachment_id: String,
    new_name: String,
    base_dir: Option<String>,
) -> Result<Attachment, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .rename_linked_attachment_file(&attachment_id, &new_name, base(&base_dir))
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn set_attachment_primary(
    state: State<'_, AppState>,
    attachment_id: String,
    previous_name: Option<String>,
    expected: PrimarySelection,
) -> Result<Document, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .set_attachment_primary_if_current(
            &attachment_id,
            previous_name.as_deref(),
            Some(&expected),
        )
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn read_attachment_base64(
    state: State<'_, AppState>,
    attachment_id: String,
    base_dir: Option<String>,
) -> Result<String, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    let (bytes, _) = engine
        .read_attachment_bytes(&attachment_id, base(&base_dir))
        .map_err(|e| e.to_string())?;
    Ok(base64::engine::general_purpose::STANDARD.encode(&bytes))
}

#[tauri::command]
pub(crate) fn get_attachment_epub_chapters(
    state: State<'_, AppState>,
    attachment_id: String,
    base_dir: Option<String>,
) -> Result<Vec<folio_app::EpubChapterView>, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .attachment_epub_chapters(&attachment_id, base(&base_dir))
        .map_err(|e| e.to_string())
}

/// Opens an attachment (or, without `attachment_id`, the item's primary file) in the system's
/// default app. Programs and scripts are refused.
#[tauri::command]
pub(crate) fn open_attachment_externally(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    doc_id: String,
    attachment_id: Option<String>,
    file_name: Option<String>,
    base_dir: Option<String>,
) -> Result<String, String> {
    let path = {
        let engine = state.engine.lock().map_err(|e| e.to_string())?;
        match attachment_id.as_deref() {
            Some(id) => engine.attachment_open_path(id, base(&base_dir)),
            None => engine.primary_file_open_path(&doc_id, file_name.as_deref()),
        }
        .map_err(|e| e.to_string())?
    };
    app.opener()
        .open_path(path.to_string_lossy(), None::<&str>)
        .map_err(|e| e.to_string())?;
    Ok(path.to_string_lossy().to_string())
}

/// "Show file": reveals the file in the system file manager (a linked file where it is; a
/// stored one in Folio's content store, named by its content hash).
#[tauri::command]
pub(crate) fn show_attachment_file(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    doc_id: String,
    attachment_id: Option<String>,
    base_dir: Option<String>,
) -> Result<String, String> {
    let path = {
        let engine = state.engine.lock().map_err(|e| e.to_string())?;
        match attachment_id.as_deref() {
            Some(id) => engine
                .list_doc_attachments(&doc_id, true, base(&base_dir))
                .map_err(|e| e.to_string())?
                .into_iter()
                .find(|v| v.attachment.id == id)
                .and_then(|v| v.path.filter(|_| v.exists))
                .map(PathBuf::from)
                .ok_or_else(|| "the file is missing (use Locate…)".to_string())?,
            None => engine
                .primary_file_store_path(&doc_id)
                .map_err(|e| e.to_string())?,
        }
    };
    app.opener()
        .reveal_item_in_dir(&path)
        .map_err(|e| e.to_string())?;
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
pub(crate) fn scan_attachment_integrity(
    state: State<'_, AppState>,
    library_id: String,
    base_dir: Option<String>,
) -> Result<IntegrityReport, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .scan_attachment_integrity(&library_id, base(&base_dir))
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn remove_orphan_blobs(
    state: State<'_, AppState>,
    keys: Vec<(String, String)>,
) -> Result<(usize, u64), String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine.remove_orphan_blobs(&keys).map_err(|e| e.to_string())
}
