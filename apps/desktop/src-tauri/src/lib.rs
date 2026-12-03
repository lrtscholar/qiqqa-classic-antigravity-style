//! Tauri v2 desktop shell wiring `StudioEngine` IPC commands, multi-window/multi-monitor
//! Sioyek Portal tear-off windows (`WebviewWindowBuilder`), background localhost Browser
//! Capture Connector (`127.0.0.1:23119`), and zero-JSON-copy `studio-pdf://` custom protocol
//! serving both verified raw CAS blobs AND rendered SVG PDF page tiles.

mod stylus_bridge;

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::Mutex;

use folio_app::{StudioEngine, StudioOverview};
use folio_ink::{recognize_shape, smart_invert_argb_for_dark_mode, SnappedShape};
use folio_ml::ModelPackManifest;
use folio_model::{InkPoint, KeysetPage, LibraryQuery, SrsCard};
use folio_publish::SpeedReadFrame;
use folio_search::{GroundedExcerpt, SearchHit};
use folio_speech::TtsSentencePlan;
use folio_srs::ReviewRating;
use stylus_bridge::{detect_stylus_capabilities, StylusCapabilities};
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
fn get_model_pack_catalog(state: State<'_, AppState>) -> Result<Vec<ModelPackManifest>, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    Ok(engine.models().catalog().into_iter().cloned().collect())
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
fn get_pivot_matrix(
    state: State<'_, AppState>,
    library_id: String,
    row_axis: String,
    col_axis: String,
) -> Result<Vec<(String, String, u64)>, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    let map: BTreeMap<(String, String), u64> = engine
        .pivot_matrix(&library_id, &row_axis, &col_axis)
        .map_err(|e| e.to_string())?;
    Ok(map.into_iter().map(|((r, c), n)| (r, c, n)).collect())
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
fn search_grounded_qa(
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
fn render_pdf_page_svg(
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
fn generate_pandoc_source(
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
fn generate_latex_source(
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
fn capture_browser_json(
    state: State<'_, AppState>,
    library_id: String,
    payload: serde_json::Value,
) -> Result<folio_app::connector::CaptureResult, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    folio_app::connector::capture_browser_items(&mut engine, &library_id, &payload)
        .map_err(|e| e.to_string())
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

#[tauri::command]
fn sync_cloud_folder_ops(state: State<'_, AppState>) -> Result<folio_sync::SyncReport, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine.sync_replay_ops().map_err(|e| e.to_string())
}

#[tauri::command]
fn diagnose_model_packs(
    state: State<'_, AppState>,
) -> Result<Vec<folio_ml::ModelPackDiagnostic>, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    Ok(engine.diagnose_model_packs())
}

#[tauri::command]
fn push_card_ankiconnect(
    state: State<'_, AppState>,
    deck_name: String,
    card: folio_model::SrsCard,
) -> Result<i64, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    let addr: std::net::SocketAddr = "127.0.0.1:8765"
        .parse()
        .map_err(|e: std::net::AddrParseError| e.to_string())?;
    engine
        .push_card_ankiconnect(addr, &deck_name, &card)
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
            // Supports both:
            //   studio-pdf://tile/<doc_id>/<page_1based>  -> Crisp offline SVG page tile
            //   studio-pdf://<blake3>.<ext>               -> Verified immutable raw CAS bytes
            let path = request.uri().path().trim_start_matches('/');
            let app = ctx.app_handle();
            let state = app.state::<AppState>();

            if let Some(rest) = path.strip_prefix("tile/") {
                let mut segs = rest.split('/');
                let doc_id = segs.next().unwrap_or("");
                let page: u32 = segs.next().and_then(|s| s.parse().ok()).unwrap_or(1);
                let svg_opt = state
                    .engine
                    .lock()
                    .ok()
                    .and_then(|eng| eng.render_pdf_page_svg(doc_id, page, false).ok());
                return match svg_opt {
                    Some(svg) => tauri::http::Response::builder()
                        .status(200)
                        .header("Content-Type", "image/svg+xml")
                        .body(svg.into_bytes())
                        .unwrap(),
                    None => tauri::http::Response::builder()
                        .status(404)
                        .body(b"tile not found".to_vec())
                        .unwrap(),
                };
            }

            let bytes_res = state.engine.lock().ok().and_then(|eng| {
                let (hash, ext) = path.split_once('.').unwrap_or((path, "pdf"));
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
            get_model_pack_catalog,
            query_library_page,
            get_pivot_matrix,
            search_library_hybrid,
            search_grounded_qa,
            render_pdf_page_svg,
            snap_ink_stroke,
            invert_ink_color_dark_mode,
            plan_speedread,
            plan_kokoro_tts,
            review_flashcard,
            generate_typst_source,
            generate_pandoc_source,
            generate_latex_source,
            capture_browser_json,
            import_classic_qiqqa,
            import_zotero_local,
            sync_cloud_folder_ops,
            diagnose_model_packs,
            push_card_ankiconnect,
            open_portal_window,
        ])
        .run(tauri::generate_context!())
        .expect("error running Folio Studio desktop shell");
}
