//! Citing and writing: installed CSL styles and locales (stored in the app data folder),
//! rendering through hayagriva, user-requested style downloads, and the bridge that lets the
//! connector's `/folio/export` and `/folio/cayw` routes ask the window for an answer.

use std::collections::HashMap;
use std::sync::OnceLock;
use std::sync::atomic::AtomicU64;
use std::sync::mpsc;

use folio_app::connector_cite::{
    CiteReply, CiteRequest, CiteSignal, set_cite_responder, wait_for_cite_reply,
};
use folio_citations::{CslRenderOutput, CslRenderRequest, CslStyleInfo};

use super::*;

/// Reads every live bibliography record and its collection memberships in one library.
#[tauri::command]
pub(crate) async fn read_citation_export_snapshot(
    state: State<'_, AppState>,
    library_id: String,
) -> Result<folio_app::CitationExportSnapshot, String> {
    let engine = state.engine.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let engine = engine.lock().map_err(|e| e.to_string())?;
        engine
            .citation_export_snapshot(&library_id)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Checks a CSL style and returns its metadata (title, id, dependent or not, parent link).
#[tauri::command]
pub(crate) fn csl_inspect_style(xml: String) -> Result<CslStyleInfo, String> {
    folio_citations::inspect_csl_style(&xml).map_err(|e| e.to_string())
}

/// Checks a CSL locale file and returns its language code.
#[tauri::command]
pub(crate) fn csl_inspect_locale(xml: String) -> Result<String, String> {
    folio_citations::inspect_csl_locale(&xml).map_err(|e| e.to_string())
}

/// Downloads a style or locale file the user asked for (zotero.org/styles or the CSL GitHub
/// repositories only).
#[tauri::command]
pub(crate) async fn csl_fetch_source(url: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        folio_citations::fetch_csl_source_text(&url).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Renders CSL-JSON items with an installed style.
#[tauri::command]
pub(crate) async fn render_csl_items(request: CslRenderRequest) -> Result<CslRenderOutput, String> {
    tauri::async_runtime::spawn_blocking(move || {
        folio_citations::render_csl_items(&request).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// One stored style or locale file.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct StoredCslFile {
    kind: String,
    key: String,
    xml: String,
}

fn csl_dir(data_dir: &std::path::Path, kind: &str) -> Result<PathBuf, String> {
    match kind {
        "style" => Ok(data_dir.join("csl").join("styles")),
        "locale" => Ok(data_dir.join("csl").join("locales")),
        _ => Err(format!("unknown kind {kind}")),
    }
}

/// File-safe store key: lowercase letters, digits, `-`, `_` and `.` only.
fn csl_file_key(key: &str) -> Result<String, String> {
    let k = key.trim();
    let ok = !k.is_empty()
        && k.len() <= 120
        && !k.starts_with('.')
        && k.chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || matches!(c, '-' | '_' | '.'));
    if ok {
        Ok(k.to_string())
    } else {
        Err(format!("\"{key}\" is not a valid style key"))
    }
}

/// Lists every installed style and locale file.
#[tauri::command]
pub(crate) fn csl_store_list(state: State<'_, AppState>) -> Result<Vec<StoredCslFile>, String> {
    let mut out = Vec::new();
    for (kind, ext) in [("style", "csl"), ("locale", "xml")] {
        let dir = csl_dir(&state.data_dir, kind)?;
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if path.extension().and_then(|e| e.to_str()) != Some(ext) {
                continue;
            }
            let Some(key) = path.file_stem().and_then(|s| s.to_str()) else {
                continue;
            };
            if let Ok(xml) = fs::read_to_string(&path) {
                out.push(StoredCslFile {
                    kind: kind.into(),
                    key: key.into(),
                    xml,
                });
            }
        }
    }
    out.sort_by(|a, b| (&a.kind, &a.key).cmp(&(&b.kind, &b.key)));
    Ok(out)
}

/// Saves a style (`.csl`) or locale (`.xml`) after checking it parses.
#[tauri::command]
pub(crate) fn csl_store_save(
    state: State<'_, AppState>,
    kind: String,
    key: String,
    xml: String,
) -> Result<(), String> {
    let key = csl_file_key(&key)?;
    let ext = if kind == "style" {
        folio_citations::inspect_csl_style(&xml).map_err(|e| e.to_string())?;
        "csl"
    } else {
        folio_citations::inspect_csl_locale(&xml).map_err(|e| e.to_string())?;
        "xml"
    };
    let dir = csl_dir(&state.data_dir, &kind)?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    fs::write(dir.join(format!("{key}.{ext}")), xml.as_bytes()).map_err(|e| e.to_string())
}

/// Removes an installed style or locale file.
#[tauri::command]
pub(crate) fn csl_store_remove(
    state: State<'_, AppState>,
    kind: String,
    key: String,
) -> Result<(), String> {
    let key = csl_file_key(&key)?;
    let ext = if kind == "style" { "csl" } else { "xml" };
    let path = csl_dir(&state.data_dir, &kind)?.join(format!("{key}.{ext}"));
    match fs::remove_file(&path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

struct CiteBridge {
    next: AtomicU64,
    pending: Mutex<HashMap<u64, mpsc::Sender<CiteSignal>>>,
}

static CITE_BRIDGE: OnceLock<CiteBridge> = OnceLock::new();

fn bridge() -> &'static CiteBridge {
    CITE_BRIDGE.get_or_init(|| CiteBridge {
        next: AtomicU64::new(1),
        pending: Mutex::new(HashMap::new()),
    })
}

/// How long a CAYW picker may stay open once it is on screen. The window closes its picker a
/// few seconds before this (cayw_core.ts CAYW_PICKER_MS).
const CAYW_SHOWN_LIMIT: Duration = Duration::from_secs(120);
/// How long a CAYW request may wait behind another open picker before it is shown.
const CAYW_QUEUE_LIMIT: Duration = Duration::from_secs(600);
const EXPORT_LIMIT: Duration = Duration::from_secs(30);

/// Lets the connector's `/folio/...` routes ask the main window: emits `folio://cite-request`
/// and waits for `resolve_cite_request`. A CAYW picker gets 2 minutes from the moment the window
/// reports it shown (`cite_request_shown`), so requests queued behind another picker do not use
/// up their time while they wait; exports get 30 seconds.
pub(crate) fn install_cite_bridge(handle: tauri::AppHandle) {
    set_cite_responder(move |req: CiteRequest| {
        let b = bridge();
        let id = b.next.fetch_add(1, Ordering::Relaxed);
        let (tx, rx) = mpsc::channel();
        if let Ok(mut p) = b.pending.lock() {
            p.insert(id, tx);
        }
        // `selected=1` answers from the library's selection without a picker: no focus change,
        // and the export time limit.
        let (queued, shown) = if matches!(
            req,
            CiteRequest::Cayw {
                selected: false,
                ..
            }
        ) {
            if let Some(w) = handle.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
            }
            (CAYW_QUEUE_LIMIT, CAYW_SHOWN_LIMIT)
        } else {
            (EXPORT_LIMIT, EXPORT_LIMIT)
        };
        let payload = serde_json::json!({ "id": id, "request": req });
        let reply = if handle.emit("folio://cite-request", payload).is_ok() {
            wait_for_cite_reply(&rx, queued, shown)
        } else {
            CiteReply::text(503, "Folio Studio's window is not open")
        };
        if let Ok(mut p) = b.pending.lock() {
            p.remove(&id);
        }
        reply
    });
}

/// The window shows the picker for a pending request: its time limit starts now. Returns false
/// when the editor is no longer waiting (the request timed out in the queue).
#[tauri::command]
pub(crate) fn cite_request_shown(id: u64) -> Result<bool, String> {
    let pending = bridge().pending.lock().map_err(|e| e.to_string())?;
    Ok(pending
        .get(&id)
        .is_some_and(|tx| tx.send(CiteSignal::Shown).is_ok()))
}

/// The window's answer to a `folio://cite-request`.
#[tauri::command]
pub(crate) fn resolve_cite_request(
    id: u64,
    status: u16,
    content_type: String,
    body: String,
) -> Result<bool, String> {
    let sender = bridge()
        .pending
        .lock()
        .map_err(|e| e.to_string())?
        .remove(&id);
    Ok(sender
        .map(|tx| {
            tx.send(CiteSignal::Reply(CiteReply {
                status,
                content_type,
                body,
            }))
            .is_ok()
        })
        .unwrap_or(false))
}
