use super::*;
use std::cell::RefCell;

/// Canned answers by path prefix; records every call.
struct FakeApi {
    allow_write: bool,
    calls: RefCell<Vec<String>>,
}

impl FakeApi {
    fn new(allow_write: bool) -> Self {
        Self {
            allow_write,
            calls: RefCell::new(Vec::new()),
        }
    }
}

impl LocalApi for FakeApi {
    fn get(&self, path: &str) -> Result<(u16, Value), String> {
        self.calls.borrow_mut().push(format!("GET {path}"));
        Ok(match path {
            "/api/" => (200, json!({ "version": 1, "allowWrite": self.allow_write })),
            p if p.starts_with("/api/items/missing") => {
                (404, json!({ "error": "NOT_FOUND", "message": "no such item" }))
            }
            p if p.ends_with("/annotations") => (200, json!([{ "page": 3, "text": "quoted" }])),
            p if p.ends_with("/notes") => (200, json!([{ "markdown": "a note" }])),
            _ => (200, json!({ "ok": true })),
        })
    }
    fn post(&self, path: &str, body: &Value) -> Result<(u16, Value), String> {
        self.calls.borrow_mut().push(format!("POST {path} {body}"));
        Ok((200, json!({ "ok": true })))
    }
}

fn run(api: &dyn LocalApi, lines: &[Value]) -> Vec<Value> {
    let input: String = lines.iter().map(|l| format!("{l}\n")).collect();
    let mut out = Vec::new();
    serve(api, input.as_bytes(), &mut out).unwrap();
    String::from_utf8(out)
        .unwrap()
        .lines()
        .map(|l| serde_json::from_str(l).unwrap())
        .collect()
}

#[test]
fn handshake_lists_read_tools_only_unless_writing_is_on() {
    let api = FakeApi::new(false);
    let out = run(
        &api,
        &[
            json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": { "protocolVersion": "2025-03-26", "capabilities": {}, "clientInfo": { "name": "test", "version": "1" } } }),
            json!({ "jsonrpc": "2.0", "method": "notifications/initialized" }),
            json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list" }),
            json!({ "jsonrpc": "2.0", "id": 3, "method": "ping" }),
            json!({ "jsonrpc": "2.0", "id": 4, "method": "nope" }),
        ],
    );
    assert_eq!(out.len(), 4, "the notification gets no reply");
    assert_eq!(out[0]["id"], 1);
    assert_eq!(out[0]["result"]["protocolVersion"], "2025-03-26");
    assert_eq!(out[0]["result"]["serverInfo"]["name"], "folio-studio");
    assert!(out[0]["result"]["capabilities"]["tools"].is_object());
    let names: Vec<&str> = out[1]["result"]["tools"]
        .as_array()
        .unwrap()
        .iter()
        .map(|t| t["name"].as_str().unwrap())
        .collect();
    assert_eq!(
        names,
        [
            "search_library",
            "get_item",
            "get_fulltext_passages",
            "get_annotations",
            "list_collections",
            "format_citation"
        ]
    );
    assert_eq!(out[2]["result"], json!({}));
    assert_eq!(out[3]["error"]["code"], -32601);

    let writer = FakeApi::new(true);
    let out = run(&writer, &[json!({ "jsonrpc": "2.0", "id": "a", "method": "tools/list" })]);
    let names: Vec<&str> = out[0]["result"]["tools"]
        .as_array()
        .unwrap()
        .iter()
        .map(|t| t["name"].as_str().unwrap())
        .collect();
    assert!(names.contains(&"add_note") && names.contains(&"add_tag"));
}

#[test]
fn unknown_protocol_versions_get_the_newest_and_bad_json_is_reported() {
    let api = FakeApi::new(false);
    let input = "{not json\n{\"jsonrpc\":\"2.0\",\"id\":7,\"method\":\"initialize\",\"params\":{\"protocolVersion\":\"1999-01-01\"}}\n";
    let mut out = Vec::new();
    serve(&api, input.as_bytes(), &mut out).unwrap();
    let lines: Vec<Value> = String::from_utf8(out)
        .unwrap()
        .lines()
        .map(|l| serde_json::from_str(l).unwrap())
        .collect();
    assert_eq!(lines[0]["error"]["code"], -32700);
    assert_eq!(lines[1]["result"]["protocolVersion"], PROTOCOL_VERSIONS[0]);
}

#[test]
fn tools_call_the_local_api() {
    let api = FakeApi::new(true);
    let out = run(
        &api,
        &[
            json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": { "name": "search_library", "arguments": { "query": "graph neural nets", "mode": "everything", "limit": 5 } } }),
            json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": { "name": "get_annotations", "arguments": { "id": "doc 1" } } }),
            json!({ "jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": { "name": "format_citation", "arguments": { "ids": ["a", "b"], "style": "apa" } } }),
            json!({ "jsonrpc": "2.0", "id": 4, "method": "tools/call", "params": { "name": "get_item", "arguments": { "id": "missing" } } }),
            json!({ "jsonrpc": "2.0", "id": 5, "method": "tools/call", "params": { "name": "add_tag", "arguments": { "id": "a", "tags": ["to-read"] } } }),
            json!({ "jsonrpc": "2.0", "id": 6, "method": "tools/call", "params": { "name": "get_item", "arguments": {} } }),
            json!({ "jsonrpc": "2.0", "id": 7, "method": "tools/call", "params": { "name": "delete_everything", "arguments": {} } }),
        ],
    );
    assert_eq!(out[0]["result"]["isError"], false);
    assert_eq!(out[1]["result"]["structuredContent"]["annotations"][0]["page"], 3);
    assert_eq!(out[1]["result"]["structuredContent"]["notes"][0]["markdown"], "a note");
    assert_eq!(out[3]["result"]["isError"], true);
    assert!(
        out[3]["result"]["content"][0]["text"]
            .as_str()
            .unwrap()
            .contains("404: no such item")
    );
    assert_eq!(out[5]["result"]["isError"], true);
    assert_eq!(out[6]["error"]["code"], -32602);
    let calls = api.calls.borrow();
    assert_eq!(calls[0], "GET /api/items?q=graph%20neural%20nets&mode=everything&limit=5");
    assert_eq!(calls[1], "GET /api/items/doc%201/annotations");
    assert_eq!(calls[2], "GET /api/items/doc%201/notes");
    assert_eq!(calls[3], "GET /api/bibliography?items=a%2Cb&style=apa");
    assert_eq!(calls[5], "POST /api/items/a/tags {\"tags\":[\"to-read\"]}");
}

