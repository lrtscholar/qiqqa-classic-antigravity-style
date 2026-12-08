//! Systematic-review screening and citation network commands.

use super::*;

#[tauri::command]
pub(crate) fn get_screening_queue(
    state: State<'_, AppState>,
    library_id: String,
    model_preset: String,
) -> Result<ScreeningQueueView, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .get_screening_queue(&library_id, &model_preset)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn record_screening_decision(
    state: State<'_, AppState>,
    library_id: String,
    doc_id: String,
    decision: i8,
    predicted_score: f32,
    model_preset: String,
    reason: Option<String>,
) -> Result<ScreeningQueueView, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .record_screening_decision_with_reason(
            &library_id,
            &doc_id,
            decision,
            predicted_score,
            &model_preset,
            reason.as_deref().unwrap_or(""),
        )
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn get_citation_network_view(
    state: State<'_, AppState>,
    library_id: String,
) -> Result<CitationNetworkView, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .get_citation_network_view(&library_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn add_manual_citation_edge(
    state: State<'_, AppState>,
    library_id: String,
    citing_key: String,
    cited_key: String,
) -> Result<CitationNetworkView, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .add_manual_citation_edge(&library_id, &citing_key, &cited_key)
        .map_err(|e| e.to_string())
}
