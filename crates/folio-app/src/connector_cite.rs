//! Pull export and cite-as-you-write (CAYW) routes on the local connector (`127.0.0.1:23119`).
//!
//! ```text
//! GET /folio/export?format=bibtex|biblatex|csljson|ris[&library=vault:<id>|sample][&collection=<collection id, name or Parent/Child path, or smart collection id or name>][&subcollections=1][&tag=<tag>]
//! GET /folio/cayw?format=pandoc|latex|biblatex|natbib|typst|mmd|scannable-cite|formatted-citation|formatted-bibliography|json[&brackets=1][&command=citep][&probe=1][&clipboard=1][&selected=1][&style=<installed CSL style key or id>][&html=1]
//! ```
//!
//! Scripts and editors need the local API turned on and its token (the same switch and token as
//! `/api/...`, see [`crate::local_api`]); the browser extension may use its connector token.
//! The token is sent as `X-Folio-Token` or as `?token=`. The library lives in
//! the app's window, so the desktop shell registers a responder ([`set_cite_responder`]) that
//! asks the window and waits for its answer; each request is answered on its own thread so a
//! picker left open does not hold up browser captures.

use std::io::Write;
use std::sync::{Arc, RwLock};

use serde::{Deserialize, Serialize};

/// Export formats served by `/folio/export`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum CiteExportFormat {
    Bibtex,
    Biblatex,
    Csljson,
    Ris,
}

impl CiteExportFormat {
    fn parse(s: &str) -> Option<Self> {
        match s.to_ascii_lowercase().as_str() {
            "bibtex" | "bib" => Some(Self::Bibtex),
            "biblatex" => Some(Self::Biblatex),
            "csljson" | "csl-json" | "json" => Some(Self::Csljson),
            "ris" => Some(Self::Ris),
            _ => None,
        }
    }
}

/// Citation formats served by `/folio/cayw`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum CaywFormat {
    Pandoc,
    Latex,
    Biblatex,
    Natbib,
    Typst,
    Mmd,
    ScannableCite,
    /// The citation in a CSL style (the user's default style, or `style=`).
    FormattedCitation,
    /// The bibliography entries of the picked papers in a CSL style.
    FormattedBibliography,
    /// The picked papers as CSL-JSON.
    Json,
}

impl CaywFormat {
    fn parse(s: &str) -> Option<Self> {
        match s.to_ascii_lowercase().as_str() {
            "pandoc" | "" => Some(Self::Pandoc),
            "latex" => Some(Self::Latex),
            "biblatex" => Some(Self::Biblatex),
            "natbib" => Some(Self::Natbib),
            "typst" => Some(Self::Typst),
            "mmd" | "multimarkdown" => Some(Self::Mmd),
            "scannable-cite" | "scannablecite" => Some(Self::ScannableCite),
            "formatted-citation" => Some(Self::FormattedCitation),
            "formatted-bibliography" => Some(Self::FormattedBibliography),
            "json" | "csljson" | "csl-json" => Some(Self::Json),
            _ => None,
        }
    }
}

/// A request the window answers.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum CiteRequest {
    #[serde(rename_all = "camelCase")]
    Export {
        format: CiteExportFormat,
        /// Stable `vault:<id>` or `sample` choice. Older URLs use the active library.
        #[serde(default)]
        library: Option<String>,
        /// Collection id, name or `Parent/Child` path, or a smart collection id or name;
        /// `None` exports the whole library.
        collection: Option<String>,
        /// Also export papers in the collection's subcollections.
        #[serde(default)]
        subcollections: bool,
        tag: Option<String>,
    },
    #[serde(rename_all = "camelCase")]
    Cayw {
        format: CaywFormat,
        /// Pandoc: wrap in `[...]` (default on).
        brackets: bool,
        /// LaTeX command name such as `cite`, `citep`, `autocite` (letters and `*` only).
        command: Option<String>,
        /// Also put the result on the clipboard.
        clipboard: bool,
        /// Answer with the papers selected in the library, without a picker.
        #[serde(default)]
        selected: bool,
        /// Formatted outputs: an installed CSL style (key or id) instead of the default style.
        #[serde(default)]
        style: Option<String>,
        /// Formatted outputs: answer with HTML instead of plain text.
        #[serde(default)]
        html: bool,
    },
}

