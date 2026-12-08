//! Unit and loopback tests for op-logs, pairing and LAN sync.

use super::*;
use folio_model::{DocKind, Document, TagKind};

#[test]
fn two_offline_devices_converge_without_conflicts() {
    let shared = tempfile::tempdir().unwrap();
    let ops = OpLogDir::open(shared.path()).unwrap();

    let mut clock_a = HlcClock::new("DEV_WIN");
    let mut clock_b = HlcClock::new("DEV_MAC");

    let mut doc = Document::new_minimal("lib1", DocKind::EpubReflow, "Original Title");
    let doc_id = doc.id.clone();

    // Device A adds document and tag while offline
    let dev_a = clock_a.device_id().to_string();
    ops.append_batch(
        &dev_a,
        &[
            OpLogEntry {
                hlc: clock_a.tick(),
                library_id: "lib1".into(),
                payload: OpPayload::UpsertDocument(Box::new(doc.clone())),
            },
            OpLogEntry {
                hlc: clock_a.tick(),
                library_id: "lib1".into(),
                payload: OpPayload::AddTag {
                    doc_id: doc_id.clone(),
                    name: "spaced-repetition".into(),
                    kind: TagKind::Manual,
                    score: 1.0,
                },
            },
        ],
    )
    .unwrap();

    // Device B concurrently updates title and adds a second tag
    doc.title = "Updated Title on Mac".into();
    let hlc_b1 = HlcTimestamp::new(now_ms() as u64 + 50, 0, "DEV_MAC");
    let hlc_b2 = HlcTimestamp::new(now_ms() as u64 + 50, 1, "DEV_MAC");
    ops.append_batch(
        clock_b.device_id(),
        &[
            OpLogEntry {
                hlc: hlc_b1,
                library_id: "lib1".into(),
                payload: OpPayload::UpsertDocument(Box::new(doc)),
            },
            OpLogEntry {
                hlc: hlc_b2,
                library_id: "lib1".into(),
                payload: OpPayload::AddTag {
                    doc_id: doc_id.clone(),
                    name: "fsrs".into(),
                    kind: TagKind::Manual,
                    score: 1.0,
                },
            },
        ],
    )
    .unwrap();

    // Both devices materialize independently into local SQLite caches
    let store_a = StudioStore::open_in_memory().unwrap();
    let store_b = StudioStore::open_in_memory().unwrap();
    let rep_a = replay_ops_into_store(&ops, &store_a, &mut clock_a).unwrap();
    let rep_b = replay_ops_into_store(&ops, &store_b, &mut clock_b).unwrap();

    assert_eq!(rep_a.ops_applied, 4);
    assert_eq!(rep_b.ops_applied, 4);

    let da = store_a.get_document(&doc_id).unwrap().unwrap();
    let db = store_b.get_document(&doc_id).unwrap().unwrap();
    assert_eq!(da.title, "Updated Title on Mac");
    assert_eq!(da.title, db.title);
    assert_eq!(store_a.list_document_tags(&doc_id).unwrap().len(), 2);
    assert_eq!(store_b.list_document_tags(&doc_id).unwrap().len(), 2);
}

#[test]
fn live_tcp_lan_sync_transfers_ops_and_verified_cas_blobs() {
    let dir_server = tempfile::tempdir().unwrap();
    let dir_client = tempfile::tempdir().unwrap();

    let srv_ops = OpLogDir::open(dir_server.path()).unwrap();
    let srv_cas = folio_store::BlobCas::open(dir_server.path()).unwrap();
    let (pdf_hash, _) = srv_cas
        .put_bytes(b"%PDF-1.7 live LAN sync verified payload", "pdf")
        .unwrap();

    let mut srv_clock = HlcClock::new("DEV_WIN_DESKTOP");
    let mut doc = Document::new_minimal("lib-lan", DocKind::Pdf, "LAN Synced Paper");
    doc.content_blake3 = Some(pdf_hash.clone());
    let doc_id = doc.id.clone();
    let sdev = srv_clock.device_id().to_string();
    srv_ops
        .append_batch(
            &sdev,
            &[OpLogEntry {
                hlc: srv_clock.tick(),
                library_id: "lib-lan".into(),
                payload: OpPayload::UpsertDocument(Box::new(doc)),
            }],
        )
        .unwrap();

    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = listener.local_addr().unwrap();
    let srv_root = dir_server.path().to_path_buf();
    let handle = std::thread::spawn(move || {
        let ops = OpLogDir::open(&srv_root).unwrap();
        let cas = folio_store::BlobCas::open(&srv_root).unwrap();
        serve_lan_sync_once(
            &listener,
            "lib-lan",
            "K7Q2-M9XP",
            "DEV_WIN_DESKTOP",
            &ops,
            &cas,
        )
        .unwrap()
    });

    let cli_ops = OpLogDir::open(dir_client.path()).unwrap();
    let cli_cas = folio_store::BlobCas::open(dir_client.path()).unwrap();
    let cli_store = StudioStore::open_in_memory().unwrap();
    let mut cli_clock = HlcClock::new("DEV_MAC_STUDIO");

    let summary = sync_with_lan_peer(
        addr,
        "lib-lan",
        "k7q2m9xp", // case and dashes do not matter
        &cli_ops,
        &cli_store,
        &cli_cas,
        &mut cli_clock,
        &[], // the PDF is found from the synced document record, not passed in
    )
    .unwrap();

    assert_eq!(handle.join().unwrap(), "DEV_MAC_STUDIO");
    assert_eq!(summary.remote_device_id, "DEV_WIN_DESKTOP");
    assert_eq!(summary.ops_applied, 1);
    assert_eq!(summary.blobs_transferred, 1);
    assert_eq!(
        cli_store.get_document(&doc_id).unwrap().unwrap().title,
        "LAN Synced Paper"
    );
    let bytes = cli_cas.get_verified(&pdf_hash, "pdf").unwrap();
    assert_eq!(bytes, b"%PDF-1.7 live LAN sync verified payload");
}

