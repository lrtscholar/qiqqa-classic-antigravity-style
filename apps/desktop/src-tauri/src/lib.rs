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
    CitationNetworkView, CompiledTypstView, DecodedInkStroke, DocumentDetailPayload,
    DuplicateCluster, ExpeditionView, InkNoteHit, ScreeningQueueView, StudioBootstrapPayload,
    StudioEngine, StudioOverview, SynthesizedAudioView,
};
use folio_ingest::IngestOutcome;
use folio_ink::{SnappedShape, recognize_shape, smart_invert_argb_for_dark_mode};
use folio_ml::{ModelPackDiagnostic, ModelPackInstallReceipt, ModelPackManifest};
use folio_model::{
    Annotation, AnnotationKind, AudioRecording, CanvasRecord, CardKind, Document, GraphEdge,
    InkNotebook, InkPoint, KeysetPage, Library, LibraryQuery, Note, PaperMode, PaperTemplate,
    Portal, SrsCard, StrokeTool, WatchFolderSpec,
};
use folio_office::{SpreadsheetWorkbook, WordDocumentModel};
use folio_publish::SpeedReadFrame;
use folio_search::{GroundedExcerpt, SearchHit};
use folio_speech::TtsSentencePlan;
use folio_srs::{ReviewRating, SchedulePreview};
use stylus_bridge::{
    StylusCapabilities, StylusSample, StylusTelemetryRing, StylusTelemetrySnapshot,
    detect_stylus_capabilities,
};
use tauri::{Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};

struct AppState {
    engine: Arc<Mutex<StudioEngine>>,
    stylus: StylusTelemetryRing,
    lan_listener_active: Arc<AtomicBool>,
    lan_pairing_code: Mutex<String>,
    connector: Arc<Mutex<folio_app::connector::ConnectorSettings>>,
    data_dir: PathBuf,
}

