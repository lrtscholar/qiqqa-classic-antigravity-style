//! Tauri v2 desktop shell wiring full SQLite/CAS `StudioEngine` CRUD IPC commands,
//! native OS file/folder dialogs (`tauri-plugin-dialog`), auto-spawned background
//! Browser Capture (`127.0.0.1:23119`) & Watch Folder daemons, Local LAN P2P sync,
//! pure-Rust Typst v0.15 SVG/PDF compilation, stylus cadence telemetry, multi-window
//! Sioyek Portals (`WebviewWindowBuilder`), and zero-copy `studio-pdf://` streaming.

mod stylus_bridge;

use std::collections::BTreeMap;
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use base64::Engine as _;
use folio_app::{
    CompiledTypstView, DecodedInkStroke, DocumentDetailPayload, StudioBootstrapPayload,
    StudioEngine, StudioOverview, SynthesizedAudioView,
};
use folio_ingest::IngestOutcome;
use folio_ink::{SnappedShape, recognize_shape, smart_invert_argb_for_dark_mode};
use folio_ml::{ModelPackDiagnostic, ModelPackInstallReceipt, ModelPackManifest};
use folio_model::{
    Annotation, AnnotationKind, AudioRecording, CanvasRecord, CardKind, Document, InkPoint,
    KeysetPage, LibraryQuery, Note, SrsCard, StrokeTool, WatchFolderSpec,
};
use folio_publish::SpeedReadFrame;
use folio_search::{GroundedExcerpt, SearchHit};
use folio_speech::TtsSentencePlan;
use folio_srs::ReviewRating;
use stylus_bridge::{
    StylusCapabilities, StylusSample, StylusTelemetryRing, StylusTelemetrySnapshot,
    detect_stylus_capabilities,
};
use tauri::{Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};

struct AppState {
    engine: Arc<Mutex<StudioEngine>>,
    stylus: StylusTelemetryRing,
    lan_listener_active: Arc<AtomicBool>,
}

#[tauri::command]
fn get_studio_overview(state: State<'_, AppState>) -> Result<StudioOverview, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine.overview().map_err(|e| e.to_string())
}

#[tauri::command]
fn bootstrap_studio_state(state: State<'_, AppState>) -> Result<StudioBootstrapPayload, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine.bootstrap_state().map_err(|e| e.to_string())
}

#[tauri::command]
fn get_stylus_capabilities() -> StylusCapabilities {
    detect_stylus_capabilities()
}

#[tauri::command]
fn push_stylus_batch(
    state: State<'_, AppState>,
    samples: Vec<StylusSample>,
    palm_rejections: u64,
) -> StylusTelemetrySnapshot {
    state.stylus.push_batch(&samples, palm_rejections);
    state.stylus.snapshot()
}

#[tauri::command]
fn get_stylus_telemetry(state: State<'_, AppState>) -> StylusTelemetrySnapshot {
    state.stylus.snapshot()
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
fn ingest_local_files(
    state: State<'_, AppState>,
    library_id: String,
    paths: Vec<String>,
    tags: Vec<String>,
) -> Result<Vec<IngestOutcome>, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    let mut outcomes = Vec::with_capacity(paths.len());
    for p in paths {
        let out = engine
            .ingest_local_file(&library_id, &p, &tags)
            .map_err(|e| e.to_string())?;
        outcomes.push(out);
    }
    Ok(outcomes)
}