#[test]
fn lan_sync_refuses_wrong_pairing_code_and_other_libraries() {
    for (code, lib) in [("WRONG123", "lib-lan"), ("K7Q2M9XP", "lib-other")] {
        let dir_server = tempfile::tempdir().unwrap();
        let dir_client = tempfile::tempdir().unwrap();
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let srv_root = dir_server.path().to_path_buf();
        let handle = std::thread::spawn(move || {
            let ops = OpLogDir::open(&srv_root).unwrap();
            let cas = folio_store::BlobCas::open(&srv_root).unwrap();
            serve_lan_sync_once(&listener, "lib-lan", "K7Q2M9XP", "DEV_A", &ops, &cas)
        });
        let cli_ops = OpLogDir::open(dir_client.path()).unwrap();
        let cli_cas = folio_store::BlobCas::open(dir_client.path()).unwrap();
        let cli_store = StudioStore::open_in_memory().unwrap();
        let mut cli_clock = HlcClock::new("DEV_B");
        let res = sync_with_lan_peer(
            addr,
            lib,
            code,
            &cli_ops,
            &cli_store,
            &cli_cas,
            &mut cli_clock,
            &[],
        );
        assert!(
            res.is_err(),
            "client must not get data with code {code} / {lib}"
        );
        let server_err = handle.join().unwrap().unwrap_err();
        assert!(is_pairing_refusal(&server_err), "{server_err}");
    }
}

#[test]
fn pairing_codes_are_12_chars_and_differ() {
    let a = new_pairing_code();
    let b = new_pairing_code();
    assert_eq!(a.len(), 12);
    assert_ne!(a, b);
}

#[test]
fn listener_gives_up_on_a_silent_peer_within_the_io_timeout() {
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = listener.local_addr().unwrap();
    // Connects and then says nothing at all.
    let silent = std::thread::spawn(move || {
        let s = std::net::TcpStream::connect(addr).unwrap();
        std::thread::sleep(LAN_IO_TIMEOUT + std::time::Duration::from_secs(3));
        drop(s);
    });
    let (mut stream, _) = listener.accept().unwrap();
    let started = std::time::Instant::now();
    let res = lan_server_handshake(&mut stream, "lib-lan", "ABCDEFGHJKLM", "DEV_A");
    let err = res.expect_err("a silent peer must not complete the handshake");
    assert!(
        !is_pairing_refusal(&err),
        "a silent peer is not a pairing attempt: {err}"
    );
    let waited = started.elapsed();
    assert!(
        waited <= LAN_IO_TIMEOUT + std::time::Duration::from_secs(2),
        "waited {waited:?}"
    );
    silent.join().unwrap();
}

#[test]
fn puller_rejects_a_listener_that_does_not_know_the_code() {
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = listener.local_addr().unwrap();
    let handle = std::thread::spawn(move || {
        let (mut s, _) = listener.accept().unwrap();
        write_framed_msg(
            &mut s,
            &LanSyncMessage::Challenge {
                nonce: "00".repeat(32),
                key: new_ephemeral_key().1,
                // A real SPAKE2 message, but made with a code the impostor guessed.
                spake: listener_spake_msg("WRONGCODE123").1,
            },
        )
        .unwrap();
        let _ = read_framed_msg(&mut s, LAN_DATA_FRAME_LIMIT);
        let _ = write_framed_msg(
            &mut s,
            &LanSyncMessage::Hello {
                library_id: "lib-lan".into(),
                device_id: "IMPOSTOR".into(),
                watermarks: Vec::new(),
                proof: String::new(),
                key: String::new(),
                spake: String::new(),
                ext_watermarks: None,
            },
        );
    });
    let dir = tempfile::tempdir().unwrap();
    let ops = OpLogDir::open(dir.path()).unwrap();
    let cas = folio_store::BlobCas::open(dir.path()).unwrap();
    let store = StudioStore::open_in_memory().unwrap();
    let mut clock = HlcClock::new("DEV_B");
    let res = sync_with_lan_peer(
        addr,
        "lib-lan",
        "ABCDEFGHJKLM",
        &ops,
        &store,
        &cas,
        &mut clock,
        &[],
    );
    assert!(res.is_err());
    assert!(ops.list_device_logs().unwrap().is_empty());
    handle.join().unwrap();
}

// ---- Hostile-peer, limit and fuzz tests -------------------------------------------------

fn listener_spake_msg(code: &str) -> (spake2::Spake2<spake2::Ed25519Group>, String) {
    let (state, msg) = spake2::Spake2::<spake2::Ed25519Group>::start_b(
        &spake_password(code),
        &spake2::Identity::new(SPAKE_PULLER),
        &spake2::Identity::new(SPAKE_LISTENER),
    );
    (state, to_hex(&msg))
}

#[test]
fn spake2_keys_match_only_for_the_same_code() {
    for (listener_code, puller_code, same) in [
        ("K7Q2M9XPABCD", "k7q2-m9xp-abcd", true),
        ("K7Q2M9XPABCD", "K7Q2M9XPABCE", false),
    ] {
        let (listener, listener_msg) = listener_spake_msg(listener_code);
        let (puller, puller_msg) = spake2::Spake2::<spake2::Ed25519Group>::start_a(
            &spake_password(puller_code),
            &spake2::Identity::new(SPAKE_PULLER),
            &spake2::Identity::new(SPAKE_LISTENER),
        );
        let a = finish_spake(listener, &to_hex(&puller_msg)).unwrap();
        let b = finish_spake(puller, &listener_msg).unwrap();
        assert_eq!(a == b, same, "{listener_code} vs {puller_code}");
    }
    // The wire never carries anything derived from the code alone.
    let (_, msg1) = listener_spake_msg(CODE);
    let (_, msg2) = listener_spake_msg(CODE);
    assert_ne!(msg1, msg2, "SPAKE2 messages are randomised per session");
    assert!(from_hex("zz").is_none() && from_hex("abc").is_none());
    assert_eq!(from_hex("00ff").unwrap(), vec![0, 255]);
}

