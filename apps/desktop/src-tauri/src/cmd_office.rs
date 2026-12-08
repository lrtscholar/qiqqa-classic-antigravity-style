//! Spreadsheet and Word document commands.

use super::*;

#[tauri::command]
pub(crate) fn evaluate_spreadsheet_workbook(
    state: State<'_, AppState>,
    workbook: SpreadsheetWorkbook,
) -> Result<SpreadsheetWorkbook, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .evaluate_spreadsheet_workbook(&workbook)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn import_spreadsheet_file(
    state: State<'_, AppState>,
    file_path: String,
) -> Result<SpreadsheetWorkbook, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .import_spreadsheet_file(&file_path)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn export_spreadsheet_file(
    state: State<'_, AppState>,
    workbook: SpreadsheetWorkbook,
    output_path: String,
) -> Result<usize, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .export_spreadsheet_file(&workbook, &output_path)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn build_library_evidence_workbook(
    state: State<'_, AppState>,
    library_id: String,
) -> Result<SpreadsheetWorkbook, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .build_library_evidence_workbook(&library_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn import_word_docx_file(
    state: State<'_, AppState>,
    file_path: String,
) -> Result<WordDocumentModel, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .import_word_docx_file(&file_path)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn export_word_docx_file(
    state: State<'_, AppState>,
    library_id: String,
    document: WordDocumentModel,
    format_csl: bool,
    numeric: bool,
    output_path: String,
) -> Result<usize, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .export_word_docx_file(&library_id, &document, format_csl, numeric, &output_path)
        .map_err(|e| e.to_string())
}
