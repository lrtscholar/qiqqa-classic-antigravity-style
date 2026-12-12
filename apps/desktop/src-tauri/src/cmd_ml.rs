//! Model packs, hybrid search, grounded Q&A, speech, speed reading and expeditions.

use super::*;

#[tauri::command]
pub(crate) fn get_model_pack_catalog(
    state: State<'_, AppState>,
) -> Result<Vec<ModelPackManifest>, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    Ok(engine.models().catalog().into_iter().cloned().collect())
}

#[tauri::command]
pub(crate) fn download_model_pack(
    state: State<'_, AppState>,
    pack_id: String,
    url: String,
) -> Result<ModelPackInstallReceipt, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .download_model_pack_by_id(&pack_id, &url)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn uninstall_model_pack(
    state: State<'_, AppState>,
    pack_id: String,
) -> Result<bool, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .uninstall_model_pack_by_id(&pack_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn diagnose_model_packs(
    state: State<'_, AppState>,
) -> Result<Vec<ModelPackDiagnostic>, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    Ok(engine.diagnose_model_packs())
}

#[tauri::command]
pub(crate) fn search_library_hybrid(
    state: State<'_, AppState>,
    library_id: String,
    query: String,
    limit: usize,
) -> Result<Vec<SearchHit>, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .search_hybrid(&library_id, &query, limit)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn search_library_fulltext(
    state: State<'_, AppState>,
    library_id: String,
    query: String,
) -> Result<(Vec<SearchHit>, Vec<folio_app::HydratedDocSummary>), String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .search_library_fulltext(&library_id, &query)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn search_grounded_qa(
    state: State<'_, AppState>,
    library_id: String,
    question: String,
    max_excerpts: usize,
) -> Result<(Vec<SearchHit>, Vec<GroundedExcerpt>), String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .search_and_answer_grounded(&library_id, &question, max_excerpts)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn synthesize_read_aloud_audio(
    state: State<'_, AppState>,
    text: String,
    voice_id: String,
    speed: f32,
) -> Result<SynthesizedAudioView, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .synthesize_read_aloud_audio(&text, &voice_id, speed)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn plan_kokoro_tts(
    state: State<'_, AppState>,
    text: String,
    voice_id: String,
    speed: f32,
) -> Result<Vec<TtsSentencePlan>, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .plan_tts(&text, &voice_id, speed)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn plan_speedread(
    state: State<'_, AppState>,
    text: String,
    wpm: u32,
) -> Result<Vec<SpeedReadFrame>, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    Ok(engine.build_speedread(&text, wpm))
}

#[tauri::command]
pub(crate) fn run_expedition_and_autotags(
    state: State<'_, AppState>,
    library_id: String,
    whitelist: Vec<String>,
    blacklist: Vec<String>,
    num_themes: usize,
    persist_tags: bool,
) -> Result<ExpeditionView, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .run_expedition_and_autotags(
            &library_id,
            &whitelist,
            &blacklist,
            num_themes,
            persist_tags,
        )
        .map_err(|e| e.to_string())
}