const CODE: &str = "K7Q2M9XPABCD";

/// Tiny deterministic generator, so fuzz failures can be replayed.
struct XorShift(u64);
impl XorShift {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }
    fn bytes(&mut self, n: usize) -> Vec<u8> {
        (0..n).map(|_| self.next() as u8).collect()
    }
}

fn client_parts() -> (
    tempfile::TempDir,
    OpLogDir,
    folio_store::BlobCas,
    StudioStore,
) {
    let dir = tempfile::tempdir().unwrap();
    let ops = OpLogDir::open(dir.path()).unwrap();
    let cas = folio_store::BlobCas::open(dir.path()).unwrap();
    (dir, ops, cas, StudioStore::open_in_memory().unwrap())
}

/// Runs `script` as a listener that knows the pairing code (so the puller trusts it) but
/// then misbehaves. Returns the puller's result.
fn sync_against_fake_listener<F>(script: F) -> (Result<LanSyncSummary>, tempfile::TempDir)
where
    F: FnOnce(&mut SecureChannel) + Send + 'static,
{
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = listener.local_addr().unwrap();
    let server = std::thread::spawn(move || {
        let (mut stream, _) = listener.accept().unwrap();
        let hello = lan_server_handshake(&mut stream, "lib-lan", CODE, "DEV_EVIL").unwrap();
        let mut ch = SecureChannel::new(
            DeadlineIo::new(&stream, LAN_SESSION_LIMIT),
            &hello.send_key,
            &hello.recv_key,
        );
        script(&mut ch);
    });
    let (dir, ops, cas, store) = client_parts();
    let mut clock = HlcClock::new("DEV_B");
    let res = sync_with_lan_peer(addr, "lib-lan", CODE, &ops, &store, &cas, &mut clock, &[]);
    server.join().unwrap();
    (res, dir)
}

/// One valid op-log frame holding a PDF document whose file has `content_hash`.
fn op_frame_with_pdf(content_hash: &str) -> Vec<u8> {
    let dir = tempfile::tempdir().unwrap();
    let ops = OpLogDir::open(dir.path()).unwrap();
    let mut clock = HlcClock::new("DEV_EVIL");
    let mut doc = Document::new_minimal("lib-lan", DocKind::Pdf, "Bait");
    doc.content_blake3 = Some(content_hash.to_string());
    ops.append_batch(
        "DEV_EVIL",
        &[OpLogEntry {
            hlc: clock.tick(),
            library_id: "lib-lan".into(),
            payload: OpPayload::UpsertDocument(Box::new(doc)),
        }],
    )
    .unwrap();
    fs::read(ops.device_log_path("DEV_EVIL")).unwrap()
}

fn files_under(root: &Path) -> Vec<PathBuf> {
    let mut out = Vec::new();
    let mut stack = vec![root.to_path_buf()];
    while let Some(d) = stack.pop() {
        for e in fs::read_dir(&d).unwrap().flatten() {
            let p = e.path();
            if p.is_dir() {
                stack.push(p);
            } else {
                out.push(p);
            }
        }
    }
    out
}

#[test]
fn pre_pairing_frames_over_64_kb_are_refused_without_reading_them() {
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = listener.local_addr().unwrap();
    let client = std::thread::spawn(move || {
        let mut s = std::net::TcpStream::connect(addr).unwrap();
        let _ = read_framed_msg(&mut s, LAN_HANDSHAKE_FRAME_LIMIT);
        // Claims a 60 MB Hello and sends nothing else.
        s.write_all(&(60u32 * 1024 * 1024).to_le_bytes()).unwrap();
        std::thread::sleep(std::time::Duration::from_millis(500));
    });
    let (mut stream, _) = listener.accept().unwrap();
    let started = std::time::Instant::now();
    let err = lan_server_handshake(&mut stream, "lib-lan", CODE, "DEV_A").unwrap_err();
    assert!(started.elapsed() < std::time::Duration::from_secs(2));
    assert!(!is_pairing_refusal(&err), "{err}");
    assert!(err.to_string().contains("limit"), "{err}");
    client.join().unwrap();
}

#[test]
fn a_peer_that_trickles_its_hello_is_cut_off_at_the_handshake_deadline() {
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = listener.local_addr().unwrap();
    let client = std::thread::spawn(move || {
        let mut s = std::net::TcpStream::connect(addr).unwrap();
        let _ = read_framed_msg(&mut s, LAN_HANDSHAKE_FRAME_LIMIT);
        let _ = s.write_all(&1000u32.to_le_bytes());
        // One byte every 300 ms: every read succeeds, so only the deadline stops it.
        for _ in 0..40 {
            if s.write_all(b" ").is_err() {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(300));
        }
    });
    let (mut stream, _) = listener.accept().unwrap();
    let started = std::time::Instant::now();
    let err = handshake_within(
        &mut stream,
        "lib-lan",
        CODE,
        "DEV_A",
        std::time::Duration::from_secs(2),
    )
    .unwrap_err();
    assert!(started.elapsed() < std::time::Duration::from_secs(4));
    assert!(!is_pairing_refusal(&err), "{err}");
    let _ = client.join();
}