/// The window's answer.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CiteReply {
    pub status: u16,
    pub content_type: String,
    pub body: String,
}

impl CiteReply {
    pub fn text(status: u16, body: impl Into<String>) -> Self {
        Self {
            status,
            content_type: "text/plain; charset=utf-8".into(),
            body: body.into(),
        }
    }
}

/// What the window sends back for a pending request.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CiteSignal {
    /// The picker for this request is now on screen: its own time limit starts now.
    Shown,
    /// The answer.
    Reply(CiteReply),
}

/// Waits for the window's answer. A request first waits up to `queued` (a CAYW request may sit
/// behind another open picker); once the window says the picker is shown, it gets `shown`
/// from that moment. Times out with a 504.
pub fn wait_for_cite_reply(
    rx: &std::sync::mpsc::Receiver<CiteSignal>,
    queued: std::time::Duration,
    shown: std::time::Duration,
) -> CiteReply {
    wait_for_cite_reply_with(
        |left| rx.recv_timeout(left),
        std::time::Instant::now,
        queued,
        shown,
    )
}

/// [`wait_for_cite_reply`] with the receive call and the clock passed in, so the limits can be
/// checked without depending on how fast the machine is.
fn wait_for_cite_reply_with(
    mut recv: impl FnMut(std::time::Duration) -> Result<CiteSignal, std::sync::mpsc::RecvTimeoutError>,
    now: impl Fn() -> std::time::Instant,
    queued: std::time::Duration,
    shown: std::time::Duration,
) -> CiteReply {
    let mut deadline = now() + queued;
    let mut was_shown = false;
    loop {
        let left = deadline.saturating_duration_since(now());
        match recv(left) {
            Ok(CiteSignal::Reply(r)) => return r,
            Ok(CiteSignal::Shown) => {
                if !was_shown {
                    was_shown = true;
                    deadline = now() + shown;
                }
            }
            Err(_) => return CiteReply::text(504, "Folio Studio did not answer in time"),
        }
    }
}

type Responder = Arc<dyn Fn(CiteRequest) -> CiteReply + Send + Sync>;

static RESPONDER: RwLock<Option<Responder>> = RwLock::new(None);

/// Registers the function that answers export and CAYW requests (the desktop shell's bridge to
/// the window). Replaces any earlier responder.
pub fn set_cite_responder(f: impl Fn(CiteRequest) -> CiteReply + Send + Sync + 'static) {
    if let Ok(mut slot) = RESPONDER.write() {
        *slot = Some(Arc::new(f));
    }
}

/// Removes the responder (used by tests and on shutdown).
pub fn clear_cite_responder() {
    if let Ok(mut slot) = RESPONDER.write() {
        *slot = None;
    }
}

fn current_responder() -> Option<Responder> {
    RESPONDER.read().ok().and_then(|g| g.clone())
}

/// Decodes `%XX` escapes and `+` in a query component.
pub fn percent_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'+' => out.push(b' '),
            b'%' if i + 2 < bytes.len() => {
                let hex = std::str::from_utf8(&bytes[i + 1..i + 3]).ok();
                match hex.and_then(|h| u8::from_str_radix(h, 16).ok()) {
                    Some(b) => {
                        out.push(b);
                        i += 2;
                    }
                    None => out.push(b'%'),
                }
            }
            b => out.push(b),
        }
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Splits a request target into its path and decoded query pairs.
pub fn split_target(target: &str) -> (&str, Vec<(String, String)>) {
    let (path, query) = target.split_once('?').unwrap_or((target, ""));
    let pairs = query
        .split('&')
        .filter(|p| !p.is_empty())
        .map(|p| {
            let (k, v) = p.split_once('=').unwrap_or((p, ""));
            (percent_decode(k), percent_decode(v))
        })
        .collect();
    (path, pairs)
}