/// Persists the unified studio-suite snapshot (Obsidian vault, Notion DBs, Anki decks, Writer,
/// Calc, PRISMA, appearance & keymaps) into the vault's SQLite + portable `studio-suites.json`.
#[tauri::command]
fn save_studio_suite_snapshot(
    state: State<'_, AppState>,
    entries: BTreeMap<String, String>,
    prune_missing: bool,
) -> Result<folio_store::SuiteStateWriteSummary, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .save_studio_suite_snapshot(entries, prune_missing)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn load_studio_suite_snapshot(
    state: State<'_, AppState>,
) -> Result<folio_app::StudioSuitesBundle, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .load_studio_suite_snapshot()
        .map_err(|e| e.to_string())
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
fn bootstrap_library_state(
    state: State<'_, AppState>,
    library_id: Option<String>,
) -> Result<StudioBootstrapPayload, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .bootstrap_library_state(library_id.as_deref())
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn create_library(
    state: State<'_, AppState>,
    title: String,
    description: String,
) -> Result<Library, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .create_library(title, description)
        .map_err(|e| e.to_string())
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
    abstract_text: Option<String>,
) -> Result<Document, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .create_vanilla_reference_with_abstract(
            &library_id,
            &title,
            &authors,
            year,
            &venue,
            doi,
            &bibtex_raw,
            abstract_text.as_deref(),
        )
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn fetch_journal_latest_works(
    request: folio_citations::JournalFeedQuery,
) -> Result<Vec<folio_citations::JournalWorkItem>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        folio_citations::fetch_journal_latest_works(&request).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// v1.1.0: proxies allow-listed open scholarly APIs (OpenAlex, Semantic Scholar, arXiv, PubMed,
/// Unpaywall, doi.org) for sources whose servers do not send CORS headers to the webview.
#[tauri::command]
async fn fetch_open_scholarly_text(url: String, accept: Option<String>) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        folio_citations::fetch_open_scholarly_text(&url, accept.as_deref())
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn search_crossref_journals(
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
#[allow(clippy::too_many_arguments)]
fn update_document_bibliographic_fields(
    state: State<'_, AppState>,
    doc_id: String,
    title: String,
    authors_display: String,
    year: Option<i32>,
    venue: String,
    doi: Option<String>,
    citekey: Option<String>,
    abstract_text: String,
    bibtex_raw: Option<String>,
) -> Result<Document, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .update_document_bibliographic_fields(
            &doc_id,
            &title,
            &authors_display,
            year,
            &venue,
            doi,
            citekey,
            &abstract_text,
            bibtex_raw.as_deref(),
        )
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn mark_document_ocr_complete(
    state: State<'_, AppState>,
    doc_id: String,
    extracted_text: String,
) -> Result<Document, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .mark_document_ocr_complete(&doc_id, &extracted_text)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn read_cas_blob_base64(
    state: State<'_, AppState>,
    blake3: String,
    ext: String,
) -> Result<String, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    let bytes = engine
        .cas()
        .get_verified(&blake3, &ext)
        .map_err(|e| e.to_string())?;
    Ok(base64::engine::general_purpose::STANDARD.encode(&bytes))
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
struct NativeOcrWordBox {
    text: String,
    left: f64,
    top: f64,
    width: f64,
    height: f64,
}

#[tauri::command]
async fn run_native_page_ocr(png_base64: String) -> Result<Option<Vec<NativeOcrWordBox>>, String> {
    tauri::async_runtime::spawn_blocking(move || run_native_page_ocr_blocking(&png_base64))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(target_os = "windows")]
fn run_native_page_ocr_blocking(png_base64: &str) -> Result<Option<Vec<NativeOcrWordBox>>, String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    let raw = base64::engine::general_purpose::STANDARD
        .decode(png_base64)
        .map_err(|e| e.to_string())?;
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let tmp_png = std::env::temp_dir().join(format!("folio_ocr_{stamp}.png"));
    fs::write(&tmp_png, &raw).map_err(|e| e.to_string())?;

    let ps_script = r#"
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType=WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType=WindowsRuntime]
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Await($op, [Type]$t) { $m = $asTask.MakeGenericMethod($t); $task = $m.Invoke($null, @($op)); $task.Wait(); return $task.Result }
$file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($env:FOLIO_OCR_IMG)) ([Windows.Storage.StorageFile])
$stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
$dec = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
$bmp = Await ($dec.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
$w = [double][Math]::Max(1, $bmp.PixelWidth)
$h = [double][Math]::Max(1, $bmp.PixelHeight)
$eng = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
if ($null -eq $eng) { Write-Output '[]'; exit 0 }
$res = Await ($eng.RecognizeAsync($bmp)) ([Windows.Media.Ocr.OcrResult])
$out = New-Object System.Collections.Generic.List[object]
foreach ($line in $res.Lines) {
  foreach ($word in $line.Words) {
    $r = $word.BoundingRect
    $out.Add(@{ text = $word.Text; left = [Math]::Round($r.X / $w, 5); top = [Math]::Round($r.Y / $h, 5); width = [Math]::Round($r.Width / $w, 5); height = [Math]::Round($r.Height / $h, 5) })
  }
}
$stream.Dispose()
ConvertTo-Json -InputObject @($out) -Compress
"#;

    let output = std::process::Command::new("powershell")
        .args(["-NoProfile", "-NonInteractive", "-Command", ps_script])
        .env("FOLIO_OCR_IMG", &tmp_png)
        .creation_flags(CREATE_NO_WINDOW)
        .output();
    let _ = fs::remove_file(&tmp_png);

    let Ok(out) = output else {
        return Ok(None);
    };
    if !out.status.success() {
        return Ok(None);
    };
    let stdout = String::from_utf8_lossy(&out.stdout);
    let trimmed = stdout.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    let parsed: Vec<NativeOcrWordBox> = match serde_json::from_str::<serde_json::Value>(trimmed) {
        Ok(serde_json::Value::Array(arr)) => arr
            .into_iter()
            .filter_map(|v| serde_json::from_value::<NativeOcrWordBox>(v).ok())
            .collect(),
        Ok(obj @ serde_json::Value::Object(_)) => serde_json::from_value::<NativeOcrWordBox>(obj)
            .map(|w| vec![w])
            .unwrap_or_default(),
        _ => Vec::new(),
    };
    Ok(Some(parsed))
}