#[test]
fn a_hello_replayed_into_a_new_session_is_refused() {
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = listener.local_addr().unwrap();
    let server = std::thread::spawn(move || {
        (0..2)
            .map(|_| {
                let (mut s, _) = listener.accept().unwrap();
                lan_server_handshake(&mut s, "lib-lan", CODE, "DEV_A")
            })
            .collect::<Vec<_>>()
    });
    // Session 1: a genuine puller's Hello, recorded by an eavesdropper and never delivered.
    let mut first = std::net::TcpStream::connect(addr).unwrap();
    let LanSyncMessage::Challenge { nonce, key, spake } =
        read_framed_msg(&mut first, LAN_HANDSHAKE_FRAME_LIMIT).unwrap()
    else {
        panic!("expected a challenge")
    };
    let (_, puller_key) = new_ephemeral_key();
    let (state, puller_spake) = spake2::Spake2::<spake2::Ed25519Group>::start_a(
        &spake_password(CODE),
        &spake2::Identity::new(SPAKE_PULLER),
        &spake2::Identity::new(SPAKE_LISTENER),
    );
    let puller_spake = to_hex(&puller_spake);
    let t = Transcript {
        pake_key: finish_spake(state, &spake).unwrap(),
        nonce: &nonce,
        library_id: "lib-lan",
        listener_key: &key,
        puller_key: &puller_key,
        listener_spake: &spake,
        puller_spake: &puller_spake,
    };
    let recorded = LanSyncMessage::Hello {
        library_id: "lib-lan".into(),
        device_id: "DEV_B".into(),
        watermarks: Vec::new(),
        proof: t.proof("puller", "DEV_B"),
        key: puller_key,
        spake: puller_spake,
        ext_watermarks: None,
    };
    drop(first);
    // Session 2: the attacker replays it against a fresh challenge.
    let mut second = std::net::TcpStream::connect(addr).unwrap();
    let _ = read_framed_msg(&mut second, LAN_HANDSHAKE_FRAME_LIMIT).unwrap();
    write_framed_msg(&mut second, &recorded).unwrap();
    let results = server.join().unwrap();
    let replay_err = results[1].as_ref().unwrap_err();
    assert!(is_pairing_refusal(replay_err), "{replay_err}");
}

#[test]
fn puller_refuses_a_weak_or_missing_session_key() {
    for key in [String::new(), "00".repeat(32), "zz".into()] {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let server = std::thread::spawn(move || {
            let (mut s, _) = listener.accept().unwrap();
            write_framed_msg(
                &mut s,
                &LanSyncMessage::Challenge {
                    nonce: new_nonce(),
                    key,
                    spake: listener_spake_msg(CODE).1,
                },
            )
            .unwrap();
            // The puller must hang up without sending a Hello.
            read_framed_msg(&mut s, LAN_HANDSHAKE_FRAME_LIMIT).is_err()
        });
        let (_d, ops, cas, store) = client_parts();
        let mut clock = HlcClock::new("DEV_B");
        let res = sync_with_lan_peer(addr, "lib-lan", CODE, &ops, &store, &cas, &mut clock, &[]);
        assert!(is_pairing_refusal(&res.unwrap_err()));
        assert!(server.join().unwrap(), "no Hello may follow a weak key");
    }
}

/// Forwards bytes between a puller and a listener, recording (and optionally flipping a
/// byte of) everything the listener sends after `flip_after` bytes.
fn relay(
    upstream: std::net::SocketAddr,
    flip_at: Option<usize>,
) -> (std::net::SocketAddr, std::thread::JoinHandle<Vec<u8>>) {
    let front = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = front.local_addr().unwrap();
    let h = std::thread::spawn(move || {
        let (client, _) = front.accept().unwrap();
        let server = std::net::TcpStream::connect(upstream).unwrap();
        let (mut c_read, mut s_write) = (client.try_clone().unwrap(), server.try_clone().unwrap());
        let up = std::thread::spawn(move || {
            let _ = std::io::copy(&mut c_read, &mut s_write);
            let _ = s_write.shutdown(std::net::Shutdown::Write);
        });
        let (mut s_read, mut c_write) = (server, client);
        let mut seen = Vec::new();
        let mut buf = [0u8; 8192];
        loop {
            let n = match s_read.read(&mut buf) {
                Ok(0) | Err(_) => break,
                Ok(n) => n,
            };
            let start = seen.len();
            seen.extend_from_slice(&buf[..n]);
            if let Some(at) = flip_at
                && at >= start
                && at < start + n
            {
                buf[at - start] ^= 0x40;
            }
            if c_write.write_all(&buf[..n]).is_err() {
                break;
            }
        }
        let _ = c_write.shutdown(std::net::Shutdown::Both);
        let _ = up.join();
        seen
    });
    (addr, h)
}

fn listener_with_secret_pdf() -> (
    tempfile::TempDir,
    std::net::SocketAddr,
    std::thread::JoinHandle<Result<String>>,
) {
    let dir = tempfile::tempdir().unwrap();
    let ops = OpLogDir::open(dir.path()).unwrap();
    let cas = folio_store::BlobCas::open(dir.path()).unwrap();
    let (hash, _) = cas
        .put_bytes(b"%PDF-1.7 TOP-SECRET-MANUSCRIPT-BYTES", "pdf")
        .unwrap();
    let mut clock = HlcClock::new("DEV_A");
    let mut doc = Document::new_minimal("lib-lan", DocKind::Pdf, "Confidential Draft Title");
    doc.content_blake3 = Some(hash);
    ops.append_batch(
        "DEV_A",
        &[OpLogEntry {
            hlc: clock.tick(),
            library_id: "lib-lan".into(),
            payload: OpPayload::UpsertDocument(Box::new(doc)),
        }],
    )
    .unwrap();
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = listener.local_addr().unwrap();
    let root = dir.path().to_path_buf();
    let h = std::thread::spawn(move || {
        let ops = OpLogDir::open(&root).unwrap();
        let cas = folio_store::BlobCas::open(&root).unwrap();
        serve_lan_sync_once(&listener, "lib-lan", CODE, "DEV_A", &ops, &cas)
    });
    (dir, addr, h)
}

