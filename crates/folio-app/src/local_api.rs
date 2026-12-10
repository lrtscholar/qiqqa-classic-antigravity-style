//! Local read API (`/api/...`) on the connector server (`127.0.0.1:23119`).
//!
//! Scripts and tools on this computer (for example the `folio-cli mcp` server for Claude) can list
//! collections, search items (metadata and full text), read an item as CSL-JSON with its
//! annotations and notes, format a bibliography in an installed style and export records.
//!
//! * Off by default: the user turns it on in Configuration ([`LocalApiSettings::enabled`]).
//! * Every request needs the local API token (`X-Folio-Token: …` or `Authorization: Bearer …`).
//!   It is the API's own secret ([`LocalApiSettings::token`], shown and regenerated in
//!   Configuration), separate from the browser connector's token, so a script or MCP client
//!   given it can never save items through the connector's write routes.
//! * Requests that carry an `Origin` header (web pages and browser extensions) are refused, so a
//!   website can never read the library through the user's browser.
//! * Read-only unless the user also turns on "allow write" ([`LocalApiSettings::allow_write`]);
//!   the only writes are adding tags and adding a note to an item.
//!
//! ```text
//! GET  /api/                                  version, whether writes are allowed
//! GET  /api/collections                       collections (nested) and saved searches
//! GET  /api/items?q=&mode=&limit=&collection=&tag=
//!                                             mode: titleCreatorYear | all | everything
//! GET  /api/items/{id}                        CSL-JSON item plus Folio fields
//! GET  /api/items/{id}/annotations            highlights and box notes with their pages
//! GET  /api/items/{id}/notes                  notes linked to the item (Markdown)
//! GET  /api/fulltext?q=&item=&limit=          matching passages with page numbers
//! GET  /api/bibliography?items=a,b&style=&locale=&format=text|html&mode=bibliography|citation
//! GET  /api/export?format=bibtex|biblatex|csljson|ris&items=a,b|collection=|tag=
//! POST /api/items/{id}/tags   {"tags":["a","b"]}        (only with "allow write")
//! POST /api/items/{id}/notes  {"text":"Markdown"}       (only with "allow write")
//! ```
//!
//! The library lives in the app's window, so the desktop shell registers a responder
//! ([`set_api_responder`]) that asks the window and waits for its JSON answer. This module does
//! the routing, the checks and the validation; each request is answered on its own thread so a
//! slow answer does not hold up browser captures.

use std::io::{Read, Write};
use std::sync::{Arc, RwLock};

use serde::{Deserialize, Serialize};

/// File in the app data folder that holds the local API switches.
pub const LOCAL_API_SETTINGS_FILE: &str = "local_api.json";
/// Version reported by `GET /api/`.
pub const LOCAL_API_VERSION: u32 = 1;
/// Largest POST body the API reads.
pub const MAX_API_BODY: usize = 256 * 1024;
/// Most items one request may name.
pub const MAX_API_ITEMS: usize = 200;

/// The user's local API switches (both off by default) and the API's token.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalApiSettings {
    /// Answer `/api/...` requests at all.
    #[serde(default)]
    pub enabled: bool,
    /// Also accept the two write requests (add tags, add a note).
    #[serde(default)]
    pub allow_write: bool,
    /// Secret every request must send. Also accepted by the `/folio/...` export and
    /// cite-as-you-write routes from scripts and editors.
    #[serde(default)]
    pub token: String,
}

impl LocalApiSettings {
    /// Reads the settings from `data_dir` (defaults when the file is missing or unreadable).
    pub fn load(data_dir: &std::path::Path) -> Self {
        std::fs::read_to_string(data_dir.join(LOCAL_API_SETTINGS_FILE))
            .ok()
            .and_then(|raw| serde_json::from_str(&raw).ok())
            .unwrap_or_default()
    }

    /// Like [`Self::load`], and makes (and saves) a token when there is none yet.
    pub fn load_or_create(data_dir: &std::path::Path) -> std::io::Result<Self> {
        let mut s = Self::load(data_dir);
        if s.token.len() < 16 {
            s.regenerate_token();
            s.save(data_dir)?;
        }
        Ok(s)
    }

    /// Replaces the token; programs holding the old one can no longer use the API.
    pub fn regenerate_token(&mut self) {
        self.token = folio_sync::new_connector_token();
    }