#[cfg(not(target_os = "windows"))]
fn run_native_page_ocr_blocking(
    _png_base64: &str,
) -> Result<Option<Vec<NativeOcrWordBox>>, String> {
    Ok(None)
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
        let code = state
            .lan_pairing_code
            .lock()
            .map_err(|e| e.to_string())?
            .clone();
        return Ok(format!(
            "Already listening on {bind_addr}. Pairing code: {code}"
        ));
    }
    // Peers must type this one-time code; without it they receive nothing.
    let pairing_code = folio_sync::new_pairing_code();
    *state.lan_pairing_code.lock().map_err(|e| e.to_string())? = pairing_code.clone();
    let code_for_thread = pairing_code.clone();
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
    let active_flag = Arc::clone(&state.lan_listener_active);
    let handle = app.clone();
    let (local_device, sources) = {
        let eng = state.engine.lock().map_err(|e| e.to_string())?;
        (eng.lan_device_id(), eng.lan_serve_sources())
    };

    let _ = std::thread::Builder::new()
        .name("folio-lan-sync".into())
        .spawn(move || {
            let _ = listener.set_nonblocking(true);
            let mut failed_attempts = 0u32;
            let mut stop_reason = "Stopped.".to_string();
            while active_flag.load(Ordering::SeqCst) {
                match listener.accept() {
                    Ok((mut stream, _peer)) => {
                        let _ = stream.set_nonblocking(false);
                        // The handshake runs without the engine lock and with timeouts, so a
                        // silent or hostile peer cannot stall the app.
                        match folio_app::lan_server_handshake(
                            &mut stream,
                            &library_id,
                            &code_for_thread,
                            &local_device,
                        ) {
                            Ok(hello) => {
                                // Serving reads append-only files, so it needs no engine lock and
                                // a slow peer cannot freeze the app.
                                let synced_peer = sources.serve(stream, hello).ok();
                                stop_reason = match synced_peer {
                                    Some(peer_id) => {
                                        let _ = handle.emit("folio://lan-peer-synced", &peer_id);
                                        format!(
                                            "Stopped after one sync with {peer_id}; the pairing code is used up."
                                        )
                                    }
                                    None => "Stopped: the paired device connected but the sync failed."
                                        .to_string(),
                                };
                                // The pairing code is single-use: stop after one paired session.
                                break;
                            }
                            // Port scans, dropped and silent connections are not pairing attempts.
                            Err(e) if !folio_app::is_pairing_refusal(&e) => {}
                            Err(_) => {
                                failed_attempts += 1;
                                if failed_attempts >= 5 {
                                    stop_reason =
                                        "Stopped after 5 failed pairing attempts.".to_string();
                                    break;
                                }
                            }
                        }
                    }
                    Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                        std::thread::sleep(Duration::from_millis(180));
                    }
                    Err(e) => {
                        stop_reason = format!("Stopped: the network listener failed ({e}).");
                        break;
                    }
                }
            }
            let was_active = active_flag.swap(false, Ordering::SeqCst);
            // A user-requested stop is already reported by stop_lan_sync_listener.
            if was_active {
                let _ = handle.emit("folio://lan-listener-stopped", stop_reason);
            }
        });

    Ok(format!(
        "Listening for LAN peers on {actual_addr}. Pairing code: {pairing_code}. It works for one sync; the listener then stops. Traffic is not encrypted, so use trusted networks only."
    ))
}

