//! Portal and workspace pane windows.

use super::*;

fn portal_url(library: &str, doc: &str, file: &str, page: u32) -> Result<String, String> {
    // Use the same URL encoding as URLSearchParams in the browser shell.
    let mut target =
        tauri::Url::parse("tauri://localhost/index.html").map_err(|e| e.to_string())?;
    target
        .query_pairs_mut()
        .append_pair("view", "portal")
        .append_pair("lib", library)
        .append_pair("doc", doc)
        .append_pair("file", file)
        .append_pair("page", &page.to_string());
    Ok(format!("index.html?{}", target.query().unwrap_or_default()))
}

/// Opens a tear-off multi-window / multi-monitor Sioyek Portal or side-by-side Reader window.
#[tauri::command]
// Constructing a WebView2 window on the synchronous command thread can deadlock Windows.
pub(crate) async fn open_portal_window(
    app: tauri::AppHandle,
    portal_id: String,
    title: String,
    target_doc_id: String,
    library_id: String,
    file_id: String,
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
        existing.set_focus().map_err(|e| e.to_string())?;
        return Ok(true);
    }
    let url = portal_url(&library_id, &target_doc_id, &file_id, page)?;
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

#[test]
fn portal_window_retains_the_library_file_and_page() {
    let path = portal_url("Library A", "A&B+#Ω", "blake3-abc", 2).unwrap();
    let url = tauri::Url::parse(&format!("tauri://localhost/{path}")).unwrap();
    let params: BTreeMap<_, _> = url.query_pairs().collect();
    assert_eq!(params.len(), 5);
    assert_eq!(params["view"], "portal");
    assert_eq!(params["lib"], "Library A");
    assert_eq!(params["doc"], "A&B+#Ω");
    assert_eq!(params["file"], "blake3-abc");
    assert_eq!(params["page"], "2");
}

fn pane_url(
    kind: &str,
    library: &str,
    params: [(&str, Option<&str>); 5],
) -> Result<String, String> {
    let mut target =
        tauri::Url::parse("tauri://localhost/index.html").map_err(|e| e.to_string())?;
    {
        let mut query = target.query_pairs_mut();
        query
            .append_pair("view", "pane")
            .append_pair("kind", kind)
            .append_pair("lib", library);
        for (key, value) in params {
            if let Some(value) = value {
                query.append_pair(key, value);
            }
        }
    }
    Ok(format!("index.html?{}", target.query().unwrap_or_default()))
}

#[test]
fn pane_window_encodes_identifiers_without_turning_them_into_navigation() {
    let path = pane_url(
        "doc",
        "Library A & B",
        [
            ("doc", Some("Å&file=other")),
            ("file", Some("blake3-a")),
            ("page", Some("9")),
            ("note", None),
            ("notebook", None),
        ],
    )
    .unwrap();
    let url = tauri::Url::parse(&format!("tauri://localhost/{path}")).unwrap();
    let params: BTreeMap<_, _> = url.query_pairs().collect();
    assert_eq!(params.len(), 6);
    assert_eq!(params["view"], "pane");
    assert_eq!(params["lib"], "Library A & B");
    assert_eq!(params["doc"], "Å&file=other");
    assert_eq!(params["file"], "blake3-a");
    assert_eq!(params["page"], "9");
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
    file_id: Option<String>,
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
    let page = page.map(|p| p.to_string());
    let url = pane_url(
        &kind,
        &library_id,
        [
            ("doc", doc_id.as_deref()),
            ("file", file_id.as_deref()),
            ("page", page.as_deref()),
            ("note", note_id.as_deref()),
            ("notebook", notebook_id.as_deref()),
        ],
    )?;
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