#[test]
fn an_eavesdropper_sees_no_library_data() {
    let (_srv, upstream, server) = listener_with_secret_pdf();
    let (addr, tap) = relay(upstream, None);
    let (_d, ops, cas, store) = client_parts();
    let mut clock = HlcClock::new("DEV_B");
    let summary =
        sync_with_lan_peer(addr, "lib-lan", CODE, &ops, &store, &cas, &mut clock, &[]).unwrap();
    assert_eq!(summary.blobs_transferred, 1);
    server.join().unwrap().unwrap();
    let wire = tap.join().unwrap();
    let find = |needle: &[u8]| wire.windows(needle.len()).any(|w| w == needle);
    assert!(!find(b"TOP-SECRET-MANUSCRIPT-BYTES"));
    // JSON spells byte arrays as numbers; the PDF magic would read "37,80,68,70".
    assert!(!find(b"37,80,68,70"));
    assert!(!find(b"BlobResponse"));
    assert!(!find(b"OpDelta"));
}

#[test]
fn a_tampered_frame_stops_the_sync_before_anything_is_stored() {
    // Find where the encrypted part starts, then flip one byte just after it.
    let (_srv, upstream, server) = listener_with_secret_pdf();
    let (addr, tap) = relay(upstream, None);
    let (_d, ops, cas, store) = client_parts();
    let mut clock = HlcClock::new("DEV_B");
    sync_with_lan_peer(addr, "lib-lan", CODE, &ops, &store, &cas, &mut clock, &[]).unwrap();
    server.join().unwrap().unwrap();
    let wire = tap.join().unwrap();
    // Challenge frame, then the listener's Hello frame, then ciphertext.
    let first = 4 + u32::from_le_bytes(wire[0..4].try_into().unwrap()) as usize;
    let second =
        first + 4 + u32::from_le_bytes(wire[first..first + 4].try_into().unwrap()) as usize;

    let (_srv2, upstream2, server2) = listener_with_secret_pdf();
    let (addr2, tap2) = relay(upstream2, Some(second + 20));
    let (dir, ops, cas, store) = client_parts();
    let mut clock = HlcClock::new("DEV_B");
    let err = sync_with_lan_peer(addr2, "lib-lan", CODE, &ops, &store, &cas, &mut clock, &[])
        .unwrap_err();
    assert!(err.to_string().contains("authentication"), "{err}");
    let _ = server2.join();
    let _ = tap2.join();
    assert!(
        files_under(dir.path())
            .iter()
            .all(|p| !p.to_string_lossy().contains("ops-DEV_A"))
    );
}

#[test]
fn a_listener_cannot_write_outside_the_ops_folder() {
    for evil in ["../escaped", "..\\escaped", "/tmp/escaped", "", ".hidden"] {
        let frame = op_frame_with_pdf(&"ab".repeat(32));
        let (res, dir) = sync_against_fake_listener(move |ch| {
            let _ = ch.send(&LanSyncMessage::OpDelta {
                device_id: evil.to_string(),
                from_offset: 0,
                compressed_chunk: frame,
                ext: false,
            });
            let _ = ch.send(&LanSyncMessage::Done);
        });
        assert!(res.is_err(), "device id {evil:?} must be refused");
        assert!(
            files_under(dir.path()).is_empty(),
            "{evil:?} wrote {:?}",
            files_under(dir.path())
        );
        assert!(!dir.path().join("escaped.zlog").exists());
    }
}

#[test]
fn a_damaged_op_chunk_is_never_appended() {
    let mut frame = op_frame_with_pdf(&"ab".repeat(32));
    let last = frame.len() - 1;
    frame[last] ^= 1;
    let (res, dir) = sync_against_fake_listener(move |ch| {
        let _ = ch.send(&LanSyncMessage::OpDelta {
            device_id: "DEV_EVIL".into(),
            from_offset: 0,
            compressed_chunk: frame,
            ext: false,
        });
        let _ = ch.send(&LanSyncMessage::Done);
    });
    assert!(matches!(res, Err(SyncError::CorruptFrame(_))));
    assert!(!dir.path().join("ops").join("ops-DEV_EVIL.zlog").exists());
}

#[test]
fn only_the_requested_blob_bytes_are_stored() {
    let real = b"%PDF-1.7 the real paper".to_vec();
    let hash = blake3::hash(&real).to_hex().to_string();
    // Wrong extension (a path), wrong hash label, and bytes that do not match the hash.
    let answers: Vec<(String, String, Vec<u8>)> = vec![
        (hash.clone(), "../../../../escaped".into(), real.clone()),
        ("00".repeat(32), "pdf".into(), real.clone()),
        (hash.clone(), "pdf".into(), b"MZ not the paper".to_vec()),
    ];
    for (resp_hash, resp_ext, bytes) in answers {
        let frame = op_frame_with_pdf(&hash);
        let (res, dir) = sync_against_fake_listener(move |ch| {
            ch.send(&LanSyncMessage::OpDelta {
                device_id: "DEV_EVIL".into(),
                from_offset: 0,
                compressed_chunk: frame,
                ext: false,
            })
            .unwrap();
            ch.send(&LanSyncMessage::Done).unwrap();
            if let Ok(LanSyncMessage::BlobRequest { .. }) = ch.recv(LAN_HANDSHAKE_FRAME_LIMIT) {
                ch.send(&LanSyncMessage::BlobResponse {
                    blake3: resp_hash,
                    ext: resp_ext,
                    bytes,
                })
                .unwrap();
            }
            let _ = ch.recv(LAN_HANDSHAKE_FRAME_LIMIT);
        });
        let summary = res.unwrap();
        assert_eq!(summary.ops_applied, 1);
        assert_eq!(summary.blobs_transferred, 0);
        let stored: Vec<_> = files_under(dir.path())
            .into_iter()
            .filter(|p| !p.to_string_lossy().contains("ops-DEV_EVIL"))
            .collect();
        assert!(stored.is_empty(), "stored {stored:?}");
    }
}

