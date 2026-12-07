//! Zero-dependency local HTTP/1.1 Browser Capture Connector (`127.0.0.1:23119`)
//! compatible with Zotero Connector (`GET /connector/ping`, `POST /connector/saveItems`)
//! and the Folio Studio Manifest V3 browser extension (`extensions/browser-capture/`).

use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpListener;

use folio_citations::{export_bibtex, parse_browser_capture_payload, to_csl_json};
use folio_model::{DocKind, Document, new_id, now_ms};

use crate::{Result, StudioEngine};

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct CaptureResult {
    pub saved: usize,
    pub doc_ids: Vec<String>,
}

/// Handles a single incoming localhost HTTP/1.1 request on `listener`
/// (supports CORS preflight `OPTIONS`, `GET /connector/ping`, and `POST /connector/saveItems`).
pub fn serve_browser_connector_once(
    listener: &TcpListener,
    engine: &mut StudioEngine,
    library_id: &str,
) -> Result<CaptureResult> {
    let (stream, _) = listener.accept()?;
    handle_browser_connector_stream(stream, engine, library_id)
}

/// Handles an already-accepted TCP stream for the Browser Capture Connector so background
/// desktop daemons can call `listener.accept()` without holding the `StudioEngine` lock.
pub fn handle_browser_connector_stream(
    stream: std::net::TcpStream,
    engine: &mut StudioEngine,
    library_id: &str,
) -> Result<CaptureResult> {
    handle_browser_connector_stream_with(stream, |payload| {
        capture_browser_items(engine, library_id, payload)
    })
}

/// True for browser-extension origins (and for clients that send no Origin, such as curl).
/// Ordinary websites are refused, so a page cannot write into the library (CSRF).
pub fn connector_origin_allowed(origin: Option<&str>) -> bool {
    match origin {
        None => true,
        Some(o) => {
            o.starts_with("chrome-extension://")
                || o.starts_with("moz-extension://")
                || o.starts_with("safari-web-extension://")
        }
    }
}