fn flag(pairs: &[(String, String)], key: &str, default: bool) -> bool {
    match pairs.iter().find(|(k, _)| k == key) {
        None => default,
        Some((_, v)) => !matches!(
            v.to_ascii_lowercase().as_str(),
            "0" | "false" | "no" | "off"
        ),
    }
}

fn param<'a>(pairs: &'a [(String, String)], key: &str) -> Option<&'a str> {
    pairs
        .iter()
        .find(|(k, _)| k == key)
        .map(|(_, v)| v.trim())
        .filter(|v| !v.is_empty())
}

/// What a `/folio/...` route asks for.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CiteRoute {
    /// `cayw?probe=1`: answers `ready` without opening the picker.
    Probe,
    Request(CiteRequest),
}

/// Parses a `/folio/...` route. `None` when the path is not one of ours; `Some(Err)` for a bad
/// request (status line and message).
pub fn parse_cite_route(
    method: &str,
    target: &str,
) -> Option<Result<CiteRoute, (&'static str, String)>> {
    let (path, pairs) = split_target(target);
    let path = path.trim_end_matches('/');
    if path != "/folio/export" && path != "/folio/cayw" {
        return None;
    }
    if method != "GET" {
        return Some(Err((
            "405 Method Not Allowed",
            "Use GET for this address".into(),
        )));
    }
    if path == "/folio/export" {
        let fmt = param(&pairs, "format").unwrap_or("bibtex");
        let Some(format) = CiteExportFormat::parse(fmt) else {
            return Some(Err((
                "400 Bad Request",
                format!("Unknown format \"{fmt}\": use bibtex, biblatex, csljson or ris"),
            )));
        };
        let mut libraries = pairs.iter().filter(|(key, _)| key == "library");
        let library = if let Some((_, value)) = libraries.next() {
            let value = value.trim();
            let valid = value == "sample"
                || value.strip_prefix("vault:").is_some_and(|id| {
                    !id.is_empty()
                        && id.len() <= 128
                        && id
                            .bytes()
                            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.'))
                });
            if !valid || libraries.next().is_some() {
                return Some(Err((
                    "400 Bad Request",
                    "Use a single library value: vault:<id> or sample".into(),
                )));
            }
            Some(value.to_string())
        } else {
            None
        };
        return Some(Ok(CiteRoute::Request(CiteRequest::Export {
            format,
            library,
            collection: param(&pairs, "collection").map(str::to_string),
            subcollections: flag(&pairs, "subcollections", false),
            tag: param(&pairs, "tag").map(str::to_string),
        })));
    }
    if flag(&pairs, "probe", false) {
        return Some(Ok(CiteRoute::Probe));
    }
    let fmt = param(&pairs, "format").unwrap_or("pandoc");
    let Some(format) = CaywFormat::parse(fmt) else {
        return Some(Err((
            "400 Bad Request",
            format!(
                "Unknown format \"{fmt}\": use pandoc, latex, biblatex, natbib, typst, mmd, scannable-cite, formatted-citation, formatted-bibliography or json"
            ),
        )));
    };
    let command = param(&pairs, "command").map(str::to_string);
    if let Some(c) = &command
        && (c.len() > 32 || !c.chars().all(|ch| ch.is_ascii_alphabetic() || ch == '*'))
    {
        return Some(Err((
            "400 Bad Request",
            "The command may hold only letters and *".into(),
        )));
    }
    Some(Ok(CiteRoute::Request(CiteRequest::Cayw {
        format,
        brackets: flag(&pairs, "brackets", true),
        command,
        clipboard: flag(&pairs, "clipboard", false),
        selected: flag(&pairs, "selected", false),
        style: param(&pairs, "style").map(str::to_string),
        html: flag(&pairs, "html", false),
    })))
}

/// Who is asking: the connector's token, and whether the request came from the browser extension
/// (an extension `Origin` or the `X-Folio-Connector` header).
#[derive(Debug, Clone, Copy)]
pub struct CiteAuth<'a> {
    pub connector_token: &'a str,
    pub from_extension: bool,
}

/// Whether a `/folio/...` request may be answered.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CiteAccess {
    Allowed,
    BadToken,
    /// A script or editor while the local API is off.
    ApiOff,
}

