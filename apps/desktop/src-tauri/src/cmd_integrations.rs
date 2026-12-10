//! Search, feeds and integrations: the local read API bridge (`/api/...` on the connector asks
//! the window), its two switches, the user-approved feed hosts and feed downloads.

use std::collections::HashMap;
use std::sync::OnceLock;
use std::sync::atomic::AtomicU64;
use std::sync::mpsc;

use folio_app::local_api::{ApiReply, ApiRequest, LocalApiSettings, set_api_responder};
use folio_citations::FeedHostAllowList;

use super::*;

struct ApiBridge {
    next: AtomicU64,
    pending: Mutex<HashMap<u64, mpsc::Sender<ApiReply>>>,
}

static API_BRIDGE: OnceLock<ApiBridge> = OnceLock::new();

fn bridge() -> &'static ApiBridge {
    API_BRIDGE.get_or_init(|| ApiBridge {
        next: AtomicU64::new(1),
        pending: Mutex::new(HashMap::new()),
    })
}

/// Applies the saved switches and lets `/api/...` ask the main window: emits
/// `folio://local-api-request` and waits up to 30 seconds for `resolve_local_api_request`.
pub(crate) fn install_local_api_bridge(handle: tauri::AppHandle, data_dir: &std::path::Path) {
    // Makes the API's own token on first start (the API itself stays off until turned on).
    let settings = LocalApiSettings::load_or_create(data_dir)
        .unwrap_or_else(|_| LocalApiSettings::load(data_dir));
    folio_app::local_api::set_local_api_settings(settings);
    set_api_responder(move |req: ApiRequest| {
        let b = bridge();
        let id = b.next.fetch_add(1, Ordering::Relaxed);
        let (tx, rx) = mpsc::channel();
        if let Ok(mut p) = b.pending.lock() {
            p.insert(id, tx);
        }
        let payload = serde_json::json!({ "id": id, "request": req });
        let reply = if handle.emit("folio://local-api-request", payload).is_ok() {
            rx.recv_timeout(Duration::from_secs(30))
                .unwrap_or_else(|_| {
                    ApiReply::error(504, "TIMEOUT", "Folio Studio did not answer in time")
                })
        } else {
            ApiReply::error(503, "NO_WINDOW", "Folio Studio's window is not open")
        };
        if let Ok(mut p) = b.pending.lock() {
            p.remove(&id);
        }
        reply
    });
}

/// The window's answer to a `folio://local-api-request`.
#[tauri::command]
pub(crate) fn resolve_local_api_request(
    id: u64,
    status: u16,
    body: serde_json::Value,
) -> Result<bool, String> {
    let sender = bridge()
        .pending
        .lock()
        .map_err(|e| e.to_string())?
        .remove(&id);
    Ok(sender
        .map(|tx| tx.send(ApiReply { status, body }).is_ok())
        .unwrap_or(false))
}

/// The local API switches and its token (shown in Configuration).
#[tauri::command]
pub(crate) fn get_local_api_settings(
    state: State<'_, AppState>,
) -> Result<LocalApiSettings, String> {
    LocalApiSettings::load_or_create(&state.data_dir).map_err(|e| e.to_string())
}

/// Saves the switches (the token is kept) and applies them at once.
#[tauri::command]
pub(crate) fn set_local_api_settings(
    state: State<'_, AppState>,
    enabled: bool,
    allow_write: bool,
) -> Result<LocalApiSettings, String> {
    let mut s = LocalApiSettings::load_or_create(&state.data_dir).map_err(|e| e.to_string())?;
    s.enabled = enabled;
    // Writing needs the API itself.
    s.allow_write = enabled && allow_write;
    s.save(&state.data_dir).map_err(|e| e.to_string())?;
    folio_app::local_api::set_local_api_settings(s.clone());
    Ok(s)
}

/// Replaces the local API token: programs holding the old one (MCP clients, scripts, editors)
/// must be given the new one.
#[tauri::command]
pub(crate) fn regenerate_local_api_token(
    state: State<'_, AppState>,
) -> Result<LocalApiSettings, String> {
    let mut s = LocalApiSettings::load_or_create(&state.data_dir).map_err(|e| e.to_string())?;
    s.regenerate_token();
    s.save(&state.data_dir).map_err(|e| e.to_string())?;
    folio_app::local_api::set_local_api_settings(s.clone());
    Ok(s)
}

/// Hosts the user approved for feed downloads.
#[tauri::command]
pub(crate) fn list_feed_hosts(state: State<'_, AppState>) -> Vec<String> {
    FeedHostAllowList::load(&state.data_dir).hosts
}

/// Approves a feed host (after the user confirmed it in the app).
#[tauri::command]
pub(crate) fn approve_feed_host(
    state: State<'_, AppState>,
    host: String,
) -> Result<Vec<String>, String> {
    let mut list = FeedHostAllowList::load(&state.data_dir);
    list.approve(&host).map_err(|e| e.to_string())?;
    list.save(&state.data_dir).map_err(|e| e.to_string())?;
    Ok(list.hosts)
}

/// Removes an approved feed host.
#[tauri::command]
pub(crate) fn remove_feed_host(
    state: State<'_, AppState>,
    host: String,
) -> Result<Vec<String>, String> {
    let mut list = FeedHostAllowList::load(&state.data_dir);
    list.remove(&host);
    list.save(&state.data_dir).map_err(|e| e.to_string())?;
    Ok(list.hosts)
}

/// Downloads a feed from an approved host (every redirect stays on approved hosts).
#[tauri::command]
pub(crate) async fn fetch_feed_text(
    state: State<'_, AppState>,
    url: String,
) -> Result<String, String> {
    let list = FeedHostAllowList::load(&state.data_dir);
    tauri::async_runtime::spawn_blocking(move || {
        folio_citations::fetch_feed_text(&url, &list).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}
