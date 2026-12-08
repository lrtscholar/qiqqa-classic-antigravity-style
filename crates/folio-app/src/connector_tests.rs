//! Tests for the browser connector: origin/host checks, tokens, limits, deadlines and fuzzing.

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
    for (body, claimed_len, expect) in [("{not json", 9usize, "400"), ("", 49 * 1024 * 1024, "413")]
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
        let res =
            handle_browser_connector_stream_with(stream, &settings, |_| unreachable!()).unwrap();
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
                pdfs_attached: 0,
                pdfs_refused: 0,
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
                pdfs_attached: 0,
                pdfs_refused: 0,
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

#[test]
fn captured_pdfs_must_decode_to_a_real_pdf_within_the_limit() {
    use base64::Engine as _;
    let enc = |b: &[u8]| base64::engine::general_purpose::STANDARD.encode(b);
    assert!(decode_captured_pdf(&enc(b"%PDF-1.7\n%%EOF")).is_some());
    // An HTML login page served instead of the PDF is refused.
    assert!(decode_captured_pdf(&enc(b"<html>Please sign in</html>")).is_none());
    assert!(decode_captured_pdf("not base64 at all !!").is_none());
    let too_big = "A".repeat((MAX_CAPTURED_PDF / 3 + 10) * 4);
    assert!(decode_captured_pdf(&too_big).is_none());
}
