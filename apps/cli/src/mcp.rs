//! `folio-cli mcp`: a Model Context Protocol server on stdin/stdout (JSON-RPC 2.0, one message
//! per line) that lets Claude and other MCP clients use the Folio Studio library.
//!
//! It holds no library data itself: every tool calls the running app's local API
//! (`http://127.0.0.1:23119/api/...`, see `folio_app::local_api`) with the local API token (not
//! the browser connector's token). The write tools (`add_note`, `add_tag`) are listed only while
//! the app reports that writing is on: the server declares `tools.listChanged` and, when the
//! switch has flipped since the client last listed the tools, sends
//! `notifications/tools/list_changed` before its next reply. A call to a tool that is not in the
//! current list is refused.

use std::io::{BufRead, Read, Write};
use std::time::Duration;

use serde_json::{Value, json};

/// Protocol revisions this server speaks (newest first).
pub const PROTOCOL_VERSIONS: &[&str] = &["2025-06-18", "2025-03-26", "2024-11-05"];

/// Revisions that still allow JSON-RPC batches (2025-06-18 removed them).
const BATCH_VERSIONS: &[&str] = &["2025-03-26", "2024-11-05"];

/// What one client connection has agreed and seen.
#[derive(Debug, Default)]
pub struct Session {
    /// The revision agreed at `initialize`.
    pub protocol: Option<String>,
    /// Whether the write tools were in the last list sent (None: no list sent yet).
    pub listed_write: Option<bool>,
}

/// What the tools need from the app: an HTTP GET or POST against the local API.
pub trait LocalApi {
    /// GET `path` (starting with `/api`). Returns the status and the JSON body.
    fn get(&self, path: &str) -> Result<(u16, Value), String>;
    /// POST a JSON body to `path`.
    fn post(&self, path: &str, body: &Value) -> Result<(u16, Value), String>;
}

/// The local API over plain HTTP/1.1 on the loopback interface.
#[derive(Debug, Clone)]
pub struct HttpLocalApi {
    pub addr: std::net::SocketAddr,
    pub token: String,
}

impl HttpLocalApi {
    fn request(
        &self,
        method: &str,
        path: &str,
        body: Option<&Value>,
    ) -> Result<(u16, Value), String> {
        let not_running = |e: std::io::Error| {
            format!(
                "Folio Studio is not reachable at {} ({e}). Start the app and turn on the local API in Configuration.",
                self.addr
            )
        };
        let mut stream = std::net::TcpStream::connect_timeout(&self.addr, Duration::from_secs(3))
            .map_err(not_running)?;
        stream
            .set_read_timeout(Some(Duration::from_secs(45)))
            .map_err(|e| e.to_string())?;
        stream
            .set_write_timeout(Some(Duration::from_secs(10)))
            .map_err(|e| e.to_string())?;
        let payload = body.map(|b| b.to_string()).unwrap_or_default();
        let mut req = format!(
            "{method} {path} HTTP/1.1\r\nHost: 127.0.0.1\r\nX-Folio-Token: {}\r\nAccept: application/json\r\nConnection: close\r\n",
            self.token
        );
        if body.is_some() {
            req.push_str(&format!(
                "Content-Type: application/json\r\nContent-Length: {}\r\n",
                payload.len()
            ));
        }
        req.push_str("\r\n");
        req.push_str(&payload);
        stream.write_all(req.as_bytes()).map_err(not_running)?;
        let mut raw = Vec::new();
        stream
            .take(32 * 1024 * 1024)
            .read_to_end(&mut raw)
            .map_err(|e| format!("Folio Studio did not answer in time ({e})"))?;
        parse_http_response(&raw)
    }
}

/// Splits a raw HTTP/1.1 response into its status and JSON body.
pub fn parse_http_response(raw: &[u8]) -> Result<(u16, Value), String> {
    let text = String::from_utf8_lossy(raw);
    let (head, body) = text
        .split_once("\r\n\r\n")
        .ok_or("Folio Studio sent an incomplete answer")?;
    let status = head
        .split_whitespace()
        .nth(1)
        .and_then(|s| s.parse::<u16>().ok())
        .ok_or("Folio Studio sent an unreadable answer")?;
    let json = serde_json::from_str(body).unwrap_or_else(|_| json!({ "message": body.trim() }));
    Ok((status, json))
}

