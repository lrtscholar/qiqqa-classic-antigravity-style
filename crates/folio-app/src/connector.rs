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
    mut stream: std::net::TcpStream,
    engine: &mut StudioEngine,
    library_id: &str,
) -> Result<CaptureResult> {
    let mut reader = BufReader::new(stream.try_clone()?);

    let mut request_line = String::new();
    reader.read_line(&mut request_line)?;
    let parts: Vec<&str> = request_line.split_whitespace().collect();
    let method = parts.first().copied().unwrap_or("");
    let path = parts.get(1).copied().unwrap_or("/");

    let mut content_length: usize = 0;
    loop {
        let mut line = String::new();
        let n = reader.read_line(&mut line)?;
        if n == 0 || line == "\r\n" || line == "\n" {
            break;
        }
        if let Some((k, v)) = line.split_once(':')
            && k.trim().eq_ignore_ascii_case("content-length")
        {
            content_length = v.trim().parse().unwrap_or(0);
        }
    }

    let mut body = vec![0u8; content_length.min(4 * 1024 * 1024)];
    if !body.is_empty() {
        reader.read_exact(&mut body)?;
    }

    let cors = "Access-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, POST, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type\r\n";

    if method == "OPTIONS" {
        let resp = format!("HTTP/1.1 204 No Content\r\n{cors}Content-Length: 0\r\n\r\n");
        stream.write_all(resp.as_bytes())?;
        return Ok(CaptureResult {
            saved: 0,
            doc_ids: Vec::new(),
        });
    }

    if method == "GET" && path.starts_with("/connector/ping") {
        let json = r#"{"status":"ok","engine":"folio-studio","version":"0.1.0"}"#;
        let resp = format!(
            "HTTP/1.1 200 OK\r\n{cors}Content-Type: application/json\r\nContent-Length: {}\r\n\r\n{json}",
            json.len()
        );
        stream.write_all(resp.as_bytes())?;
        return Ok(CaptureResult {
            saved: 0,
            doc_ids: Vec::new(),
        });
    }

    if method == "POST" && path.starts_with("/connector/saveItems") {
        let payload: serde_json::Value =
            serde_json::from_slice(&body).unwrap_or_else(|_| serde_json::json!({}));
        let res = capture_browser_items(engine, library_id, &payload)?;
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
    Ok(CaptureResult {
        saved: 0,
        doc_ids: Vec::new(),
    })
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
