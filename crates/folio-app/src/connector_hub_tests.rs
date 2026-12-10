//! Tests for connector sessions: idempotent saves, raw records bound later, PDFs that wait
//! for their record, retargeting, duplicate checks and proxy rules, over real HTTP.

use super::*;
use crate::connector::{ConnectorSettings, serve_connector_request};
use std::io::{Read, Write};

const TOKEN: &str = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const PDF: &[u8] = b"%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF";

struct Env {
    _dir: tempfile::TempDir,
    hub: Mutex<ConnectorHub>,
    engine: Mutex<StudioEngine>,
    lib: String,
}

fn env() -> Env {
    let dir = tempfile::tempdir().unwrap();
    let mut engine = StudioEngine::open(dir.path()).unwrap();
    let lib = engine.ensure_default_library().unwrap().id;
    Env {
        hub: Mutex::new(ConnectorHub::new(dir.path())),
        engine: Mutex::new(engine),
        lib,
        _dir: dir,
    }
}

fn settings() -> ConnectorSettings {
    ConnectorSettings {
        token: TOKEN.into(),
        allow_zotero_connector: true,
    }
}

/// Sends one request and returns (status code, JSON body, events emitted).
fn call(
    env: &Env,
    method: &str,
    path: &str,
    headers: &str,
    body: &[u8],
) -> (u16, Value, Vec<ConnectorEvent>) {
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = listener.local_addr().unwrap();
    let mut raw = format!(
        "{method} {path} HTTP/1.1\r\nHost: 127.0.0.1:23119\r\n{headers}Content-Length: {}\r\n\r\n",
        body.len()
    )
    .into_bytes();
    raw.extend_from_slice(body);
    let client = std::thread::spawn(move || {
        let mut s = std::net::TcpStream::connect(addr).unwrap();
        s.write_all(&raw).unwrap();
        let mut resp = Vec::new();
        let _ = s.read_to_end(&mut resp);
        String::from_utf8_lossy(&resp).into_owned()
    });
    let (stream, _) = listener.accept().unwrap();
    let mut backend = HubBackend::new(&env.hub, &env.engine, &env.lib);
    serve_connector_request(
        stream,
        &settings(),
        &mut backend,
        std::time::Duration::from_secs(5),
    )
    .unwrap();
    let resp = client.join().unwrap();
    let code: u16 = resp[9..12].parse().unwrap();
    let body = resp.split_once("\r\n\r\n").map(|x| x.1).unwrap_or("");
    let json = serde_json::from_str(body).unwrap_or(Value::Null);
    (code, json, backend.take_events())
}

fn post_json(env: &Env, path: &str, body: Value) -> (u16, Value, Vec<ConnectorEvent>) {
    call(
        env,
        "POST",
        path,
        &format!(
            "X-Folio-Connector: 1\r\nX-Folio-Token: {TOKEN}\r\nContent-Type: application/json\r\n"
        ),
        body.to_string().as_bytes(),
    )
}

fn post_pdf(env: &Env, meta: Value, bytes: &[u8]) -> (u16, Value, Vec<ConnectorEvent>) {
    call(
        env,
        "POST",
        "/connector/saveAttachment",
        &format!(
            "X-Folio-Connector: 1\r\nX-Folio-Token: {TOKEN}\r\nContent-Type: application/pdf\r\nX-Metadata: {meta}\r\n"
        ),
        bytes,
    )
}

