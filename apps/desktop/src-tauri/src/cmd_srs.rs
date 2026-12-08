//! Flashcards, spaced repetition, APKG import/export and AnkiConnect.

use super::*;

#[tauri::command]
pub(crate) fn create_flashcard_simple(
    state: State<'_, AppState>,
    library_id: String,
    source_anchor_id: Option<String>,
    front: String,
    back: String,
    kind: String,
) -> Result<SrsCard, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .create_flashcard_simple(
            &library_id,
            source_anchor_id,
            &front,
            &back,
            CardKind::parse(&kind),
        )
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn export_library_apkg_to_file(
    state: State<'_, AppState>,
    deck_name: String,
    output_path: String,
) -> Result<usize, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    let bytes = engine
        .export_library_apkg(&deck_name)
        .map_err(|e| e.to_string())?;
    fs::write(&output_path, &bytes).map_err(|e| e.to_string())?;
    Ok(bytes.len())
}

#[tauri::command]
pub(crate) fn review_flashcard(
    state: State<'_, AppState>,
    mut card: SrsCard,
    rating: u8,
    duration_ms: u32,
) -> Result<SrsCard, String> {
    let r = match rating {
        1 => ReviewRating::Again,
        2 => ReviewRating::Hard,
        4 => ReviewRating::Easy,
        _ => ReviewRating::Good,
    };
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .review_srs_card(&mut card, r, duration_ms)
        .map_err(|e| e.to_string())?;
    Ok(card)
}

#[tauri::command]
pub(crate) fn preview_srs_card_intervals(
    state: State<'_, AppState>,
    card: SrsCard,
) -> Result<SchedulePreview, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .preview_srs_card_intervals(&card)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn import_apkg_file(
    state: State<'_, AppState>,
    library_id: String,
    file_path: String,
) -> Result<Vec<SrsCard>, String> {
    let raw = fs::read(&file_path).map_err(|e| e.to_string())?;
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .import_apkg_bytes(&library_id, &raw)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn ping_ankiconnect(state: State<'_, AppState>) -> Result<u64, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    let addr: std::net::SocketAddr = "127.0.0.1:8765"
        .parse()
        .map_err(|e: std::net::AddrParseError| e.to_string())?;
    engine.ping_ankiconnect(addr).map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn push_card_ankiconnect(
    state: State<'_, AppState>,
    deck_name: String,
    card: SrsCard,
) -> Result<i64, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    let addr: std::net::SocketAddr = "127.0.0.1:8765"
        .parse()
        .map_err(|e: std::net::AddrParseError| e.to_string())?;
    engine
        .push_card_ankiconnect(addr, &deck_name, &card)
        .map_err(|e| e.to_string())
}
