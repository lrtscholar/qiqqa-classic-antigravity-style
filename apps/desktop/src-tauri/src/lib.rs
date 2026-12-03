//! Tauri v2 desktop shell wiring `StudioEngine` IPC commands, multi-window/multi-monitor
//! Sioyek Portal tear-off windows (`WebviewWindowBuilder`), and zero-JSON-copy `studio-pdf://`
//! custom protocol streaming for raw PDF/EPUB CAS blobs.

mod stylus_bridge;

use std::path::PathBuf;
use std::sync::Mutex;

use folio_app::{StudioEngine, StudioOverview};
use folio_ink::{SnappedShape, recognize_shape, smart_invert_argb_for_dark_mode};
use folio_model::{InkPoint, KeysetPage, LibraryQuery, SrsCard};
use folio_publish::SpeedReadFrame;
use folio_search::SearchHit;
use folio_speech::TtsSentencePlan;
use folio_srs::ReviewRating;
use stylus_bridge::{StylusCapabilities, detect_stylus_capabilities};
use tauri::{Manager, State, WebviewUrl, WebviewWindowBuilder};

struct AppState {
    engine: Mutex<StudioEngine>,
}

#[tauri::command]
fn get_studio_overview(state: State<'_, AppState>) -> Result<StudioOverview, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine.overview().map_err(|e| e.to_string())
}

#[tauri::command]
fn get_stylus_capabilities() -> StylusCapabilities {
    detect_stylus_capabilities()
}

#[tauri::command]
fn query_library_page(
    state: State<'_, AppState>,
    query: LibraryQuery,
) -> Result<KeysetPage, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine.query_library(&query).map_err(|e| e.to_string())
}

#[tauri::command]
fn search_library_hybrid(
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
fn snap_ink_stroke(points: Vec<InkPoint>) -> Option<SnappedShape> {
    recognize_shape(&points)
}

#[tauri::command]
fn invert_ink_color_dark_mode(argb: u32) -> u32 {
    smart_invert_argb_for_dark_mode(argb)
}

#[tauri::command]
fn plan_speedread(
    state: State<'_, AppState>,
    text: String,
    wpm: u32,
) -> Result<Vec<SpeedReadFrame>, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    Ok(engine.build_speedread(&text, wpm))
}

#[tauri::command]
fn plan_kokoro_tts(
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
fn review_flashcard(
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
fn generate_typst_source(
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
fn import_classic_qiqqa(
    state: State<'_, AppState>,
    qiqqa_dir: String,
    library_id: String,
) -> Result<folio_import_qiqqa::QiqqaImportReport, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .import_qiqqa(&qiqqa_dir, &library_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn import_zotero_local(
    state: State<'_, AppState>,
    zotero_dir: String,
    library_id: String,
) -> Result<folio_import_zotero::ZoteroImportReport, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .import_zotero(&zotero_dir, &library_id)
        .map_err(|e| e.to_string())
}

/// Opens a tear-off multi-window / multi-monitor Sioyek Portal or side-by-side Reader window.
#[tauri::command]
fn open_portal_window(
    app: tauri::AppHandle,
    portal_id: String,
    title: String,
    target_doc_id: String,
    page: u32,
) -> Result<(), String> {
    let label = format!("portal_{portal_id}");
    if let Some(existing) = app.get_webview_window(&label) {
        let _ = existing.set_focus();
        return Ok(());
    }
    let url = format!("index.html?view=portal&doc={target_doc_id}&page={page}");
    WebviewWindowBuilder::new(&app, &label, WebviewUrl::App(url.into()))
        .title(format!("Portal — {title}"))
        .inner_size(760.0, 860.0)
        .resizable(true)
        .build()
        .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn run() {
    tauri::Builder::default()
        .register_uri_scheme_protocol("studio-pdf", |ctx, request| {
            // Streams verified immutable CAS PDF/EPUB bytes directly without JSON base64 overhead.
            let uri = request.uri().path().trim_start_matches('/');
            let app = ctx.app_handle();
            let state = app.state::<AppState>();
            let bytes_res = state.engine.lock().ok().and_then(|eng| {
                let (hash, ext) = uri.split_once('.').unwrap_or((uri, "pdf"));
                eng.cas().get_verified(hash, ext).ok()
            });
            match bytes_res {
                Some(bytes) => tauri::http::Response::builder()
                    .status(200)
                    .header("Content-Type", "application/octet-stream")
                    .body(bytes)
                    .unwrap(),
                None => tauri::http::Response::builder()
                    .status(404)
                    .body(b"blob not found".to_vec())
                    .unwrap(),
            }
        })
        .setup(|app| {
            let data_dir: PathBuf = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| PathBuf::from("./folio-studio-data"));
            let mut engine = StudioEngine::open(&data_dir).map_err(|e| e.to_string())?;
            let _ = engine.ensure_default_library();
            app.manage(AppState {
                engine: Mutex::new(engine),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_studio_overview,
            get_stylus_capabilities,
            query_library_page,
            search_library_hybrid,
            snap_ink_stroke,
            invert_ink_color_dark_mode,
            plan_speedread,
            plan_kokoro_tts,
            review_flashcard,
            generate_typst_source,
            import_classic_qiqqa,
            import_zotero_local,
            open_portal_window,
        ])
        .run(tauri::generate_context!())
        .expect("error running Folio Studio desktop shell");
}