#[test]
fn raw_items_wait_for_the_app_and_a_pdf_waits_for_its_record() {
    let env = env();
    let ris = "TY  - JOUR\nTI  - Dynamic capabilities\nER  - \n";
    let collection = env
        .engine
        .lock()
        .unwrap()
        .create_collection(&env.lib, None, "Captured sources")
        .unwrap()
        .id;
    let body = json!({
        "sessionID": "job-1",
        "uri": "https://search.example.edu/results",
        "target": {"tags": ["batch", " batch ", "EBSCO"], "readingStage": "Unread", "note": "From my search", "collectionId": collection},
        "items": [{"key": "a1", "title": "Dynamic capabilities", "raw": {"format": "ris", "text": ris}, "sourceUrl": "https://x.example/a1"}],
    });
    let (code, json, events) = post_json(&env, "/connector/saveItems", body.clone());
    assert_eq!(code, 201);
    assert_eq!(json["items"][0]["status"], "pending");
    assert_eq!(events.len(), 1);
    assert_eq!(events[0].name, "folio://connector-items");
    assert_eq!(events[0].payload["items"][0]["text"], ris);
    assert_eq!(
        events[0].payload["target"]["tags"],
        json!(["batch", "EBSCO"])
    );
    assert_eq!(events[0].payload["target"]["collectionId"], collection);

    // Sent again (the extension resumed after a restart): no second event, same status.
    let (_, again, events) = post_json(&env, "/connector/saveItems", body);
    assert_eq!(again["items"][0]["status"], "pending");
    assert!(events.is_empty());

    // The PDF arrives before the app has made the record: it waits.
    let (code, json, _) = post_pdf(&env, json!({"sessionID": "job-1", "itemKey": "a1"}), PDF);
    assert_eq!(code, 202, "{json}");
    assert_eq!(json["pdf"], "waiting");

    // The app makes the record and binds it: the waiting PDF is attached.
    let doc = {
        let mut engine = env.engine.lock().unwrap();
        engine
            .create_vanilla_reference(&env.lib, "Dynamic capabilities", "", None, "", None, "")
            .unwrap()
    };
    let progress = {
        let mut hub = env.hub.lock().unwrap();
        let mut engine = env.engine.lock().unwrap();
        hub.bind(
            &mut engine,
            "job-1",
            &[Binding {
                key: "a1".into(),
                doc_id: Some(doc.id.clone()),
                status: "saved".into(),
                message: None,
            }],
        )
        .unwrap()
    };
    assert_eq!(progress["items"][0]["status"], "saved");
    assert_eq!(progress["items"][0]["pdf"], "attached");
    let stored = env
        .engine
        .lock()
        .unwrap()
        .store()
        .get_document(&doc.id)
        .unwrap()
        .unwrap();
    assert!(stored.content_blake3.is_some());

    // Progress reports the same.
    let (code, json, _) = post_json(
        &env,
        "/connector/sessionProgress",
        json!({"sessionID": "job-1"}),
    );
    assert_eq!(code, 200);
    assert_eq!(json["items"][0]["docId"], doc.id);
    assert_eq!(json["target"]["note"], "From my search");
}

#[test]
fn structured_items_save_at_once_and_take_a_later_pdf() {
    let env = env();
    let (code, json, events) = post_json(
        &env,
        "/connector/saveItems",
        json!({"sessionID": "s2", "items": [{"key": "k", "title": "Absorptive capacity", "DOI": "10.2307/2393553", "date": "1990"}]}),
    );
    assert_eq!(code, 201);
    assert_eq!(json["items"][0]["status"], "saved");
    let doc = json["items"][0]["docId"].as_str().unwrap().to_string();
    assert_eq!(events[0].name, "folio://capture-received");
    assert_eq!(events[0].payload["sessionId"], "s2");

    let (code, json, events) = post_pdf(&env, json!({"sessionID": "s2", "itemKey": "k"}), PDF);
    assert_eq!(code, 201, "{json}");
    assert_eq!(events[0].name, "folio://connector-attachment");
    assert_eq!(events[0].payload["docId"], doc);
    // A second upload of the same PDF is not attached twice.
    let (code, json, _) = post_pdf(&env, json!({"sessionID": "s2", "itemKey": "k"}), PDF);
    assert_eq!((code, json["pdf"].as_str()), (200, Some("attached")));

    // The same work in a new session is found by DOI and not saved again.
    let (_, json, events) = post_json(
        &env,
        "/connector/saveItems",
        json!({"sessionID": "s3", "items": [{"key": "k", "title": "Other title", "DOI": "https://doi.org/10.2307/2393553"}]}),
    );
    assert_eq!(json["items"][0]["status"], "duplicate");
    assert_eq!(json["items"][0]["docId"], doc);
    assert!(events.is_empty());
}

