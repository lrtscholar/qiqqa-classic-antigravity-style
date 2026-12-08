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

/// Writes the given notes as a real Anki `.apkg` package (schema-11 SQLite collection in a ZIP).
#[tauri::command]
pub(crate) fn export_anki_package(
    notes: Vec<folio_srs::PackageNote>,
    output_path: String,
) -> Result<usize, String> {
    let bytes = folio_srs::write_anki_package(&notes).map_err(|e| e.to_string())?;
    fs::write(&output_path, &bytes).map_err(|e| e.to_string())?;
    Ok(bytes.len())
}

/// Reads the notes of an Anki `.apkg` package without storing anything; the Anki studio merges them.
#[tauri::command]
pub(crate) fn read_anki_package(file_path: String) -> Result<folio_srs::PackageContents, String> {
    let raw = fs::read(&file_path).map_err(|e| e.to_string())?;
    folio_srs::read_anki_package(&raw).map_err(|e| e.to_string())
}

/// AnkiConnect actions the Anki studio may send. Anything else is refused, so the webview cannot
/// use this proxy to delete notes or change Anki's settings.
const ANKICONNECT_ACTIONS: &[&str] = &[
    "version",
    "deckNames",
    "createDeck",
    "addNotes",
    "findNotes",
    "notesInfo",
    "updateNoteFields",
    "updateNoteTags",
];

/// AnkiConnect fetches URLs and reads local paths named in a note's picture/audio/video lists;
/// the Anki studio never sends those, so they are removed rather than passed on.
fn strip_media_fetches(params: &mut serde_json::Value) {
    let mut strip = |note: &mut serde_json::Value| {
        if let Some(obj) = note.as_object_mut() {
            for key in ["picture", "audio", "video"] {
                obj.remove(key);
            }
        }
    };
    if let Some(notes) = params
        .get_mut("notes")
        .and_then(serde_json::Value::as_array_mut)
    {
        notes.iter_mut().for_each(&mut strip);
    }
    if let Some(note) = params.get_mut("note") {
        strip(note);
    }
}

/// Sends one AnkiConnect v6 request to Anki on this computer (127.0.0.1 only). Going through the
/// desktop engine avoids the webview's CORS and CSP limits.
#[tauri::command]
pub(crate) fn ankiconnect_call(
    action: String,
    params: Option<serde_json::Value>,
    port: Option<u16>,
) -> Result<serde_json::Value, String> {
    if !ANKICONNECT_ACTIONS.contains(&action.as_str()) {
        return Err(format!("AnkiConnect action '{action}' is not allowed"));
    }
    let addr = std::net::SocketAddr::from(([127, 0, 0, 1], port.unwrap_or(8765)));
    let mut payload = serde_json::json!({ "action": action, "version": 6 });
    if let Some(mut p) = params {
        strip_media_fetches(&mut p);
        payload["params"] = p;
    }
    folio_srs::send_ankiconnect_request(addr, &payload).map_err(|e| e.to_string())
}

/// A desktop card with its deck name, for the one-time move into the Anki studio.
#[derive(serde::Serialize)]
pub(crate) struct MigrationCard {
    card: SrsCard,
    deck_name: Option<String>,
}

/// Every live desktop card, suspended ones included, with no limit.
#[tauri::command]
pub(crate) fn list_srs_cards_for_migration(
    state: State<'_, AppState>,
) -> Result<Vec<MigrationCard>, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    Ok(engine
        .list_srs_cards_for_migration()
        .map_err(|e| e.to_string())?
        .into_iter()
        .map(|(card, deck_name)| MigrationCard { card, deck_name })
        .collect())
}
