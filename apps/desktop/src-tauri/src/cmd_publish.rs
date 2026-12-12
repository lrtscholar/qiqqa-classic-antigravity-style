//! Typst/Pandoc/LaTeX output, PDF page SVGs, bibliographies, CSL previews and DOCX tools.

use super::*;

#[tauri::command]
pub(crate) fn compile_typst_manuscript(
    state: State<'_, AppState>,
    library_id: String,
    typst_source: String,
) -> Result<CompiledTypstView, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .compile_typst_for_library(&library_id, &typst_source)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn generate_typst_source(
    state: State<'_, AppState>,
    title: String,
    author: String,
    body_markup: String,
    bib_filename: String,
    csl_style: String,
) -> Result<String, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    Ok(engine.build_typst_manuscript(&title, &author, &body_markup, &bib_filename, &csl_style))
}

#[tauri::command]
pub(crate) fn generate_pandoc_source(
    state: State<'_, AppState>,
    title: String,
    authors: Vec<String>,
    body_md: String,
    bib_filename: String,
    csl_filename: String,
) -> Result<String, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    Ok(engine.build_pandoc_manuscript(&title, &authors, &body_md, &bib_filename, &csl_filename))
}

#[tauri::command]
pub(crate) fn generate_latex_source(
    state: State<'_, AppState>,
    title: String,
    authors: Vec<String>,
    body_md: String,
    bib_filename: String,
) -> Result<String, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    Ok(engine.build_latex_manuscript(&title, &authors, &body_md, &bib_filename))
}

#[tauri::command]
pub(crate) fn render_pdf_page_svg(
    state: State<'_, AppState>,
    doc_id: String,
    page: u32,
    dark_mode: bool,
) -> Result<String, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .render_pdf_page_svg(&doc_id, page, dark_mode)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn render_library_csl_preview(
    state: State<'_, AppState>,
    library_id: String,
    citekeys: Vec<String>,
    doc_ids: Option<Vec<String>>,
    numeric: bool,
) -> Result<(Vec<String>, Vec<String>), String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    if let Some(ids) = doc_ids {
        if ids.len() != citekeys.len() {
            return Err("Review the selected sources in Quick Word.".into());
        }
        let spans = citekeys
            .into_iter()
            .zip(ids)
            .map(|(key, id)| folio_app::WordCitationSpan {
                keys: vec![key],
                doc_ids: vec![id],
                ..Default::default()
            })
            .collect::<Vec<_>>();
        return engine
            .render_word_clusters(&library_id, &spans, numeric)
            .map_err(|e| e.to_string());
    }
    engine
        .render_library_csl_preview(&library_id, &citekeys, numeric)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn import_bibliography_file(
    state: State<'_, AppState>,
    library_id: String,
    file_path: String,
) -> Result<Vec<Document>, String> {
    let raw = fs::read_to_string(&file_path).map_err(|e| e.to_string())?;
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .import_bibliography_text(&library_id, &file_path, &raw)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn export_library_bibliography_file(
    state: State<'_, AppState>,
    library_id: String,
    format: String,
    output_path: String,
) -> Result<usize, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    let text = if format.eq_ignore_ascii_case("ris") {
        engine
            .export_library_ris(&library_id)
            .map_err(|e| e.to_string())?
    } else {
        engine
            .export_library_bibtex(&library_id)
            .map_err(|e| e.to_string())?
    };
    fs::write(&output_path, text.as_bytes()).map_err(|e| e.to_string())?;
    Ok(text.len())
}

#[tauri::command]
pub(crate) fn generate_annotation_report_md(
    state: State<'_, AppState>,
    library_id: String,
    title: String,
) -> Result<(usize, String), String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .generate_library_annotation_report(&library_id, &title)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn migrate_qiqqa_docx_file(
    state: State<'_, AppState>,
    library_id: String,
    input_path: String,
    output_path: String,
) -> Result<folio_import_qiqqa::DocxInCiteMigrationReport, String> {
    let raw = fs::read(&input_path).map_err(|e| e.to_string())?;
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    let (out_bytes, report) = engine
        .migrate_qiqqa_docx(&library_id, &raw)
        .map_err(|e| e.to_string())?;
    fs::write(&output_path, &out_bytes).map_err(|e| e.to_string())?;
    Ok(report)
}

#[tauri::command]
pub(crate) fn format_docx_file(
    state: State<'_, AppState>,
    library_id: String,
    input_path: String,
    output_path: String,
    citekeys: Vec<String>,
    doc_ids: Option<Vec<String>>,
    numeric: bool,
) -> Result<usize, String> {
    let raw = fs::read(&input_path).map_err(|e| e.to_string())?;
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    let (out_bytes, count) = engine
        .format_docx_with_csl_ids(&library_id, &raw, &citekeys, doc_ids.as_deref(), numeric)
        .map_err(|e| e.to_string())?;
    fs::write(&output_path, &out_bytes).map_err(|e| e.to_string())?;
    Ok(count)
}
