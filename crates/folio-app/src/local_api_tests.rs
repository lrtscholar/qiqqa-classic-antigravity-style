use super::*;
use crate::connector::{ConnectorBackend, ConnectorSettings, Reply, serve_connector_request};
use std::io::{Read, Write};
use std::sync::Mutex;

// Settings and the responder are process-wide; tests that use them run one at a time.
static LOCK: Mutex<()> = Mutex::new(());

/// The local API's own token.
const TOKEN: &str = "0123456789abcdef0123";
/// The browser connector's token (which can save items): never accepted by the API.
const CONNECTOR_TOKEN: &str = "connector-secret-9876543210";

struct NoSaves;
impl ConnectorBackend for NoSaves {
    fn save_items(&mut self, _payload: &serde_json::Value) -> crate::Result<Reply> {
        Ok(Reply::error("404 Not Found", "NOT_OFFERED"))
    }
}

fn settings() -> ConnectorSettings {
    ConnectorSettings {
        token: CONNECTOR_TOKEN.into(),
        allow_zotero_connector: false,
    }
}

/// Sends `raw` to a connector serving one request and returns (status code, JSON body).
fn roundtrip(raw: String) -> (u16, serde_json::Value) {
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = listener.local_addr().unwrap();
    let client = std::thread::spawn(move || {
        let mut s = std::net::TcpStream::connect(addr).unwrap();
        s.write_all(raw.as_bytes()).unwrap();
        let mut buf = String::new();
        s.read_to_string(&mut buf).unwrap();
        buf
    });
    let (stream, _) = listener.accept().unwrap();
    serve_connector_request(
        stream,
        &settings(),
        &mut NoSaves,
        std::time::Duration::from_secs(5),
    )
    .unwrap();
    let resp = client.join().unwrap();
    let code: u16 = resp
        .split_whitespace()
        .nth(1)
        .and_then(|c| c.parse().ok())
        .unwrap_or(0);
    let body = resp.split_once("\r\n\r\n").map(|x| x.1).unwrap_or("");
    (
        code,
        serde_json::from_str(body).unwrap_or(serde_json::Value::Null),
    )
}

fn get(path: &str, headers: &str) -> String {
    format!("GET {path} HTTP/1.1\r\nHost: 127.0.0.1:23119\r\n{headers}\r\n")
}

fn post(path: &str, headers: &str, body: &str) -> String {
    format!(
        "POST {path} HTTP/1.1\r\nHost: 127.0.0.1:23119\r\nContent-Type: application/json\r\nContent-Length: {}\r\n{headers}\r\n{body}",
        body.len()
    )
}

fn token_header() -> String {
    format!("X-Folio-Token: {TOKEN}\r\n")
}

fn echo_responder() {
    set_api_responder(|req| ApiReply::ok(serde_json::to_value(&req).unwrap()));
}

#[test]
fn parses_routes_and_validates_parameters() {
    assert_eq!(parse_api_route("GET", "/api/"), Ok(ApiRoute::Info));
    assert_eq!(parse_api_route("GET", "/api"), Ok(ApiRoute::Info));
    assert_eq!(
        parse_api_route(
            "GET",
            "/api/items?q=deep%20learning&mode=everything&limit=500&tag=ml"
        ),
        Ok(ApiRoute::Request(PendingRequest::Ready(
            ApiRequest::SearchItems {
                q: "deep learning".into(),
                mode: SearchMode::Everything,
                limit: MAX_API_ITEMS,
                collection: None,
                tag: Some("ml".into()),
            }
        )))
    );
    assert_eq!(
        parse_api_route("GET", "/api/items/doc-1/annotations"),
        Ok(ApiRoute::Request(PendingRequest::Ready(
            ApiRequest::ItemAnnotations { id: "doc-1".into() }
        )))
    );
    assert_eq!(
        parse_api_route("POST", "/api/items/doc-1/tags"),
        Ok(ApiRoute::Request(PendingRequest::TagsFor("doc-1".into())))
    );
    assert_eq!(
        parse_api_route(
            "GET",
            "/api/bibliography?items=a,b&style=apa&format=html&mode=citation"
        ),
        Ok(ApiRoute::Request(PendingRequest::Ready(
            ApiRequest::Bibliography {
                items: vec!["a".into(), "b".into()],
                style: Some("apa".into()),
                locale: None,
                format: "html".into(),
                mode: "citation".into(),
            }
        )))
    );
    assert_eq!(
        parse_api_route("GET", "/api/export?format=csl-json&collection=Thesis"),
        Ok(ApiRoute::Request(PendingRequest::Ready(
            ApiRequest::Export {
                format: "csljson".into(),
                items: vec![],
                collection: Some("Thesis".into()),
                tag: None,
            }
        )))
    );
    let status = |r: Result<ApiRoute, ApiReply>| r.err().map(|e| e.status);
    assert_eq!(
        status(parse_api_route("GET", "/api/items?mode=weird")),
        Some(400)
    );
    assert_eq!(
        status(parse_api_route("GET", "/api/items?limit=0")),
        Some(400)
    );
    assert_eq!(
        status(parse_api_route("GET", "/api/items/a%20b")),
        Some(400)
    );
    assert_eq!(
        status(parse_api_route("GET", "/api/items/x/tags")),
        Some(405)
    );
    assert_eq!(status(parse_api_route("DELETE", "/api/items/x")), Some(405));
    assert_eq!(status(parse_api_route("GET", "/api/fulltext")), Some(400));
    assert_eq!(
        status(parse_api_route("GET", "/api/bibliography")),
        Some(400)
    );
    assert_eq!(
        status(parse_api_route("GET", "/api/export?format=docx")),
        Some(400)
    );
    assert_eq!(status(parse_api_route("GET", "/api/nothing")), Some(404));
    assert!(is_api_path("/api/items?q=x"));
    assert!(!is_api_path("/apix"));
    assert!(!is_api_path("/folio/export"));
}

