//! Zero-dependency local HTTP/1.1 Browser Capture Connector (`127.0.0.1:23119`) for the
//! Folio Studio Manifest V3 browser extension (`extensions/browser-capture/`), with
//! Zotero-style `GET /connector/ping` and `POST /connector/saveItems` endpoints.
//!
//! Saving needs the per-install connector token (`X-Folio-Token`), which the app shows in
//! Settings. Websites are refused by Origin, and any other extension or local program that
//! lacks the token is refused too. Users may opt in to accept the Zotero Connector, which
//! cannot send the token.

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
    settings: &ConnectorSettings,
    engine: &mut StudioEngine,
    library_id: &str,
) -> Result<CaptureResult> {
    let (stream, _) = listener.accept()?;
    handle_browser_connector_stream(stream, settings, engine, library_id)
}

/// Handles an already-accepted TCP stream for the Browser Capture Connector so background
/// desktop daemons can call `listener.accept()` without holding the `StudioEngine` lock.
pub fn handle_browser_connector_stream(
    stream: std::net::TcpStream,
    settings: &ConnectorSettings,
    engine: &mut StudioEngine,
    library_id: &str,
) -> Result<CaptureResult> {
    handle_browser_connector_stream_with(stream, settings, |payload| {
        capture_browser_items(engine, library_id, payload)
    })
}

/// File in the app data folder that holds the connector token and options.
pub const CONNECTOR_SETTINGS_FILE: &str = "browser_connector.json";

/// Per-install connector settings.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectorSettings {
    /// Secret the extension must send in `X-Folio-Token` to save items.
    pub token: String,
    /// Also accept saves from the Zotero Connector, which sends no token. Off by default.
    #[serde(default)]
    pub allow_zotero_connector: bool,
}

impl ConnectorSettings {
    /// Loads the settings from `data_dir`, creating a fresh token on first use or when the
    /// file is unreadable.
    pub fn load_or_create(data_dir: &std::path::Path) -> Result<Self> {
        let path = data_dir.join(CONNECTOR_SETTINGS_FILE);
        if let Ok(raw) = std::fs::read_to_string(&path)
            && let Ok(s) = serde_json::from_str::<ConnectorSettings>(&raw)
            && s.token.len() >= 16
        {
            return Ok(s);
        }
        let s = ConnectorSettings {
            token: folio_sync::new_connector_token(),
            allow_zotero_connector: false,
        };
        s.save(data_dir)?;
        Ok(s)
    }

    /// Writes the settings to `data_dir`.
    pub fn save(&self, data_dir: &std::path::Path) -> Result<()> {
        std::fs::create_dir_all(data_dir)?;
        let json = serde_json::to_string_pretty(self)
            .map_err(|e| crate::AppError::Io(std::io::Error::other(e.to_string())))?;
        std::fs::write(data_dir.join(CONNECTOR_SETTINGS_FILE), json)?;
        Ok(())
    }

    /// Replaces the token, so extensions that hold the old one can no longer save.
    pub fn regenerate_token(&mut self) {
        self.token = folio_sync::new_connector_token();
    }
}

/// Compares two secrets in time that depends only on their lengths.
fn tokens_match(given: &str, expected: &str) -> bool {
    let (a, b) = (given.as_bytes(), expected.as_bytes());
    if a.len() != b.len() || b.is_empty() {
        return false;
    }
    a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

/// Result of checking the running connector the way an extension would.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectorPing {
    pub listening: bool,
    pub token_accepted: bool,
}