#[tauri::command]
fn stop_lan_sync_listener(state: State<'_, AppState>) -> Result<String, String> {
    let was_active = state.lan_listener_active.swap(false, Ordering::SeqCst);
    state
        .lan_pairing_code
        .lock()
        .map_err(|e| e.to_string())?
        .clear();
    Ok(if was_active {
        "LAN listener stopped".into()
    } else {
        "LAN listener was not running".into()
    })
}

#[tauri::command]
fn sync_with_lan_peer_addr(
    state: State<'_, AppState>,
    library_id: String,
    peer_addr: String,
    pairing_code: String,
) -> Result<folio_sync::LanSyncSummary, String> {
    let addr: std::net::SocketAddr = peer_addr
        .parse()
        .map_err(|e: std::net::AddrParseError| format!("Invalid IP:port ({e})"))?;
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .sync_with_lan_peer(addr, &library_id, &pairing_code, &[])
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

/// Returns the browser connector token and options, for the Settings panel.
#[tauri::command]
fn get_connector_settings(
    state: State<'_, AppState>,
) -> Result<folio_app::connector::ConnectorSettings, String> {
    Ok(state.connector.lock().map_err(|e| e.to_string())?.clone())
}

/// Replaces the connector token; extensions holding the old token can no longer save.
#[tauri::command]
fn regenerate_connector_token(
    state: State<'_, AppState>,
) -> Result<folio_app::connector::ConnectorSettings, String> {
    let mut s = state.connector.lock().map_err(|e| e.to_string())?;
    s.regenerate_token();
    s.save(&state.data_dir).map_err(|e| e.to_string())?;
    Ok(s.clone())
}

/// Turns on or off saving from the Zotero Connector, which cannot send the token.
#[tauri::command]
fn set_connector_allow_zotero(
    state: State<'_, AppState>,
    allow: bool,
) -> Result<folio_app::connector::ConnectorSettings, String> {
    let mut s = state.connector.lock().map_err(|e| e.to_string())?;
    s.allow_zotero_connector = allow;
    s.save(&state.data_dir).map_err(|e| e.to_string())?;
    Ok(s.clone())
}

/// Checks the running connector on 127.0.0.1:23119 the way the extension does; saves nothing.
#[tauri::command]
fn ping_browser_connector(
    state: State<'_, AppState>,
) -> Result<folio_app::connector::ConnectorPing, String> {
    let token = state
        .connector
        .lock()
        .map_err(|e| e.to_string())?
        .token
        .clone();
    Ok(folio_app::connector::ping_connector(
        "127.0.0.1:23119",
        &token,
    ))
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

#[tauri::command]
fn attach_file_to_vanilla(
    state: State<'_, AppState>,
    doc_id: String,
    file_path: String,
) -> Result<Document, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .attach_file_to_vanilla_doc(&doc_id, &file_path)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn soft_delete_document(state: State<'_, AppState>, doc_id: String) -> Result<(), String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .soft_delete_document(&doc_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn import_bibliography_file(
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
fn export_library_bibliography_file(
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
fn find_duplicate_clusters(
    state: State<'_, AppState>,
    library_id: String,
) -> Result<Vec<DuplicateCluster>, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .find_duplicate_clusters(&library_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn pin_document_portal(
    state: State<'_, AppState>,
    library_id: String,
    doc_id: String,
    source_page: u32,
    target_page: u32,
    label: String,
) -> Result<Portal, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .pin_document_portal(&library_id, &doc_id, source_page, target_page, label)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn generate_annotation_report_md(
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
fn write_text_file(output_path: String, content: String) -> Result<usize, String> {
    fs::write(&output_path, content.as_bytes()).map_err(|e| e.to_string())?;
    Ok(content.len())
}

#[tauri::command]
fn read_text_file(input_path: String) -> Result<String, String> {
    fs::read_to_string(&input_path).map_err(|e| e.to_string())
}

#[tauri::command]
fn create_ink_notebook_simple(
    state: State<'_, AppState>,
    library_id: String,
    title: String,
    attached_doc_id: Option<String>,
) -> Result<InkNotebook, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .create_ink_notebook(
            &library_id,
            attached_doc_id,
            title,
            PaperMode::Fixed,
            PaperTemplate::default(),
        )
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn list_notebook_page_strokes(
    state: State<'_, AppState>,
    notebook_id: String,
    page_index: u32,
) -> Result<Vec<DecodedInkStroke>, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .list_decoded_ink_strokes(&notebook_id, page_index)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn list_entity_backlinks(
    state: State<'_, AppState>,
    entity_id: String,
) -> Result<Vec<GraphEdge>, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .list_entity_backlinks(&entity_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn preview_srs_card_intervals(
    state: State<'_, AppState>,
    card: SrsCard,
) -> Result<SchedulePreview, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .preview_srs_card_intervals(&card)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn import_apkg_file(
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
fn ping_ankiconnect(state: State<'_, AppState>) -> Result<u64, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    let addr: std::net::SocketAddr = "127.0.0.1:8765"
        .parse()
        .map_err(|e: std::net::AddrParseError| e.to_string())?;
    engine.ping_ankiconnect(addr).map_err(|e| e.to_string())
}

#[tauri::command]
fn get_screening_queue(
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
fn record_screening_decision(
    state: State<'_, AppState>,
    library_id: String,
    doc_id: String,
    decision: i8,
    predicted_score: f32,
    model_preset: String,
) -> Result<ScreeningQueueView, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .record_screening_decision(
            &library_id,
            &doc_id,
            decision,
            predicted_score,
            &model_preset,
        )
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn get_citation_network_view(
    state: State<'_, AppState>,
    library_id: String,
) -> Result<CitationNetworkView, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .get_citation_network_view(&library_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn fetch_live_citations_for_doc(
    state: State<'_, AppState>,
    library_id: String,
    doc_id: String,
) -> Result<usize, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .fetch_live_citations_for_doc(&library_id, &doc_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn run_expedition_and_autotags(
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

#[tauri::command]
fn render_library_csl_preview(
    state: State<'_, AppState>,
    library_id: String,
    citekeys: Vec<String>,
    numeric: bool,
) -> Result<(Vec<String>, Vec<String>), String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .render_library_csl_preview(&library_id, &citekeys, numeric)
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
) -> Result<bool, String> {
    let safe_id: String = portal_id
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '_' || c == '-' {
                c
            } else {
                '_'
            }
        })
        .collect();
    let label = format!(
        "portal_{}",
        if safe_id.is_empty() { "view" } else { &safe_id }
    );
    if let Some(existing) = app.get_webview_window(&label) {
        let _ = existing.set_focus();
        return Ok(true);
    }
    let url = format!("index.html?view=portal&doc={target_doc_id}&page={page}");
    WebviewWindowBuilder::new(&app, &label, WebviewUrl::App(url.into()))
        .title(format!("Portal — {title}"))
        .inner_size(760.0, 860.0)
        .resizable(true)
        .build()
        .map_err(|e| e.to_string())?;
    Ok(true)
}

#[tauri::command]
fn evaluate_spreadsheet_workbook(
    state: State<'_, AppState>,
    workbook: SpreadsheetWorkbook,
) -> Result<SpreadsheetWorkbook, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .evaluate_spreadsheet_workbook(&workbook)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn import_spreadsheet_file(
    state: State<'_, AppState>,
    file_path: String,
) -> Result<SpreadsheetWorkbook, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .import_spreadsheet_file(&file_path)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn export_spreadsheet_file(
    state: State<'_, AppState>,
    workbook: SpreadsheetWorkbook,
    output_path: String,
) -> Result<usize, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .export_spreadsheet_file(&workbook, &output_path)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn build_library_evidence_workbook(
    state: State<'_, AppState>,
    library_id: String,
) -> Result<SpreadsheetWorkbook, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .build_library_evidence_workbook(&library_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn import_word_docx_file(
    state: State<'_, AppState>,
    file_path: String,
) -> Result<WordDocumentModel, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .import_word_docx_file(&file_path)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn export_word_docx_file(
    state: State<'_, AppState>,
    library_id: String,
    document: WordDocumentModel,
    format_csl: bool,
    numeric: bool,
    output_path: String,
) -> Result<usize, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .export_word_docx_file(&library_id, &document, format_csl, numeric, &output_path)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn detect_references_page(
    state: State<'_, AppState>,
    doc_id: String,
) -> Result<Option<u32>, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .detect_references_page(&doc_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn upsert_ink_page_transcript(
    state: State<'_, AppState>,
    library_id: String,
    notebook_id: String,
    page_index: u32,
    transcript: String,
) -> Result<Note, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .upsert_ink_page_transcript(&library_id, &notebook_id, page_index, &transcript)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn get_ink_page_transcript(
    state: State<'_, AppState>,
    notebook_id: String,
    page_index: u32,
) -> Result<String, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .get_ink_page_transcript(&notebook_id, page_index)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn search_ink_notes(
    state: State<'_, AppState>,
    library_id: String,
    query: String,
) -> Result<Vec<InkNoteHit>, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .search_ink_notes(&library_id, &query)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn add_manual_citation_edge(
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

/// Pops out ANY studio pane (PDF, EPUB, Word .docx, IronCalc Spreadsheet, Notes, Stylus Ink,
/// or Citation Map) into an independent multi-monitor OS window (`portal_*` capability).
#[tauri::command]
#[allow(clippy::too_many_arguments)]
fn open_workspace_pane_window(
    app: tauri::AppHandle,
    pane_id: String,
    kind: String,
    title: String,
    library_id: String,
    doc_id: Option<String>,
    page: Option<u32>,
    note_id: Option<String>,
    notebook_id: Option<String>,
) -> Result<bool, String> {
    let safe_id: String = pane_id
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '_' || c == '-' {
                c
            } else {
                '_'
            }
        })
        .collect();
    let label = format!(
        "portal_pane_{}",
        if safe_id.is_empty() { "0" } else { &safe_id }
    );
    if let Some(existing) = app.get_webview_window(&label) {
        let _ = existing.set_focus();
        return Ok(true);
    }
    let mut url = format!("index.html?view=pane&kind={kind}&lib={library_id}");
    if let Some(d) = doc_id {
        url.push_str(&format!("&doc={d}"));
    }
    if let Some(p) = page {
        url.push_str(&format!("&page={p}"));
    }
    if let Some(n) = note_id {
        url.push_str(&format!("&note={n}"));
    }
    if let Some(nb) = notebook_id {
        url.push_str(&format!("&notebook={nb}"));
    }
    WebviewWindowBuilder::new(&app, &label, WebviewUrl::App(url.into()))
        .title(format!("Folio Studio — {title}"))
        .inner_size(900.0, 820.0)
        .resizable(true)
        .build()
        .map_err(|e| e.to_string())?;
    Ok(true)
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
            if request.method() == tauri::http::Method::OPTIONS {
                return tauri::http::Response::builder()
                    .status(204)
                    .header("Access-Control-Allow-Origin", "*")
                    .header("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS")
                    .header("Access-Control-Allow-Headers", "Range, Content-Type")
                    .header(
                        "Access-Control-Expose-Headers",
                        "Content-Length, Content-Range, Accept-Ranges",
                    )
                    .body(Vec::new())
                    .unwrap();
            }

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
                        .header("Access-Control-Allow-Origin", "*")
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
                Some(bytes) => {
                    let total = bytes.len();
                    tauri::http::Response::builder()
                        .status(200)
                        .header("Content-Type", mime_for_ext(ext))
                        .header("Content-Length", total.to_string())
                        .header("Accept-Ranges", "bytes")
                        .header("Access-Control-Allow-Origin", "*")
                        .header(
                            "Access-Control-Expose-Headers",
                            "Content-Length, Accept-Ranges",
                        )
                        .body(bytes)
                        .unwrap()
                }
                None => tauri::http::Response::builder()
                    .status(404)
                    .header("Access-Control-Allow-Origin", "*")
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

            let connector_settings = Arc::new(Mutex::new(
                folio_app::connector::ConnectorSettings::load_or_create(&data_dir)
                    .map_err(|e| e.to_string())?,
            ));
            let shared_engine = Arc::new(Mutex::new(engine));
            app.manage(AppState {
                connector: Arc::clone(&connector_settings),
                data_dir: data_dir.clone(),
                engine: Arc::clone(&shared_engine),
                stylus: StylusTelemetryRing::default(),
                lan_listener_active: Arc::new(AtomicBool::new(false)),
                lan_pairing_code: Mutex::new(String::new()),
            });

            // Background Daemon #1: Auto-spawn localhost Browser Capture Connector (127.0.0.1:23119)
            {
                let eng = Arc::clone(&shared_engine);
                let handle = app.handle().clone();
                let capture_lib = lib_id.clone();
                let settings = Arc::clone(&connector_settings);
                let _ = std::thread::Builder::new()
                    .name("folio-browser-capture".into())
                    .spawn(move || {
                        if let Ok(listener) = std::net::TcpListener::bind("127.0.0.1:23119") {
                            for stream in listener.incoming().flatten() {
                                // Read the current token for each request, so a new token applies at once.
                                let Ok(current) = settings.lock().map(|s| s.clone()) else {
                                    continue;
                                };
                                // Read and check the request first; lock the engine only to save.
                                let res =
                                    folio_app::connector::handle_browser_connector_stream_with(
                                        stream,
                                        &current,
                                        |payload| {
                                            let mut guard = eng.lock().map_err(|_| {
                                                folio_app::AppError::Io(std::io::Error::other(
                                                    "engine lock poisoned",
                                                ))
                                            })?;
                                            folio_app::connector::capture_browser_items(
                                                &mut guard,
                                                &capture_lib,
                                                payload,
                                            )
                                        },
                                    )
                                    .ok();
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
            save_studio_suite_snapshot,
            fetch_open_scholarly_text,
            load_studio_suite_snapshot,
            get_studio_overview,
            bootstrap_studio_state,
            bootstrap_library_state,
            create_library,
            attach_file_to_vanilla,
            soft_delete_document,
            import_bibliography_file,
            export_library_bibliography_file,
            find_duplicate_clusters,
            pin_document_portal,
            generate_annotation_report_md,
            write_text_file,
            read_text_file,
            create_ink_notebook_simple,
            list_notebook_page_strokes,
            list_entity_backlinks,
            preview_srs_card_intervals,
            import_apkg_file,
            ping_ankiconnect,
            get_screening_queue,
            record_screening_decision,
            get_citation_network_view,
            fetch_live_citations_for_doc,
            run_expedition_and_autotags,
            render_library_csl_preview,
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
            stop_lan_sync_listener,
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
            get_connector_settings,
            ping_browser_connector,
            regenerate_connector_token,
            set_connector_allow_zotero,
            import_classic_qiqqa,
            import_zotero_local,
            sync_cloud_folder_ops,
            diagnose_model_packs,
            push_card_ankiconnect,
            open_portal_window,
            open_workspace_pane_window,
            evaluate_spreadsheet_workbook,
            import_spreadsheet_file,
            export_spreadsheet_file,
            build_library_evidence_workbook,
            import_word_docx_file,
            export_word_docx_file,
            detect_references_page,
            upsert_ink_page_transcript,
            get_ink_page_transcript,
            search_ink_notes,
            add_manual_citation_edge,
            fetch_journal_latest_works,
            search_crossref_journals,
            update_document_bibliographic_fields,
            mark_document_ocr_complete,
            read_cas_blob_base64,
            run_native_page_ocr,
        ])
        .run(tauri::generate_context!())
        .expect("error running Folio Studio desktop shell");
}