    /// Writes the settings to `data_dir` (readable by this user only, as it holds the token).
    pub fn save(&self, data_dir: &std::path::Path) -> std::io::Result<()> {
        std::fs::create_dir_all(data_dir)?;
        let json = serde_json::to_string_pretty(self).map_err(std::io::Error::other)?;
        let path = data_dir.join(LOCAL_API_SETTINGS_FILE);
        write_private_file(&path, json.as_bytes())
    }
}

/// Writes a file that holds a secret: on Unix it is created readable by this user only (so the
/// secret is never readable by others, not even for a moment), and a file an older build left
/// with a wider mode is narrowed before anything is written to it.
pub(crate) fn write_private_file(path: &std::path::Path, bytes: &[u8]) -> std::io::Result<()> {
    use std::io::Write;
    let mut open = std::fs::OpenOptions::new();
    open.write(true).create(true).truncate(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        open.mode(0o600);
    }
    let mut file = open.open(path)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        file.set_permissions(std::fs::Permissions::from_mode(0o600))?;
    }
    file.write_all(bytes)?;
    file.sync_all()
}

static SETTINGS: RwLock<LocalApiSettings> = RwLock::new(LocalApiSettings {
    enabled: false,
    allow_write: false,
    token: String::new(),
});

/// Applies new switches at once (the desktop shell calls this at start-up and on every change).
pub fn set_local_api_settings(s: LocalApiSettings) {
    if let Ok(mut slot) = SETTINGS.write() {
        *slot = s;
    }
}

/// The switches in force.
pub fn local_api_settings() -> LocalApiSettings {
    SETTINGS.read().map(|g| g.clone()).unwrap_or_default()
}

/// Quick search modes (as in the library's search box).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SearchMode {
    /// Title, creators, year and citation key.
    TitleCreatorYear,
    /// Every field, tags, notes and annotations.
    All,
    /// All fields plus the full text of PDFs.
    Everything,
}

impl SearchMode {
    fn parse(s: &str) -> Option<Self> {
        match s.to_ascii_lowercase().as_str() {
            "titlecreatoryear" | "title" | "fields" => Some(Self::TitleCreatorYear),
            "all" | "allfields" | "" => Some(Self::All),
            "everything" | "fulltext" => Some(Self::Everything),
            _ => None,
        }
    }
}

/// A validated request the window answers.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum ApiRequest {
    Collections,
    #[serde(rename_all = "camelCase")]
    SearchItems {
        q: String,
        mode: SearchMode,
        limit: usize,
        collection: Option<String>,
        tag: Option<String>,
    },
    #[serde(rename_all = "camelCase")]
    GetItem {
        id: String,
    },
    #[serde(rename_all = "camelCase")]
    ItemAnnotations {
        id: String,
    },
    #[serde(rename_all = "camelCase")]
    ItemNotes {
        id: String,
    },
    #[serde(rename_all = "camelCase")]
    Fulltext {
        q: String,
        item: Option<String>,
        limit: usize,
    },
    #[serde(rename_all = "camelCase")]
    Bibliography {
        items: Vec<String>,
        style: Option<String>,
        locale: Option<String>,
        /// `text` or `html`.
        format: String,
        /// `bibliography` or `citation`.
        mode: String,
    },
    #[serde(rename_all = "camelCase")]
    Export {
        /// `bibtex`, `biblatex`, `csljson` or `ris`.
        format: String,
        items: Vec<String>,
        collection: Option<String>,
        tag: Option<String>,
    },
    #[serde(rename_all = "camelCase")]
    AddTags {
        id: String,
        tags: Vec<String>,
    },
    #[serde(rename_all = "camelCase")]
    AddNote {
        id: String,
        text: String,
    },
}

impl ApiRequest {
    /// True for the requests that change the library.
    pub fn is_write(&self) -> bool {
        matches!(
            self,
            ApiRequest::AddTags { .. } | ApiRequest::AddNote { .. }
        )
    }
}

/// The window's answer: an HTTP status and a JSON body.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ApiReply {
    pub status: u16,
    pub body: serde_json::Value,
}

impl ApiReply {
    pub fn ok(body: serde_json::Value) -> Self {
        Self { status: 200, body }
    }
    /// `{"error": code, "message": message}`.
    pub fn error(status: u16, code: &str, message: impl Into<String>) -> Self {
        Self {
            status,
            body: serde_json::json!({ "error": code, "message": message.into() }),
        }
    }
}