/// Said to scripts and editors while the local API is off.
pub const API_OFF_MESSAGE: &str = "Forbidden: exports and cite-as-you-write for scripts and editors are part of the local API, which is off. Turn it on in Folio Studio Configuration (Search, feeds and integrations) and send its token.";

/// The extension may use its connector token. Everyone else (scripts, editors, Pandoc filters)
/// needs the local API on and the local API token, so the connector token, which can save
/// items, never has to be handed to them, and the API switch covers every route that reads the
/// library.
pub fn cite_access(
    given: Option<&str>,
    auth: CiteAuth<'_>,
    api: &crate::local_api::LocalApiSettings,
) -> CiteAccess {
    let matches = |expected: &str| given.is_some_and(|t| same_secret(t.trim(), expected));
    if auth.from_extension {
        return if matches(auth.connector_token) {
            CiteAccess::Allowed
        } else {
            CiteAccess::BadToken
        };
    }
    if !api.enabled {
        return CiteAccess::ApiOff;
    }
    if matches(&api.token) {
        CiteAccess::Allowed
    } else {
        CiteAccess::BadToken
    }
}

/// The token sent as `?token=`, if any.
pub fn query_token(target: &str) -> Option<String> {
    let (_, pairs) = split_target(target);
    param(&pairs, "token").map(str::to_string)
}

fn same_secret(given: &str, expected: &str) -> bool {
    let (a, b) = (given.as_bytes(), expected.as_bytes());
    if a.len() != b.len() || b.is_empty() {
        return false;
    }
    a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

fn status_line(code: u16) -> &'static str {
    match code {
        200 => "200 OK",
        204 => "204 No Content",
        400 => "400 Bad Request",
        401 => "401 Unauthorized",
        404 => "404 Not Found",
        409 => "409 Conflict",
        503 => "503 Service Unavailable",
        504 => "504 Gateway Timeout",
        _ => "500 Internal Server Error",
    }
}

fn write_reply(
    stream: &mut impl Write,
    status: &str,
    cors: &str,
    content_type: &str,
    body: &str,
) -> std::io::Result<()> {
    let resp = format!(
        "HTTP/1.1 {status}\r\n{cors}Content-Type: {content_type}\r\nCache-Control: no-store\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{body}",
        body.len()
    );
    stream.write_all(resp.as_bytes())?;
    stream.flush()
}

