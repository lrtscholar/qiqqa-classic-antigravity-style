//! Tauri v2 desktop shell wiring full SQLite/CAS `StudioEngine` CRUD IPC commands,
//! native OS file/folder dialogs (`tauri-plugin-dialog`), auto-spawned background
//! Browser Capture (`127.0.0.1:23119`) & Watch Folder daemons, Local LAN P2P sync,
//! pure-Rust Typst v0.15 SVG/PDF compilation, stylus cadence telemetry, multi-window
//! Sioyek Portals (`WebviewWindowBuilder`), and zero-copy `studio-pdf://` streaming.

mod cmd_attachments;
mod cmd_cite;
mod cmd_collections;
mod cmd_connector;
mod cmd_files;
mod cmd_integrations;
mod cmd_library;
mod cmd_ml;
mod cmd_notes_ink;
mod cmd_ocr;
mod cmd_office;
mod cmd_online;
mod cmd_publish;
mod cmd_review;
mod cmd_srs;
mod cmd_studio;
mod cmd_sync;
mod cmd_windows;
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
    /// Browser connector save sessions and learned library proxies.
    connector_hub: Arc<Mutex<folio_app::connector_hub::ConnectorHub>>,
    data_dir: PathBuf,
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
        // External http(s) links open in the default browser; the capability limits the scope.
        .plugin(tauri_plugin_opener::init())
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
            // The standalone Windows preview must never attach to the regular
            // library, even when Windows cannot resolve the roaming data path.
            let data_dir = if app.config().identifier == "org.foliostudio.researchpreview" {
                let local = std::env::var_os("LOCALAPPDATA")
                    .map(PathBuf::from)
                    .filter(|dir| dir.is_absolute())
                    .ok_or("A local application data folder is required for Research Preview")?;
                local.join(&app.config().identifier).join("Library")
            } else {
                app.path()
                    .app_data_dir()
                    .unwrap_or_else(|_| PathBuf::from("./folio-studio-data"))
            };
            let mut engine = StudioEngine::open(&data_dir).map_err(|e| e.to_string())?;
            // Copies of Zotero's database left by an import the app was killed during.
            folio_import_zotero::remove_stale_import_copies();
            let default_lib = engine.ensure_default_library().map_err(|e| e.to_string())?;
            let lib_id = default_lib.id.clone();

            let connector_settings = Arc::new(Mutex::new(
                folio_app::connector::ConnectorSettings::load_or_create(&data_dir)
                    .map_err(|e| e.to_string())?,
            ));
            let connector_hub = Arc::new(Mutex::new(folio_app::connector_hub::ConnectorHub::new(
                &data_dir,
            )));
            let shared_engine = Arc::new(Mutex::new(engine));
            app.manage(AppState {
                connector: Arc::clone(&connector_settings),
                connector_hub: Arc::clone(&connector_hub),
                data_dir: data_dir.clone(),
                engine: Arc::clone(&shared_engine),
                stylus: StylusTelemetryRing::default(),
                lan_listener_active: Arc::new(AtomicBool::new(false)),
                lan_pairing_code: Mutex::new(String::new()),
            });

            // /folio/export and /folio/cayw on the connector ask this window for their answers.
            cmd_cite::install_cite_bridge(app.handle().clone());
            // /api/... on the connector (off unless the user turns it on) asks this window too.
            cmd_integrations::install_local_api_bridge(app.handle().clone(), &data_dir);

            // Background Daemon #1: Auto-spawn localhost Browser Capture Connector (127.0.0.1:23119)
            {
                let eng = Arc::clone(&shared_engine);
                let handle = app.handle().clone();
                let capture_lib = lib_id.clone();
                let settings = Arc::clone(&connector_settings);
                let hub = Arc::clone(&connector_hub);
                let _ = std::thread::Builder::new()
                    .name("folio-browser-capture".into())
                    .spawn(move || {
                        if let Ok(listener) = std::net::TcpListener::bind("127.0.0.1:23119") {
                            for stream in listener.incoming().flatten() {
                                // Read the current token for each request, so a new token applies at once.
                                let Ok(current) = settings.lock().map(|s| s.clone()) else {
                                    continue;
                                };
                                // The request is read and checked first; the engine is locked
                                // only by the endpoint that needs it.
                                let mut backend = folio_app::connector_hub::HubBackend::new(
                                    &hub,
                                    &eng,
                                    &capture_lib,
                                );
                                let _ = folio_app::connector::serve_connector_request(
                                    stream,
                                    &current,
                                    &mut backend,
                                    folio_app::connector::CONNECTOR_REQUEST_DEADLINE,
                                );
                                for ev in backend.take_events() {
                                    let _ = handle.emit(ev.name, ev.payload);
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
            cmd_studio::save_studio_suite_snapshot,
            cmd_studio::back_up_before_restore,
            cmd_online::fetch_open_scholarly_text,
            cmd_cite::read_citation_export_snapshot,
            cmd_cite::csl_inspect_style,
            cmd_cite::csl_inspect_locale,
            cmd_cite::csl_fetch_source,
            cmd_cite::render_csl_items,
            cmd_cite::csl_store_list,
            cmd_cite::csl_store_save,
            cmd_cite::csl_store_remove,
            cmd_cite::resolve_cite_request,
            cmd_cite::cite_request_shown,
            cmd_integrations::resolve_local_api_request,
            cmd_integrations::get_local_api_settings,
            cmd_integrations::set_local_api_settings,
            cmd_integrations::regenerate_local_api_token,
            cmd_integrations::list_feed_hosts,
            cmd_integrations::approve_feed_host,
            cmd_integrations::remove_feed_host,
            cmd_integrations::fetch_feed_text,
            cmd_online::attach_open_access_pdf,
            cmd_studio::load_studio_suite_snapshot,
            cmd_studio::list_suite_backups,
            cmd_studio::read_suite_backup,
            cmd_studio::get_studio_overview,
            cmd_studio::bootstrap_studio_state,
            cmd_studio::bootstrap_library_state,
            cmd_studio::create_library,
            cmd_attachments::list_doc_attachments,
            cmd_attachments::get_attachment_index,
            cmd_attachments::add_attachment_file,
            cmd_attachments::add_attachment_bytes,
            cmd_attachments::update_attachment_names,
            cmd_attachments::set_snapshot_highlights,
            cmd_attachments::trash_attachment,
            cmd_attachments::restore_attachment,
            cmd_attachments::purge_attachment,
            cmd_attachments::relink_attachment,
            cmd_attachments::find_moved_linked_files,
            cmd_attachments::convert_linked_to_stored,
            cmd_attachments::convert_stored_to_linked,
            cmd_attachments::rename_linked_attachment_file,
            cmd_attachments::set_attachment_primary,
            cmd_attachments::read_attachment_base64,
            cmd_attachments::get_attachment_epub_chapters,
            cmd_attachments::open_attachment_externally,
            cmd_attachments::show_attachment_file,
            cmd_attachments::scan_attachment_integrity,
            cmd_attachments::remove_orphan_blobs,
            cmd_collections::get_library_model_state,
            cmd_collections::create_collection,
            cmd_collections::rename_collection,
            cmd_collections::move_collection,
            cmd_collections::trash_collection,
            cmd_collections::restore_collection,
            cmd_collections::purge_collection,
            cmd_collections::set_collection_membership,
            cmd_collections::set_item_relation,
            cmd_collections::set_library_marks,
            cmd_collections::library_records_present,
            cmd_collections::list_trashed_documents,
            cmd_collections::restore_document,
            cmd_collections::purge_document,
            cmd_collections::empty_trash,
            cmd_collections::update_document_csl,
            cmd_library::attach_file_to_vanilla,
            cmd_library::soft_delete_document,
            cmd_library::merge_duplicate_into,
            cmd_publish::import_bibliography_file,
            cmd_publish::export_library_bibliography_file,
            cmd_library::find_duplicate_clusters,
            cmd_library::pin_document_portal,
            cmd_publish::generate_annotation_report_md,
            cmd_files::write_text_file,
            cmd_files::read_text_file,
            cmd_notes_ink::create_ink_notebook_simple,
            cmd_notes_ink::list_notebook_page_strokes,
            cmd_library::list_entity_backlinks,
            cmd_srs::preview_srs_card_intervals,
            cmd_srs::import_apkg_file,
            cmd_srs::ping_ankiconnect,
            cmd_review::get_screening_queue,
            cmd_review::record_screening_decision,
            cmd_review::get_citation_network_view,
            cmd_online::fetch_live_citations_for_doc,
            cmd_ml::run_expedition_and_autotags,
            cmd_publish::render_library_csl_preview,
            cmd_studio::get_stylus_capabilities,
            cmd_studio::push_stylus_batch,
            cmd_studio::get_stylus_telemetry,
            cmd_ml::get_model_pack_catalog,
            cmd_library::query_library_page,
            cmd_library::read_library_catalog,
            cmd_library::ingest_local_files,
            cmd_library::ingest_dropped_bytes,
            cmd_library::create_vanilla_reference,
            cmd_library::update_document_meta,
            cmd_library::tag_library_documents,
            cmd_library::get_document_detail,
            cmd_library::add_document_annotation,
            cmd_library::set_document_annotations_deleted,
            cmd_notes_ink::save_note_markdown,
            cmd_notes_ink::save_canvas_json,
            cmd_notes_ink::save_ink_stroke_points,
            cmd_notes_ink::delete_ink_stroke,
            cmd_notes_ink::save_audio_recording_bytes,
            cmd_srs::create_flashcard_simple,
            cmd_srs::export_library_apkg_to_file,
            cmd_library::add_watch_folder,
            cmd_library::scan_all_watch_folders,
            cmd_library::enrich_document_by_identifier,
            cmd_library::remove_document_tags,
            cmd_publish::compile_typst_manuscript,
            cmd_files::write_base64_file,
            cmd_files::export_annotated_pdf,
            cmd_ml::synthesize_read_aloud_audio,
            cmd_ml::download_model_pack,
            cmd_ml::uninstall_model_pack,
            cmd_sync::start_lan_sync_listener,
            cmd_sync::stop_lan_sync_listener,
            cmd_sync::sync_with_lan_peer_addr,
            cmd_notes_ink::export_ink_notebook_pdf_file,
            cmd_publish::migrate_qiqqa_docx_file,
            cmd_publish::format_docx_file,
            cmd_library::get_pivot_matrix,
            cmd_ml::search_library_hybrid,
            cmd_ml::search_library_fulltext,
            cmd_ml::search_grounded_qa,
            cmd_publish::render_pdf_page_svg,
            cmd_notes_ink::snap_ink_stroke,
            cmd_notes_ink::invert_ink_color_dark_mode,
            cmd_ml::plan_speedread,
            cmd_ml::plan_kokoro_tts,
            cmd_srs::review_flashcard,
            cmd_publish::generate_typst_source,
            cmd_publish::generate_pandoc_source,
            cmd_publish::generate_latex_source,
            cmd_connector::capture_browser_json,
            cmd_connector::connector_bind_items,
            cmd_connector::connector_save_raw_reference,
            cmd_connector::get_connector_proxies,
            cmd_connector::connector_set_library_hints,
            cmd_connector::get_connector_settings,
            cmd_connector::ping_browser_connector,
            cmd_connector::regenerate_connector_token,
            cmd_connector::set_connector_allow_zotero,
            cmd_connector::import_classic_qiqqa,
            cmd_connector::import_zotero_local,
            cmd_connector::get_zotero_import_documents,
            cmd_sync::sync_cloud_folder_ops,
            cmd_ml::diagnose_model_packs,
            cmd_srs::push_card_ankiconnect,
            cmd_srs::export_anki_package,
            cmd_srs::read_anki_package,
            cmd_srs::ankiconnect_call,
            cmd_srs::list_srs_cards_for_migration,
            cmd_windows::open_portal_window,
            cmd_windows::open_workspace_pane_window,
            cmd_office::evaluate_spreadsheet_workbook,
            cmd_office::import_spreadsheet_file,
            cmd_office::export_spreadsheet_file,
            cmd_office::build_library_evidence_workbook,
            cmd_office::import_word_docx_file,
            cmd_office::export_word_docx_file,
            cmd_library::detect_references_page,
            cmd_notes_ink::upsert_ink_page_transcript,
            cmd_notes_ink::get_ink_page_transcript,
            cmd_notes_ink::search_ink_notes,
            cmd_review::add_manual_citation_edge,
            cmd_online::fetch_journal_latest_works,
            cmd_online::search_crossref_journals,
            cmd_library::update_document_bibliographic_fields,
            cmd_library::mark_document_ocr_complete,
            cmd_library::read_cas_blob_base64,
            cmd_ocr::run_native_page_ocr,
        ])
        .run(tauri::generate_context!())
        .expect("error running Folio Studio desktop shell");
}