type Responder = Arc<dyn Fn(ApiRequest) -> ApiReply + Send + Sync>;

static RESPONDER: RwLock<Option<Responder>> = RwLock::new(None);

/// Registers the function that answers API requests (the desktop shell's bridge to the window).
pub fn set_api_responder(f: impl Fn(ApiRequest) -> ApiReply + Send + Sync + 'static) {
    if let Ok(mut slot) = RESPONDER.write() {
        *slot = Some(Arc::new(f));
    }
}

/// Removes the responder (tests and shutdown).
pub fn clear_api_responder() {
    if let Ok(mut slot) = RESPONDER.write() {
        *slot = None;
    }
}

fn current_responder() -> Option<Responder> {
    RESPONDER.read().ok().and_then(|g| g.clone())
}

/// True for `/api` and everything below it.
pub fn is_api_path(target: &str) -> bool {
    let path = target.split('?').next().unwrap_or("");
    path == "/api" || path.starts_with("/api/")
}

/// What a route resolved to.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ApiRoute {
    /// `GET /api/`: answered here.
    Info,
    /// Needs the window; `body_kind` says what the POST body must hold.
    Request(PendingRequest),
}

/// A route whose request is complete once the POST body (if any) has been read.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PendingRequest {
    Ready(ApiRequest),
    /// `POST /api/items/{id}/tags`: body `{"tags": [...]}` (or `{"tag": "..."}`).
    TagsFor(String),
    /// `POST /api/items/{id}/notes`: body `{"text": "..."}`.
    NoteFor(String),
}

impl PendingRequest {
    fn is_write(&self) -> bool {
        match self {
            PendingRequest::Ready(r) => r.is_write(),
            PendingRequest::TagsFor(_) | PendingRequest::NoteFor(_) => true,
        }
    }

    /// Completes a write request from its JSON body.
    pub fn complete(self, body: &serde_json::Value) -> Result<ApiRequest, ApiReply> {
        match self {
            PendingRequest::Ready(r) => Ok(r),
            PendingRequest::TagsFor(id) => {
                let mut tags: Vec<String> = match (&body["tags"], &body["tag"]) {
                    (serde_json::Value::Array(a), _) => a
                        .iter()
                        .filter_map(|v| v.as_str().map(|s| s.trim().to_string()))
                        .collect(),
                    (_, serde_json::Value::String(s)) => vec![s.trim().to_string()],
                    _ => Vec::new(),
                };
                tags.retain(|t| !t.is_empty());
                tags.dedup();
                if tags.is_empty() || tags.len() > 20 {
                    return Err(bad("send 1 to 20 tags as {\"tags\": [\"…\"]}"));
                }
                if tags
                    .iter()
                    .any(|t| t.chars().count() > 100 || t.chars().any(char::is_control))
                {
                    return Err(bad(
                        "a tag may hold at most 100 characters and no control characters",
                    ));
                }
                Ok(ApiRequest::AddTags { id, tags })
            }
            PendingRequest::NoteFor(id) => {
                let text = body["text"].as_str().unwrap_or("").trim().to_string();
                if text.is_empty() || text.chars().count() > 20_000 {
                    return Err(bad(
                        "send the note as {\"text\": \"…\"} (1 to 20,000 characters)",
                    ));
                }
                Ok(ApiRequest::AddNote { id, text })
            }
        }
    }
}

fn bad(msg: &str) -> ApiReply {
    ApiReply::error(400, "BAD_REQUEST", msg)
}

fn not_found() -> ApiReply {
    ApiReply::error(
        404,
        "NOT_FOUND",
        "no such API address; GET /api/ lists them",
    )
}

fn method_not_allowed(allowed: &str) -> ApiReply {
    ApiReply::error(
        405,
        "METHOD_NOT_ALLOWED",
        format!("use {allowed} for this address"),
    )
}

/// Item ids and collection ids: letters, digits and `_ . : -`, at most 128 characters.
pub fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 128
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | ':' | '-'))
}

fn param<'a>(pairs: &'a [(String, String)], key: &str) -> Option<&'a str> {
    pairs
        .iter()
        .find(|(k, _)| k == key)
        .map(|(_, v)| v.trim())
        .filter(|v| !v.is_empty())
}