impl LocalApi for HttpLocalApi {
    fn get(&self, path: &str) -> Result<(u16, Value), String> {
        self.request("GET", path, None)
    }
    fn post(&self, path: &str, body: &Value) -> Result<(u16, Value), String> {
        self.request("POST", path, Some(body))
    }
}

/// Percent-encodes a query value or path segment.
pub fn enc(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for b in s.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

fn tool(name: &str, title: &str, description: &str, schema: Value, read_only: bool) -> Value {
    json!({
        "name": name,
        "title": title,
        "description": description,
        "inputSchema": schema,
        "annotations": { "readOnlyHint": read_only, "openWorldHint": false }
    })
}

/// The tool list (write tools only when `write` is true).
pub fn tool_list(write: bool) -> Vec<Value> {
    let mut tools = vec![
        tool(
            "search_library",
            "Search the library",
            "Search the user's Folio Studio library. mode: titleCreatorYear (title, authors, year, citation key), all (every field, tags, notes and annotations; default) or everything (also the full text of PDFs). Returns items with id, title, authors, year, and for full-text matches a snippet and page.",
            json!({
                "type": "object",
                "properties": {
                    "query": { "type": "string", "description": "Words to look for; the library's query syntax (title:, author:, year:, tag:, \"phrases\", AND/OR/NOT) also works." },
                    "mode": { "type": "string", "enum": ["titleCreatorYear", "all", "everything"] },
                    "limit": { "type": "integer", "minimum": 1, "maximum": 200 },
                    "collection": { "type": "string", "description": "Collection or saved search id or name to search in." },
                    "tag": { "type": "string" }
                },
                "required": ["query"]
            }),
            true,
        ),
        tool(
            "get_item",
            "Get an item",
            "Full metadata of one library item as CSL-JSON (type, title, authors, date, container, DOI, abstract, tags, citation key).",
            json!({ "type": "object", "properties": { "id": { "type": "string" } }, "required": ["id"] }),
            true,
        ),
        tool(
            "get_fulltext_passages",
            "Find passages in full text",
            "Passages from the PDFs' text that match the query, with item id and page number, for quoting and checking claims.",
            json!({
                "type": "object",
                "properties": {
                    "query": { "type": "string" },
                    "id": { "type": "string", "description": "Limit to one item." },
                    "limit": { "type": "integer", "minimum": 1, "maximum": 50 }
                },
                "required": ["query"]
            }),
            true,
        ),
        tool(
            "get_annotations",
            "Get annotations and notes",
            "The user's highlights and box notes on an item (quoted text, comment, tags, page) and the notes linked to it.",
            json!({ "type": "object", "properties": { "id": { "type": "string" } }, "required": ["id"] }),
            true,
        ),
        tool(
            "list_collections",
            "List collections",
            "The library's collections (with parent ids for nesting and item counts) and saved searches.",
            json!({ "type": "object", "properties": {} }),
            true,
        ),
        tool(
            "format_citation",
            "Format citations",
            "Formats items as a bibliography or an in-text citation in an installed citation style (default: the user's default style).",
            json!({
                "type": "object",
                "properties": {
                    "ids": { "type": "array", "items": { "type": "string" }, "minItems": 1 },
                    "style": { "type": "string", "description": "Installed style id or key, e.g. apa." },
                    "locale": { "type": "string", "description": "e.g. en-US" },
                    "mode": { "type": "string", "enum": ["bibliography", "citation"] },
                    "format": { "type": "string", "enum": ["text", "html"] }
                },
                "required": ["ids"]
            }),
            true,
        ),
    ];
    if write {
        tools.push(tool(
            "add_note",
            "Add a note to an item",
            "Adds a Markdown note linked to the item (it appears in the user's notes inbox).",
            json!({
                "type": "object",
                "properties": { "id": { "type": "string" }, "text": { "type": "string" } },
                "required": ["id", "text"]
            }),
            false,
        ));
        tools.push(tool(
            "add_tag",
            "Add tags to an item",
            "Adds one or more tags to an item.",
            json!({
                "type": "object",
                "properties": {
                    "id": { "type": "string" },
                    "tags": { "type": "array", "items": { "type": "string" }, "minItems": 1 }
                },
                "required": ["id", "tags"]
            }),
            false,
        ));
    }
    tools
}

fn str_arg<'a>(args: &'a Value, key: &str) -> Option<&'a str> {
    args.get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
}

