use super::*;

#[test]
fn downloads_verifies_and_rejects_corrupt_model_pack_over_http() {
    use std::io::{Read, Write};
    use std::net::TcpListener;

    let payload = b"REAL-CPU-ONNX-MODEL-PACK-PAYLOAD-BYTES";
    let good_hash = blake3::hash(payload).to_hex().to_string();

    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = listener.local_addr().unwrap();
    let srv = std::thread::spawn(move || {
        for _ in 0..2 {
            let (mut sock, _) = listener.accept().unwrap();
            let mut buf = [0u8; 1024];
            let _ = sock.read(&mut buf);
            let hdr = format!(
                "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                payload.len()
            );
            sock.write_all(hdr.as_bytes()).unwrap();
            sock.write_all(payload).unwrap();
        }
    });

    let tmp = tempfile::tempdir().unwrap();
    let good_pack = ModelPackManifest {
        id: "test-pack".into(),
        display_name: "Test MIT Pack".into(),
        tier: ModelTier::CoreEmbedded,
        spdx_license: "MIT".into(),
        version: "1.0.0".into(),
        filename: "test.onnx".into(),
        blake3_hex: good_hash.clone(),
        disk_mb: 1,
        ram_mb: 16,
        requires_fast_int8: false,
        source_repo: "local/test".into(),
    };
    let mut last_bytes = 0u64;
    let receipt = download_and_verify_model_pack(
        tmp.path(),
        &format!("http://{addr}/test.onnx"),
        &good_pack,
        |done, _| last_bytes = done,
    )
    .unwrap();
    assert!(receipt.verified);
    assert_eq!(last_bytes, payload.len() as u64);
    assert_eq!(receipt.blake3_hex, good_hash);
    assert!(tmp.path().join("test.onnx").is_file());

    // Now verify corrupt hash is rejected and .part file cleaned up
    let mut bad_pack = good_pack.clone();
    bad_pack.filename = "bad.onnx".into();
    bad_pack.blake3_hex = "0000000000000000000000000000000000000000000000000000000000000000".into();
    let err = download_and_verify_model_pack(
        tmp.path(),
        &format!("http://{addr}/bad.onnx"),
        &bad_pack,
        |_, _| {},
    );
    assert!(matches!(err, Err(MlError::HashMismatch { .. })));
    assert!(!tmp.path().join("bad.onnx").exists());
    assert!(!tmp.path().join("bad.onnx.part").exists());

    assert!(uninstall_model_pack(tmp.path(), &good_pack).unwrap());
    srv.join().unwrap();
}

#[test]
fn rejects_copyleft_and_noncommercial_models() {
    let bad_agpl = ModelPackManifest {
        id: "doclayout-yolo".into(),
        display_name: "DocLayout-YOLO".into(),
        tier: ModelTier::DocumentOcrMath,
        spdx_license: "AGPL-3.0".into(),
        version: "1.0".into(),
        filename: "model.onnx".into(),
        blake3_hex: "0".repeat(64),
        disk_mb: 40,
        ram_mb: 120,
        requires_fast_int8: false,
        source_repo: "opendatalab/DocLayout-YOLO".into(),
    };
    assert!(matches!(
        validate_pack_license(&bad_agpl),
        Err(MlError::DisallowedLicense { .. })
    ));

    let bad_nc = ModelPackManifest {
        spdx_license: "CC-BY-NC-SA-4.0".into(),
        ..bad_agpl
    };
    assert!(validate_pack_license(&bad_nc).is_err());
}

#[test]
fn kokoro_non_vnni_guardrail_selects_fp32() {
    let non_vnni_x64 = CpuProfile {
        arch: "x86_64".into(),
        logical_cores: 8,
        has_avx2: true,
        has_avx512_vnni: false,
        has_neon_dotprod: false,
    };
    assert_eq!(
        select_kokoro_variant(&non_vnni_x64),
        KokoroPrecision::Fp32Safe
    );

    let apple_silicon = CpuProfile {
        arch: "aarch64".into(),
        logical_cores: 10,
        has_avx2: false,
        has_avx512_vnni: false,
        has_neon_dotprod: true,
    };
    assert_eq!(
        select_kokoro_variant(&apple_silicon),
        KokoroPrecision::Int8Vnni
    );
}