fn limit_param(pairs: &[(String, String)], default: usize, max: usize) -> Result<usize, ApiReply> {
    match param(pairs, "limit") {
        None => Ok(default),
        Some(v) => v
            .parse::<usize>()
            .ok()
            .filter(|n| *n >= 1)
            .map(|n| n.min(max))
            .ok_or_else(|| bad("limit must be a whole number from 1")),
    }
}

fn text_param(
    pairs: &[(String, String)],
    key: &str,
    max: usize,
) -> Result<Option<String>, ApiReply> {
    match param(pairs, key) {
        None => Ok(None),
        Some(v) if v.chars().count() > max || v.chars().any(char::is_control) => Err(bad(
            &format!("{key} may hold at most {max} characters and no control characters"),
        )),
        Some(v) => Ok(Some(v.to_string())),
    }
}

fn id_list(pairs: &[(String, String)], key: &str) -> Result<Vec<String>, ApiReply> {
    let Some(raw) = param(pairs, key) else {
        return Ok(Vec::new());
    };
    let ids: Vec<String> = raw
        .split(',')
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();
    if ids.len() > MAX_API_ITEMS {
        return Err(bad(&format!("name at most {MAX_API_ITEMS} items")));
    }
    if let Some(badid) = ids.iter().find(|i| !valid_id(i)) {
        return Err(bad(&format!("\"{badid}\" is not a valid item id")));
    }
    Ok(ids)
}

/// Resolves a request line to a route, or the reply for a bad request.
pub fn parse_api_route(method: &str, target: &str) -> Result<ApiRoute, ApiReply> {
    let (path, pairs) = crate::connector_cite::split_target(target);
    let path = path.trim_end_matches('/');
    let segs: Vec<&str> = path
        .strip_prefix("/api")
        .unwrap_or("")
        .split('/')
        .filter(|s| !s.is_empty())
        .collect();
    let get_only = |r: Result<ApiRoute, ApiReply>| {
        if method == "GET" {
            r
        } else {
            Err(method_not_allowed("GET"))
        }
    };
    let ready = |r: ApiRequest| Ok(ApiRoute::Request(PendingRequest::Ready(r)));
    match segs.as_slice() {
        [] => get_only(Ok(ApiRoute::Info)),
        ["collections"] => get_only(ready(ApiRequest::Collections)),
        ["items"] => {
            if method != "GET" {
                return Err(method_not_allowed("GET"));
            }
            let mode = match param(&pairs, "mode") {
                None => SearchMode::All,
                Some(m) => SearchMode::parse(m)
                    .ok_or_else(|| bad("mode must be titleCreatorYear, all or everything"))?,
            };
            ready(ApiRequest::SearchItems {
                q: text_param(&pairs, "q", 500)?.unwrap_or_default(),
                mode,
                limit: limit_param(&pairs, 25, MAX_API_ITEMS)?,
                collection: text_param(&pairs, "collection", 200)?,
                tag: text_param(&pairs, "tag", 200)?,
            })
        }
        ["items", id, rest @ ..] => {
            let id = crate::connector_cite::percent_decode(id);
            if !valid_id(&id) {
                return Err(bad("that is not a valid item id"));
            }
            match (rest, method) {
                ([], "GET") => ready(ApiRequest::GetItem { id }),
                (["annotations"], "GET") => ready(ApiRequest::ItemAnnotations { id }),
                (["notes"], "GET") => ready(ApiRequest::ItemNotes { id }),
                (["notes"], "POST") => Ok(ApiRoute::Request(PendingRequest::NoteFor(id))),
                (["tags"], "POST") => Ok(ApiRoute::Request(PendingRequest::TagsFor(id))),
                ([], _) | (["annotations"], _) => Err(method_not_allowed("GET")),
                (["notes"], _) => Err(method_not_allowed("GET or POST")),
                (["tags"], _) => Err(method_not_allowed("POST")),
                _ => Err(not_found()),
            }
        }
        ["fulltext"] => {
            if method != "GET" {
                return Err(method_not_allowed("GET"));
            }
            let Some(q) = text_param(&pairs, "q", 500)? else {
                return Err(bad("send the words to look for as q="));
            };
            let item = text_param(&pairs, "item", 128)?;
            if item.as_deref().is_some_and(|i| !valid_id(i)) {
                return Err(bad("item is not a valid item id"));
            }
            ready(ApiRequest::Fulltext {
                q,
                item,
                limit: limit_param(&pairs, 10, 50)?,
            })
        }
        ["bibliography"] => {
            if method != "GET" {
                return Err(method_not_allowed("GET"));
            }
            let items = id_list(&pairs, "items")?;
            if items.is_empty() {
                return Err(bad("name the items as items=id1,id2"));
            }
            let format = param(&pairs, "format")
                .unwrap_or("text")
                .to_ascii_lowercase();
            if format != "text" && format != "html" {
                return Err(bad("format must be text or html"));
            }
            let mode = param(&pairs, "mode")
                .unwrap_or("bibliography")
                .to_ascii_lowercase();
            if mode != "bibliography" && mode != "citation" {
                return Err(bad("mode must be bibliography or citation"));
            }
            ready(ApiRequest::Bibliography {
                items,
                style: text_param(&pairs, "style", 200)?,
                locale: text_param(&pairs, "locale", 20)?,
                format,
                mode,
            })
        }
        ["export"] => {
            if method != "GET" {
                return Err(method_not_allowed("GET"));
            }
            let format = param(&pairs, "format")
                .unwrap_or("bibtex")
                .to_ascii_lowercase();
            let format = match format.as_str() {
                "bibtex" | "bib" => "bibtex",
                "biblatex" => "biblatex",
                "csljson" | "csl-json" | "json" => "csljson",
                "ris" => "ris",
                _ => return Err(bad("format must be bibtex, biblatex, csljson or ris")),
            };
            ready(ApiRequest::Export {
                format: format.into(),
                items: id_list(&pairs, "items")?,
                collection: text_param(&pairs, "collection", 200)?,
                tag: text_param(&pairs, "tag", 200)?,
            })
        }
        _ => Err(not_found()),
    }
}