#[test]
fn http_responses_are_parsed() {
    let raw = b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n\r\n{\"a\":1}";
    assert_eq!(parse_http_response(raw).unwrap(), (200, json!({ "a": 1 })));
    let raw = b"HTTP/1.1 503 Service Unavailable\r\n\r\nnot json";
    assert_eq!(
        parse_http_response(raw).unwrap(),
        (503, json!({ "message": "not json" }))
    );
    assert!(parse_http_response(b"garbage").is_err());
}

#[test]
fn token_comes_from_the_flag_or_the_settings_file() {
    assert_eq!(resolve_token(Some(" abc ".into()), None).unwrap(), "abc");
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(
        dir.path().join(folio_app::connector::CONNECTOR_SETTINGS_FILE),
        r#"{"token":"0123456789abcdef0123","allowZoteroConnector":false}"#,
    )
    .unwrap();
    // FOLIO_TOKEN may be set by the person running the tests; only check the file when it is not.
    if std::env::var("FOLIO_TOKEN").map(|t| t.trim().is_empty()).unwrap_or(true) {
        assert_eq!(
            resolve_token(None, Some(dir.path().to_path_buf())).unwrap(),
            "0123456789abcdef0123"
        );
        let empty = tempfile::tempdir().unwrap();
        assert!(resolve_token(None, Some(empty.path().to_path_buf())).is_err());
    }
}

/// End to end: the MCP server talks HTTP to a real connector serving the local API, whose
/// responder stands in for the app's window.
#[test]
fn end_to_end_against_the_connector() {
    use folio_app::connector::{ConnectorBackend, ConnectorSettings, Reply, serve_connector_request};
    use folio_app::local_api::{
        ApiReply, ApiRequest, LocalApiSettings, set_api_responder, set_local_api_settings,
    };

    struct NoSaves;
    impl ConnectorBackend for NoSaves {
        fn save_items(&mut self, _payload: &Value) -> folio_app::Result<Reply> {
            Ok(Reply::error("404 Not Found", "NOT_OFFERED"))
        }
    }

    let token = "fedcba9876543210fedcba";
    set_local_api_settings(LocalApiSettings {
        enabled: true,
        allow_write: false,
    });
    set_api_responder(|req| match req {
        ApiRequest::SearchItems { q, mode, .. } => ApiReply::ok(json!({
            "items": [{ "id": "d1", "title": format!("About {q}"), "matchedIn": format!("{mode:?}") }]
        })),
        ApiRequest::Collections => ApiReply::ok(json!({ "collections": [], "savedSearches": [] })),
        other => ApiReply::error(404, "NOT_FOUND", format!("{other:?}")),
    });
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = listener.local_addr().unwrap();
    std::thread::spawn(move || {
        let settings = ConnectorSettings {
            token: token.into(),
            allow_zotero_connector: false,
        };
        for stream in listener.incoming().flatten() {
            let _ = serve_connector_request(
                stream,
                &settings,
                &mut NoSaves,
                std::time::Duration::from_secs(5),
            );
        }
    });

    let api = HttpLocalApi {
        addr,
        token: token.into(),
    };
    let out = run(
        &api,
        &[
            json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": { "protocolVersion": "2025-06-18" } }),
            json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list" }),
            json!({ "jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": { "name": "search_library", "arguments": { "query": "soil carbon", "mode": "titleCreatorYear" } } }),
            json!({ "jsonrpc": "2.0", "id": 4, "method": "tools/call", "params": { "name": "list_collections", "arguments": {} } }),
            json!({ "jsonrpc": "2.0", "id": 5, "method": "tools/call", "params": { "name": "add_tag", "arguments": { "id": "d1", "tags": ["x"] } } }),
        ],
    );
    assert_eq!(out[0]["result"]["protocolVersion"], "2025-06-18");
    assert_eq!(out[1]["result"]["tools"].as_array().unwrap().len(), 6, "writing is off");
    assert_eq!(out[2]["result"]["isError"], false, "{}", out[2]);
    assert_eq!(
        out[2]["result"]["structuredContent"]["items"][0]["title"],
        "About soil carbon"
    );
    assert_eq!(
        out[2]["result"]["structuredContent"]["items"][0]["matchedIn"],
        "TitleCreatorYear"
    );
    assert_eq!(out[3]["result"]["structuredContent"]["collections"], json!([]));
    // The app refuses the write even though the client asked for a tool it was not offered.
    assert_eq!(out[4]["result"]["isError"], true);
    assert!(
        out[4]["result"]["content"][0]["text"]
            .as_str()
            .unwrap()
            .contains("403")
    );

    let wrong = HttpLocalApi {
        addr,
        token: "wrong-token-wrong-token".into(),
    };
    let err = call_tool(&wrong, "list_collections", &json!({})).unwrap_err();
    assert!(err.contains("401"), "{err}");
}