/// Answers one `/folio/...` request on `stream` (already checked for Origin and Host by the
/// connector). Returns the reply that was sent.
pub fn answer_cite_route(
    stream: &mut impl Write,
    route: Result<CiteRoute, (&'static str, String)>,
    token_ok: bool,
    cors: &str,
) -> std::io::Result<CiteReply> {
    let plain = "text/plain; charset=utf-8";
    let route = match route {
        Ok(r) => r,
        Err((status, msg)) => {
            write_reply(stream, status, cors, plain, &msg)?;
            return Ok(CiteReply::text(400, msg));
        }
    };
    if !token_ok {
        let msg = "Unauthorized: send the local API token from Folio Studio Configuration (Search, feeds and integrations) as X-Folio-Token or ?token=";
        write_reply(stream, "401 Unauthorized", cors, plain, msg)?;
        return Ok(CiteReply::text(401, msg));
    }
    let Some(responder) = current_responder() else {
        let msg = "Folio Studio is starting; try again in a moment";
        write_reply(stream, "503 Service Unavailable", cors, plain, msg)?;
        return Ok(CiteReply::text(503, msg));
    };
    let reply = match route {
        CiteRoute::Probe => CiteReply::text(200, "ready"),
        CiteRoute::Request(req) => responder(req),
    };
    write_reply(
        stream,
        status_line(reply.status),
        cors,
        &reply.content_type,
        &reply.body,
    )?;
    Ok(reply)
}

/// Hook for the connector: when `target` is a `/folio/...` route, answers it on its own thread
/// (a CAYW picker can stay open for minutes) and returns `true`.
pub fn try_spawn_cite_route(
    stream: &std::net::TcpStream,
    method: &str,
    target: &str,
    header_token: Option<&str>,
    auth: CiteAuth<'_>,
    cors: &str,
) -> std::io::Result<bool> {
    let Some(route) = parse_cite_route(method, target) else {
        return Ok(false);
    };
    let given = header_token
        .map(str::to_string)
        .or_else(|| query_token(target));
    let api = crate::local_api::local_api_settings();
    let token_ok = match cite_access(given.as_deref(), auth, &api) {
        CiteAccess::Allowed => true,
        CiteAccess::BadToken => false,
        CiteAccess::ApiOff => {
            let mut owned = stream.try_clone()?;
            write_reply(
                &mut owned,
                "403 Forbidden",
                cors,
                "text/plain; charset=utf-8",
                API_OFF_MESSAGE,
            )?;
            let _ = owned.shutdown(std::net::Shutdown::Write);
            return Ok(true);
        }
    };
    let mut owned = stream.try_clone()?;
    // The picker may take a while; the reply must still be written once the user is done.
    owned.set_write_timeout(Some(std::time::Duration::from_secs(10)))?;
    let cors = cors.to_string();
    std::thread::Builder::new()
        .name("folio-cite-route".into())
        .spawn(move || {
            let _ = answer_cite_route(&mut owned, route, token_ok, &cors);
            let _ = owned.shutdown(std::net::Shutdown::Write);
        })?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;

    // The responder is process-wide; tests that set it run one at a time.
    static LOCK: Mutex<()> = Mutex::new(());

    #[test]
    fn parses_export_routes() {
        assert_eq!(
            parse_cite_route("GET", "/folio/export?format=csljson&collection=My%20Thesis"),
            Some(Ok(CiteRoute::Request(CiteRequest::Export {
                library: None,
                format: CiteExportFormat::Csljson,
                collection: Some("My Thesis".into()),
                subcollections: false,
                tag: None,
            })))
        );
        assert_eq!(
            parse_cite_route("GET", "/folio/export/"),
            Some(Ok(CiteRoute::Request(CiteRequest::Export {
                library: None,
                format: CiteExportFormat::Bibtex,
                collection: None,
                subcollections: false,
                tag: None,
            })))
        );
        assert!(matches!(
            parse_cite_route("GET", "/folio/export?format=docx"),
            Some(Err(("400 Bad Request", _)))
        ));
        assert!(matches!(
            parse_cite_route("POST", "/folio/export"),
            Some(Err(("405 Method Not Allowed", _)))
        ));
        assert_eq!(parse_cite_route("GET", "/connector/ping"), None);
        assert_eq!(parse_cite_route("GET", "/folio/exports"), None);
    }

    #[test]
    fn parses_cayw_routes() {
        assert_eq!(
            parse_cite_route("GET", "/folio/cayw?probe=true"),
            Some(Ok(CiteRoute::Probe))
        );
        assert_eq!(
            parse_cite_route("GET", "/folio/cayw?format=latex&command=citep&clipboard=1"),
            Some(Ok(CiteRoute::Request(CiteRequest::Cayw {
                format: CaywFormat::Latex,
                brackets: true,
                command: Some("citep".into()),
                clipboard: true,
                selected: false,
                style: None,
                html: false,
            })))
        );
        assert_eq!(
            parse_cite_route("GET", "/folio/cayw?format=pandoc&brackets=0"),
            Some(Ok(CiteRoute::Request(CiteRequest::Cayw {
                format: CaywFormat::Pandoc,
                brackets: false,
                command: None,
                clipboard: false,
                selected: false,
                style: None,
                html: false,
            })))
        );
        assert_eq!(
            parse_cite_route(
                "GET",
                "/folio/cayw?format=formatted-bibliography&selected=1&style=apa&html=1"
            ),
            Some(Ok(CiteRoute::Request(CiteRequest::Cayw {
                format: CaywFormat::FormattedBibliography,
                brackets: true,
                command: None,
                clipboard: false,
                selected: true,
                style: Some("apa".into()),
                html: true,
            })))
        );
        for (name, f) in [
            ("formatted-citation", CaywFormat::FormattedCitation),
            ("json", CaywFormat::Json),
        ] {
            let got = parse_cite_route("GET", &format!("/folio/cayw?format={name}"));
            assert!(
                matches!(&got, Some(Ok(CiteRoute::Request(CiteRequest::Cayw { format, .. }))) if *format == f),
                "{got:?}"
            );
        }
        // The window gets the formats in the spelling the picker knows.
        let json = serde_json::to_value(CaywFormat::FormattedCitation).unwrap();
        assert_eq!(json, "formatted-citation");
        assert!(matches!(
            parse_cite_route("GET", "/folio/cayw?format=latex&command=cite%7D%5Cinput"),
            Some(Err(("400 Bad Request", _)))
        ));
        assert!(matches!(
            parse_cite_route("GET", "/folio/cayw?format=word"),
            Some(Err(("400 Bad Request", _)))
        ));
    }

    #[test]
    fn parses_pinned_export_libraries_without_falling_back_on_bad_values() {
        assert_eq!(
            parse_cite_route(
                "GET",
                "/folio/export?format=ris&library=vault%3Alibrary-A&tag=review"
            ),
            Some(Ok(CiteRoute::Request(CiteRequest::Export {
                format: CiteExportFormat::Ris,
                library: Some("vault:library-A".into()),
                collection: None,
                subcollections: false,
                tag: Some("review".into()),
            })))
        );
        assert!(matches!(
            parse_cite_route("GET", "/folio/export?library=sample"),
            Some(Ok(CiteRoute::Request(CiteRequest::Export { library: Some(library), .. }))) if library == "sample"
        ));
        for query in [
            "library=",
            "library=unknown",
            "library=vault:",
            "library=vault:A&library=vault:B",
        ] {
            assert!(matches!(
                parse_cite_route("GET", &format!("/folio/export?{query}")),
                Some(Err(("400 Bad Request", _)))
            ));
        }
    }

    #[test]
    fn parses_subcollections_flag() {
        assert_eq!(
            parse_cite_route(
                "GET",
                "/folio/export?collection=Thesis%2FCh%202&subcollections=1"
            ),
            Some(Ok(CiteRoute::Request(CiteRequest::Export {
                library: None,
                format: CiteExportFormat::Bibtex,
                collection: Some("Thesis/Ch 2".into()),
                subcollections: true,
                tag: None,
            })))
        );
        // Older callers without the field still deserialize.
        let req: CiteRequest = serde_json::from_str(
            r#"{"kind":"export","format":"ris","collection":null,"tag":null}"#,
        )
        .unwrap();
        assert!(matches!(
            req,
            CiteRequest::Export {
                subcollections: false,
                ..
            }
        ));
    }

    #[test]
    fn waits_for_replies_with_a_queue_limit_and_a_shown_limit() {
        use std::sync::mpsc;
        use std::time::{Duration, Instant};
        // An answer before any limit is returned as is.
        let (tx, rx) = mpsc::channel();
        tx.send(CiteSignal::Reply(CiteReply::text(200, "@a")))
            .unwrap();
        assert_eq!(
            wait_for_cite_reply(&rx, Duration::from_millis(50), Duration::from_millis(50)).body,
            "@a"
        );
        // Nothing arrives: 504 after the queue limit.
        let (_tx, rx) = mpsc::channel::<CiteSignal>();
        let t = Instant::now();
        assert_eq!(
            wait_for_cite_reply(&rx, Duration::from_millis(30), Duration::from_secs(5)).status,
            504
        );
        assert!(t.elapsed() < Duration::from_secs(2));
        // A second Shown does not extend the limit again; the sender going away ends the wait.
        let (tx, rx) = mpsc::channel();
        tx.send(CiteSignal::Shown).unwrap();
        tx.send(CiteSignal::Shown).unwrap();
        drop(tx);
        assert_eq!(
            wait_for_cite_reply(&rx, Duration::from_secs(5), Duration::from_secs(5)).status,
            504
        );
    }

    /// Runs [`wait_for_cite_reply_with`] against a scripted window on a fake clock: each entry
    /// is a signal and the time after the previous one at which it arrives. Returns the reply and
    /// the fake time at which the wait ended.
    fn scripted_wait(
        script: Vec<(u64, CiteSignal)>,
        queued_ms: u64,
        shown_ms: u64,
    ) -> (CiteReply, u64) {
        use std::cell::Cell;
        use std::sync::mpsc::RecvTimeoutError;
        use std::time::{Duration, Instant};
        let start = Instant::now();
        let clock = Cell::new(start);
        let mut events = std::collections::VecDeque::from(script);
        let reply = wait_for_cite_reply_with(
            |left| match events.front_mut() {
                Some((after, _)) if Duration::from_millis(*after) <= left => {
                    clock.set(clock.get() + Duration::from_millis(*after));
                    Ok(events.pop_front().unwrap().1)
                }
                Some((after, _)) => {
                    // The signal is still on its way when the limit runs out.
                    *after -= left.as_millis() as u64;
                    clock.set(clock.get() + left);
                    Err(RecvTimeoutError::Timeout)
                }
                None => {
                    clock.set(clock.get() + left);
                    Err(RecvTimeoutError::Timeout)
                }
            },
            || clock.get(),
            Duration::from_millis(queued_ms),
            Duration::from_millis(shown_ms),
        );
        (reply, clock.get().duration_since(start).as_millis() as u64)
    }

    #[test]
    fn the_shown_limit_starts_when_the_picker_is_shown() {
        let late = || CiteSignal::Reply(CiteReply::text(200, "@late"));
        // Shown at 60 ms (inside the 80 ms queue limit), answered at 160 ms: past the queue
        // limit but inside the 400 ms shown limit, so the answer is returned.
        let (r, at) = scripted_wait(vec![(60, CiteSignal::Shown), (100, late())], 80, 400);
        assert_eq!((r.status, r.body.as_str(), at), (200, "@late", 160));
        // Never shown: the queue limit alone applies even though an answer comes later.
        let (r, at) = scripted_wait(vec![(160, late())], 80, 400);
        assert_eq!((r.status, at), (504, 80));
        // Shown, then the answer comes after the shown limit: 504 exactly at shown + limit.
        let (r, at) = scripted_wait(vec![(60, CiteSignal::Shown), (500, late())], 80, 400);
        assert_eq!((r.status, at), (504, 460));
        // A second Shown does not restart the limit.
        let (r, at) = scripted_wait(
            vec![
                (10, CiteSignal::Shown),
                (300, CiteSignal::Shown),
                (150, late()),
            ],
            80,
            400,
        );
        assert_eq!((r.status, at), (504, 410));
    }

    #[test]
    fn decodes_queries_and_tokens() {
        assert_eq!(percent_decode("a%20b+c%2"), "a b c%2");
        assert_eq!(percent_decode("%E2%80%93"), "–");
        assert_eq!(percent_decode("100%"), "100%");
        assert_eq!(
            query_token("/folio/cayw?token=abc&format=typst").as_deref(),
            Some("abc")
        );
        assert_eq!(query_token("/folio/cayw"), None);
        assert!(same_secret("abc", "abc"));
        assert!(!same_secret("abd", "abc"));
        assert!(!same_secret("", ""));
    }

    #[test]
    fn answers_need_the_token_and_the_responder() {
        let _g = LOCK.lock().unwrap();
        clear_cite_responder();
        let route = || parse_cite_route("GET", "/folio/cayw?format=typst").unwrap();

        let mut out = Vec::new();
        let r = answer_cite_route(&mut out, route(), false, "").unwrap();
        assert_eq!(r.status, 401);
        assert!(String::from_utf8_lossy(&out).starts_with("HTTP/1.1 401 Unauthorized"));

        let mut out = Vec::new();
        assert_eq!(
            answer_cite_route(&mut out, route(), true, "")
                .unwrap()
                .status,
            503
        );

        set_cite_responder(|req| match req {
            CiteRequest::Cayw {
                format: CaywFormat::Typst,
                ..
            } => CiteReply::text(200, "@smith2020"),
            CiteRequest::Export { format, .. } => CiteReply {
                status: 200,
                content_type: "application/json".into(),
                body: format!("{format:?}"),
            },
            _ => CiteReply::text(400, "no"),
        });
        let mut out = Vec::new();
        let r = answer_cite_route(&mut out, route(), true, "Vary: Origin\r\n").unwrap();
        assert_eq!(r.body, "@smith2020");
        let text = String::from_utf8_lossy(&out).into_owned();
        assert!(
            text.starts_with("HTTP/1.1 200 OK\r\nVary: Origin\r\n"),
            "{text}"
        );
        assert!(text.ends_with("\r\n\r\n@smith2020"));
        assert!(text.contains("Content-Length: 10\r\n"));

        let mut out = Vec::new();
        let probe = parse_cite_route("GET", "/folio/cayw?probe=1").unwrap();
        assert_eq!(
            answer_cite_route(&mut out, probe, true, "").unwrap().body,
            "ready"
        );

        let mut out = Vec::new();
        let bad = parse_cite_route("GET", "/folio/export?format=x").unwrap();
        assert_eq!(
            answer_cite_route(&mut out, bad, true, "").unwrap().status,
            400
        );
        clear_cite_responder();
    }

    #[test]
    fn scripts_need_the_local_api_and_its_token_the_extension_its_own() {
        use crate::local_api::LocalApiSettings;
        let api_on = LocalApiSettings {
            enabled: true,
            allow_write: false,
            token: "api-token-0123456789".into(),
        };
        let api_off = LocalApiSettings {
            enabled: false,
            ..api_on.clone()
        };
        let script = CiteAuth {
            connector_token: "connector-token-0123",
            from_extension: false,
        };
        let ext = CiteAuth {
            from_extension: true,
            ..script
        };
        // A script: the API token, only while the API is on; the connector token never.
        assert_eq!(
            cite_access(Some("api-token-0123456789"), script, &api_on),
            CiteAccess::Allowed
        );
        assert_eq!(
            cite_access(Some("connector-token-0123"), script, &api_on),
            CiteAccess::BadToken
        );
        assert_eq!(cite_access(None, script, &api_on), CiteAccess::BadToken);
        assert_eq!(
            cite_access(Some("api-token-0123456789"), script, &api_off),
            CiteAccess::ApiOff
        );
        // The extension: its connector token, whatever the API switch says.
        assert_eq!(
            cite_access(Some("connector-token-0123"), ext, &api_off),
            CiteAccess::Allowed
        );
        assert_eq!(
            cite_access(Some("api-token-0123456789"), ext, &api_on),
            CiteAccess::BadToken
        );
    }

    #[test]
    fn serves_over_tcp_on_its_own_thread() {
        use std::io::Read;
        let _g = LOCK.lock().unwrap();
        set_cite_responder(|req| match req {
            CiteRequest::Export { tag, .. } => {
                CiteReply::text(200, format!("tag={}", tag.unwrap_or_default()))
            }
            _ => CiteReply::text(400, "no"),
        });
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let client = std::thread::spawn(move || {
            let mut s = std::net::TcpStream::connect(addr).unwrap();
            s.write_all(b"GET /folio/export?tag=ml&token=t0k HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n")
                .unwrap();
            let mut buf = String::new();
            s.read_to_string(&mut buf).unwrap();
            buf
        });
        let (stream, _) = listener.accept().unwrap();
        let mut head = [0u8; 256];
        let n = (&stream).read(&mut head).unwrap();
        let line = String::from_utf8_lossy(&head[..n]).into_owned();
        let target = line.split_whitespace().nth(1).unwrap().to_string();
        let ext = CiteAuth {
            connector_token: "t0k",
            from_extension: true,
        };
        assert!(try_spawn_cite_route(&stream, "GET", &target, None, ext, "").unwrap());
        drop(stream);
        let resp = client.join().unwrap();
        assert!(resp.starts_with("HTTP/1.1 200 OK"), "{resp}");
        assert!(resp.ends_with("tag=ml"));
        assert!(
            !try_spawn_cite_route(
                &std::net::TcpStream::connect(addr).unwrap_or_else(|_| panic!()),
                "GET",
                "/connector/ping",
                None,
                ext,
                ""
            )
            .unwrap()
        );
        clear_cite_responder();
    }
}