#[test]
fn attachments_are_checked_before_anything_is_stored() {
    let env = env();
    post_json(
        &env,
        "/connector/saveItems",
        json!({"sessionID": "s", "items": [{"key": "k", "title": "A paper title here"}]}),
    );
    // Not a PDF (a sign-in page).
    let (code, json, _) = post_pdf(
        &env,
        json!({"sessionID": "s", "itemKey": "k"}),
        b"<html>Sign in</html>",
    );
    assert_eq!((code, json["error"].as_str()), (400, Some("NOT_A_PDF")));
    // No metadata header.
    let (code, json, _) = call(
        &env,
        "POST",
        "/connector/saveAttachment",
        &format!(
            "X-Folio-Connector: 1\r\nX-Folio-Token: {TOKEN}\r\nContent-Type: application/pdf\r\n"
        ),
        PDF,
    );
    assert_eq!(
        (code, json["error"].as_str()),
        (400, Some("METADATA_NOT_PROVIDED"))
    );
    // Unknown session and unknown item.
    let (code, json, _) = post_pdf(&env, json!({"sessionID": "nope", "itemKey": "k"}), PDF);
    assert_eq!(
        (code, json["error"].as_str()),
        (400, Some("SESSION_NOT_FOUND"))
    );
    let (code, json, _) = post_pdf(&env, json!({"sessionID": "s", "itemKey": "zz"}), PDF);
    assert_eq!(
        (code, json["error"].as_str()),
        (400, Some("ITEM_NOT_FOUND"))
    );
    // Without the token nothing is read.
    let (code, _, _) = call(
        &env,
        "POST",
        "/connector/saveAttachment?sessionID=s",
        "X-Folio-Connector: 1\r\nContent-Type: application/pdf\r\nX-Metadata: {}\r\n",
        PDF,
    );
    assert_eq!(code, 401);
    // Wrong content type.
    let (code, _, _) = call(
        &env,
        "POST",
        "/connector/saveAttachment",
        &format!("X-Folio-Connector: 1\r\nX-Folio-Token: {TOKEN}\r\nContent-Type: text/html\r\n"),
        PDF,
    );
    assert_eq!(code, 400);
    // Too large: refused from the header alone.
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = listener.local_addr().unwrap();
    let client = std::thread::spawn(move || {
        let mut s = std::net::TcpStream::connect(addr).unwrap();
        let req = format!(
            "POST /connector/saveAttachment HTTP/1.1\r\nX-Folio-Connector: 1\r\nX-Folio-Token: {TOKEN}\r\nContent-Type: application/pdf\r\nContent-Length: {}\r\n\r\n",
            37 * 1024 * 1024
        );
        let _ = s.write_all(req.as_bytes());
        let mut resp = String::new();
        let _ = s.read_to_string(&mut resp);
        resp
    });
    let (stream, _) = listener.accept().unwrap();
    let mut backend = HubBackend::new(&env.hub, &env.engine, &env.lib);
    serve_connector_request(
        stream,
        &settings(),
        &mut backend,
        std::time::Duration::from_secs(3),
    )
    .unwrap();
    assert!(client.join().unwrap().starts_with("HTTP/1.1 413"));
}

#[test]
fn zotero_style_attachment_metadata_and_query_session_work() {
    let env = env();
    post_json(
        &env,
        "/connector/saveItems",
        json!({"sessionID": "zs", "items": [{"id": "AbC12345", "title": "Zotero saved title"}]}),
    );
    let (code, _, _) = call(
        &env,
        "POST",
        "/connector/saveAttachment?sessionID=zs",
        "X-Zotero-Connector-API-Version: 3\r\nContent-Type: application/pdf\r\nX-Metadata: {\"id\":\"att1\",\"parentItemID\":\"AbC12345\",\"title\":\"Full Text PDF\"}\r\n",
        PDF,
    );
    assert_eq!(code, 201);
    let (code, json, _) = call(
        &env,
        "POST",
        "/connector/getSelectedCollection",
        "X-Zotero-Connector-API-Version: 3\r\nContent-Type: application/json\r\n",
        b"{}",
    );
    assert_eq!(code, 200);
    assert_eq!(json["filesEditable"], true);
}

#[test]
fn update_session_retargets_saved_items_and_reports_the_old_target() {
    let env = env();
    post_json(
        &env,
        "/connector/saveItems",
        json!({"sessionID": "u", "target": {"tags": ["old"], "readingStage": "Unread"}, "items": [{"key": "1", "title": "A saved paper title"}]}),
    );
    let (code, json, events) = post_json(
        &env,
        "/connector/updateSession",
        json!({"sessionID": "u", "target": {"tags": ["new", "topic"], "readingStage": "Reading"}}),
    );
    assert_eq!(code, 200);
    assert_eq!(json["target"]["tags"], json!(["new", "topic"]));
    let ev = &events[0];
    assert_eq!(ev.name, "folio://connector-session-updated");
    assert_eq!(ev.payload["previous"]["tags"], json!(["old"]));
    assert_eq!(ev.payload["docIds"].as_array().unwrap().len(), 1);
    // Zotero shape: comma-separated tags at the top level keep the stage.
    let col = env
        .engine
        .lock()
        .unwrap()
        .create_collection(&env.lib, None, "Folder")
        .unwrap();
    let (_, json, _) = post_json(
        &env,
        "/connector/updateSession",
        json!({"sessionID": "u", "target": format!("C{}", col.id), "tags": "x, y"}),
    );
    assert_eq!(json["target"]["tags"], json!(["x", "y"]));
    assert_eq!(json["target"]["readingStage"], "Reading");
    let (code, _, _) = post_json(
        &env,
        "/connector/updateSession",
        json!({"sessionID": "missing"}),
    );
    assert_eq!(code, 400);
}

