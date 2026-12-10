//! Zero-dependency local HTTP/1.1 Browser Capture Connector (`127.0.0.1:23119`) for the
//! Folio Studio Manifest V3 browser extension (`extensions/browser-capture/`), with
//! Zotero-style `GET /connector/ping` and `POST /connector/saveItems` endpoints.
//!
//! Saving needs the per-install connector token (`X-Folio-Token`), which the app shows in
//! Settings. Websites are refused by Origin, DNS-rebinding pages by Host, and any other
//! extension or local program that lacks the token is refused too, before its body is read.
//! Users may opt in to accept the Zotero Connector, which cannot send the token; while that
//! option is on, any extension that sends the Zotero header can use the endpoints the Zotero
//! Connector calls (save items, attachments, session updates, selected collection) and nothing
//! else.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpListener;

use folio_citations::{export_bibtex, parse_browser_capture_payload, to_csl_json};
use folio_model::{DocKind, Document, new_id, now_ms};

use crate::{Result, StudioEngine};

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct CaptureResult {
    pub saved: usize,
    pub doc_ids: Vec<String>,
    /// Items whose PDF (sent as `pdfBase64`) was stored and indexed.
    #[serde(default)]
    pub pdfs_attached: usize,
    /// Items that carried a PDF the connector could not use (not a PDF, bad base64, too large).
    #[serde(default)]
    pub pdfs_refused: usize,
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
        // The token is a secret: readable by this user only, from the moment the file exists.
        crate::local_api::write_private_file(&path, json.as_bytes())?;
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
/// `save`, so the caller only needs to lock the engine for a valid save request. Only ping and
/// saveItems are served; the session endpoints need [`serve_connector_request`] with a full
/// [`ConnectorBackend`] such as `connector_hub::HubBackend`.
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

fn empty_capture() -> CaptureResult {
    CaptureResult {
        saved: 0,
        doc_ids: Vec::new(),
        pdfs_attached: 0,
        pdfs_refused: 0,
    }
}

/// Backend that only saves items, through a closure (the original connector behaviour).
struct SaveOnly<F> {
    save: Option<F>,
    last: Option<CaptureResult>,
}

impl<F> ConnectorBackend for SaveOnly<F>
where
    F: FnOnce(&serde_json::Value) -> Result<CaptureResult>,
{
    fn save_items(&mut self, payload: &serde_json::Value) -> Result<Reply> {
        let Some(save) = self.save.take() else {
            return Ok(Reply::error("409 Conflict", "ALREADY_SAVED"));
        };
        let res = save(payload)?;
        let json = serde_json::to_value(&res).unwrap_or_default();
        self.last = Some(res);
        Ok(Reply::new("201 Created", json))
    }
}

fn handle_connector_with_deadline<F>(
    stream: std::net::TcpStream,
    settings: &ConnectorSettings,
    save: F,
    request_deadline: std::time::Duration,
) -> Result<CaptureResult>
where
    F: FnOnce(&serde_json::Value) -> Result<CaptureResult>,
{
    let mut backend = SaveOnly {
        save: Some(save),
        last: None,
    };
    serve_connector_request(stream, settings, &mut backend, request_deadline)?;
    Ok(backend.last.unwrap_or_else(empty_capture))
}

/// A JSON answer from a [`ConnectorBackend`]: an HTTP status line tail and a body.
#[derive(Debug, Clone)]
pub struct Reply {
    pub status: &'static str,
    pub json: serde_json::Value,
}

impl Reply {
    pub fn new(status: &'static str, json: serde_json::Value) -> Self {
        Reply { status, json }
    }
    pub fn ok(json: serde_json::Value) -> Self {
        Reply::new("200 OK", json)
    }
    /// An error answer whose body is `{"error": code}` (Zotero-style codes where one exists).
    pub fn error(status: &'static str, code: &str) -> Self {
        Reply::new(status, serde_json::json!({ "error": code }))
    }
}

/// What the connector does once a request has passed the origin, host and token checks.
/// Every method except `save_items` defaults to "not offered here" (404).
pub trait ConnectorBackend {
    /// `POST /connector/saveItems`.
    fn save_items(&mut self, payload: &serde_json::Value) -> Result<Reply>;
    /// `POST /connector/saveAttachment`: `meta` is the parsed `X-Metadata` header, `session`
    /// the `sessionID` query parameter, `bytes` the checked PDF body.
    fn save_attachment(
        &mut self,
        _meta: &serde_json::Value,
        _session: Option<&str>,
        _bytes: &[u8],
    ) -> Result<Reply> {
        Ok(not_offered())
    }
    /// Reserves a Folio save session before the extension contacts the publisher.
    fn reserve_session(&mut self, _body: &serde_json::Value) -> Result<Reply> {
        Ok(not_offered())
    }
    /// `POST /connector/updateSession`.
    fn update_session(&mut self, _body: &serde_json::Value) -> Result<Reply> {
        Ok(not_offered())
    }
    /// `POST /connector/sessionProgress`.
    fn session_progress(&mut self, _body: &serde_json::Value) -> Result<Reply> {
        Ok(not_offered())
    }
    /// `POST /connector/checkExisting`.
    fn check_existing(&mut self, _body: &serde_json::Value) -> Result<Reply> {
        Ok(not_offered())
    }
    /// `GET /connector/proxies` (`set` is `None`) or `POST /connector/proxies` (replace).
    fn proxies(&mut self, _set: Option<&serde_json::Value>) -> Result<Reply> {
        Ok(not_offered())
    }
    /// `POST /connector/getSelectedCollection` (Zotero Connector compatibility).
    fn selected_collection(&mut self) -> Result<Reply> {
        Ok(not_offered())
    }
    /// `POST /connector/saveSnapshot` (see `connector_snapshot.rs`).
    fn save_snapshot(&mut self, _body: &serde_json::Value) -> Result<Reply> {
        Ok(not_offered())
    }
    /// `GET /connector/collections`: the library's collections (for the extension's target
    /// picker) and the one selected in the app.
    fn collections(&mut self, _session_id: Option<&str>) -> Result<Reply> {
        Ok(not_offered())
    }
}

fn not_offered() -> Reply {
    Reply::error("404 Not Found", "NOT_OFFERED")
}

/// Body limits per endpoint.
const MAX_SMALL_BODY: usize = 2 * 1024 * 1024;

/// How an endpoint takes its body.
#[derive(Clone, Copy, PartialEq, Eq)]
enum BodyKind {
    /// JSON object, at most this many bytes.
    Json(usize),
    /// Raw PDF bytes.
    Pdf,
    /// No body (GET).
    None,
}

fn route(method: &str, path: &str) -> Option<(&'static str, BodyKind)> {
    let bare = path.split('?').next().unwrap_or("");
    Some(match (method, bare) {
        ("POST", "/connector/saveItems") => ("saveItems", BodyKind::Json(MAX_BODY)),
        ("POST", "/connector/saveAttachment") => ("saveAttachment", BodyKind::Pdf),
        ("POST", "/connector/updateSession") => ("updateSession", BodyKind::Json(MAX_SMALL_BODY)),
        ("POST", "/connector/reserveSession") => ("reserveSession", BodyKind::Json(MAX_SMALL_BODY)),
        ("POST", "/connector/sessionProgress") => {
            ("sessionProgress", BodyKind::Json(MAX_SMALL_BODY))
        }
        ("POST", "/connector/checkExisting") => ("checkExisting", BodyKind::Json(MAX_SMALL_BODY)),
        ("GET", "/connector/proxies") => ("proxiesGet", BodyKind::None),
        ("GET", "/connector/collections") => ("collections", BodyKind::None),
        ("POST", "/connector/proxies") => ("proxiesSet", BodyKind::Json(MAX_SMALL_BODY)),
        ("POST", "/connector/saveSnapshot") => (
            "saveSnapshot",
            BodyKind::Json(crate::connector_snapshot::MAX_SNAPSHOT_BODY),
        ),
        ("POST", "/connector/getSelectedCollection") => {
            ("selectedCollection", BodyKind::Json(MAX_SMALL_BODY))
        }
        _ => return None,
    })
}

/// Endpoints the Zotero Connector itself calls, the only ones its opt-in skips the token on.
/// Folio's own endpoints (proxies, collections, duplicate checks, progress, snapshots) always
/// need the token, Zotero mode or not.
fn zotero_endpoint(endpoint: &str) -> bool {
    matches!(
        endpoint,
        "saveItems" | "saveAttachment" | "updateSession" | "selectedCollection"
    )
}

/// Value of query parameter `name` in `path`, percent-decoding `%xx` and `+`.
fn query_param(path: &str, name: &str) -> Option<String> {
    let query = path.split_once('?')?.1;
    for pair in query.split('&') {
        let (k, v) = pair.split_once('=').unwrap_or((pair, ""));
        if k == name {
            return Some(percent_decode(v));
        }
    }
    None
}

fn percent_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        match b[i] {
            b'+' => out.push(b' '),
            b'%' if i + 2 < b.len() => {
                let hex = std::str::from_utf8(&b[i + 1..i + 3]).ok();
                match hex.and_then(|h| u8::from_str_radix(h, 16).ok()) {
                    Some(v) => {
                        out.push(v);
                        i += 2;
                    }
                    None => out.push(b'%'),
                }
            }
            c => out.push(c),
        }
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn write_reply(stream: &mut std::net::TcpStream, cors: &str, reply: &Reply) -> std::io::Result<()> {
    let json = serde_json::to_string(&reply.json).unwrap_or_else(|_| "{}".into());
    let resp = format!(
        "HTTP/1.1 {}\r\n{cors}Content-Type: application/json\r\nContent-Length: {}\r\n\r\n{json}",
        reply.status,
        json.len()
    );
    stream.write_all(resp.as_bytes())
}

/// Reads one request from `stream`, checks it (origin, host, token, headers, size) and hands
/// valid requests to `backend`. Bodies are read only after every header check has passed.
pub fn serve_connector_request<B: ConnectorBackend + ?Sized>(
    mut stream: std::net::TcpStream,
    settings: &ConnectorSettings,
    backend: &mut B,
    request_deadline: std::time::Duration,
) -> Result<()> {
    let timeout = Some(std::time::Duration::from_secs(5));
    stream.set_read_timeout(timeout)?;
    stream.set_write_timeout(timeout)?;
    let deadline_reader = DeadlineReader {
        stream: stream.try_clone()?,
        deadline: std::time::Instant::now() + request_deadline,
    };
    let mut reader = BufReader::new(deadline_reader);

    let head = match read_request_head(&mut reader)? {
        Ok(head) => head,
        Err((status, msg)) => {
            let resp = format!(
                "HTTP/1.1 {status}\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{msg}",
                msg.len()
            );
            stream.write_all(resp.as_bytes())?;
            return Ok(());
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
        content_type,
        metadata,
        bearer,
    } = head;

    let allowed = connector_origin_allowed(origin.as_deref());
    let cors = match (&origin, allowed) {
        (Some(o), true) => format!(
            "Access-Control-Allow-Origin: {o}\r\nVary: Origin\r\nAccess-Control-Allow-Methods: GET, POST, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type, X-Folio-Connector, X-Folio-Token, X-Metadata, X-Zotero-Connector-API-Version\r\n"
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
        return Ok(());
    }

    if method == "OPTIONS" {
        let resp = format!("HTTP/1.1 204 No Content\r\n{cors}Content-Length: 0\r\n\r\n");
        stream.write_all(resp.as_bytes())?;
        return Ok(());
    }

    // Local read API (`/api/...`, off unless the user turns it on), answered on its own thread.
    if crate::local_api::try_serve_api_route(
        &stream,
        &mut reader,
        crate::local_api::ApiHead {
            method: &method,
            target: &path,
            origin: origin.as_deref(),
            token: token.as_deref().or(bearer.as_deref()),
            content_length,
            is_json,
        },
    )? {
        return Ok(());
    }

    // Pull export and cite-as-you-write (`/folio/...`), answered on their own thread. The
    // extension uses the connector token; scripts and editors use the local API token.
    if crate::connector_cite::try_spawn_cite_route(
        &stream,
        &method,
        &path,
        token.as_deref(),
        crate::connector_cite::CiteAuth {
            connector_token: &settings.token,
            from_extension: origin.is_some() || has_connector_header,
        },
        &cors,
    )? {
        return Ok(());
    }

    let token_ok = token
        .as_deref()
        .is_some_and(|t| tokens_match(t, &settings.token));

    if method == "GET" && path.starts_with("/connector/ping") {
        // Tells the extension whether its saved token is right, without revealing the token,
        // and which endpoints this version offers.
        let json = format!(
            r#"{{"status":"ok","engine":"folio-studio","version":"{}","tokenAccepted":{},"capabilities":["saveItems","sessions","saveAttachment","updateSession","sessionProgress","checkExisting","proxies","saveSnapshot","collections"]}}"#,
            env!("CARGO_PKG_VERSION"),
            token_ok
        );
        let resp = format!(
            "HTTP/1.1 200 OK\r\n{cors}Content-Type: application/json\r\nContent-Length: {}\r\n\r\n{json}",
            json.len()
        );
        stream.write_all(resp.as_bytes())?;
        return Ok(());
    }

    let Some((endpoint, body_kind)) = route(&method, &path) else {
        let resp = format!("HTTP/1.1 404 Not Found\r\n{cors}Content-Length: 9\r\n\r\nNot Found");
        stream.write_all(resp.as_bytes())?;
        return Ok(());
    };

    // Every check runs on the headers alone, so a caller without the token never gets its
    // body read or buffered.
    let is_pdf_type = content_type
        .as_deref()
        .map(|t| t.to_ascii_lowercase())
        .is_some_and(|t| {
            t.starts_with("application/pdf") || t.starts_with("application/octet-stream")
        });
    let body_type_ok = match body_kind {
        BodyKind::Json(_) => is_json || (content_length == 0 && endpoint == "selectedCollection"),
        BodyKind::Pdf => is_pdf_type,
        BodyKind::None => true,
    };
    let limit = match body_kind {
        BodyKind::Json(n) => n,
        BodyKind::Pdf => MAX_CAPTURED_PDF,
        BodyKind::None => 0,
    };
    let refusal = if !has_connector_header || !body_type_ok {
        // A custom header and a JSON (or PDF) body cannot be sent by a plain web form (CSRF).
        Some((
            "400 Bad Request",
            if body_kind == BodyKind::Pdf {
                "Bad request: send the PDF bytes with the X-Folio-Connector header"
            } else {
                "Bad request: send JSON with the X-Folio-Connector header"
            },
        ))
    } else if !(token_ok
        || (is_zotero && settings.allow_zotero_connector && zotero_endpoint(endpoint)))
    {
        Some((
            "401 Unauthorized",
            "Unauthorized: paste the connector token from Folio Studio Settings into the extension",
        ))
    } else if content_length > limit {
        Some((
            "413 Payload Too Large",
            if body_kind == BodyKind::Pdf {
                "Payload too large: a PDF may be at most 36 MB"
            } else {
                "Payload too large: send at most 48 MB per request"
            },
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
        return Ok(());
    }
    let mut body = vec![0u8; content_length];
    reader.read_exact(&mut body)?;

    let reply = if body_kind == BodyKind::Pdf {
        let meta = metadata
            .as_deref()
            .and_then(|m| serde_json::from_str::<serde_json::Value>(m).ok())
            .filter(|m| m.is_object());
        match meta {
            None => Reply::error("400 Bad Request", "METADATA_NOT_PROVIDED"),
            Some(_) if !looks_like_pdf_head(&body) => Reply::error("400 Bad Request", "NOT_A_PDF"),
            Some(meta) => {
                let session = query_param(&path, "sessionID");
                backend.save_attachment(&meta, session.as_deref(), &body)?
            }
        }
    } else {
        let payload = if body.is_empty() {
            Some(serde_json::Value::Object(Default::default()))
        } else {
            serde_json::from_slice::<serde_json::Value>(&body).ok()
        };
        match payload {
            None => {
                let msg = "Bad request: the body is not valid JSON";
                let resp = format!(
                    "HTTP/1.1 400 Bad Request\r\n{cors}Content-Length: {}\r\n\r\n{msg}",
                    msg.len()
                );
                stream.write_all(resp.as_bytes())?;
                return Ok(());
            }
            Some(payload) => match endpoint {
                "saveItems" => backend.save_items(&payload)?,
                "updateSession" => backend.update_session(&payload)?,
                "reserveSession" => backend.reserve_session(&payload)?,
                "sessionProgress" => backend.session_progress(&payload)?,
                "checkExisting" => backend.check_existing(&payload)?,
                "proxiesGet" => backend.proxies(None)?,
                "proxiesSet" => backend.proxies(Some(&payload))?,
                "selectedCollection" => backend.selected_collection()?,
                "saveSnapshot" => backend.save_snapshot(&payload)?,
                "collections" => backend.collections(query_param(&path, "sessionID").as_deref())?,
                _ => not_offered(),
            },
        }
    };
    write_reply(&mut stream, &cors, &reply)?;
    Ok(())
}

/// True when the first KB of `bytes` holds the `%PDF-` signature.
pub fn looks_like_pdf_head(bytes: &[u8]) -> bool {
    bytes[..bytes.len().min(1024)]
        .windows(5)
        .any(|w| w == b"%PDF-")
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

/// Largest request body the connector reads (room for one base64-encoded PDF of about 35 MB).
/// Only callers with the token get this far, so a website cannot make the connector buffer it.
const MAX_BODY: usize = 48 * 1024 * 1024;

/// Largest PDF the connector stores from one captured item.
pub const MAX_CAPTURED_PDF: usize = 36 * 1024 * 1024;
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
    content_type: Option<String>,
    /// `X-Metadata` header (JSON naming the session and item of an uploaded PDF).
    metadata: Option<String>,
    /// `Authorization: Bearer …` value (accepted by the local API only).
    bearer: Option<String>,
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
        content_type: None,
        metadata: None,
        bearer: None,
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
                head.is_json = val.to_ascii_lowercase().starts_with("application/json");
                head.content_type = Some(val.to_string());
            }
            "x-metadata" => head.metadata = Some(val.to_string()),
            "authorization" => {
                head.bearer = val
                    .strip_prefix("Bearer ")
                    .or_else(|| val.strip_prefix("bearer "))
                    .map(|t| t.trim().to_string());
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
///
/// An item may carry the article PDF as `pdfBase64` (the extension downloads it with the
/// user's own publisher session). It is stored only when it decodes to a real PDF of at most
/// [`MAX_CAPTURED_PDF`] bytes; otherwise the reference is still saved and the PDF is counted
/// in `pdfs_refused`, so the extension can say so instead of claiming it saved the file.
pub fn capture_browser_items(
    engine: &mut StudioEngine,
    library_id: &str,
    payload: &serde_json::Value,
) -> Result<CaptureResult> {
    let items = payload["items"]
        .as_array()
        .cloned()
        .unwrap_or_else(|| vec![payload.clone()]);
    let mut out = CaptureResult {
        saved: 0,
        doc_ids: Vec::with_capacity(items.len()),
        pdfs_attached: 0,
        pdfs_refused: 0,
    };

    for item in items {
        let Some(r) =
            parse_browser_capture_payload(&serde_json::json!({ "items": [item.clone()] }))
                .into_iter()
                .next()
        else {
            continue;
        };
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

        if let Some(b64) = item["pdfBase64"].as_str() {
            match decode_captured_pdf(b64) {
                Some(bytes) => {
                    let name = format!("{}.pdf", r.citekey);
                    match engine.attach_bytes_to_vanilla_doc(&doc.id, &name, &bytes) {
                        Ok(_) => out.pdfs_attached += 1,
                        Err(_) => out.pdfs_refused += 1,
                    }
                }
                None => out.pdfs_refused += 1,
            }
        }
        out.doc_ids.push(doc.id);
    }
    out.saved = out.doc_ids.len();
    Ok(out)
}

/// Decodes a captured PDF, or `None` when it is not base64, too large, or not a PDF file.
pub fn decode_captured_pdf(b64: &str) -> Option<Vec<u8>> {
    use base64::Engine as _;
    // Reject before decoding: base64 is 4 bytes for every 3.
    if b64.len() / 4 * 3 > MAX_CAPTURED_PDF + 3 {
        return None;
    }
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(b64.trim())
        .ok()?;
    (looks_like_pdf_head(&bytes) && bytes.len() <= MAX_CAPTURED_PDF).then_some(bytes)
}

#[cfg(test)]
#[path = "connector_tests.rs"]
mod tests;
