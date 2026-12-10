//! Plain file read/write commands for user-chosen paths.

use super::*;

#[tauri::command]
pub(crate) fn write_base64_file(
    output_path: String,
    bytes_base64: String,
) -> Result<usize, String> {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(&bytes_base64)
        .map_err(|e| e.to_string())?;
    fs::write(&output_path, &bytes).map_err(|e| e.to_string())?;
    Ok(bytes.len())
}

/// Writes a copy of a PDF with Folio's annotations added as standard PDF annotations
/// (crates/folio-pdf annot_export). The source bytes come from the reader's loaded PDF.
#[tauri::command]
pub(crate) fn export_annotated_pdf(
    pdf_base64: String,
    annotations: Vec<folio_pdf::annot_export::ExportAnnotation>,
    output_path: String,
) -> Result<folio_pdf::annot_export::ExportReport, String> {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(&pdf_base64)
        .map_err(|e| e.to_string())?;
    let (out, report) = folio_pdf::annot_export::write_annotations(&bytes, &annotations)
        .map_err(|e| e.to_string())?;
    fs::write(&output_path, &out).map_err(|e| e.to_string())?;
    Ok(report)
}

#[tauri::command]
pub(crate) fn write_text_file(output_path: String, content: String) -> Result<usize, String> {
    fs::write(&output_path, content.as_bytes()).map_err(|e| e.to_string())?;
    Ok(content.len())
}

#[tauri::command]
pub(crate) fn read_text_file(input_path: String) -> Result<String, String> {
    fs::read_to_string(&input_path).map_err(|e| e.to_string())
}