#[test]
fn lru_ram_budget_evicts_oldest_packs() {
    let dir = tempfile::tempdir().unwrap();
    let mut mgr = ModelPackManager::new(dir.path(), 500).unwrap();
    assert!(
        mgr.activate_with_lru("potion-base-32m-model2vec")
            .unwrap()
            .is_empty()
    );
    assert!(
        mgr.activate_with_lru("bge-small-en-v1.5-onnx")
            .unwrap()
            .is_empty()
    );
    assert!(
        mgr.activate_with_lru("pp-doclayout-s-onnx")
            .unwrap()
            .is_empty()
    );
    // Used = 64 + 110 + 180 = 354 MB; loading texteller3 (340 MB) must evict LRU entries.
    let evicted = mgr.activate_with_lru("texteller3-math-onnx").unwrap();
    assert!(!evicted.is_empty());
    assert!(mgr.active_ram_mb() <= 500);
}

#[test]
fn static_embedder_ranks_related_academic_texts_higher() {
    let emb = StaticEmbedder::deterministic(256);
    let q = emb.embed("spaced repetition memory retention FSRS scheduling");
    let rel = emb.embed("FSRS algorithm optimizes spaced repetition flashcard retention");
    let unrl = emb.embed("tectonic plate subduction vulcanology magma basalt");
    assert!(StaticEmbedder::cosine(&q, &rel) > StaticEmbedder::cosine(&q, &unrl));
}

#[test]
fn loads_real_safetensors_model2vec_weights_and_reranks_passages() {
    let weights: [f32; 8] = [1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0];
    let header = serde_json::json!({
        "embeddings": {
            "dtype": "F32",
            "shape": [2, 4],
            "data_offsets": [0, 32]
        }
    })
    .to_string();
    let mut blob = Vec::new();
    blob.extend_from_slice(&(header.len() as u64).to_le_bytes());
    blob.extend_from_slice(header.as_bytes());
    for w in weights {
        blob.extend_from_slice(&w.to_le_bytes());
    }

    let emb = StaticEmbedder::from_safetensors_bytes(
        &["fsrs".into(), "geology".into()],
        &blob,
        "embeddings",
    )
    .unwrap();
    assert_eq!(emb.dim(), 4);
    assert!((emb.embed("fsrs")[0] - 1.0).abs() < 1e-5);

    let reranked = rerank_passages_cpu(
        "fsrs spaced repetition",
        &[
            RerankCandidate {
                id: "b".into(),
                text: "geology rock layers".into(),
                prior_score: 0.9,
            },
            RerankCandidate {
                id: "a".into(),
                text: "fsrs spaced repetition retention".into(),
                prior_score: 0.7,
            },
        ],
        &StaticEmbedder::deterministic(128),
    );
    assert_eq!(reranked[0].id, "a");
}

#[test]
fn diagnoses_model_packs_on_disk_and_plans_whisper_and_ocr_cpu_dispatch() {
    let tmp = tempfile::tempdir().unwrap();
    let profile = CpuProfile::detect();
    let custom_data = b"model2vec-weights-test";
    let expected_hash = blake3::hash(custom_data).to_hex().to_string();
    std::fs::write(tmp.path().join("model.safetensors"), custom_data).unwrap();

    let catalog = vec![
        ModelPackManifest {
            id: "custom-embed".into(),
            display_name: "Custom Model2Vec".into(),
            tier: ModelTier::CoreEmbedded,
            spdx_license: "MIT".into(),
            version: "1.0.0".into(),
            filename: "model.safetensors".into(),
            blake3_hex: expected_hash,
            disk_mb: 1,
            ram_mb: 32,
            requires_fast_int8: false,
            source_repo: "minishlab/potion-base-32M".into(),
        },
        ModelPackManifest {
            id: "missing-pack".into(),
            display_name: "Missing Pack".into(),
            tier: ModelTier::SpeechTts,
            spdx_license: "Apache-2.0".into(),
            version: "1.0.0".into(),
            filename: "kokoro.onnx".into(),
            blake3_hex: "".into(),
            disk_mb: 88,
            ram_mb: 160,
            requires_fast_int8: false,
            source_repo: "hexgrad/Kokoro-82M".into(),
        },
    ];

    let diags = diagnose_installed_packs(tmp.path(), &catalog, &profile);
    assert_eq!(diags[0].state, PackHealthState::Ready);
    assert_eq!(diags[1].state, PackHealthState::NotInstalled);

    let wplan = plan_whisper_cpu_transcription(120.0, &profile);
    assert_eq!(wplan.sample_rate_hz, 16_000);
    assert!(wplan.estimated_wall_secs > 0.0);

    let oplan = plan_ocr_cpu_dispatch(12, &profile);
    assert_eq!(oplan.spdx_license, "Apache-2.0");
    assert!(oplan.estimated_secs > 0.0);
}