/// Sends `GET /connector/ping` with `token` to the connector at `addr` and reports whether it
/// answered and accepted the token. Saves nothing.
pub fn ping_connector(addr: &str, token: &str) -> ConnectorPing {
    let not_listening = ConnectorPing {
        listening: false,
        token_accepted: false,
    };
    let Ok(sock) = addr.parse::<std::net::SocketAddr>() else {
        return not_listening;
    };
    let timeout = std::time::Duration::from_secs(3);
    let Ok(mut stream) = std::net::TcpStream::connect_timeout(&sock, timeout) else {
        return not_listening;
    };
    let _ = stream.set_read_timeout(Some(timeout));
    let _ = stream.set_write_timeout(Some(timeout));
    let req = format!(
        "GET /connector/ping HTTP/1.1\r\nHost: {addr}\r\nX-Folio-Token: {token}\r\nConnection: close\r\n\r\n"
    );
    if stream.write_all(req.as_bytes()).is_err() {
        return not_listening;
    }
    let mut resp = String::new();
    let _ = stream.take(64 * 1024).read_to_string(&mut resp);
    ConnectorPing {
        listening: resp.starts_with("HTTP/1.1 200") && resp.contains("folio-studio"),
        token_accepted: resp.contains(r#""tokenAccepted":true"#),
    }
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

/// Whole-request time limit: a client that trickles bytes cannot hold the connector thread.
pub const CONNECTOR_REQUEST_DEADLINE: std::time::Duration = std::time::Duration::from_secs(8);

/// Reads from a socket but fails once the request deadline has passed, whatever the per-read timeout.
struct DeadlineReader {
    stream: std::net::TcpStream,
    deadline: std::time::Instant,
}

impl Read for DeadlineReader {
    fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
        let left = self
            .deadline
            .saturating_duration_since(std::time::Instant::now());
        if left.is_zero() {
            return Err(std::io::Error::new(
                std::io::ErrorKind::TimedOut,
                "connector request took too long",
            ));
        }
        self.stream
            .set_read_timeout(Some(left.min(std::time::Duration::from_secs(5))))?;
        self.stream.read(buf)
    }
}

/// Like `handle_browser_connector_stream`, but reads and checks the request before calling
/// `save`, so the caller only needs to lock the engine for a valid save request.
pub fn handle_browser_connector_stream_with<F>(
    stream: std::net::TcpStream,
    settings: &ConnectorSettings,
    save: F,
) -> Result<CaptureResult>
where
    F: FnOnce(&serde_json::Value) -> Result<CaptureResult>,
{
    handle_connector_with_deadline(stream, settings, save, CONNECTOR_REQUEST_DEADLINE)
}

fn handle_connector_with_deadline<F>(
    mut stream: std::net::TcpStream,
    settings: &ConnectorSettings,
    save: F,
    request_deadline: std::time::Duration,
) -> Result<CaptureResult>
where
    F: FnOnce(&serde_json::Value) -> Result<CaptureResult>,
{
    let timeout = Some(std::time::Duration::from_secs(5));
    stream.set_read_timeout(timeout)?;
    stream.set_write_timeout(timeout)?;
    let deadline_reader = DeadlineReader {
        stream: stream.try_clone()?,
        deadline: std::time::Instant::now() + request_deadline,
    };
    let mut reader = BufReader::new(deadline_reader.take(5 * 1024 * 1024));

    let mut request_line = String::new();
    reader.read_line(&mut request_line)?;
    let parts: Vec<&str> = request_line.split_whitespace().collect();
    let method = parts.first().copied().unwrap_or("");
    let path = parts.get(1).copied().unwrap_or("/");

    let mut content_length: usize = 0;
    let mut origin: Option<String> = None;
    let mut has_connector_header = false;
    let mut is_zotero = false;
    let mut token: Option<String> = None;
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
                "x-folio-connector" => has_connector_header = true,
                "x-zotero-connector-api-version" => {
                    has_connector_header = true;
                    is_zotero = true;
                }
                "x-folio-token" => token = Some(val.to_string()),
                "content-type" => {
                    is_json = val.to_ascii_lowercase().starts_with("application/json")
                }
                _ => {}
            }
        }
    }

    const MAX_BODY: usize = 4 * 1024 * 1024;
    let too_large = content_length > MAX_BODY;
    let mut body = vec![0u8; if too_large { 0 } else { content_length }];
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
            "Access-Control-Allow-Origin: {o}\r\nVary: Origin\r\nAccess-Control-Allow-Methods: GET, POST, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type, X-Folio-Connector, X-Folio-Token, X-Zotero-Connector-API-Version\r\n"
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

    let token_ok = token
        .as_deref()
        .is_some_and(|t| tokens_match(t, &settings.token));

    if method == "GET" && path.starts_with("/connector/ping") {
        // Tells the extension whether its saved token is right, without revealing the token.
        let json = format!(
            r#"{{"status":"ok","engine":"folio-studio","version":"{}","tokenAccepted":{}}}"#,
            env!("CARGO_PKG_VERSION"),
            token_ok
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
        if !(token_ok || (is_zotero && settings.allow_zotero_connector)) {
            let msg = "Unauthorized: paste the connector token from Folio Studio Settings into the extension";
            let resp = format!(
                "HTTP/1.1 401 Unauthorized\r\n{cors}Content-Length: {}\r\n\r\n{msg}",
                msg.len()
            );
            stream.write_all(resp.as_bytes())?;
            return Ok(empty);
        }
        if too_large {
            let msg = "Payload too large: send at most 4 MB per request";
            let resp = format!(
                "HTTP/1.1 413 Payload Too Large\r\n{cors}Connection: close\r\nContent-Length: {}\r\n\r\n{msg}",
                msg.len()
            );
            stream.write_all(resp.as_bytes())?;
            return Ok(empty);
        }
        let Ok(payload) = serde_json::from_slice::<serde_json::Value>(&body) else {
            let msg = "Bad request: the body is not valid JSON";
            let resp = format!(
                "HTTP/1.1 400 Bad Request\r\n{cors}Content-Length: {}\r\n\r\n{msg}",
                msg.len()
            );
            stream.write_all(resp.as_bytes())?;
            return Ok(empty);
        };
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_extension_origins_or_no_origin_are_allowed() {
        assert!(connector_origin_allowed(None));
        assert!(connector_origin_allowed(Some("chrome-extension://abcdef")));
        assert!(connector_origin_allowed(Some("moz-extension://1234")));
        assert!(connector_origin_allowed(Some("safari-web-extension://x")));
        assert!(!connector_origin_allowed(Some("https://evil.example")));
        assert!(!connector_origin_allowed(Some("http://localhost:3000")));
        assert!(!connector_origin_allowed(Some("null")));
        // A website cannot pass by putting an extension scheme later in the value.
        assert!(!connector_origin_allowed(Some(
            "https://evil.example/chrome-extension://x"
        )));
    }

    #[test]
    fn connector_settings_persist_and_a_new_token_replaces_the_old() {
        let dir = tempfile::tempdir().unwrap();
        let mut s = ConnectorSettings::load_or_create(dir.path()).unwrap();
        assert_eq!(s.token.len(), 24);
        assert!(!s.allow_zotero_connector);
        assert_eq!(ConnectorSettings::load_or_create(dir.path()).unwrap(), s);
        let old = s.token.clone();
        s.regenerate_token();
        s.save(dir.path()).unwrap();
        let reloaded = ConnectorSettings::load_or_create(dir.path()).unwrap();
        assert_ne!(reloaded.token, old);
        assert!(tokens_match(&reloaded.token, &s.token));
        assert!(!tokens_match(&old, &s.token));
        assert!(!tokens_match("", ""));
    }

    #[test]
    fn ping_reports_whether_the_token_is_accepted() {
        let settings = ConnectorSettings {
            token: "ABCDEFGHJKLMNPQRSTUVWXYZ".into(),
            allow_zotero_connector: false,
        };
        for (token, accepted) in [("ABCDEFGHJKLMNPQRSTUVWXYZ", true), ("nope", false)] {
            let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
            let addr = listener.local_addr().unwrap().to_string();
            let s2 = settings.clone();
            let server = std::thread::spawn(move || {
                let (stream, _) = listener.accept().unwrap();
                handle_browser_connector_stream_with(stream, &s2, |_| unreachable!()).unwrap()
            });
            let ping = ping_connector(&addr, token);
            server.join().unwrap();
            assert!(ping.listening);
            assert_eq!(ping.token_accepted, accepted);
        }
        // Nothing listening on a closed port.
        let closed = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = closed.local_addr().unwrap().to_string();
        drop(closed);
        assert!(!ping_connector(&addr, "x").listening);
    }

    #[test]
    fn bad_json_gets_400_and_oversized_bodies_get_413() {
        let settings = ConnectorSettings {
            token: "ABCDEFGHJKLMNPQRSTUVWXYZ".into(),
            allow_zotero_connector: false,
        };
        for (body, claimed_len, expect) in
            [("{not json", 9usize, "400"), ("", 5 * 1024 * 1024, "413")]
        {
            let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
            let addr = listener.local_addr().unwrap();
            let client = std::thread::spawn(move || {
                let mut s = std::net::TcpStream::connect(addr).unwrap();
                let req = format!(
                    "POST /connector/saveItems HTTP/1.1\r\nX-Folio-Connector: 1\r\nX-Folio-Token: ABCDEFGHJKLMNPQRSTUVWXYZ\r\nContent-Type: application/json\r\nContent-Length: {claimed_len}\r\n\r\n{body}"
                );
                s.write_all(req.as_bytes()).unwrap();
                let mut resp = String::new();
                let _ = s.read_to_string(&mut resp);
                resp
            });
            let (stream, _) = listener.accept().unwrap();
            let res = handle_browser_connector_stream_with(stream, &settings, |_| unreachable!())
                .unwrap();
            assert_eq!(res.saved, 0);
            let resp = client.join().unwrap();
            assert!(resp.starts_with(&format!("HTTP/1.1 {expect}")), "{resp}");
        }
    }

    #[test]
    fn a_client_that_trickles_bytes_is_cut_off_at_the_deadline() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let client = std::thread::spawn(move || {
            let mut s = std::net::TcpStream::connect(addr).unwrap();
            // One byte every 300 ms: each read succeeds, so only the overall deadline stops it.
            for b in b"POST /connector/saveItems HTTP/1.1\r\nHost: x\r\n"
                .iter()
                .cycle()
                .take(40)
            {
                if s.write_all(&[*b]).is_err() {
                    break;
                }
                std::thread::sleep(std::time::Duration::from_millis(300));
            }
        });
        let (stream, _) = listener.accept().unwrap();
        let started = std::time::Instant::now();
        let mut saved = false;
        let settings = ConnectorSettings {
            token: "T".repeat(24),
            allow_zotero_connector: false,
        };
        let res = handle_connector_with_deadline(
            stream,
            &settings,
            |_| {
                saved = true;
                Ok(CaptureResult {
                    saved: 1,
                    doc_ids: Vec::new(),
                })
            },
            std::time::Duration::from_secs(2),
        );
        assert!(res.is_err(), "a trickling request must fail");
        assert!(started.elapsed() < std::time::Duration::from_secs(4));
        assert!(!saved);
        let _ = client.join();
    }
}