#[test]
fn check_existing_matches_doi_then_title_and_year() {
    let env = env();
    {
        let mut engine = env.engine.lock().unwrap();
        engine
            .create_vanilla_reference(
                &env.lib,
                "The Knowledge-Based View of the Firm",
                "Grant, R",
                Some(1996),
                "SMJ",
                Some("10.1002/smj.4250171110".into()),
                "",
            )
            .unwrap();
    }
    let (code, json, _) = post_json(
        &env,
        "/connector/checkExisting",
        json!({"items": [
            {"key": "a", "doi": "10.1002/SMJ.4250171110"},
            {"key": "b", "title": "the knowledge based view of the firm!", "year": 1996},
            {"key": "c", "title": "The knowledge-based view of the firm", "year": 2001},
            {"key": "d", "title": "Something else entirely"}
        ]}),
    );
    assert_eq!(code, 200);
    let found: Vec<(String, String)> = json["existing"]
        .as_array()
        .unwrap()
        .iter()
        .map(|e| {
            (
                e["key"].as_str().unwrap().into(),
                e["match"].as_str().unwrap().into(),
            )
        })
        .collect();
    assert_eq!(
        found,
        vec![("a".into(), "doi".into()), ("b".into(), "title".into())]
    );
}

#[test]
fn proxy_rules_are_validated_saved_and_reloaded() {
    let env = env();
    let (code, json, events) = post_json(
        &env,
        "/connector/proxies",
        json!({"proxies": [
            {"kind": "ezproxy", "proxyHost": "EZproxy.Univ.edu", "hyphens": true, "loginPrefix": "https://ezproxy.univ.edu/login?url=", "hosts": ["www.jstor.org", "bad host"]},
            {"kind": "ezproxy", "proxyHost": "evil.example", "loginPrefix": "https://other.example/login?url="},
            {"kind": "socks", "proxyHost": "x.example"},
            {"kind": "openathens", "proxyHost": "go.openathens.net", "loginPrefix": "https://go.openathens.net/redirector/univ.edu?url="}
        ]}),
    );
    assert_eq!(code, 200);
    let list = json["proxies"].as_array().unwrap();
    assert_eq!(list.len(), 2);
    assert_eq!(list[0]["proxyHost"], "ezproxy.univ.edu");
    assert_eq!(list[0]["hosts"], json!(["www.jstor.org"]));
    assert_eq!(events[0].name, "folio://connector-proxies");
    let (code, json, _) = call(
        &env,
        "GET",
        "/connector/proxies",
        &format!("X-Folio-Connector: 1\r\nX-Folio-Token: {TOKEN}\r\n"),
        b"",
    );
    assert_eq!(code, 200);
    assert_eq!(json["proxies"].as_array().unwrap().len(), 2);
    let reloaded = ConnectorHub::new(env._dir.path());
    assert_eq!(reloaded.proxies().len(), 2);
}

#[test]
fn raw_records_with_unknown_formats_fail_and_sessions_expire() {
    let env = env();
    let (_, json, events) = post_json(
        &env,
        "/connector/saveItems",
        json!({"sessionID": "f", "items": [{"key": "x", "raw": {"format": "exe", "text": "MZ"}}, {"key": "y", "raw": {"format": "ris", "text": "  "}}]}),
    );
    assert_eq!(json["items"][0]["status"], "failed");
    assert_eq!(json["items"][1]["status"], "failed");
    assert!(events.is_empty());
    let mut hub = env.hub.lock().unwrap();
    assert!(hub.session("f").is_some());
    hub.expire(now_ms() + SESSION_IDLE_MS + 1);
    assert!(hub.session("f").is_none());
}

#[test]
fn normalizers_ignore_case_punctuation_and_resolver_prefixes() {
    assert_eq!(normalize_doi("https://dx.doi.org/10.1/ABC."), "10.1/abc");
    assert_eq!(normalize_doi("doi:10.5/x"), "10.5/x");
    assert_eq!(normalize_doi("not a doi"), "");
    assert_eq!(
        normalize_title("  The  Firm: a (re)view! "),
        "the firm a re view"
    );
}

fn get_json(env: &Env, path: &str) -> (u16, Value) {
    let (code, json, _) = call(
        env,
        "GET",
        path,
        &format!("X-Folio-Connector: 1\r\nX-Folio-Token: {TOKEN}\r\n"),
        b"",
    );
    (code, json)
}