#[tauri::command]
fn ingest_dropped_bytes(
    state: State<'_, AppState>,
    library_id: String,
    filename: String,
    bytes_base64: String,
    tags: Vec<String>,
) -> Result<IngestOutcome, String> {
    let raw = base64::engine::general_purpose::STANDARD
        .decode(&bytes_base64)
        .map_err(|e| e.to_string())?;
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .ingest_document_bytes(&library_id, &filename, &raw, &tags)
        .map_err(|e| e.to_string())
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
fn create_vanilla_reference(
    state: State<'_, AppState>,
    library_id: String,
    title: String,
    authors: String,
    year: Option<i32>,
    venue: String,
    doi: Option<String>,
    bibtex_raw: String,
) -> Result<Document, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .create_vanilla_reference(
            &library_id,
            &title,
            &authors,
            year,
            &venue,
            doi,
            &bibtex_raw,
        )
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn update_document_meta(
    state: State<'_, AppState>,
    doc_id: String,
    reading_stage: String,
    rating: u8,
    is_favourite: bool,
    add_tags: Vec<String>,
) -> Result<Document, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .update_document_meta(&doc_id, &reading_stage, rating, is_favourite, &add_tags)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn get_document_detail(
    state: State<'_, AppState>,
    doc_id: String,
) -> Result<Option<DocumentDetailPayload>, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .get_document_detail(&doc_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
fn add_document_annotation(
    state: State<'_, AppState>,
    doc_id: String,
    kind: String,
    page: Option<u32>,
    epub_cfi: Option<String>,
    quote: String,
    comment: String,
    color_argb: u32,
) -> Result<Annotation, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .add_document_annotation(
            &doc_id,
            AnnotationKind::parse(&kind),
            page,
            epub_cfi,
            quote,
            comment,
            color_argb,
        )
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn save_note_markdown(
    state: State<'_, AppState>,
    note_id: Option<String>,
    library_id: String,
    title: String,
    markdown: String,
) -> Result<Note, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .save_note_markdown(note_id.as_deref(), &library_id, &title, &markdown)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn save_canvas_json(
    state: State<'_, AppState>,
    canvas_id: Option<String>,
    library_id: String,
    title: String,
    jsoncanvas_str: String,
) -> Result<CanvasRecord, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .save_canvas_json(canvas_id.as_deref(), &library_id, &title, &jsoncanvas_str)
        .map_err(|e| e.to_string())
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
fn save_ink_stroke_points(
    state: State<'_, AppState>,
    library_id: String,
    notebook_id: String,
    page_index: u32,
    layer_id: String,
    tool: String,
    color_argb: u32,
    base_width: f32,
    audio_offset_ms: Option<i64>,
    points: Vec<InkPoint>,
) -> Result<DecodedInkStroke, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .save_ink_stroke_points(
            &library_id,
            &notebook_id,
            page_index,
            &layer_id,
            StrokeTool::parse(&tool),
            color_argb,
            base_width,
            audio_offset_ms,
            &points,
        )
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_ink_stroke(state: State<'_, AppState>, stroke_id: String) -> Result<(), String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .delete_ink_stroke(&stroke_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn save_audio_recording_bytes(
    state: State<'_, AppState>,
    library_id: String,
    ext: String,
    bytes_base64: String,
    duration_ms: u64,
) -> Result<AudioRecording, String> {
    let raw = base64::engine::general_purpose::STANDARD
        .decode(&bytes_base64)
        .map_err(|e| e.to_string())?;
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .save_audio_recording_bytes(&library_id, &ext, &raw, duration_ms)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn create_flashcard_simple(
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
fn export_library_apkg_to_file(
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
fn add_watch_folder(
    state: State<'_, AppState>,
    library_id: String,
    path: String,
    auto_tags: Vec<String>,
    recursive: bool,
) -> Result<Vec<WatchFolderSpec>, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .add_watch_folder(
            &library_id,
            WatchFolderSpec {
                path,
                auto_tags,
                recursive,
            },
        )
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn scan_all_watch_folders(state: State<'_, AppState>, library_id: String) -> Result<usize, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .scan_all_watch_folders(&library_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn enrich_document_by_identifier(
    state: State<'_, AppState>,
    library_id: String,
    doc_id: Option<String>,
    identifier: String,
) -> Result<Document, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .enrich_document_by_identifier(&library_id, doc_id.as_deref(), &identifier)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn compile_typst_manuscript(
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
fn write_base64_file(output_path: String, bytes_base64: String) -> Result<usize, String> {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(&bytes_base64)
        .map_err(|e| e.to_string())?;
    fs::write(&output_path, &bytes).map_err(|e| e.to_string())?;
    Ok(bytes.len())
}

#[tauri::command]
fn synthesize_read_aloud_audio(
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
fn download_model_pack(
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
fn uninstall_model_pack(state: State<'_, AppState>, pack_id: String) -> Result<bool, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .uninstall_model_pack_by_id(&pack_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn start_lan_sync_listener(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    library_id: String,
    bind_addr: String,
) -> Result<String, String> {
    if state.lan_listener_active.swap(true, Ordering::SeqCst) {
        return Ok(format!("LAN P2P listener already active on {bind_addr}"));
    }
    let listener = match std::net::TcpListener::bind(&bind_addr) {
        Ok(l) => l,
        Err(e) => {
            state.lan_listener_active.store(false, Ordering::SeqCst);
            return Err(format!(
                "Failed to bind LAN P2P listener on {bind_addr}: {e}"
            ));
        }
    };
    let actual_addr = listener
        .local_addr()
        .map(|a| a.to_string())
        .unwrap_or_else(|_| bind_addr.clone());
    let engine_arc = Arc::clone(&state.engine);
    let active_flag = Arc::clone(&state.lan_listener_active);
    let handle = app.clone();

    let _ = std::thread::Builder::new()
        .name("folio-lan-sync".into())
        .spawn(move || {
            let _ = listener.set_nonblocking(true);
            while active_flag.load(Ordering::SeqCst) {
                match listener.accept() {
                    Ok((stream, _peer)) => {
                        let _ = stream.set_nonblocking(false);
                        let synced_peer = engine_arc
                            .lock()
                            .ok()
                            .and_then(|eng| eng.serve_lan_sync_stream(stream, &library_id).ok());
                        if let Some(peer_id) = synced_peer {
                            let _ = handle.emit("folio://lan-peer-synced", peer_id);
                        }
                    }
                    Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                        std::thread::sleep(Duration::from_millis(180));
                    }
                    Err(_) => break,
                }
            }
            active_flag.store(false, Ordering::SeqCst);
        });

    Ok(format!("Listening for LAN peers on {actual_addr}"))
}

#[tauri::command]
fn sync_with_lan_peer_addr(
    state: State<'_, AppState>,
    library_id: String,
    peer_addr: String,
) -> Result<folio_sync::LanSyncSummary, String> {
    let addr: std::net::SocketAddr = peer_addr
        .parse()
        .map_err(|e: std::net::AddrParseError| format!("Invalid IP:port ({e})"))?;
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .sync_with_lan_peer(addr, &library_id, &[])
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn export_ink_notebook_pdf_file(
    state: State<'_, AppState>,
    notebook_id: String,
    title: String,
    output_path: String,
) -> Result<usize, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    let pdf_bytes = engine
        .export_notebook_pdf(&notebook_id, &title, 1)
        .map_err(|e| e.to_string())?;
    fs::write(&output_path, &pdf_bytes).map_err(|e| e.to_string())?;
    Ok(pdf_bytes.len())
}

#[tauri::command]
fn migrate_qiqqa_docx_file(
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
fn format_docx_file(
    state: State<'_, AppState>,
    library_id: String,
    input_path: String,
    output_path: String,
    citekeys: Vec<String>,
    numeric: bool,
) -> Result<usize, String> {
    let raw = fs::read(&input_path).map_err(|e| e.to_string())?;
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    let (out_bytes, count) = engine
        .format_docx_with_csl(&library_id, &raw, &citekeys, numeric)
        .map_err(|e| e.to_string())?;
    fs::write(&output_path, &out_bytes).map_err(|e| e.to_string())?;
    Ok(count)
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
fn diagnose_model_packs(state: State<'_, AppState>) -> Result<Vec<ModelPackDiagnostic>, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    Ok(engine.diagnose_model_packs())
}

#[tauri::command]
fn push_card_ankiconnect(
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

fn mime_for_ext(ext: &str) -> &'static str {
    match ext.to_ascii_lowercase().as_str() {
        "pdf" => "application/pdf",
        "epub" => "application/epub+zip",
        "wav" => "audio/wav",
        "webm" => "audio/webm",
        "ogg" => "audio/ogg",
        "svg" => "image/svg+xml",
        _ => "application/octet-stream",
    }
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .register_uri_scheme_protocol("studio-pdf", |ctx, request| {
            // Supports:
            //   studio-pdf://localhost/tile/<doc_id>/<page_1based> -> Crisp offline SVG page tile
            //   studio-pdf://localhost/<blake3>.<ext>              -> Verified raw CAS blob (PDF/EPUB/audio)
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
                        .header("Access-Control-Allow-Origin", "*")
                        .body(svg.into_bytes())
                        .unwrap(),
                    None => tauri::http::Response::builder()
                        .status(404)
                        .body(b"tile not found".to_vec())
                        .unwrap(),
                };
            }

            let (hash, ext) = path.split_once('.').unwrap_or((path, "pdf"));
            let bytes_res = state
                .engine
                .lock()
                .ok()
                .and_then(|eng| eng.cas().get_verified(hash, ext).ok());
            match bytes_res {
                Some(bytes) => tauri::http::Response::builder()
                    .status(200)
                    .header("Content-Type", mime_for_ext(ext))
                    .header("Access-Control-Allow-Origin", "*")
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
            let default_lib = engine.ensure_default_library().map_err(|e| e.to_string())?;
            let lib_id = default_lib.id.clone();

            let shared_engine = Arc::new(Mutex::new(engine));
            app.manage(AppState {
                engine: Arc::clone(&shared_engine),
                stylus: StylusTelemetryRing::default(),
                lan_listener_active: Arc::new(AtomicBool::new(false)),
            });

            // Background Daemon #1: Auto-spawn localhost Browser Capture Connector (127.0.0.1:23119)
            {
                let eng = Arc::clone(&shared_engine);
                let handle = app.handle().clone();
                let capture_lib = lib_id.clone();
                let _ = std::thread::Builder::new()
                    .name("folio-browser-capture".into())
                    .spawn(move || {
                        if let Ok(listener) = std::net::TcpListener::bind("127.0.0.1:23119") {
                            for stream in listener.incoming().flatten() {
                                let res = eng.lock().ok().and_then(|mut guard| {
                                    folio_app::connector::handle_browser_connector_stream(
                                        stream,
                                        &mut guard,
                                        &capture_lib,
                                    )
                                    .ok()
                                });
                                if let Some(cap) = res
                                    && cap.saved > 0
                                {
                                    let _ = handle.emit("folio://capture-received", cap);
                                }
                            }
                        }
                    });
            }

            // Background Daemon #2: Periodic Watch Folder scanner (every 15 seconds)
            {
                let eng = Arc::clone(&shared_engine);
                let handle = app.handle().clone();
                let watch_lib = lib_id;
                let _ = std::thread::Builder::new()
                    .name("folio-watch-folders".into())
                    .spawn(move || {
                        loop {
                            std::thread::sleep(Duration::from_secs(15));
                            let added = eng
                                .lock()
                                .ok()
                                .and_then(|mut guard| guard.scan_all_watch_folders(&watch_lib).ok())
                                .unwrap_or(0);
                            if added > 0 {
                                let _ = handle.emit("folio://watch-ingested", added);
                            }
                        }
                    });
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_studio_overview,
            bootstrap_studio_state,
            get_stylus_capabilities,
            push_stylus_batch,
            get_stylus_telemetry,
            get_model_pack_catalog,
            query_library_page,
            ingest_local_files,
            ingest_dropped_bytes,
            create_vanilla_reference,
            update_document_meta,
            get_document_detail,
            add_document_annotation,
            save_note_markdown,
            save_canvas_json,
            save_ink_stroke_points,
            delete_ink_stroke,
            save_audio_recording_bytes,
            create_flashcard_simple,
            export_library_apkg_to_file,
            add_watch_folder,
            scan_all_watch_folders,
            enrich_document_by_identifier,
            compile_typst_manuscript,
            write_base64_file,
            synthesize_read_aloud_audio,
            download_model_pack,
            uninstall_model_pack,
            start_lan_sync_listener,
            sync_with_lan_peer_addr,
            export_ink_notebook_pdf_file,
            migrate_qiqqa_docx_file,
            format_docx_file,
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