fn need<'a>(args: &'a Value, key: &str) -> Result<&'a str, String> {
    str_arg(args, key).ok_or_else(|| format!("\"{key}\" is required"))
}

/// Builds `?a=b&c=d` from the present values.
fn query(pairs: &[(&str, Option<String>)]) -> String {
    let parts: Vec<String> = pairs
        .iter()
        .filter_map(|(k, v)| v.as_ref().map(|v| format!("{k}={}", enc(v))))
        .collect();
    if parts.is_empty() {
        String::new()
    } else {
        format!("?{}", parts.join("&"))
    }
}

fn num_arg(args: &Value, key: &str) -> Option<String> {
    args.get(key).and_then(Value::as_u64).map(|n| n.to_string())
}

/// Turns an API answer into tool output, or the message to report as a tool error.
fn api_result(res: Result<(u16, Value), String>) -> Result<Value, String> {
    let (status, body) = res?;
    if (200..300).contains(&status) {
        return Ok(body);
    }
    let msg = body["message"]
        .as_str()
        .or_else(|| body["error"].as_str())
        .unwrap_or("request failed");
    Err(format!("Folio Studio answered {status}: {msg}"))
}

/// Runs one tool. `Ok` is the JSON result; `Err` a message for an error result.
pub fn call_tool(api: &dyn LocalApi, name: &str, args: &Value) -> Result<Value, String> {
    match name {
        "search_library" => {
            let q = query(&[
                ("q", Some(need(args, "query")?.to_string())),
                ("mode", str_arg(args, "mode").map(str::to_string)),
                ("limit", num_arg(args, "limit")),
                (
                    "collection",
                    str_arg(args, "collection").map(str::to_string),
                ),
                ("tag", str_arg(args, "tag").map(str::to_string)),
            ]);
            api_result(api.get(&format!("/api/items{q}")))
        }
        "get_item" => api_result(api.get(&format!("/api/items/{}", enc(need(args, "id")?)))),
        "get_fulltext_passages" => {
            let q = query(&[
                ("q", Some(need(args, "query")?.to_string())),
                ("item", str_arg(args, "id").map(str::to_string)),
                ("limit", num_arg(args, "limit")),
            ]);
            api_result(api.get(&format!("/api/fulltext{q}")))
        }
        "get_annotations" => {
            let id = enc(need(args, "id")?);
            let annotations = api_result(api.get(&format!("/api/items/{id}/annotations")))?;
            let notes = api_result(api.get(&format!("/api/items/{id}/notes")))?;
            Ok(json!({ "annotations": annotations, "notes": notes }))
        }
        "list_collections" => api_result(api.get("/api/collections")),
        "format_citation" => {
            let ids: Vec<String> = args
                .get("ids")
                .and_then(Value::as_array)
                .map(|a| {
                    a.iter()
                        .filter_map(|v| v.as_str().map(str::to_string))
                        .collect()
                })
                .unwrap_or_default();
            if ids.is_empty() {
                return Err("\"ids\" must list at least one item id".into());
            }
            let q = query(&[
                ("items", Some(ids.join(","))),
                ("style", str_arg(args, "style").map(str::to_string)),
                ("locale", str_arg(args, "locale").map(str::to_string)),
                ("mode", str_arg(args, "mode").map(str::to_string)),
                ("format", str_arg(args, "format").map(str::to_string)),
            ]);
            api_result(api.get(&format!("/api/bibliography{q}")))
        }
        "add_note" => {
            let id = enc(need(args, "id")?);
            let text = need(args, "text")?;
            api_result(api.post(&format!("/api/items/{id}/notes"), &json!({ "text": text })))
        }
        "add_tag" => {
            let id = enc(need(args, "id")?);
            let tags: Vec<Value> = match (args.get("tags"), str_arg(args, "tag")) {
                (Some(Value::Array(a)), _) => a.clone(),
                (_, Some(t)) => vec![json!(t)],
                _ => return Err("\"tags\" must list at least one tag".into()),
            };
            api_result(api.post(&format!("/api/items/{id}/tags"), &json!({ "tags": tags })))
        }
        _ => Err(format!("unknown tool \"{name}\"")),
    }
}

