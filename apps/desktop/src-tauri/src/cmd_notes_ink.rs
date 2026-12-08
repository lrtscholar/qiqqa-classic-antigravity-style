//! Notes, canvases, ink notebooks, strokes, transcripts and audio recordings.

use super::*;

#[tauri::command]
pub(crate) fn save_note_markdown(
    state: State<'_, AppState>,
    note_id: Option<String>,
    library_id: String,
    title: String,
    markdown: String,
) -> Result<Note, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .save_note_markdown(note_id.as_deref(), &library_id, &title, &markdown)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn save_canvas_json(
    state: State<'_, AppState>,
    canvas_id: Option<String>,
    library_id: String,
    title: String,
    jsoncanvas_str: String,
) -> Result<CanvasRecord, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .save_canvas_json(canvas_id.as_deref(), &library_id, &title, &jsoncanvas_str)
        .map_err(|e| e.to_string())
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub(crate) fn save_ink_stroke_points(
    state: State<'_, AppState>,
    library_id: String,
    notebook_id: String,
    page_index: u32,
    layer_id: String,
    tool: String,
    color_argb: u32,
    base_width: f32,
    audio_offset_ms: Option<i64>,
    points: Vec<InkPoint>,
) -> Result<DecodedInkStroke, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .save_ink_stroke_points(
            &library_id,
            &notebook_id,
            page_index,
            &layer_id,
            StrokeTool::parse(&tool),
            color_argb,
            base_width,
            audio_offset_ms,
            &points,
        )
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn delete_ink_stroke(
    state: State<'_, AppState>,
    stroke_id: String,
) -> Result<(), String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .delete_ink_stroke(&stroke_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn save_audio_recording_bytes(
    state: State<'_, AppState>,
    library_id: String,
    ext: String,
    bytes_base64: String,
    duration_ms: u64,
) -> Result<AudioRecording, String> {
    let raw = base64::engine::general_purpose::STANDARD
        .decode(&bytes_base64)
        .map_err(|e| e.to_string())?;
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .save_audio_recording_bytes(&library_id, &ext, &raw, duration_ms)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn export_ink_notebook_pdf_file(
    state: State<'_, AppState>,
    notebook_id: String,
    title: String,
    output_path: String,
) -> Result<usize, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    let pdf_bytes = engine
        .export_notebook_pdf(&notebook_id, &title, 1)
        .map_err(|e| e.to_string())?;
    fs::write(&output_path, &pdf_bytes).map_err(|e| e.to_string())?;
    Ok(pdf_bytes.len())
}

#[tauri::command]
pub(crate) fn snap_ink_stroke(points: Vec<InkPoint>) -> Option<SnappedShape> {
    recognize_shape(&points)
}

#[tauri::command]
pub(crate) fn invert_ink_color_dark_mode(argb: u32) -> u32 {
    smart_invert_argb_for_dark_mode(argb)
}

#[tauri::command]
pub(crate) fn create_ink_notebook_simple(
    state: State<'_, AppState>,
    library_id: String,
    title: String,
    attached_doc_id: Option<String>,
) -> Result<InkNotebook, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .create_ink_notebook(
            &library_id,
            attached_doc_id,
            title,
            PaperMode::Fixed,
            PaperTemplate::default(),
        )
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn list_notebook_page_strokes(
    state: State<'_, AppState>,
    notebook_id: String,
    page_index: u32,
) -> Result<Vec<DecodedInkStroke>, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .list_decoded_ink_strokes(&notebook_id, page_index)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn upsert_ink_page_transcript(
    state: State<'_, AppState>,
    library_id: String,
    notebook_id: String,
    page_index: u32,
    transcript: String,
) -> Result<Note, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .upsert_ink_page_transcript(&library_id, &notebook_id, page_index, &transcript)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn get_ink_page_transcript(
    state: State<'_, AppState>,
    notebook_id: String,
    page_index: u32,
) -> Result<String, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .get_ink_page_transcript(&notebook_id, page_index)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn search_ink_notes(
    state: State<'_, AppState>,
    library_id: String,
    query: String,
) -> Result<Vec<InkNoteHit>, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .search_ink_notes(&library_id, &query)
        .map_err(|e| e.to_string())
}