#[test]
fn write_bodies_are_checked() {
    let tags = PendingRequest::TagsFor("d".into());
    assert_eq!(
        tags.clone()
            .complete(&serde_json::json!({ "tags": [" a ", "b", ""] })),
        Ok(ApiRequest::AddTags {
            id: "d".into(),
            tags: vec!["a".into(), "b".into()]
        })
    );
    assert_eq!(
        tags.clone().complete(&serde_json::json!({ "tag": "one" })),
        Ok(ApiRequest::AddTags {
            id: "d".into(),
            tags: vec!["one".into()]
        })
    );
    assert!(tags.clone().complete(&serde_json::json!({})).is_err());
    assert!(
        tags.complete(&serde_json::json!({ "tags": ["bad\u{7}tag"] }))
            .is_err()
    );
    let note = PendingRequest::NoteFor("d".into());
    assert!(
        note.clone()
            .complete(&serde_json::json!({ "text": "  " }))
            .is_err()
    );
    assert_eq!(
        note.complete(&serde_json::json!({ "text": "Read **this**" })),
        Ok(ApiRequest::AddNote {
            id: "d".into(),
            text: "Read **this**".into()
        })
    );
}

#[test]
fn off_by_default_and_needs_the_token() {
    let _g = LOCK.lock().unwrap();
    echo_responder();
    set_local_api_settings(LocalApiSettings::default());
    let (code, body) = roundtrip(get("/api/", &token_header()));
    assert_eq!(code, 403);
    assert_eq!(body["error"], "LOCAL_API_OFF");

    set_local_api_settings(LocalApiSettings {
        enabled: true,
        allow_write: false,
        token: TOKEN.into(),
    });
    let (code, body) = roundtrip(get("/api/collections", ""));
    assert_eq!((code, body["error"].as_str()), (401, Some("UNAUTHORIZED")));
    let (code, _) = roundtrip(get(
        "/api/collections",
        "X-Folio-Token: wrong-token-wrong-tok\r\n",
    ));
    assert_eq!(code, 401);

    // Browser extensions get past the connector's origin check, but not into the API.
    let (code, body) = roundtrip(get(
        "/api/collections",
        &format!("{}Origin: chrome-extension://abc\r\n", token_header()),
    ));
    assert_eq!((code, body["error"].as_str()), (403, Some("FORBIDDEN")));

    let (code, body) = roundtrip(get("/api/", &token_header()));
    assert_eq!(code, 200);
    assert_eq!(body["version"], LOCAL_API_VERSION);
    assert_eq!(body["allowWrite"], false);

    let (code, body) = roundtrip(get(
        "/api/items?q=graph&mode=titleCreatorYear",
        &format!("Authorization: Bearer {TOKEN}\r\n"),
    ));
    assert_eq!(code, 200, "{body}");
    assert_eq!(body["kind"], "searchItems");
    assert_eq!(body["mode"], "titleCreatorYear");
    assert_eq!(body["limit"], 25);
    set_local_api_settings(LocalApiSettings::default());
    clear_api_responder();
}

#[test]
fn writes_need_the_allow_write_switch() {
    let _g = LOCK.lock().unwrap();
    echo_responder();
    set_local_api_settings(LocalApiSettings {
        enabled: true,
        allow_write: false,
        token: TOKEN.into(),
    });
    let (code, body) = roundtrip(post(
        "/api/items/doc-9/tags",
        &token_header(),
        r#"{"tags":["to-read"]}"#,
    ));
    assert_eq!(
        (code, body["error"].as_str()),
        (403, Some("WRITE_NOT_ALLOWED"))
    );

    set_local_api_settings(LocalApiSettings {
        enabled: true,
        allow_write: true,
        token: TOKEN.into(),
    });
    let (code, body) = roundtrip(post(
        "/api/items/doc-9/tags",
        &token_header(),
        r#"{"tags":["to-read"]}"#,
    ));
    assert_eq!(code, 200, "{body}");
    assert_eq!(body["kind"], "addTags");
    assert_eq!(body["id"], "doc-9");
    assert_eq!(body["tags"][0], "to-read");

    let (code, body) = roundtrip(post(
        "/api/items/doc-9/notes",
        &token_header(),
        r#"{"text":"Key finding on p. 4"}"#,
    ));
    assert_eq!((code, body["kind"].as_str()), (200, Some("addNote")));

    let (code, _) = roundtrip(post("/api/items/doc-9/notes", &token_header(), "[1,2]"));
    assert_eq!(code, 400);
    set_local_api_settings(LocalApiSettings::default());
    clear_api_responder();
}

