//! Library documents: paging, ingest, metadata edits, annotations, watch folders and duplicates.

use super::*;

#[tauri::command]
pub(crate) fn query_library_page(
    state: State<'_, AppState>,
    query: LibraryQuery,
) -> Result<KeysetPage, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine.query_library(&query).map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) async fn read_library_catalog(
    state: State<'_, AppState>,
    library_id: String,
) -> Result<Vec<folio_app::HydratedDocSummary>, String> {
    let engine = state.engine.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let engine = engine.lock().map_err(|e| e.to_string())?;
        engine
            .read_library_catalog(&library_id)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub(crate) fn tag_library_documents(
    state: State<'_, AppState>,
    library_id: String,
    doc_ids: Vec<String>,
    tag: String,
) -> Result<Vec<String>, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .tag_library_documents(&library_id, &doc_ids, &tag)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn ingest_local_files(
    state: State<'_, AppState>,
    library_id: String,
    paths: Vec<String>,
    tags: Vec<String>,
) -> Result<Vec<IngestOutcome>, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    let mut outcomes = Vec::with_capacity(paths.len());
    for p in paths {
        let out = engine
            .ingest_local_file(&library_id, &p, &tags)
            .map_err(|e| e.to_string())?;
        outcomes.push(out);
    }
    Ok(outcomes)
}

#[tauri::command]
pub(crate) fn ingest_dropped_bytes(
    state: State<'_, AppState>,
    library_id: String,
    filename: String,
    bytes_base64: String,
    tags: Vec<String>,
) -> Result<IngestOutcome, String> {
    let raw = base64::engine::general_purpose::STANDARD
        .decode(&bytes_base64)
        .map_err(|e| e.to_string())?;
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .ingest_document_bytes(&library_id, &filename, &raw, &tags)
        .map_err(|e| e.to_string())
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub(crate) fn create_vanilla_reference(
    state: State<'_, AppState>,
    library_id: String,
    title: String,
    authors: String,
    year: Option<i32>,
    venue: String,
    doi: Option<String>,
    bibtex_raw: String,
    abstract_text: Option<String>,
) -> Result<Document, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .create_vanilla_reference_with_abstract(
            &library_id,
            &title,
            &authors,
            year,
            &venue,
            doi,
            &bibtex_raw,
            abstract_text.as_deref(),
        )
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn update_document_meta(
    state: State<'_, AppState>,
    doc_id: String,
    reading_stage: Option<String>,
    rating: Option<u8>,
    is_favourite: Option<bool>,
    add_tags: Vec<String>,
) -> Result<Document, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .patch_document_reading_meta(
            &doc_id,
            reading_stage.as_deref(),
            rating,
            is_favourite,
            &add_tags,
        )
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn remove_document_tags(
    state: State<'_, AppState>,
    doc_id: String,
    tags: Vec<String>,
) -> Result<usize, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .remove_document_tags(&doc_id, &tags)
        .map_err(|e| e.to_string())
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub(crate) fn update_document_bibliographic_fields(
    state: State<'_, AppState>,
    doc_id: String,
    title: String,
    authors_display: String,
    year: Option<i32>,
    venue: String,
    doi: Option<String>,
    citekey: Option<String>,
    abstract_text: String,
    bibtex_raw: Option<String>,
) -> Result<Document, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .update_document_bibliographic_fields(
            &doc_id,
            &title,
            &authors_display,
            year,
            &venue,
            doi,
            citekey,
            &abstract_text,
            bibtex_raw.as_deref(),
        )
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn mark_document_ocr_complete(
    state: State<'_, AppState>,
    doc_id: String,
    extracted_text: String,
) -> Result<Document, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .mark_document_ocr_complete(&doc_id, &extracted_text)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn read_cas_blob_base64(
    state: State<'_, AppState>,
    blake3: String,
    ext: String,
) -> Result<String, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    let bytes = engine
        .cas()
        .get_verified(&blake3, &ext)
        .map_err(|e| e.to_string())?;
    Ok(base64::engine::general_purpose::STANDARD.encode(&bytes))
}