/// `GET /api/` body.
pub fn info_body(settings: &LocalApiSettings) -> serde_json::Value {
    serde_json::json!({
        "name": "Folio Studio local API",
        "version": LOCAL_API_VERSION,
        "app": env!("CARGO_PKG_VERSION"),
        "allowWrite": settings.allow_write,
        "endpoints": [
            "GET /api/collections",
            "GET /api/items?q=&mode=titleCreatorYear|all|everything&limit=&collection=&tag=",
            "GET /api/items/{id}",
            "GET /api/items/{id}/annotations",
            "GET /api/items/{id}/notes",
            "GET /api/fulltext?q=&item=&limit=",
            "GET /api/bibliography?items=a,b&style=&locale=&format=text|html&mode=bibliography|citation",
            "GET /api/export?format=bibtex|biblatex|csljson|ris&items=a,b&collection=&tag=",
            "POST /api/items/{id}/tags (allow write)",
            "POST /api/items/{id}/notes (allow write)"
        ]
    })
}

pub(crate) fn same_secret(given: &str, expected: &str) -> bool {
    let (a, b) = (given.as_bytes(), expected.as_bytes());
    if a.len() != b.len() || b.is_empty() {
        return false;
    }
    a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

fn status_line(code: u16) -> &'static str {
    match code {
        200 => "200 OK",
        201 => "201 Created",
        400 => "400 Bad Request",
        401 => "401 Unauthorized",
        403 => "403 Forbidden",
        404 => "404 Not Found",
        405 => "405 Method Not Allowed",
        409 => "409 Conflict",
        413 => "413 Payload Too Large",
        415 => "415 Unsupported Media Type",
        503 => "503 Service Unavailable",
        504 => "504 Gateway Timeout",
        _ => "500 Internal Server Error",
    }
}

/// Writes `reply` as an HTTP response (JSON, never cached, connection closed).
pub fn write_api_reply(stream: &mut impl Write, reply: &ApiReply) -> std::io::Result<()> {
    let json = serde_json::to_string(&reply.body).unwrap_or_else(|_| "{}".into());
    let resp = format!(
        "HTTP/1.1 {}\r\nContent-Type: application/json; charset=utf-8\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{json}",
        status_line(reply.status),
        json.len()
    );
    stream.write_all(resp.as_bytes())?;
    stream.flush()
}

/// The parts of a request head the API needs.
#[derive(Debug, Clone, Copy)]
pub struct ApiHead<'a> {
    pub method: &'a str,
    pub target: &'a str,
    pub origin: Option<&'a str>,
    /// `X-Folio-Token` or the `Authorization: Bearer` value.
    pub token: Option<&'a str>,
    pub content_length: usize,
    pub is_json: bool,
}