#[test]
fn reports_a_missing_responder_and_passes_replies_through() {
    let _g = LOCK.lock().unwrap();
    set_local_api_settings(LocalApiSettings {
        enabled: true,
        allow_write: false,
        token: TOKEN.into(),
    });
    clear_api_responder();
    let (code, body) = roundtrip(get("/api/items/x", &token_header()));
    assert_eq!((code, body["error"].as_str()), (503, Some("STARTING")));

    set_api_responder(|req| match req {
        ApiRequest::GetItem { id } if id == "known" => {
            ApiReply::ok(serde_json::json!({ "id": "known", "type": "article-journal" }))
        }
        _ => ApiReply::error(404, "NOT_FOUND", "no such item"),
    });
    let (code, body) = roundtrip(get("/api/items/known", &token_header()));
    assert_eq!(
        (code, body["type"].as_str()),
        (200, Some("article-journal"))
    );
    let (code, _) = roundtrip(get("/api/items/missing", &token_header()));
    assert_eq!(code, 404);
    set_local_api_settings(LocalApiSettings::default());
    clear_api_responder();
}

#[test]
fn settings_persist() {
    let dir = tempfile::tempdir().unwrap();
    assert_eq!(
        LocalApiSettings::load(dir.path()),
        LocalApiSettings::default()
    );
    let s = LocalApiSettings {
        enabled: true,
        allow_write: true,
        token: TOKEN.into(),
    };
    s.save(dir.path()).unwrap();
    assert_eq!(LocalApiSettings::load(dir.path()), s);
    // A file an older build left readable by others is made private on the next save.
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let path = dir.path().join(LOCAL_API_SETTINGS_FILE);
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o644)).unwrap();
        s.save(dir.path()).unwrap();
        let mode = std::fs::metadata(&path).unwrap().permissions().mode();
        assert_eq!(mode & 0o777, 0o600);
    }
}

#[test]
fn the_api_token_and_the_connector_token_are_separate() {
    let _g = LOCK.lock().unwrap();
    echo_responder();
    set_local_api_settings(LocalApiSettings {
        enabled: true,
        allow_write: true,
        token: TOKEN.into(),
    });
    // The connector's token does not open the API.
    let (code, _) = roundtrip(get(
        "/api/collections",
        &format!("X-Folio-Token: {CONNECTOR_TOKEN}\r\n"),
    ));
    assert_eq!(code, 401);
    // The API's token does not save items through the connector.
    let (code, _) = roundtrip(post(
        "/connector/saveItems",
        &format!("{}X-Folio-Connector: 1\r\n", token_header()),
        r#"{"items":[{"itemType":"journalArticle","title":"x"}]}"#,
    ));
    assert_eq!(code, 401);
    // Scripts reach /folio/... exports with the API token, not with the connector token.
    set_local_api_settings(LocalApiSettings {
        enabled: false,
        allow_write: false,
        token: TOKEN.into(),
    });
    let raw = roundtrip_raw(get("/folio/export?format=bibtex", &token_header()));
    assert!(raw.starts_with("HTTP/1.1 403"), "{raw}");
    assert!(raw.contains("local API"), "{raw}");
    set_local_api_settings(LocalApiSettings::default());
    clear_api_responder();
}

/// Like `roundtrip`, but returns the raw response (for plain-text routes).
fn roundtrip_raw(raw: String) -> String {
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = listener.local_addr().unwrap();
    let client = std::thread::spawn(move || {
        let mut s = std::net::TcpStream::connect(addr).unwrap();
        s.write_all(raw.as_bytes()).unwrap();
        let mut buf = String::new();
        s.read_to_string(&mut buf).unwrap();
        buf
    });
    let (stream, _) = listener.accept().unwrap();
    serve_connector_request(
        stream,
        &settings(),
        &mut NoSaves,
        std::time::Duration::from_secs(5),
    )
    .unwrap();
    client.join().unwrap()
}

#[test]
fn the_api_token_is_made_once_kept_private_and_can_be_replaced() {
    let dir = tempfile::tempdir().unwrap();
    let first = LocalApiSettings::load_or_create(dir.path()).unwrap();
    assert!(first.token.len() >= 16);
    assert!(!first.enabled);
    assert_eq!(LocalApiSettings::load_or_create(dir.path()).unwrap(), first);
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = std::fs::metadata(dir.path().join(LOCAL_API_SETTINGS_FILE))
            .unwrap()
            .permissions()
            .mode();
        assert_eq!(mode & 0o777, 0o600);
    }
    let mut next = first.clone();
    next.regenerate_token();
    assert_ne!(next.token, first.token);
}
