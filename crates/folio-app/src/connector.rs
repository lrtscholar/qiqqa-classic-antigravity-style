//! Zero-dependency local HTTP/1.1 Browser Capture Connector (`127.0.0.1:23119`) for the
//! Folio Studio Manifest V3 browser extension (`extensions/browser-capture/`), with
//! Zotero-style `GET /connector/ping` and `POST /connector/saveItems` endpoints.
//!
//! Saving needs the per-install connector token (`X-Folio-Token`), which the app shows in
//! Settings. Websites are refused by Origin, DNS-rebinding pages by Host, and any other
//! extension or local program that lacks the token is refused too, before its body is read.
//! Users may opt in to accept the Zotero Connector, which cannot send the token; while that
//! option is on, any extension that sends the Zotero header can save.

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
        let path = data_dir.join(CONNECTOR_SETTINGS_FILE);
        std::fs::write(&path, json)?;
        // The token is a secret: keep it readable by this user only.
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600))?;
        }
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
    let mut reader = BufReader::new(deadline_reader);
    let empty = CaptureResult {
        saved: 0,
        doc_ids: Vec::new(),
    };

    let head = match read_request_head(&mut reader)? {
        Ok(head) => head,
        Err((status, msg)) => {
            let resp = format!(
                "HTTP/1.1 {status}\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{msg}",
                msg.len()
            );
            stream.write_all(resp.as_bytes())?;
            return Ok(empty);
        }
    };
    let RequestHead {
        method,
        path,
        content_length,
        origin,
        host,
        has_connector_header,
        is_zotero,
        token,
        is_json,
    } = head;

    let allowed = connector_origin_allowed(origin.as_deref());
    let cors = match (&origin, allowed) {
        (Some(o), true) => format!(
            "Access-Control-Allow-Origin: {o}\r\nVary: Origin\r\nAccess-Control-Allow-Methods: GET, POST, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type, X-Folio-Connector, X-Folio-Token, X-Zotero-Connector-API-Version\r\n"
        ),
        _ => String::new(),
    };

    // A page on another host name that resolves to 127.0.0.1 (DNS rebinding) arrives with that
    // host name in Host; only loopback names are ours.
    if !allowed || !connector_host_allowed(host.as_deref()) {
        let msg = "Forbidden: only browser extensions may use the Folio connector";
        let resp = format!(
            "HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{msg}",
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
        // Every check runs on the headers alone, so a caller without the token never gets
        // its body read or buffered.
        let refusal = if !has_connector_header || !is_json {
            // A custom header and a JSON body cannot be sent by a plain web form (CSRF).
            Some((
                "400 Bad Request",
                "Bad request: send JSON with the X-Folio-Connector header",
            ))
        } else if !(token_ok || (is_zotero && settings.allow_zotero_connector)) {
            Some((
                "401 Unauthorized",
                "Unauthorized: paste the connector token from Folio Studio Settings into the extension",
            ))
        } else if content_length > MAX_BODY {
            Some((
                "413 Payload Too Large",
                "Payload too large: send at most 4 MB per request",
            ))
        } else {
            None
        };
        if let Some((status, msg)) = refusal {
            let resp = format!(
                "HTTP/1.1 {status}\r\n{cors}Connection: close\r\nContent-Length: {}\r\n\r\n{msg}",
                msg.len()
            );
            stream.write_all(resp.as_bytes())?;
            close_without_reset(&mut stream);
            return Ok(empty);
        }
        let mut body = vec![0u8; content_length];
        reader.read_exact(&mut body)?;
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

/// Ends a refused request whose body was not read. Closing a socket with unread bytes makes
/// the OS send a reset, which can stop the client seeing the refusal, so this half-closes and
/// briefly discards what is still arriving (at most 64 KB, at most about half a second).
fn close_without_reset(stream: &mut std::net::TcpStream) {
    let _ = stream.flush();
    let _ = stream.shutdown(std::net::Shutdown::Write);
    let until = std::time::Instant::now() + std::time::Duration::from_millis(500);
    let mut left = 64 * 1024usize;
    let mut buf = [0u8; 8192];
    while left > 0 {
        let wait = until.saturating_duration_since(std::time::Instant::now());
        if wait.is_zero() || stream.set_read_timeout(Some(wait)).is_err() {
            break;
        }
        match stream.read(&mut buf) {
            Ok(0) | Err(_) => break,
            Ok(n) => left = left.saturating_sub(n),
        }
    }
}

/// Largest request body the connector reads.
const MAX_BODY: usize = 4 * 1024 * 1024;
/// Longest request line or header line.
const MAX_HEADER_LINE: usize = 8 * 1024;
/// Most header lines in one request.
const MAX_HEADERS: usize = 100;

/// The parts of a request head the connector acts on.
struct RequestHead {
    method: String,
    path: String,
    content_length: usize,
    origin: Option<String>,
    host: Option<String>,
    has_connector_header: bool,
    is_zotero: bool,
    token: Option<String>,
    is_json: bool,
}

/// Reads one line of at most `MAX_HEADER_LINE` bytes. `Ok(None)` means the line was too long.
fn read_limited_line<R: BufRead>(reader: &mut R) -> std::io::Result<Option<String>> {
    let mut line = Vec::new();
    reader
        .take(MAX_HEADER_LINE as u64 + 1)
        .read_until(b'\n', &mut line)?;
    if line.len() > MAX_HEADER_LINE {
        return Ok(None);
    }
    Ok(Some(String::from_utf8_lossy(&line).into_owned()))
}

/// Parses the request line and headers. The inner `Err` is a status line and message to send
/// back for a malformed request.
fn read_request_head<R: BufRead>(
    reader: &mut R,
) -> std::io::Result<std::result::Result<RequestHead, (&'static str, &'static str)>> {
    const TOO_LARGE: (&str, &str) = (
        "431 Request Header Fields Too Large",
        "Request headers too large",
    );
    let Some(request_line) = read_limited_line(reader)? else {
        return Ok(Err(TOO_LARGE));
    };
    let parts: Vec<&str> = request_line.split_whitespace().collect();
    let [method, path, version] = parts[..] else {
        return Ok(Err((
            "400 Bad Request",
            "Bad request: malformed request line",
        )));
    };
    if !version.starts_with("HTTP/1.")
        || method.is_empty()
        || !method.bytes().all(|b| b.is_ascii_uppercase())
    {
        return Ok(Err((
            "400 Bad Request",
            "Bad request: malformed request line",
        )));
    }
    let mut head = RequestHead {
        method: method.to_string(),
        path: path.to_string(),
        content_length: 0,
        origin: None,
        host: None,
        has_connector_header: false,
        is_zotero: false,
        token: None,
        is_json: false,
    };
    let mut content_length: Option<usize> = None;
    let mut ended = false;
    for _ in 0..MAX_HEADERS {
        let Some(line) = read_limited_line(reader)? else {
            return Ok(Err(TOO_LARGE));
        };
        if line.is_empty() {
            return Ok(Err(("400 Bad Request", "Bad request: headers ended early")));
        }
        if line == "\r\n" || line == "\n" {
            ended = true;
            break;
        }
        let Some((k, v)) = line.split_once(':') else {
            return Ok(Err(("400 Bad Request", "Bad request: malformed header")));
        };
        let val = v.trim();
        match k.trim().to_ascii_lowercase().as_str() {
            "content-length" => {
                // An unreadable or conflicting length could desynchronise the body.
                let Ok(n) = val.parse::<usize>() else {
                    return Ok(Err(("400 Bad Request", "Bad request: bad Content-Length")));
                };
                if content_length.is_some_and(|c| c != n) {
                    return Ok(Err(("400 Bad Request", "Bad request: bad Content-Length")));
                }
                content_length = Some(n);
            }
            "transfer-encoding" => {
                return Ok(Err((
                    "411 Length Required",
                    "Send the body with Content-Length",
                )));
            }
            "origin" => head.origin = Some(val.to_string()),
            "host" => head.host = Some(val.to_string()),
            "x-folio-connector" => head.has_connector_header = true,
            "x-zotero-connector-api-version" => {
                head.has_connector_header = true;
                head.is_zotero = true;
            }
            "x-folio-token" => head.token = Some(val.to_string()),
            "content-type" => {
                head.is_json = val.to_ascii_lowercase().starts_with("application/json")
            }
            _ => {}
        }
    }
    if !ended {
        return Ok(Err(TOO_LARGE));
    }
    head.content_length = content_length.unwrap_or(0);
    Ok(Ok(head))
}

/// True when `host` (a Host header) names the loopback interface, or is absent (HTTP/1.0
/// tools). Browsers always send Host, so a DNS-rebinding page shows up here with its own name.
pub fn connector_host_allowed(host: Option<&str>) -> bool {
    let Some(host) = host else {
        return true;
    };
    let name = if let Some(rest) = host.strip_prefix('[') {
        // [::1] or [::1]:23119
        match rest.split_once(']') {
            Some((inner, tail)) if tail.is_empty() || tail.starts_with(':') => inner,
            _ => return false,
        }
    } else {
        host.split(':').next().unwrap_or("")
    };
    matches!(
        name.to_ascii_lowercase().as_str(),
        "127.0.0.1" | "localhost" | "::1"
    )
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

    // ---- Hostile-client, limit and fuzz tests -----------------------------------------------

    const TOKEN: &str = "ABCDEFGHJKLMNPQRSTUVWXYZ";

    fn settings(allow_zotero: bool) -> ConnectorSettings {
        ConnectorSettings {
            token: TOKEN.into(),
            allow_zotero_connector: allow_zotero,
        }
    }

    /// Sends `raw` to the connector and returns (response text, whether `save` ran).
    fn exchange(raw: Vec<u8>, settings: &ConnectorSettings) -> (String, bool) {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let client = std::thread::spawn(move || {
            let mut s = std::net::TcpStream::connect(addr).unwrap();
            let _ = s.write_all(&raw);
            let _ = s.shutdown(std::net::Shutdown::Write);
            let mut resp = Vec::new();
            let _ = s.read_to_end(&mut resp);
            String::from_utf8_lossy(&resp).into_owned()
        });
        let (stream, _) = listener.accept().unwrap();
        let mut saved = false;
        let _ = handle_connector_with_deadline(
            stream,
            settings,
            |_| {
                saved = true;
                Ok(CaptureResult {
                    saved: 1,
                    doc_ids: vec!["d".into()],
                })
            },
            std::time::Duration::from_secs(2),
        );
        (client.join().unwrap(), saved)
    }

    fn save_request(extra_headers: &str) -> Vec<u8> {
        let body = r#"{"items":[{"title":"T"}]}"#;
        format!(
            "POST /connector/saveItems HTTP/1.1\r\nHost: 127.0.0.1:23119\r\nContent-Type: application/json\r\nContent-Length: {}\r\n{extra_headers}\r\n{body}",
            body.len()
        )
        .into_bytes()
    }

    #[test]
    fn saves_need_the_current_token() {
        let (resp, saved) = exchange(
            save_request(&format!(
                "X-Folio-Connector: 1\r\nX-Folio-Token: {TOKEN}\r\n"
            )),
            &settings(false),
        );
        assert!(resp.starts_with("HTTP/1.1 201"), "{resp}");
        assert!(saved);

        let stale = ConnectorSettings {
            token: "ZYXWVUTSRQPNMLKJHGFEDCBA".into(),
            allow_zotero_connector: false,
        };
        for (headers, s) in [
            ("X-Folio-Connector: 1\r\n".to_string(), settings(false)),
            (
                "X-Folio-Connector: 1\r\nX-Folio-Token: \r\n".into(),
                settings(false),
            ),
            (
                "X-Folio-Connector: 1\r\nX-Folio-Token: ABCDEFGHJKLMNPQRSTUVWXY\r\n".into(),
                settings(false),
            ),
            (
                "X-Folio-Connector: 1\r\nX-Folio-Token: abcdefghjklmnpqrstuvwxyz\r\n".into(),
                settings(false),
            ),
            (
                format!("X-Folio-Connector: 1\r\nX-Folio-Token: {TOKEN}x\r\n"),
                settings(false),
            ),
            // A token captured before the user pressed "New token" no longer works.
            (
                format!("X-Folio-Connector: 1\r\nX-Folio-Token: {TOKEN}\r\n"),
                stale,
            ),
            // The Zotero header only skips the token when the user opted in.
            (
                "X-Zotero-Connector-API-Version: 3\r\n".into(),
                settings(false),
            ),
        ] {
            let (resp, saved) = exchange(save_request(&headers), &s);
            assert!(resp.starts_with("HTTP/1.1 401"), "{headers:?}: {resp}");
            assert!(!saved, "{headers:?}");
        }
        let (resp, saved) = exchange(
            save_request("X-Zotero-Connector-API-Version: 3\r\n"),
            &settings(true),
        );
        assert!(resp.starts_with("HTTP/1.1 201") && saved, "{resp}");
    }

    #[test]
    fn websites_and_rebound_host_names_are_refused_even_with_the_token() {
        let auth = format!("X-Folio-Connector: 1\r\nX-Folio-Token: {TOKEN}\r\n");
        for extra in [
            format!("{auth}Origin: https://evil.example\r\n"),
            format!("{auth}Origin: null\r\n"),
        ] {
            let (resp, saved) = exchange(save_request(&extra), &settings(true));
            assert!(resp.starts_with("HTTP/1.1 403"), "{resp}");
            assert!(!resp.contains("Access-Control-Allow-Origin"), "{resp}");
            assert!(!saved);
        }
        // DNS rebinding: the page's own host name resolves to 127.0.0.1.
        let raw = String::from_utf8(save_request(&auth))
            .unwrap()
            .replace("Host: 127.0.0.1:23119", "Host: rebind.evil.example:23119");
        let (resp, saved) = exchange(raw.into_bytes(), &settings(false));
        assert!(resp.starts_with("HTTP/1.1 403") && !saved, "{resp}");

        for ok in [
            None,
            Some("127.0.0.1:23119"),
            Some("localhost"),
            Some("LOCALHOST:1"),
            Some("[::1]:23119"),
            Some("[::1]"),
        ] {
            assert!(connector_host_allowed(ok), "{ok:?}");
        }
        for bad in [
            "evil.example",
            "127.0.0.1.evil.example",
            "localhost.evil",
            "[::1].evil",
            "",
            "0.0.0.0:23119",
            "[::1",
        ] {
            assert!(!connector_host_allowed(Some(bad)), "{bad}");
        }
    }

    #[test]
    fn a_caller_without_the_token_never_gets_its_body_read() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let client = std::thread::spawn(move || {
            let mut s = std::net::TcpStream::connect(addr).unwrap();
            // Claims a 4 MB body, sends 10 bytes of it, and keeps the connection open.
            let head = "POST /connector/saveItems HTTP/1.1\r\nHost: 127.0.0.1\r\nX-Folio-Connector: 1\r\nX-Folio-Token: wrong\r\nContent-Type: application/json\r\nContent-Length: 4000000\r\n\r\n0123456789";
            s.write_all(head.as_bytes()).unwrap();
            s.set_read_timeout(Some(std::time::Duration::from_secs(5)))
                .unwrap();
            let mut resp = Vec::new();
            let _ = s.read_to_end(&mut resp);
            String::from_utf8_lossy(&resp).into_owned()
        });
        let (stream, _) = listener.accept().unwrap();
        let started = std::time::Instant::now();
        handle_browser_connector_stream_with(stream, &settings(false), |_| unreachable!()).unwrap();
        assert!(
            started.elapsed() < std::time::Duration::from_secs(2),
            "the refusal must not wait for the body"
        );
        let resp = client.join().unwrap();
        assert!(resp.starts_with("HTTP/1.1 401"), "{resp}");
    }

    #[test]
    fn malformed_requests_get_a_clear_status_and_save_nothing() {
        let auth = format!("X-Folio-Connector: 1\r\nX-Folio-Token: {TOKEN}\r\n");
        let long = "a".repeat(9 * 1024);
        let many: String = (0..120).map(|i| format!("X-Pad-{i}: 1\r\n")).collect();
        let cases: Vec<(Vec<u8>, &str)> = vec![
            (b"\xff\xfe\xfd /connector/ping HTTP/1.1\r\n\r\n".to_vec(), "400"),
            (b"GET\r\n\r\n".to_vec(), "400"),
            (b"GET /connector/ping\r\n\r\n".to_vec(), "400"),
            (b"GET /connector/ping SPDY/3\r\n\r\n".to_vec(), "400"),
            (format!("GET /{long} HTTP/1.1\r\n\r\n").into_bytes(), "431"),
            (format!("GET /connector/ping HTTP/1.1\r\nX-Long: {long}\r\n\r\n").into_bytes(), "431"),
            (format!("GET /connector/ping HTTP/1.1\r\n{many}\r\n").into_bytes(), "431"),
            (b"GET /connector/ping HTTP/1.1\r\nno colon here\r\n\r\n".to_vec(), "400"),
            (b"GET /connector/ping HTTP/1.1\r\nHost: 127.0.0.1\r\n".to_vec(), "400"),
            (
                format!("POST /connector/saveItems HTTP/1.1\r\n{auth}Content-Type: application/json\r\nTransfer-Encoding: chunked\r\n\r\n5\r\n{{}}\r\n0\r\n\r\n").into_bytes(),
                "411",
            ),
            (
                format!("POST /connector/saveItems HTTP/1.1\r\n{auth}Content-Type: application/json\r\nContent-Length: abc\r\n\r\n{{}}").into_bytes(),
                "400",
            ),
            (
                format!("POST /connector/saveItems HTTP/1.1\r\n{auth}Content-Type: application/json\r\nContent-Length: 2\r\nContent-Length: 3\r\n\r\n{{}}").into_bytes(),
                "400",
            ),
            (
                format!("POST /connector/saveItems HTTP/1.1\r\n{auth}Content-Type: application/json\r\nContent-Length: 18446744073709551615\r\n\r\n").into_bytes(),
                "413",
            ),
            (
                format!("POST /connector/saveItems HTTP/1.1\r\n{auth}Content-Type: text/plain\r\nContent-Length: 2\r\n\r\n{{}}").into_bytes(),
                "400",
            ),
            (
                format!("POST /connector/saveItems HTTP/1.1\r\n{auth}Content-Type: application/json\r\nContent-Length: 2\r\n\r\n[x").into_bytes(),
                "400",
            ),
        ];
        for (raw, expect) in cases {
            let shown = String::from_utf8_lossy(&raw[..raw.len().min(80)]).into_owned();
            let (resp, saved) = exchange(raw, &settings(true));
            assert!(
                resp.starts_with(&format!("HTTP/1.1 {expect}")),
                "{shown:?} -> {resp}"
            );
            assert!(!saved, "{shown:?}");
        }
    }

    #[test]
    fn a_silent_client_is_dropped_at_the_deadline() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let client = std::thread::spawn(move || {
            let s = std::net::TcpStream::connect(addr).unwrap();
            std::thread::sleep(std::time::Duration::from_secs(4));
            drop(s);
        });
        let (stream, _) = listener.accept().unwrap();
        let started = std::time::Instant::now();
        let res = handle_connector_with_deadline(
            stream,
            &settings(false),
            |_| unreachable!(),
            std::time::Duration::from_secs(1),
        );
        assert!(res.is_err() || res.is_ok_and(|r| r.saved == 0));
        assert!(started.elapsed() < std::time::Duration::from_secs(3));
        client.join().unwrap();
    }

    #[test]
    fn settings_file_is_private_to_the_user() {
        let dir = tempfile::tempdir().unwrap();
        ConnectorSettings::load_or_create(dir.path()).unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(dir.path().join(CONNECTOR_SETTINGS_FILE))
                .unwrap()
                .permissions()
                .mode();
            assert_eq!(mode & 0o077, 0, "mode {mode:o}");
        }
    }

    #[test]
    fn fuzz_connector_requests() {
        struct XorShift(u64);
        impl XorShift {
            fn next(&mut self) -> u64 {
                self.0 ^= self.0 << 13;
                self.0 ^= self.0 >> 7;
                self.0 ^= self.0 << 17;
                self.0
            }
        }
        let mut rng = XorShift(0x2545_F491_4F6C_DD1D);
        let seed = save_request(&format!(
            "X-Folio-Connector: 1\r\nX-Folio-Token: {TOKEN}\r\n"
        ));
        let started = std::time::Instant::now();
        for i in 0..300 {
            let mut raw = if i % 4 == 0 {
                let n = (rng.next() % 512) as usize;
                (0..n).map(|_| rng.next() as u8).collect::<Vec<u8>>()
            } else {
                // Mutate a valid save: flip, drop or duplicate a few bytes.
                let mut r = seed.clone();
                for _ in 0..(1 + rng.next() % 4) {
                    let at = (rng.next() as usize) % r.len();
                    match rng.next() % 3 {
                        0 => r[at] ^= 1 << (rng.next() % 8),
                        1 => {
                            r.remove(at);
                        }
                        _ => {
                            let b = r[at];
                            r.insert(at, b);
                        }
                    }
                }
                r
            };
            if raw.is_empty() {
                raw.push(b'\n');
            }
            let carries_token = raw.windows(TOKEN.len()).any(|w| w == TOKEN.as_bytes());
            let (resp, saved) = exchange(raw.clone(), &settings(false));
            assert!(
                !saved || carries_token,
                "saved without the token: {:?}",
                String::from_utf8_lossy(&raw)
            );
            assert!(
                resp.is_empty() || resp.starts_with("HTTP/1.1 "),
                "odd reply {resp:?}"
            );
        }
        assert!(started.elapsed() < std::time::Duration::from_secs(60));
    }
}