/// Checks one API request and decides what to do: `Err` is an answer to send at once (refusals
/// are decided from the head alone, before any body is read); `Ok` is the route to complete.
pub fn check_api_request(
    head: &ApiHead<'_>,
    settings: &LocalApiSettings,
) -> Result<ApiRoute, ApiReply> {
    if head.origin.is_some() {
        return Err(ApiReply::error(
            403,
            "FORBIDDEN",
            "the local API does not answer web pages or browser extensions",
        ));
    }
    if !settings.enabled {
        return Err(ApiReply::error(
            403,
            "LOCAL_API_OFF",
            "the local API is off: turn it on in Folio Studio, Configuration, Search, feeds and integrations",
        ));
    }
    let token_ok = head
        .token
        .is_some_and(|t| same_secret(t.trim(), &settings.token));
    if !token_ok {
        return Err(ApiReply::error(
            401,
            "UNAUTHORIZED",
            "send the local API token from Folio Studio Configuration (Search, feeds and integrations) as X-Folio-Token or Authorization: Bearer",
        ));
    }
    let route = parse_api_route(head.method, head.target)?;
    if let ApiRoute::Request(p) = &route
        && p.is_write()
    {
        if !settings.allow_write {
            return Err(ApiReply::error(
                403,
                "WRITE_NOT_ALLOWED",
                "writing is off: turn on \"Allow tools to add tags and notes\" in Folio Studio Configuration",
            ));
        }
        if !head.is_json {
            return Err(ApiReply::error(
                415,
                "UNSUPPORTED_MEDIA_TYPE",
                "send the body as application/json",
            ));
        }
        if head.content_length > MAX_API_BODY {
            return Err(ApiReply::error(
                413,
                "TOO_LARGE",
                "the body may be at most 256 KB",
            ));
        }
    }
    Ok(route)
}

/// Asks the responder (or answers `Info` here).
pub fn answer(
    route: ApiRoute,
    body: Option<&serde_json::Value>,
    settings: &LocalApiSettings,
) -> ApiReply {
    let pending = match route {
        ApiRoute::Info => return ApiReply::ok(info_body(settings)),
        ApiRoute::Request(p) => p,
    };
    let empty = serde_json::Value::Null;
    let request = match pending.complete(body.unwrap_or(&empty)) {
        Ok(r) => r,
        Err(reply) => return reply,
    };
    match current_responder() {
        Some(responder) => responder(request),
        None => ApiReply::error(
            503,
            "STARTING",
            "Folio Studio is starting; try again in a moment",
        ),
    }
}

/// Hook for the connector: when `head.target` is an `/api` route, checks it, reads its body (for
/// the two writes) and answers it on its own thread. Returns `true` when the request was ours.
pub fn try_serve_api_route<R: Read>(
    stream: &std::net::TcpStream,
    reader: &mut R,
    head: ApiHead<'_>,
) -> std::io::Result<bool> {
    if !is_api_path(head.target) {
        return Ok(false);
    }
    let settings = local_api_settings();
    let mut owned = stream.try_clone()?;
    let route = match check_api_request(&head, &settings) {
        Ok(r) => r,
        Err(reply) => {
            write_api_reply(&mut owned, &reply)?;
            let _ = owned.shutdown(std::net::Shutdown::Write);
            return Ok(true);
        }
    };
    let mut body = None;
    if head.method == "POST" {
        let mut buf = vec![0u8; head.content_length];
        reader.read_exact(&mut buf)?;
        match serde_json::from_slice::<serde_json::Value>(&buf) {
            Ok(v) if v.is_object() => body = Some(v),
            _ => {
                write_api_reply(&mut owned, &bad("the body is not a JSON object"))?;
                let _ = owned.shutdown(std::net::Shutdown::Write);
                return Ok(true);
            }
        }
    }
    // The window may take a moment; the reply is written once it answers.
    owned.set_write_timeout(Some(std::time::Duration::from_secs(10)))?;
    std::thread::Builder::new()
        .name("folio-local-api".into())
        .spawn(move || {
            let reply = answer(route, body.as_ref(), &settings);
            let _ = write_api_reply(&mut owned, &reply);
            let _ = owned.shutdown(std::net::Shutdown::Write);
        })?;
    Ok(true)
}

#[cfg(test)]
#[path = "local_api_tests.rs"]
mod tests;