#[test]
fn a_missing_blob_is_answered_instead_of_stalling_the_puller() {
    let dir = tempfile::tempdir().unwrap();
    let ops = OpLogDir::open(dir.path()).unwrap();
    fs::write(
        ops.device_log_path("DEV_A"),
        op_frame_with_pdf(&"cd".repeat(32)),
    )
    .unwrap();
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = listener.local_addr().unwrap();
    let root = dir.path().to_path_buf();
    let server = std::thread::spawn(move || {
        let ops = OpLogDir::open(&root).unwrap();
        let cas = folio_store::BlobCas::open(&root).unwrap();
        serve_lan_sync_once(&listener, "lib-lan", CODE, "DEV_A", &ops, &cas)
    });
    let (_d, ops, cas, store) = client_parts();
    let mut clock = HlcClock::new("DEV_B");
    let started = std::time::Instant::now();
    let summary =
        sync_with_lan_peer(addr, "lib-lan", CODE, &ops, &store, &cas, &mut clock, &[]).unwrap();
    assert!(started.elapsed() < LAN_IO_TIMEOUT);
    assert_eq!((summary.ops_applied, summary.blobs_transferred), (1, 0));
    server.join().unwrap().unwrap();
}

#[test]
fn large_logs_go_out_in_whole_frame_chunks() {
    let dir = tempfile::tempdir().unwrap();
    let ops = OpLogDir::open(dir.path()).unwrap();
    let mut clock = HlcClock::new("DEV_A");
    for i in 0..20 {
        let doc = Document::new_minimal("lib-lan", DocKind::Vanilla, format!("Paper {i}"));
        ops.append_batch(
            "DEV_A",
            &[OpLogEntry {
                hlc: clock.tick(),
                library_id: "lib-lan".into(),
                payload: OpPayload::UpsertDocument(Box::new(doc)),
            }],
        )
        .unwrap();
    }
    let raw = fs::read(ops.device_log_path("DEV_A")).unwrap();
    let mut with_partial = raw.clone();
    with_partial.extend_from_slice(&[9, 0, 0, 0, 1, 2]);
    let (runs, valid, corrupt) = whole_frames(&with_partial, 300);
    assert!(!corrupt);
    assert_eq!(valid, raw.len(), "a partial trailing frame is left out");
    assert!(runs.len() > 1, "small target must split the tail");
    assert_eq!(runs.concat(), raw);
    for run in &runs {
        let (_, v, c) = whole_frames(run, usize::MAX);
        assert_eq!((v, c), (run.len(), false), "each run is whole frames");
    }
}

#[test]
fn device_ids_and_blob_keys_are_checked() {
    for ok in ["01JF8ZK3QW4Y5V6T7S8R9P0N1M", "DEV_WIN_DESKTOP", "a-b.c"] {
        assert!(is_valid_device_id(ok), "{ok}");
    }
    for bad in [
        "",
        ".",
        "..",
        "../x",
        "a/b",
        "a\\b",
        "C:x",
        "a b",
        &"x".repeat(129),
    ] {
        assert!(!is_valid_device_id(bad), "{bad}");
    }
    let h = "0a".repeat(32);
    assert!(is_valid_blob_key(&h, "pdf"));
    assert!(is_valid_blob_key(&h, "epub"));
    assert!(!is_valid_blob_key(&h.to_uppercase(), "pdf"));
    assert!(!is_valid_blob_key(&h, ""));
    assert!(!is_valid_blob_key(&h, "../pdf"));
    assert!(!is_valid_blob_key("../../etc/passwd", "pdf"));
}

#[test]
fn fuzz_listener_handshake_with_random_bytes() {
    let mut rng = XorShift(0x9E37_79B9_7F4A_7C15);
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = listener.local_addr().unwrap();
    let cases: Vec<Vec<u8>> = (0..150)
        .map(|i| {
            let mut b = Vec::new();
            match i % 3 {
                // Raw garbage.
                0 => {
                    let n = (rng.next() % 300) as usize;
                    b = rng.bytes(n);
                }
                // A plausible length prefix followed by garbage.
                1 => {
                    let n = (rng.next() % 2000) as u32;
                    b.extend_from_slice(&n.to_le_bytes());
                    b.extend(rng.bytes(n as usize));
                }
                // A Hello-shaped JSON frame with random field values.
                _ => {
                    let json = format!(
                        r#"{{"Hello":{{"library_id":"lib-lan","device_id":"{}","watermarks":[],"proof":"{}","key":"{}"}}}}"#,
                        ["DEV_B", "../x", ""][(rng.next() % 3) as usize],
                        blake3::hash(&rng.bytes(8)).to_hex(),
                        blake3::hash(&rng.bytes(8)).to_hex(),
                    );
                    b.extend_from_slice(&(json.len() as u32).to_le_bytes());
                    b.extend_from_slice(json.as_bytes());
                }
            }
            b
        })
        .collect();
    let n = cases.len();
    let client = std::thread::spawn(move || {
        for bytes in cases {
            let mut s = std::net::TcpStream::connect(addr).unwrap();
            let _ = s.write_all(&bytes);
            let _ = s.shutdown(std::net::Shutdown::Write);
            let mut sink = Vec::new();
            let _ = s.read_to_end(&mut sink);
        }
    });
    let started = std::time::Instant::now();
    for _ in 0..n {
        let (mut s, _) = listener.accept().unwrap();
        let res = lan_server_handshake(&mut s, "lib-lan", CODE, "DEV_A");
        assert!(res.is_err(), "random bytes must never pair");
    }
    client.join().unwrap();
    assert!(started.elapsed() < std::time::Duration::from_secs(30));
}

#[test]
fn fuzz_frame_parsing_never_panics() {
    let mut rng = XorShift(0xD1B5_4A32_D192_ED03);
    for _ in 0..2000 {
        let n = (rng.next() % 600) as usize;
        let mut b = rng.bytes(n);
        if n >= 4 && rng.next().is_multiple_of(2) {
            // Make the length prefix point inside the buffer sometimes.
            let len = (rng.next() % n as u64) as u32;
            b[..4].copy_from_slice(&len.to_le_bytes());
        }
        let _ = whole_frames(&b, (rng.next() % 1000) as usize);
        let _ = read_framed_msg(&mut b.as_slice(), LAN_HANDSHAKE_FRAME_LIMIT);
    }
}