/// Like `handle_browser_connector_stream`, but reads and checks the request before calling
/// `save`, so the caller only needs to lock the engine for a valid save request.
pub fn handle_browser_connector_stream_with<F>(
    mut stream: std::net::TcpStream,
    save: F,
) -> Result<CaptureResult>
where
    F: FnOnce(&serde_json::Value) -> Result<CaptureResult>,
{
    let timeout = Some(std::time::Duration::from_secs(5));
    stream.set_read_timeout(timeout)?;
    stream.set_write_timeout(timeout)?;
    let mut reader = BufReader::new(stream.try_clone()?.take(5 * 1024 * 1024));

    let mut request_line = String::new();
    reader.read_line(&mut request_line)?;
    let parts: Vec<&str> = request_line.split_whitespace().collect();
    let method = parts.first().copied().unwrap_or("");
    let path = parts.get(1).copied().unwrap_or("/");

    let mut content_length: usize = 0;
    let mut origin: Option<String> = None;
    let mut has_connector_header = false;
    let mut is_json = false;
    for _ in 0..100 {
        let mut line = String::new();
        let n = reader.read_line(&mut line)?;
        if n == 0 || line == "\r\n" || line == "\n" {
            break;
        }
        if let Some((k, v)) = line.split_once(':') {
            let key = k.trim().to_ascii_lowercase();
            let val = v.trim();
            match key.as_str() {
                "content-length" => content_length = val.parse().unwrap_or(0),
                "origin" => origin = Some(val.to_string()),
                "x-folio-connector" | "x-zotero-connector-api-version" => {
                    has_connector_header = true
                }
                "content-type" => {
                    is_json = val.to_ascii_lowercase().starts_with("application/json")
                }
                _ => {}
            }
        }
    }

    let mut body = vec![0u8; content_length.min(4 * 1024 * 1024)];
    if !body.is_empty() {
        reader.read_exact(&mut body)?;
    }

    let empty = CaptureResult {
        saved: 0,
        doc_ids: Vec::new(),
    };
    let allowed = connector_origin_allowed(origin.as_deref());
    let cors = match (&origin, allowed) {
        (Some(o), true) => format!(
            "Access-Control-Allow-Origin: {o}\r\nVary: Origin\r\nAccess-Control-Allow-Methods: GET, POST, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type, X-Folio-Connector, X-Zotero-Connector-API-Version\r\n"
        ),
        _ => String::new(),
    };

    if !allowed {
        let msg = "Forbidden: only browser extensions may use the Folio connector";
        let resp = format!(
            "HTTP/1.1 403 Forbidden\r\nContent-Length: {}\r\n\r\n{msg}",
            msg.len()
        );
        stream.write_all(resp.as_bytes())?;
        return Ok(empty);
    }

    if method == "OPTIONS" {
        let resp = format!("HTTP/1.1 204 No Content\r\n{cors}Content-Length: 0\r\n\r\n");
        stream.write_all(resp.as_bytes())?;
        return Ok(empty);
    }

    if method == "GET" && path.starts_with("/connector/ping") {
        let json = format!(
            r#"{{"status":"ok","engine":"folio-studio","version":"{}"}}"#,
            env!("CARGO_PKG_VERSION")
        );
        let resp = format!(
            "HTTP/1.1 200 OK\r\n{cors}Content-Type: application/json\r\nContent-Length: {}\r\n\r\n{json}",
            json.len()
        );
        stream.write_all(resp.as_bytes())?;
        return Ok(empty);
    }

    if method == "POST" && path.starts_with("/connector/saveItems") {
        // A custom header and a JSON body cannot be sent by a plain web form, which blocks CSRF.
        if !has_connector_header || !is_json {
            let msg = "Bad request: send JSON with the X-Folio-Connector header";
            let resp = format!(
                "HTTP/1.1 400 Bad Request\r\n{cors}Content-Length: {}\r\n\r\n{msg}",
                msg.len()
            );
            stream.write_all(resp.as_bytes())?;
            return Ok(empty);
        }
        let payload: serde_json::Value =
            serde_json::from_slice(&body).unwrap_or_else(|_| serde_json::json!({}));
        let res = save(&payload)?;
        let json = serde_json::to_string(&res).unwrap_or_else(|_| "{}".into());
        let resp = format!(
            "HTTP/1.1 201 Created\r\n{cors}Content-Type: application/json\r\nContent-Length: {}\r\n\r\n{json}",
            json.len()
        );
        stream.write_all(resp.as_bytes())?;
        return Ok(res);
    }

    let resp = format!("HTTP/1.1 404 Not Found\r\n{cors}Content-Length: 9\r\n\r\nNot Found");
    stream.write_all(resp.as_bytes())?;
    Ok(empty)
}

/// Persists captured scholarly metadata items from a browser extension directly into
/// `StudioStore`, BibTeX/CSL-JSON, and Tantivy/Vector hybrid search.
pub fn capture_browser_items(
    engine: &mut StudioEngine,
    library_id: &str,
    payload: &serde_json::Value,
) -> Result<CaptureResult> {
    let refs = parse_browser_capture_payload(payload);
    let mut doc_ids = Vec::with_capacity(refs.len());

    for r in refs {
        let mut doc = Document::new_minimal(library_id, DocKind::Vanilla, r.title.clone());
        doc.id = new_id();
        doc.authors_display = r.authors.join("; ");
        doc.year = r.year;
        doc.venue = r.venue.clone();
        doc.doi = r.doi.clone();
        doc.arxiv_id = r.arxiv_id.clone();
        doc.abstract_text = r.abstract_text.clone().unwrap_or_default();
        doc.citekey = Some(r.citekey.clone());
        doc.bibtex_raw = export_bibtex(std::slice::from_ref(&r));
        doc.csl_json = to_csl_json(&r);
        doc.modified_at_ms = now_ms();

        engine.store().upsert_document(&doc)?;
        engine.index_document_for_search(&doc, &doc.abstract_text)?;
        doc_ids.push(doc.id);
    }

    Ok(CaptureResult {
        saved: doc_ids.len(),
        doc_ids,
    })
}