#[tauri::command]
pub(crate) fn get_document_detail(
    state: State<'_, AppState>,
    doc_id: String,
    annotations_only: Option<bool>,
) -> Result<Option<DocumentDetailPayload>, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    if annotations_only == Some(true) {
        engine.get_document_annotation_detail(&doc_id)
    } else {
        engine.get_document_detail(&doc_id)
    }
    .map_err(|e| e.to_string())
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub(crate) fn add_document_annotation(
    state: State<'_, AppState>,
    library_id: String,
    doc_id: String,
    kind: String,
    page: Option<u32>,
    epub_cfi: Option<String>,
    quote: String,
    comment: String,
    color_argb: u32,
    expected_blake3: Option<String>,
    quads: Option<Vec<folio_model::NormRect>>,
) -> Result<Annotation, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    if engine
        .store()
        .get_document(&doc_id)
        .map_err(|e| e.to_string())?
        .is_none_or(|doc| doc.library_id != library_id)
    {
        return Err("The document no longer belongs to this library.".into());
    }
    engine
        .add_document_annotation_for_file(
            &doc_id,
            AnnotationKind::parse(&kind),
            page,
            epub_cfi,
            quote,
            comment,
            color_argb,
            expected_blake3,
            quads.unwrap_or_default(),
        )
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn set_document_annotations_deleted(
    state: State<'_, AppState>,
    library_id: String,
    doc_id: String,
    expected_blake3: String,
    marks: Vec<folio_app::ReaderHighlightRef>,
    deleted: bool,
) -> Result<Vec<folio_app::ReaderHighlightRef>, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .set_document_annotations_deleted(&library_id, &doc_id, &expected_blake3, &marks, deleted)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn add_watch_folder(
    state: State<'_, AppState>,
    library_id: String,
    path: String,
    auto_tags: Vec<String>,
    recursive: bool,
) -> Result<Vec<WatchFolderSpec>, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .add_watch_folder(
            &library_id,
            WatchFolderSpec {
                path,
                auto_tags,
                recursive,
            },
        )
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn scan_all_watch_folders(
    state: State<'_, AppState>,
    library_id: String,
) -> Result<usize, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .scan_all_watch_folders(&library_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn enrich_document_by_identifier(
    state: State<'_, AppState>,
    library_id: String,
    doc_id: Option<String>,
    identifier: String,
) -> Result<Document, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .enrich_document_by_identifier(&library_id, doc_id.as_deref(), &identifier)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn attach_file_to_vanilla(
    state: State<'_, AppState>,
    doc_id: String,
    file_path: String,
) -> Result<Document, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .attach_file_to_vanilla_doc(&doc_id, &file_path)
        .map_err(|e| e.to_string())
}

/// Merges a duplicate into the kept record (file, annotations, ink, notes) and deletes it.
#[tauri::command]
pub(crate) fn merge_duplicate_into(
    state: State<'_, AppState>,
    keep_id: String,
    from_id: String,
) -> Result<folio_app::DuplicateMergeOutcome, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .merge_duplicate_into(&keep_id, &from_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn soft_delete_document(
    state: State<'_, AppState>,
    doc_id: String,
) -> Result<(), String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .soft_delete_document(&doc_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) async fn find_duplicate_clusters(
    state: State<'_, AppState>,
    library_id: String,
) -> Result<Vec<DuplicateCluster>, String> {
    let engine = state.engine.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let engine = engine.lock().map_err(|e| e.to_string())?;
        engine
            .find_duplicate_clusters(&library_id)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub(crate) fn pin_document_portal(
    state: State<'_, AppState>,
    library_id: String,
    doc_id: String,
    source_page: u32,
    target_page: u32,
    label: String,
    expected_blake3: String,
    caption: String,
) -> Result<Portal, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .pin_document_portal(
            &library_id,
            &doc_id,
            source_page,
            target_page,
            label,
            &expected_blake3,
            caption,
        )
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn get_pivot_matrix(
    state: State<'_, AppState>,
    library_id: String,
    row_axis: String,
    col_axis: String,
) -> Result<Vec<(String, String, u64)>, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    let map: BTreeMap<(String, String), u64> = engine
        .pivot_matrix(&library_id, &row_axis, &col_axis)
        .map_err(|e| e.to_string())?;
    Ok(map.into_iter().map(|((r, c), n)| (r, c, n)).collect())
}

#[tauri::command]
pub(crate) fn detect_references_page(
    state: State<'_, AppState>,
    doc_id: String,
) -> Result<Option<u32>, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .detect_references_page(&doc_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn list_entity_backlinks(
    state: State<'_, AppState>,
    entity_id: String,
) -> Result<Vec<GraphEdge>, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .list_entity_backlinks(&entity_id)
        .map_err(|e| e.to_string())
}
