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
/// `remove_refs` names annotations already in the file (PDF.js ids) that Folio imported and the
/// user then edited or deleted; they are taken out so the copy has no duplicates.
///
/// Decoding, rewriting and saving run on a blocking worker so a large PDF does not freeze the
/// window; `folio://annotated-pdf-progress` reports each stage (`reading`, `writing`, `saving`).
#[tauri::command]
pub(crate) async fn export_annotated_pdf(
    app: tauri::AppHandle,
    pdf_base64: String,
    annotations: Vec<folio_pdf::annot_export::ExportAnnotation>,
    remove_refs: Option<Vec<String>>,
    output_path: String,
) -> Result<folio_pdf::annot_export::ExportReport, String> {
    let progress = move |stage: &str| {
        let _ = app.emit(
            "folio://annotated-pdf-progress",
            serde_json::json!({ "stage": stage }),
        );
    };
    tauri::async_runtime::spawn_blocking(move || {
        progress("reading");
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(&pdf_base64)
            .map_err(|e| e.to_string())?;
        progress("writing");
        let (out, report) = folio_pdf::annot_export::write_annotations_replacing(
            &bytes,
            &annotations,
            &remove_refs.unwrap_or_default(),
        )
        .map_err(|e| e.to_string())?;
        progress("saving");
        folio_citations::write_file_atomically(std::path::Path::new(&output_path), &out)
            .map_err(|e| e.to_string())?;
        Ok(report)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub(crate) fn write_text_file(output_path: String, content: String) -> Result<usize, String> {
    // Atomic (temporary file, fsync, rename): biber or latexmk reading an auto-exported .bib
    // never sees a half-written file.
    folio_citations::write_file_atomically(std::path::Path::new(&output_path), content.as_bytes())
        .map_err(|e| e.to_string())?;
    Ok(content.len())
}

#[tauri::command]
pub(crate) fn read_text_file(input_path: String) -> Result<String, String> {
    fs::read_to_string(&input_path).map_err(|e| e.to_string())
}
