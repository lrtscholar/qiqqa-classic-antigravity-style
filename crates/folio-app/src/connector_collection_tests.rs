//! Browser capture's collection and save-session integration over real connector requests.

use super::*;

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
fn reducing_a_collection_listing_to_the_reserved_batch_and_rejecting_an_expired_reservation() {
    let env = env();
    let (library_a_collection, library_b, library_b_collection) = {
        let mut engine = env.engine.lock().unwrap();
        let collection_a = engine
            .create_collection(&env.lib, None, "Library A")
            .unwrap();
        let library_b = engine.create_library("Second library", "").unwrap();
        let collection_b = engine
            .create_collection(&library_b.id, None, "Library B")
            .unwrap();
        (collection_a.id, library_b.id, collection_b.id)
    };
    let target = json!({ "collectionId": library_a_collection });
    let (status, reply, _) = post_json(
        &env,
        "/connector/reserveSession",
        json!({"sessionID":"reserved","target":target}),
    );
    assert_eq!(status, 200);
    assert_eq!(reply["sessionID"], "reserved");
    env.hub
        .lock()
        .unwrap()
        .set_active_library(library_b.clone());
    let (_, global) = get_json(&env, "/connector/collections");
    assert_eq!(global["collections"][0]["id"], library_b_collection);
    let (status, scoped) = get_json(&env, "/connector/collections?sessionID=reserved");
    assert_eq!(status, 200);
    assert_eq!(scoped["sessionID"], "reserved");
    assert_eq!(scoped["collections"][0]["id"], library_a_collection);

    // Reserving again is harmless after a window switch.
    let (_, reply, _) = post_json(
        &env,
        "/connector/reserveSession",
        json!({"sessionID":"reserved","target":{"collectionId":library_b_collection}}),
    );
    assert_eq!(reply["target"]["collectionId"], library_a_collection);
    let (status, reply, _) = post_json(
        &env,
        "/connector/saveItems",
        json!({
            "sessionID":"reserved",
            "reservedSession":true,
            "items":[{"key":"one","title":"A reserved paper"}]
        }),
    );
    assert_eq!(status, 201);
    let doc_id = reply["items"][0]["docId"].as_str().unwrap();
    assert_eq!(
        env.engine
            .lock()
            .unwrap()
            .store()
            .get_document(doc_id)
            .unwrap()
            .unwrap()
            .library_id,
        env.lib
    );

    let (status, reply, _) = post_json(
        &env,
        "/connector/saveItems",
        json!({
            "sessionID":"missing",
            "reservedSession":true,
            "items":[{"key":"one","title":"A paper from a session the app lost"}]
        }),
    );
    assert_eq!(status, 409);
    assert_eq!(reply["error"], "SESSION_NOT_FOUND");
    assert_eq!(
        get_json(&env, "/connector/collections?sessionID=missing").0,
        404
    );
    assert!(
        env.engine
            .lock()
            .unwrap()
            .store()
            .list_identity_rows(&library_b)
            .unwrap()
            .is_empty()
    );
}

#[test]
fn a_saved_record_reports_a_filing_failure_and_retrying_the_same_target_repairs_it() {
    let env = env();
    let (collection, log) = {
        let mut engine = env.engine.lock().unwrap();
        let collection = engine.create_collection(&env.lib, None, "Test").unwrap();
        (
            collection.id,
            engine.ops.ext_log_path(engine.clock.device_id()),
        )
    };
    env.hub
        .lock()
        .unwrap()
        .set_library_hints(Some(collection.clone()), vec![]);
    let backup = log.with_extension("bak");
    std::fs::rename(&log, &backup).unwrap();
    std::fs::create_dir(&log).unwrap();

    let (status, reply, _) = post_json(
        &env,
        "/connector/saveItems",
        json!({"sessionID":"filing-warning","items":[{"key":"one","title":"Saved record"}]}),
    );
    assert_eq!(status, 201);
    assert_eq!(reply["items"][0]["status"], "saved");
    assert!(reply["items"][0]["filingError"].is_string());
    let doc_id = reply["items"][0]["docId"].as_str().unwrap().to_owned();

    let (status, reply, events) = post_json(
        &env,
        "/connector/saveItems",
        json!({"items":[{"title":"A one-shot saved record"}]}),
    );
    assert_eq!(
        status, 201,
        "do not ask the user to retry a save that already succeeded"
    );
    assert_eq!(reply["saved"], 1);
    assert!(reply["filingError"].is_string());
    assert!(events[0].payload["filingError"].is_string());

    std::fs::remove_dir(&log).unwrap();
    std::fs::rename(&backup, &log).unwrap();
    let (status, reply, _) = post_json(
        &env,
        "/connector/updateSession",
        json!({"sessionID":"filing-warning","target":{"collectionId":collection}}),
    );
    assert_eq!(status, 200);
    assert!(reply["items"][0]["filingError"].is_null());
    let engine = env.engine.lock().unwrap();
    let memberships = engine
        .store()
        .list_collection_memberships(&env.lib)
        .unwrap();
    assert_eq!(memberships, vec![(collection, doc_id)]);
    assert_eq!(
        engine.store().list_identity_rows(&env.lib).unwrap().len(),
        2
    );
}
