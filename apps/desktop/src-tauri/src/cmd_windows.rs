//! Portal and workspace pane windows.

use super::*;

/// Opens a tear-off multi-window / multi-monitor Sioyek Portal or side-by-side Reader window.
#[tauri::command]
// Constructing a WebView2 window on the synchronous command thread can deadlock Windows.
pub(crate) async fn open_portal_window(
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
        // Same as the main window (tauri.conf.json dragDropEnabled: false): let the page get
        // HTML5 drag-and-drop events instead of the native file-drop handler.
        .disable_drag_drop_handler()
        .build()
        .map_err(|e| e.to_string())?;
    Ok(true)
}

/// Pops out ANY studio pane (PDF, EPUB, Word .docx, IronCalc Spreadsheet, Notes, Stylus Ink,
/// or Citation Map) into an independent multi-monitor OS window (`portal_*` capability).
#[tauri::command]
#[allow(clippy::too_many_arguments)]
// Constructing a WebView2 window on the synchronous command thread can deadlock Windows.
pub(crate) async fn open_workspace_pane_window(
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
        // Same as the main window (tauri.conf.json dragDropEnabled: false): let the page get
        // HTML5 drag-and-drop events instead of the native file-drop handler.
        .disable_drag_drop_handler()
        .build()
        .map_err(|e| e.to_string())?;
    Ok(true)
}