#[test]
fn collections_endpoint_lists_the_tree_and_the_selected_collection() {
    let env = env();
    let (thesis, ch1, gone) = {
        let mut e = env.engine.lock().unwrap();
        let thesis = e.create_collection(&env.lib, None, "Thesis").unwrap();
        let ch1 = e
            .create_collection(&env.lib, Some(&thesis.id), "Chapter 1")
            .unwrap();
        let gone = e.create_collection(&env.lib, None, "Old").unwrap();
        e.trash_collection(&gone.id).unwrap();
        (thesis.id, ch1.id, gone.id)
    };
    // No token: refused like every other endpoint.
    let (code, _, _) = call(
        &env,
        "GET",
        "/connector/collections",
        "X-Folio-Connector: 1\r\n",
        b"",
    );
    assert_eq!(code, 401);

    let (code, json) = get_json(&env, "/connector/collections");
    assert_eq!(code, 200);
    let list = json["collections"].as_array().unwrap();
    assert_eq!(list.len(), 2, "trashed collections are not offered");
    assert_eq!(list[0]["id"], thesis.as_str());
    assert_eq!(list[1]["id"], ch1.as_str());
    assert_eq!(list[1]["level"], 1);
    assert_eq!(list[1]["parentId"], thesis.as_str());
    assert!(json["selectedId"].is_null());

    env.hub
        .lock()
        .unwrap()
        .set_library_hints(Some(ch1.clone()), vec![]);
    let (_, json) = get_json(&env, "/connector/collections");
    assert_eq!(json["selectedId"], ch1.as_str());
    // A selection that is no longer a live collection is not reported.
    env.hub
        .lock()
        .unwrap()
        .set_library_hints(Some(gone.clone()), vec![]);
    let (_, json) = get_json(&env, "/connector/collections");
    assert!(json["selectedId"].is_null());

    // Zotero's getSelectedCollection names the selection and offers every collection.
    env.hub
        .lock()
        .unwrap()
        .set_library_hints(Some(thesis.clone()), vec![]);
    let (code, json, _) = post_json(&env, "/connector/getSelectedCollection", json!({}));
    assert_eq!(code, 200);
    assert_eq!(json["id"], thesis.as_str());
    assert_eq!(json["name"], "Thesis");
    let targets = json["targets"].as_array().unwrap();
    assert_eq!(targets.len(), 3);
    assert_eq!(targets[2]["id"], format!("C{ch1}"));
}

#[test]
fn zotero_saves_default_to_the_selected_collection_and_retarget_by_zotero_id() {
    let env = env();
    let (old, new) = {
        let mut e = env.engine.lock().unwrap();
        let old = e.create_collection(&env.lib, None, "Topic A").unwrap();
        let new = e.create_collection(&env.lib, None, "Topic B").unwrap();
        (old.id, new.id)
    };
    env.hub
        .lock()
        .unwrap()
        .set_library_hints(Some(old.clone()), vec![]);
    let (code, body, events) = post_json(
        &env,
        "/connector/saveItems",
        json!({"sessionID": "zc", "items": [{"id": "z1", "title": "A paper saved by Zotero"}]}),
    );
    assert_eq!(code, 201);
    let doc_id = body["items"][0]["docId"].as_str().unwrap().to_string();
    assert_eq!(events[0].payload["target"]["collectionId"], old);
    let memberships = || {
        env.engine
            .lock()
            .unwrap()
            .store()
            .list_collection_memberships(&env.lib)
            .unwrap()
    };
    assert_eq!(memberships(), vec![(old.clone(), doc_id.clone())]);

    // A log failure must leave both the prior placement and the target available to retry.
    let op_log = {
        let engine = env.engine.lock().unwrap();
        engine.ops.ext_log_path(engine.clock.device_id())
    };
    let backup = op_log.with_extension("bak");
    std::fs::rename(&op_log, &backup).unwrap();
    std::fs::create_dir(&op_log).unwrap();
    let (code, _, events) = post_json(
        &env,
        "/connector/updateSession",
        json!({"sessionID": "zc", "target": {"collectionId": new}}),
    );
    assert_eq!(code, 409);
    assert!(events.is_empty());
    assert_eq!(memberships(), vec![(old.clone(), doc_id.clone())]);
    assert_eq!(
        env.hub
            .lock()
            .unwrap()
            .session("zc")
            .unwrap()
            .target
            .collection_id
            .as_deref(),
        Some(old.as_str())
    );
    std::fs::remove_dir(&op_log).unwrap();
    std::fs::rename(&backup, &op_log).unwrap();

    let (code, body, events) = post_json(
        &env,
        "/connector/updateSession",
        json!({"sessionID": "zc", "target": format!("C{new}"), "tags": "x"}),
    );
    assert_eq!(code, 200);
    assert_eq!(body["target"]["collectionId"], new);
    assert_eq!(events[0].payload["previous"]["collectionId"], old);
    assert_eq!(memberships(), vec![(new.clone(), doc_id.clone())]);

    // A stale destination leaves the committed target and both membership sets alone.
    env.engine.lock().unwrap().trash_collection(&old).unwrap();
    let (code, _, events) = post_json(
        &env,
        "/connector/updateSession",
        json!({"sessionID": "zc", "target": {"collectionId": old}}),
    );
    assert_eq!(code, 409);
    assert!(events.is_empty());
    assert_eq!(memberships(), vec![(new, doc_id)]);

    let (code, body, _) = post_json(
        &env,
        "/connector/updateSession",
        json!({"sessionID": "zc", "target": "L1"}),
    );
    assert_eq!(code, 200);
    assert!(body["target"]["collectionId"].is_null());
    assert!(memberships().is_empty());
}