/// True when the running app says writing is on.
fn write_allowed(api: &dyn LocalApi) -> bool {
    matches!(api.get("/api/"), Ok((200, body)) if body["allowWrite"] == json!(true))
}

fn rpc_result(id: &Value, result: Value) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "result": result })
}

fn rpc_error(id: &Value, code: i64, message: &str) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "error": { "code": code, "message": message } })
}

/// Handles one JSON-RPC message. `None` for notifications (no reply).
pub fn handle_in_session(session: &mut Session, api: &dyn LocalApi, msg: &Value) -> Option<Value> {
    let id = msg.get("id").cloned();
    let method = msg.get("method").and_then(Value::as_str);
    let (Some(id), Some(method)) = (id, method) else {
        // A notification (no id), or a response to us: nothing to answer.
        return match (msg.get("id"), method) {
            (Some(id), None) if msg.get("result").is_none() && msg.get("error").is_none() => {
                Some(rpc_error(id, -32600, "Invalid request"))
            }
            _ => None,
        };
    };
    let params = msg.get("params").cloned().unwrap_or(Value::Null);
    Some(match method {
        "initialize" => {
            let asked = params["protocolVersion"].as_str().unwrap_or("");
            let version = PROTOCOL_VERSIONS
                .iter()
                .find(|v| **v == asked)
                .copied()
                .unwrap_or(PROTOCOL_VERSIONS[0]);
            session.protocol = Some(version.to_string());
            rpc_result(
                &id,
                json!({
                    "protocolVersion": version,
                    "capabilities": { "tools": { "listChanged": true } },
                    "serverInfo": { "name": "folio-studio", "title": "Folio Studio library", "version": env!("CARGO_PKG_VERSION") },
                    "instructions": "Tools for the user's Folio Studio research library. Search first (search_library, get_fulltext_passages), then read items (get_item, get_annotations). Cite with format_citation. Item ids come from search results. Quote passages with their page numbers."
                }),
            )
        }
        "ping" => rpc_result(&id, json!({})),
        "tools/list" => {
            let write = write_allowed(api);
            session.listed_write = Some(write);
            rpc_result(&id, json!({ "tools": tool_list(write) }))
        }
        "tools/call" => {
            let name = params["name"].as_str().unwrap_or("");
            let args = params
                .get("arguments")
                .cloned()
                .unwrap_or_else(|| json!({}));
            let known = tool_list(true).iter().any(|t| t["name"] == name);
            let offered =
                known && (tool_list(false).iter().any(|t| t["name"] == name) || write_allowed(api));
            if !known {
                rpc_error(&id, -32602, &format!("Unknown tool: {name}"))
            } else if !offered {
                rpc_error(
                    &id,
                    -32602,
                    &format!(
                        "Unknown tool: {name} (writing is off in Folio Studio; turn on \"Also allow them to add tags and notes\" in Configuration)"
                    ),
                )
            } else {
                match call_tool(api, name, &args) {
                    Ok(v) => rpc_result(
                        &id,
                        json!({
                            "content": [{ "type": "text", "text": serde_json::to_string_pretty(&v).unwrap_or_default() }],
                            "structuredContent": if v.is_object() { v.clone() } else { json!({ "result": v }) },
                            "isError": false
                        }),
                    ),
                    Err(e) => rpc_result(
                        &id,
                        json!({ "content": [{ "type": "text", "text": e }], "isError": true }),
                    ),
                }
            }
        }
        "resources/list" => rpc_result(&id, json!({ "resources": [] })),
        "prompts/list" => rpc_result(&id, json!({ "prompts": [] })),
        _ => rpc_error(&id, -32601, &format!("Method not found: {method}")),
    })
}

/// The `notifications/tools/list_changed` message, when the write switch has flipped since the
/// client last listed the tools (checked before answering a request, not a notification).
fn list_change(session: &mut Session, api: &dyn LocalApi, msg: &Value) -> Option<Value> {
    let listed = session.listed_write?;
    let is_request = msg.get("id").is_some() && msg.get("method").is_some();
    let method = msg.get("method").and_then(Value::as_str).unwrap_or("");
    if !is_request || method == "tools/list" || method == "initialize" {
        return None;
    }
    let now = write_allowed(api);
    if now == listed {
        return None;
    }
    session.listed_write = Some(now);
    Some(json!({ "jsonrpc": "2.0", "method": "notifications/tools/list_changed" }))
}