#[test]
fn fuzz_puller_against_a_listener_that_sends_garbage_after_pairing() {
    let mut rng = XorShift(0xA076_1D64_78BD_642F);
    for _ in 0..12 {
        let n = (rng.next() % 4000) as usize;
        let junk = rng.bytes(n);
        let (res, dir) = sync_against_fake_listener(move |ch| {
            let _ = ch.io.write_all(&junk);
        });
        assert!(res.is_err());
        assert!(files_under(dir.path()).is_empty());
    }
}

#[test]
fn a_removed_tag_stays_removed_after_replay() {
    let shared = tempfile::tempdir().unwrap();
    let ops = OpLogDir::open(shared.path()).unwrap();
    let mut clock = HlcClock::new("DEV_A");
    let doc = Document::new_minimal("lib1", DocKind::Vanilla, "Tagged");
    let doc_id = doc.id.clone();
    let dev = clock.device_id().to_string();
    let entries = vec![
        OpLogEntry {
            hlc: clock.tick(),
            library_id: "lib1".into(),
            payload: OpPayload::UpsertDocument(Box::new(doc)),
        },
        OpLogEntry {
            hlc: clock.tick(),
            library_id: "lib1".into(),
            payload: OpPayload::AddTag {
                doc_id: doc_id.clone(),
                name: "theory".into(),
                kind: TagKind::Manual,
                score: 1.0,
            },
        },
        OpLogEntry {
            hlc: clock.tick(),
            library_id: "lib1".into(),
            payload: OpPayload::RemoveTag {
                doc_id: doc_id.clone(),
                name: "theory".into(),
            },
        },
    ];
    ops.append_batch(&dev, &entries).unwrap();
    let store = StudioStore::open_in_memory().unwrap();
    let mut other = HlcClock::new("DEV_B");
    replay_ops_into_store(&ops, &store, &mut other).unwrap();
    assert!(store.list_document_tags(&doc_id).unwrap().is_empty());
}

/// The op enum exactly as builds up to v1.1 decode it: closed, no extension ops.
#[derive(serde::Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
#[allow(dead_code)]
enum V11Payload {
    UpsertDocument(serde_json::Value),
    SoftDeleteDocument {
        doc_id: String,
    },
    AddTag {
        doc_id: String,
        name: String,
        kind: serde_json::Value,
        score: f32,
    },
    UpsertAnchor(serde_json::Value),
    UpsertAnnotation(serde_json::Value),
    UpsertPortal(serde_json::Value),
    UpsertNote(serde_json::Value),
    UpsertCanvas(serde_json::Value),
    UpsertGraphEdge(serde_json::Value),
    UpsertSrsCard(serde_json::Value),
    RecordReviewLog(serde_json::Value),
    UpsertCitationEdge(serde_json::Value),
    RecordScreeningDecision(serde_json::Value),
}

#[derive(serde::Deserialize)]
#[allow(dead_code)]
struct V11Entry {
    hlc: serde_json::Value,
    library_id: String,
    payload: V11Payload,
}

/// Decodes every frame of a log file the way a v1.1 build does.
fn decode_like_v11(path: &std::path::Path) -> std::result::Result<usize, String> {
    let raw = fs::read(path).map_err(|e| e.to_string())?;
    let mut at = 0usize;
    let mut n = 0;
    while at + 8 <= raw.len() {
        let len = u32::from_le_bytes(raw[at..at + 4].try_into().unwrap()) as usize;
        let body = zstd::decode_all(&raw[at + 8..at + 8 + len]).map_err(|e| e.to_string())?;
        let batch: Vec<V11Entry> = serde_json::from_slice(&body).map_err(|e| e.to_string())?;
        n += batch.len();
        at += 8 + len;
    }
    Ok(n)
}

#[test]
fn extension_ops_never_reach_the_log_that_older_builds_read() {
    let shared = tempfile::tempdir().unwrap();
    let ops = OpLogDir::open(shared.path()).unwrap();
    let mut clock = HlcClock::new("DEV_NEW");
    let doc = Document::new_minimal("lib1", DocKind::Vanilla, "Tagged");
    let doc_id = doc.id.clone();
    let entry = |clock: &mut HlcClock, payload| OpLogEntry {
        hlc: clock.tick(),
        library_id: "lib1".into(),
        payload,
    };
    let batch = vec![
        entry(&mut clock, OpPayload::UpsertDocument(Box::new(doc))),
        entry(
            &mut clock,
            OpPayload::AddTag {
                doc_id: doc_id.clone(),
                name: "theory".into(),
                kind: TagKind::Manual,
                score: 1.0,
            },
        ),
        entry(
            &mut clock,
            OpPayload::RemoveTag {
                doc_id: doc_id.clone(),
                name: "theory".into(),
            },
        ),
        entry(&mut clock, OpPayload::Unknown),
    ];
    ops.append_batch("DEV_NEW", &batch).unwrap();
    // A v1.1 build reads only ops-DEV_NEW.zlog, and every op in it decodes.
    assert_eq!(decode_like_v11(&ops.device_log_path("DEV_NEW")), Ok(2));
    // The removal sits in the extension log, which a v1.1 build cannot decode (and never lists).
    assert!(decode_like_v11(&ops.ext_log_path("DEV_NEW")).is_err());
    assert_eq!(ops.list_device_logs().unwrap().len(), 1);
    // A current build replays both logs in HLC order and advances both watermarks.
    let store = StudioStore::open_in_memory().unwrap();
    let mut other = HlcClock::new("DEV_OTHER");
    let rep = replay_ops_into_store(&ops, &store, &mut other).unwrap();
    assert_eq!(rep.ops_applied, 3);
    assert!(store.list_document_tags(&doc_id).unwrap().is_empty());
    assert!(store.get_sync_watermark("DEV_NEW").unwrap().0 > 0);
    assert!(
        store
            .get_sync_watermark(&ext_watermark_key("DEV_NEW"))
            .unwrap()
            .0
            > 0
    );
    let again = replay_ops_into_store(&ops, &store, &mut other).unwrap();
    assert_eq!(again.ops_applied, 0);
}