#[test]
fn capture_uses_the_active_library_and_keeps_an_existing_batch_there_after_a_switch() {
    let env = env();
    let (working, active_col, default_col) = {
        let mut e = env.engine.lock().unwrap();
        let working = e.create_library("A second library", "").unwrap().id;
        let active_col = e.create_collection(&working, None, "Reading").unwrap().id;
        let default_col = e
            .create_collection(&env.lib, None, "Default folder")
            .unwrap()
            .id;
        (working, active_col, default_col)
    };
    {
        let mut hub = env.hub.lock().unwrap();
        hub.set_active_library(working.clone());
        hub.set_library_hints(Some(active_col.clone()), vec![]);
    }
    let (code, collections) = get_json(&env, "/connector/collections");
    assert_eq!(code, 200);
    assert_eq!(collections["selectedId"], active_col);
    assert_eq!(collections["collections"].as_array().unwrap().len(), 1);

    let (code, initial, _) = post_json(
        &env,
        "/connector/saveItems",
        json!({"sessionID": "active-batch", "items": [{"key": "p", "title": "First paper", "DOI": "10.1000/active"}]}),
    );
    assert_eq!(code, 201);
    let first = initial["items"][0]["docId"].as_str().unwrap().to_string();
    env.hub.lock().unwrap().set_active_library(env.lib.clone());
    let check = |session: Value| {
        post_json(
            &env,
            "/connector/checkExisting",
            json!({
                "sessionID": session, "items": [{"key": "x", "doi": "10.1000/active"}]
            }),
        )
        .1["existing"]
            .as_array()
            .unwrap()
            .len()
    };
    assert_eq!(check(Value::Null), 0);
    assert_eq!(check(json!("active-batch")), 1);

    let (code, second, events) = post_json(
        &env,
        "/connector/saveItems",
        json!({"sessionID": "active-batch", "items": [{"key": "q", "title": "Second paper"}]}),
    );
    assert_eq!(code, 201);
    assert_eq!(events[0].payload["libraryId"], working);
    let second = second["items"][0]["docId"].as_str().unwrap().to_string();
    let (code, body, events) = post_json(
        &env,
        "/connector/saveItems",
        json!({"sessionID": "active-batch", "items": [{"key": "raw", "title": "Third paper", "raw": {"format": "ris", "text": "TY  - JOUR\nTI  - Third paper\nER  - \n"}}]}),
    );
    assert_eq!(code, 201);
    assert_eq!(body["items"][0]["status"], "pending");
    assert_eq!(events[0].payload["libraryId"], working);
    {
        let mut hub = env.hub.lock().unwrap();
        let mut engine = env.engine.lock().unwrap();
        let made = engine
            .create_vanilla_reference(&working, "Third paper", "", None, "", None, "")
            .unwrap();
        let progress = hub
            .bind(
                &mut engine,
                "active-batch",
                &[Binding {
                    key: "raw".into(),
                    doc_id: Some(made.id),
                    status: "saved".into(),
                    message: None,
                }],
            )
            .unwrap();
        assert_eq!(progress["items"][2]["status"], "saved");
    }
    {
        let mut e = env.engine.lock().unwrap();
        assert_eq!(
            e.store().get_document(&first).unwrap().unwrap().library_id,
            working
        );
        assert_eq!(
            e.store().get_document(&second).unwrap().unwrap().library_id,
            working
        );
        assert!(
            e.set_collection_membership(&default_col, std::slice::from_ref(&first), true)
                .is_err()
        );
    }
    let (code, _, events) = post_json(
        &env,
        "/connector/updateSession",
        json!({"sessionID": "active-batch", "target": {"collectionId": default_col}}),
    );
    assert_eq!(code, 409);
    assert!(events.is_empty());
    let e = env.engine.lock().unwrap();
    assert_eq!(
        e.store()
            .list_collection_memberships(&working)
            .unwrap()
            .len(),
        3
    );
    assert!(
        e.store()
            .list_collection_memberships(&env.lib)
            .unwrap()
            .is_empty()
    );
}