/// Reads messages line by line from `input` and writes one reply line per request to `output`.
pub fn serve(
    api: &dyn LocalApi,
    input: impl BufRead,
    mut output: impl Write,
) -> std::io::Result<()> {
    let mut session = Session::default();
    for line in input.lines() {
        let line = line?;
        if line.trim().is_empty() {
            continue;
        }
        let mut lines: Vec<Value> = Vec::new();
        match serde_json::from_str::<Value>(&line) {
            Err(_) => lines.push(rpc_error(&Value::Null, -32700, "Parse error")),
            Ok(Value::Array(batch)) => {
                let allowed = session
                    .protocol
                    .as_deref()
                    .is_none_or(|v| BATCH_VERSIONS.contains(&v));
                if !allowed || batch.is_empty() {
                    lines.push(rpc_error(
                        &Value::Null,
                        -32600,
                        "Invalid request: JSON-RPC batches are not part of MCP 2025-06-18; send one message per line",
                    ));
                } else {
                    let mut replies = Vec::new();
                    for m in &batch {
                        if let Some(n) = list_change(&mut session, api, m) {
                            lines.push(n);
                        }
                        if let Some(r) = handle_in_session(&mut session, api, m) {
                            replies.push(r);
                        }
                    }
                    if !replies.is_empty() {
                        lines.push(Value::Array(replies));
                    }
                }
            }
            Ok(msg) => {
                if let Some(n) = list_change(&mut session, api, &msg) {
                    lines.push(n);
                }
                if let Some(r) = handle_in_session(&mut session, api, &msg) {
                    lines.push(r);
                }
            }
        }
        for r in lines {
            writeln!(output, "{r}")?;
        }
        output.flush()?;
    }
    Ok(())
}

/// The app's data folder, as the desktop app names it on this platform.
pub fn default_app_data_dir() -> Option<std::path::PathBuf> {
    const ID: &str = "org.foliostudio.desktop";
    let env = |k: &str| {
        std::env::var_os(k)
            .filter(|v| !v.is_empty())
            .map(std::path::PathBuf::from)
    };
    if cfg!(target_os = "windows") {
        env("APPDATA").map(|p| p.join(ID))
    } else if cfg!(target_os = "macos") {
        env("HOME").map(|p| p.join("Library").join("Application Support").join(ID))
    } else {
        env("XDG_DATA_HOME")
            .or_else(|| env("HOME").map(|h| h.join(".local").join("share")))
            .map(|p| p.join(ID))
    }
}

/// The local API token: `--token`, else `FOLIO_TOKEN`, else the app's local API settings file.
pub fn resolve_token(
    flag: Option<String>,
    data_dir: Option<std::path::PathBuf>,
) -> Result<String, String> {
    if let Some(t) = flag.filter(|t| !t.trim().is_empty()) {
        return Ok(t.trim().to_string());
    }
    if let Ok(t) = std::env::var("FOLIO_TOKEN")
        && !t.trim().is_empty()
    {
        return Ok(t.trim().to_string());
    }
    let dir = data_dir
        .or_else(default_app_data_dir)
        .ok_or("could not find the Folio Studio data folder; pass --token or set FOLIO_TOKEN")?;
    let path = dir.join(folio_app::local_api::LOCAL_API_SETTINGS_FILE);
    let raw = std::fs::read_to_string(&path).map_err(|e| {
        format!(
            "could not read the local API token from {} ({e}); open Folio Studio once (Configuration, Search, feeds and integrations), or pass --token or set FOLIO_TOKEN",
            path.display()
        )
    })?;
    let v: Value = serde_json::from_str(&raw).map_err(|e| format!("{}: {e}", path.display()))?;
    v["token"]
        .as_str()
        .map(str::to_string)
        .filter(|t| t.len() >= 16)
        .ok_or_else(|| {
            format!(
                "{} holds no local API token; open Folio Studio once to make one",
                path.display()
            )
        })
}

#[cfg(test)]
#[path = "mcp_tests.rs"]
mod tests;