#[test]
fn ops_from_a_newer_build_are_skipped_and_replay_moves_on() {
    let shared = tempfile::tempdir().unwrap();
    let ops = OpLogDir::open(shared.path()).unwrap();
    let mut clock = HlcClock::new("DEV_FUTURE");
    let doc = Document::new_minimal("lib1", DocKind::Vanilla, "Still arrives");
    let doc_id = doc.id.clone();
    let known = serde_json::to_value(vec![OpLogEntry {
        hlc: clock.tick(),
        library_id: "lib1".into(),
        payload: OpPayload::UpsertDocument(Box::new(doc)),
    }])
    .unwrap();
    let mut entries = known.as_array().unwrap().clone();
    let mut future = entries[0].clone();
    future["hlc"] = serde_json::to_value(clock.tick()).unwrap();
    future["payload"] =
        serde_json::json!({ "op": "rename_galaxy", "galaxy_id": "g1", "name": "x" });
    entries.push(future);
    let json = serde_json::to_vec(&entries).unwrap();
    let compressed = zstd::encode_all(json.as_slice(), 3).unwrap();
    let crc = u32::from_le_bytes(
        blake3::hash(&compressed).as_bytes()[0..4]
            .try_into()
            .unwrap(),
    );
    let mut frame = (compressed.len() as u32).to_le_bytes().to_vec();
    frame.extend_from_slice(&crc.to_le_bytes());
    frame.extend_from_slice(&compressed);
    fs::write(ops.ext_log_path("DEV_FUTURE"), &frame).unwrap();

    let store = StudioStore::open_in_memory().unwrap();
    let mut me = HlcClock::new("DEV_ME");
    let rep = replay_ops_into_store(&ops, &store, &mut me).unwrap();
    assert_eq!(rep.ops_applied, 2);
    assert!(store.get_document(&doc_id).unwrap().is_some());
    assert_eq!(
        store
            .get_sync_watermark(&ext_watermark_key("DEV_FUTURE"))
            .unwrap()
            .0,
        frame.len() as u64
    );
}

#[test]
fn lan_sync_carries_extension_ops_to_a_current_puller() {
    let dir_server = tempfile::tempdir().unwrap();
    let dir_client = tempfile::tempdir().unwrap();
    let srv_ops = OpLogDir::open(dir_server.path()).unwrap();
    let mut srv_clock = HlcClock::new("DEV_SRV");
    let doc = Document::new_minimal("lib-lan", DocKind::Vanilla, "Tagged");
    let doc_id = doc.id.clone();
    let mut batch = vec![OpLogEntry {
        hlc: srv_clock.tick(),
        library_id: "lib-lan".into(),
        payload: OpPayload::UpsertDocument(Box::new(doc)),
    }];
    batch.push(OpLogEntry {
        hlc: srv_clock.tick(),
        library_id: "lib-lan".into(),
        payload: OpPayload::AddTag {
            doc_id: doc_id.clone(),
            name: "theory".into(),
            kind: TagKind::Manual,
            score: 1.0,
        },
    });
    batch.push(OpLogEntry {
        hlc: srv_clock.tick(),
        library_id: "lib-lan".into(),
        payload: OpPayload::RemoveTag {
            doc_id: doc_id.clone(),
            name: "theory".into(),
        },
    });
    srv_ops.append_batch("DEV_SRV", &batch).unwrap();

    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = listener.local_addr().unwrap();
    let srv_root = dir_server.path().to_path_buf();
    let handle = std::thread::spawn(move || {
        let ops = OpLogDir::open(&srv_root).unwrap();
        let cas = folio_store::BlobCas::open(&srv_root).unwrap();
        serve_lan_sync_once(&listener, "lib-lan", "K7Q2M9XP", "DEV_SRV", &ops, &cas).unwrap()
    });
    let cli_ops = OpLogDir::open(dir_client.path()).unwrap();
    let cli_cas = folio_store::BlobCas::open(dir_client.path()).unwrap();
    let cli_store = StudioStore::open_in_memory().unwrap();
    let mut cli_clock = HlcClock::new("DEV_CLI");
    let summary = sync_with_lan_peer(
        addr,
        "lib-lan",
        "K7Q2M9XP",
        &cli_ops,
        &cli_store,
        &cli_cas,
        &mut cli_clock,
        &[],
    )
    .unwrap();
    handle.join().unwrap();
    assert_eq!(summary.ops_applied, 3);
    assert!(cli_ops.ext_log_path("DEV_SRV").exists());
    assert!(cli_store.list_document_tags(&doc_id).unwrap().is_empty());
}

#[test]
fn an_older_puller_hello_gets_no_extension_logs() {
    // A v1.1 Hello has no ext_watermarks field; it must decode as None so the listener
    // leaves the extension logs out of what it sends.
    let raw = serde_json::json!({ "Hello": {
        "library_id": "lib", "device_id": "DEV_OLD", "watermarks": [], "proof": "", "key": "", "spake": ""
    }});
    let msg: LanSyncMessage = serde_json::from_value(raw).unwrap();
    match msg {
        LanSyncMessage::Hello { ext_watermarks, .. } => assert!(ext_watermarks.is_none()),
        _ => panic!("expected Hello"),
    }
    // And a core OpDelta from a current listener still decodes for an older puller's shape.
    let delta = serde_json::to_value(LanSyncMessage::OpDelta {
        device_id: "DEV".into(),
        from_offset: 0,
        compressed_chunk: vec![],
        ext: false,
    })
    .unwrap();
    assert!(delta["OpDelta"].get("ext").is_none());
}