#[test]
fn a_retarget_before_the_first_record_wins_over_an_in_flight_save() {
    let env = env();
    let selected = env
        .engine
        .lock()
        .unwrap()
        .create_collection(&env.lib, None, "New collection")
        .unwrap()
        .id;
    let (code, _, _) = post_json(
        &env,
        "/connector/updateSession",
        json!({"sessionID": "first-row", "target": {"collectionId": selected}}),
    );
    assert_eq!(code, 200);
    let (code, body, _) = post_json(
        &env,
        "/connector/saveItems",
        json!({"sessionID": "first-row", "target": {"tags": ["old"]}, "items": [{"key": "k", "title": "A paper"}]}),
    );
    assert_eq!(code, 201);
    let doc_id = body["items"][0]["docId"].as_str().unwrap();
    let engine = env.engine.lock().unwrap();
    assert_eq!(
        engine
            .store()
            .list_collection_memberships(&env.lib)
            .unwrap(),
        vec![(selected, doc_id.to_string())]
    );
}

#[test]
fn not_duplicate_records_do_not_match_by_title() {
    let env = env();
    let doc = env
        .engine
        .lock()
        .unwrap()
        .create_vanilla_reference(&env.lib, "Organizational learning", "", None, "", None, "")
        .unwrap()
        .id;
    let check = |env: &Env| {
        let (_, json, _) = post_json(
            env,
            "/connector/checkExisting",
            json!({"items": [{"key": "k", "title": "Organizational Learning"}]}),
        );
        json["existing"].as_array().unwrap().len()
    };
    assert_eq!(check(&env), 1);
    env.hub
        .lock()
        .unwrap()
        .set_library_hints(None, vec![doc.clone()]);
    assert_eq!(
        check(&env),
        0,
        "the user said this title is shared by different works"
    );
    let (_, json, _) = post_json(
        &env,
        "/connector/saveItems",
        json!({"sessionID": "nd", "target": {}, "items": [{"key": "n1", "title": "Organizational learning"}]}),
    );
    assert_eq!(json["items"][0]["status"], "saved");
}

#[test]
fn a_duplicate_without_a_file_takes_the_pdf_and_one_with_a_file_does_not() {
    let env = env();
    let (bare, with_file) = {
        let mut engine = env.engine.lock().unwrap();
        let bare = engine
            .create_vanilla_reference(
                &env.lib,
                "Bare record",
                "",
                None,
                "",
                Some("10.1/bare".into()),
                "",
            )
            .unwrap()
            .id;
        let full = engine
            .create_vanilla_reference(
                &env.lib,
                "Full record",
                "",
                None,
                "",
                Some("10.1/full".into()),
                "",
            )
            .unwrap()
            .id;
        engine
            .attach_bytes_to_vanilla_doc(&full, "f.pdf", b"%PDF-1.4 the old file")
            .unwrap();
        (bare, full)
    };
    let (_, json, _) = post_json(
        &env,
        "/connector/saveItems",
        json!({"sessionID": "d1", "items": [
            {"key": "b", "title": "Bare record", "DOI": "10.1/bare"},
            {"key": "f", "title": "Full record", "DOI": "10.1/full"},
        ]}),
    );
    assert_eq!(json["items"][0]["status"], "duplicate");
    assert_eq!(json["items"][0]["hasFile"], false);
    assert_eq!(json["items"][1]["hasFile"], true);

    // The missing PDF is attached to the record already in the library, and named later.
    let (code, json, events) = post_pdf(&env, json!({"sessionID": "d1", "itemKey": "b"}), PDF);
    assert_eq!(code, 201, "{json}");
    assert_eq!(events[0].name, "folio://connector-attachment");
    assert_eq!(events[0].payload["docId"], bare);
    // A record that has a file keeps it.
    let before = env
        .engine
        .lock()
        .unwrap()
        .store()
        .get_document(&with_file)
        .unwrap()
        .unwrap()
        .content_blake3;
    let (code, json, events) = post_pdf(&env, json!({"sessionID": "d1", "itemKey": "f"}), PDF);
    assert_eq!((code, json["pdf"].as_str()), (200, Some("skipped")));
    assert!(events.is_empty());
    let after = env
        .engine
        .lock()
        .unwrap()
        .store()
        .get_document(&with_file)
        .unwrap()
        .unwrap()
        .content_blake3;
    assert_eq!(before, after);
}

