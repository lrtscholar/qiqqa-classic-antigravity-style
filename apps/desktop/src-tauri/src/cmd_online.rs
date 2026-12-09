//! Online lookups: journal feeds, open scholarly text, Crossref journal search and live citations.

use super::*;

#[tauri::command]
pub(crate) async fn fetch_journal_latest_works(
    request: folio_citations::JournalFeedQuery,
) -> Result<Vec<folio_citations::JournalWorkItem>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        folio_citations::fetch_journal_latest_works(&request).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Downloads an open-access PDF (every hop must be a public http(s) host; at most 36 MB; must
/// be a PDF) and attaches it to the reference record. The download runs without the engine lock.
#[tauri::command]
pub(crate) async fn attach_open_access_pdf(
    state: State<'_, AppState>,
    doc_id: String,
    url: String,
    file_name: String,
) -> Result<Document, String> {
    let bytes = tauri::async_runtime::spawn_blocking(move || {
        folio_citations::fetch_open_access_pdf(&url).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())??;
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .attach_downloaded_pdf(&doc_id, &file_name, &bytes)
        .map_err(|e| e.to_string())
}

/// v1.1.0: proxies allow-listed open scholarly APIs (OpenAlex, Semantic Scholar, arXiv, PubMed,
/// Unpaywall, doi.org) for sources whose servers do not send CORS headers to the webview.
#[tauri::command]
pub(crate) async fn fetch_open_scholarly_text(
    url: String,
    accept: Option<String>,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        folio_citations::fetch_open_scholarly_text(&url, accept.as_deref())
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub(crate) async fn search_crossref_journals(
    query: String,
    rows: Option<usize>,
) -> Result<Vec<folio_citations::JournalCatalogHit>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        folio_citations::search_crossref_journals(&query, rows.unwrap_or(10))
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub(crate) fn fetch_live_citations_for_doc(
    state: State<'_, AppState>,
    library_id: String,
    doc_id: String,
) -> Result<usize, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .fetch_live_citations_for_doc(&library_id, &doc_id)
        .map_err(|e| e.to_string())
}