#[test]
fn bind_reports_attached_waiting_pdfs_as_events_and_fills_bare_duplicates() {
    let env = env();
    let ris = "TY  - JOUR\nTI  - Waiting\nER  - \n";
    post_json(
        &env,
        "/connector/saveItems",
        json!({"sessionID": "w1", "items": [
            {"key": "n", "title": "New", "raw": {"format": "ris", "text": ris}},
            {"key": "d", "title": "Dup", "raw": {"format": "ris", "text": ris}},
        ]}),
    );
    for (key, bytes) in [("n", PDF), ("d", b"%PDF-1.4 another file".as_slice())] {
        let (code, _, _) = post_pdf(&env, json!({"sessionID": "w1", "itemKey": key}), bytes);
        assert_eq!(code, 202);
    }
    let (fresh, dup) = {
        let mut engine = env.engine.lock().unwrap();
        (
            engine
                .create_vanilla_reference(&env.lib, "New", "", None, "", None, "")
                .unwrap()
                .id,
            engine
                .create_vanilla_reference(&env.lib, "Dup", "", None, "", None, "")
                .unwrap()
                .id,
        )
    };
    let (progress, events) = {
        let mut hub = env.hub.lock().unwrap();
        let mut engine = env.engine.lock().unwrap();
        hub.bind_with_events(
            &mut engine,
            "w1",
            &[
                Binding {
                    key: "n".into(),
                    doc_id: Some(fresh.clone()),
                    status: "saved".into(),
                    message: None,
                },
                Binding {
                    key: "d".into(),
                    doc_id: Some(dup.clone()),
                    status: "duplicate".into(),
                    message: None,
                },
            ],
        )
        .unwrap()
    };
    assert_eq!(progress["items"][0]["pdf"], "attached");
    assert_eq!(progress["items"][1]["pdf"], "attached");
    assert_eq!(progress["items"][1]["hasFile"], false);
    let ids: Vec<&str> = events
        .iter()
        .filter(|e| e.name == "folio://connector-attachment")
        .filter_map(|e| e.payload["docId"].as_str())
        .collect();
    assert_eq!(ids.len(), 2);
    assert!(ids.contains(&fresh.as_str()) && ids.contains(&dup.as_str()));
}

#[test]
fn zotero_mode_skips_the_token_only_on_the_zotero_connectors_own_endpoints() {
    let env = env();
    let zotero = "X-Zotero-Connector-API-Version: 3\r\nContent-Type: application/json\r\n";
    let json_body = |b: Value| b.to_string().into_bytes();
    // What the Zotero Connector calls works without the token while the opt-in is on.
    let (code, _, _) = call(
        &env,
        "POST",
        "/connector/saveItems",
        zotero,
        &json_body(json!({"sessionID": "z", "items": [{"id": "i", "title": "Saved by Zotero"}]})),
    );
    assert_eq!(code, 201);
    let (code, _, _) = call(
        &env,
        "POST",
        "/connector/getSelectedCollection",
        zotero,
        b"{}",
    );
    assert_eq!(code, 200);
    let (code, _, _) = call(
        &env,
        "POST",
        "/connector/updateSession",
        zotero,
        &json_body(json!({"sessionID": "z", "tags": ["x"]})),
    );
    assert_eq!(code, 200);
    // Folio's own endpoints still need the token.
    for (method, path, body) in [
        (
            "POST",
            "/connector/checkExisting",
            json_body(json!({"items": []})),
        ),
        (
            "POST",
            "/connector/sessionProgress",
            json_body(json!({"sessionID": "z"})),
        ),
        (
            "POST",
            "/connector/proxies",
            json_body(json!({"proxies": []})),
        ),
        (
            "POST",
            "/connector/saveSnapshot",
            json_body(json!({"html": "<p>x</p>", "url": "https://example.org/"})),
        ),
        ("GET", "/connector/proxies", Vec::new()),
        ("GET", "/connector/collections", Vec::new()),
    ] {
        let (code, _, events) = call(&env, method, path, zotero, &body);
        assert_eq!(code, 401, "{method} {path} without the token");
        assert!(events.is_empty());
    }
}
