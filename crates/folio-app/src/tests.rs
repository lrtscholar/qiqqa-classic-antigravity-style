//! Engine tests (connector, LAN sync, suites, import/export round trips).
use super::*;

#[test]
fn studio_suite_snapshot_persists_and_restores_from_portable_mirror() {
    let dir = tempfile::tempdir().unwrap();
    let mut entries = std::collections::BTreeMap::new();
    entries.insert(
        "folio_knowledge_suites_v1".to_string(),
        r##"{"vault":["# Lit note @smith2020"]}"##.to_string(),
    );
    entries.insert(
        "folio_office_stats_lab_v1".to_string(),
        r#"{"writer":{"title":"Draft"}}"#.to_string(),
    );
    {
        let mut engine = StudioEngine::open(dir.path()).unwrap();
        let s1 = engine
            .save_studio_suite_snapshot(entries.clone(), true)
            .unwrap();
        assert_eq!(s1.written, 2);
        let s2 = engine
            .save_studio_suite_snapshot(entries.clone(), true)
            .unwrap();
        assert_eq!(s2.written, 0);
        assert_eq!(s2.unchanged, 2);
        let loaded = engine.load_studio_suite_snapshot().unwrap();
        assert_eq!(loaded.entries, entries);
        assert_eq!(loaded.format, STUDIO_SUITES_BUNDLE_FORMAT);
        assert!(engine.studio_suites_bundle_path().is_file());
    }

    // Simulate copying only the portable mirror to a fresh vault on another machine.
    let other = tempfile::tempdir().unwrap();
    fs::copy(
        dir.path().join(STUDIO_SUITES_BUNDLE_FILE),
        other.path().join(STUDIO_SUITES_BUNDLE_FILE),
    )
    .unwrap();
    let mut restored = StudioEngine::open(other.path()).unwrap();
    let loaded = restored.load_studio_suite_snapshot().unwrap();
    assert_eq!(loaded.entries, entries);
    assert_eq!(restored.store().list_suite_states().unwrap().len(), 2);
}

#[test]
fn studio_engine_end_to_end_research_loop() {
    let dir = tempfile::tempdir().unwrap();
    let mut engine = StudioEngine::open(dir.path()).unwrap();
    let lib = engine.ensure_default_library().unwrap();

    let sample_pdf = export_ink_notebook_pdf(
        "Active Recall Longitudinal Study",
        595.0,
        842.0,
        &[vec![PdfVectorStroke {
            rgb: [0.1, 0.1, 0.1],
            width_pt: 2.0,
            points_pt: vec![(50.0, 50.0), (200.0, 100.0)],
        }]],
    )
    .unwrap();
    let outcome = engine
        .ingest_document_bytes(
            &lib.id,
            "active_recall_study.pdf",
            &sample_pdf,
            &["learning".into()],
        )
        .unwrap();
    assert!(!outcome.was_exact_duplicate);

    let svg = engine
        .render_pdf_page_svg(&outcome.doc_id, 1, false)
        .unwrap();
    assert!(svg.contains("Active Recall Longitudinal Study"));

    let deck = engine
        .create_srs_deck(&lib.id, "Core Recall".into())
        .unwrap();
    let (_anchor, _ann, card_opt) = engine
        .create_annotation(
            &lib.id,
            &outcome.doc_id,
            AnchorLocator::PdfRect {
                content_blake3: None,
                page: 1,
                rect: folio_model::NormRect::new(0.1, 0.2, 0.5, 0.05),
                region_type: "highlight".into(),
            },
            Some(TextQuoteSelector {
                exact: "Spaced repetition dramatically improves long-term retention.".into(),
                prefix: String::new(),
                suffix: String::new(),
            }),
            AnnotationKind::Highlight,
            0x80FFEE58,
            "Verify FSRS parameters".into(),
            vec!["memory".into()],
            Some(&deck.id),
        )
        .unwrap();
    let mut card = card_opt.unwrap();
    let log = engine
        .review_srs_card(&mut card, ReviewRating::Good, 3200)
        .unwrap();
    assert!(log.scheduled_days >= 1.0);

    let (hits, excerpts) = engine
        .search_and_answer_grounded(&lib.id, "Active Recall Longitudinal", 3)
        .unwrap();
    assert!(!hits.is_empty());
    assert!(!excerpts.is_empty());

    let nb = engine
        .create_ink_notebook(
            &lib.id,
            Some(outcome.doc_id.clone()),
            "Margin Sketch".into(),
            PaperMode::Fixed,
            PaperTemplate::default(),
        )
        .unwrap();
    engine
        .add_ink_stroke(
            &lib.id,
            &nb.id,
            0,
            StrokeTool::Fountain,
            0xFF1B1917,
            2.5,
            &[
                InkPoint {
                    x: 40.0,
                    y: 40.0,
                    pressure: 0.6,
                    tilt_x: 0.0,
                    tilt_y: 0.0,
                    dt_ms: 0,
                },
                InkPoint {
                    x: 180.0,
                    y: 90.0,
                    pressure: 0.8,
                    tilt_x: 0.0,
                    tilt_y: 0.0,
                    dt_ms: 16,
                },
            ],
            true,
        )
        .unwrap();
    let exported_pdf = engine
        .export_notebook_pdf(&nb.id, "Margin Sketch", 1)
        .unwrap();
    assert!(exported_pdf.starts_with(b"%PDF-1.7"));

    let (entries, md) = engine
        .generate_annotation_report("Study Report", std::slice::from_ref(&outcome.doc_id))
        .unwrap();
    assert_eq!(entries.len(), 1);
    assert!(md.contains("Verify FSRS parameters"));

    let sync = engine.sync_replay_ops().unwrap();
    assert!(sync.ops_applied >= 3);
}

#[test]
fn browser_capture_http_connector_roundtrip() {
    use std::io::{Read, Write};

    let dir = tempfile::tempdir().unwrap();
    let mut engine = StudioEngine::open(dir.path()).unwrap();
    let lib = engine.ensure_default_library().unwrap();

    let settings = connector::ConnectorSettings::load_or_create(dir.path()).unwrap();
    let token = settings.token.clone();
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = listener.local_addr().unwrap();
    let client_handle = std::thread::spawn(move || {
        let mut stream = std::net::TcpStream::connect(addr).unwrap();
        let body = r#"{"items":[{"title":"Browser Captured FSRS Study","creators":[{"firstName":"Jarrett","lastName":"Ye"}],"date":"2024-03-01","DOI":"10.1145/3534678.3539081"}]}"#;
        let req = format!(
            "POST /connector/saveItems HTTP/1.1\r\nHost: localhost\r\nOrigin: chrome-extension://abcdef\r\nX-Folio-Connector: 1\r\nX-Folio-Token: {token}\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{body}",
            body.len()
        );
        stream.write_all(req.as_bytes()).unwrap();
        let mut resp = String::new();
        stream.read_to_string(&mut resp).unwrap();
        resp
    });

    let res = connector::serve_browser_connector_once(&listener, &settings, &mut engine, &lib.id)
        .unwrap();
    let resp = client_handle.join().unwrap();
    assert!(resp.contains("201 Created"));
    assert_eq!(res.saved, 1);
    let saved = engine
        .store()
        .get_document(&res.doc_ids[0])
        .unwrap()
        .unwrap();
    assert_eq!(saved.title, "Browser Captured FSRS Study");
    assert_eq!(saved.citekey.as_deref(), Some("ye2024browser"));
}

#[test]
fn browser_capture_attaches_a_downloaded_pdf_and_reports_refused_ones() {
    use base64::Engine as _;
    let dir = tempfile::tempdir().unwrap();
    let mut engine = StudioEngine::open(dir.path()).unwrap();
    let lib = engine.ensure_default_library().unwrap();
    let pdf =
        base64::engine::general_purpose::STANDARD.encode(b"%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF");
    let html = base64::engine::general_purpose::STANDARD.encode(b"<html>Access denied</html>");
    let payload = serde_json::json!({"items": [
        {"title": "Article With PDF", "authors": ["Doe, Jane"], "date": "2021", "pdfBase64": pdf},
        {"title": "Paywalled Article", "authors": ["Roe, Ann"], "date": "2022", "pdfBase64": html},
        {"title": ""}
    ]});
    let res = connector::capture_browser_items(&mut engine, &lib.id, &payload).unwrap();
    assert_eq!(res.saved, 2);
    assert_eq!(res.pdfs_attached, 1);
    assert_eq!(res.pdfs_refused, 1);
    let with_pdf = engine
        .store()
        .get_document(&res.doc_ids[0])
        .unwrap()
        .unwrap();
    assert_eq!(with_pdf.doc_kind, folio_model::DocKind::Pdf);
    assert!(with_pdf.content_blake3.is_some());
    let without = engine
        .store()
        .get_document(&res.doc_ids[1])
        .unwrap()
        .unwrap();
    assert_eq!(without.doc_kind, folio_model::DocKind::Vanilla);
    assert_eq!(without.title, "Paywalled Article");
}

#[test]
fn browser_connector_refuses_websites_and_plain_form_posts() {
    use std::io::{Read, Write};
    let dir = tempfile::tempdir().unwrap();
    let mut engine = StudioEngine::open(dir.path()).unwrap();
    let lib = engine.ensure_default_library().unwrap();
    let body = r#"{"items":[{"title":"Injected by a web page"}]}"#;
    let mut settings = connector::ConnectorSettings::load_or_create(dir.path()).unwrap();
    let good = settings.token.clone();
    let cases: Vec<(String, &str, bool)> = vec![
        // A web page: refused whatever it sends.
        (
            format!("Origin: https://evil.example\r\nX-Folio-Connector: 1\r\nX-Folio-Token: {good}\r\nContent-Type: application/json\r\n"),
            "403",
            false,
        ),
        // A plain HTML form post (no custom header, form encoding).
        ("Content-Type: application/x-www-form-urlencoded\r\n".into(), "400", false),
        // Another extension or local program without the token.
        (
            "Origin: chrome-extension://other\r\nX-Folio-Connector: 1\r\nContent-Type: application/json\r\n".into(),
            "401",
            false,
        ),
        // A wrong token.
        (
            "X-Folio-Connector: 1\r\nX-Folio-Token: WRONGWRONGWRONGWRONGWRON\r\nContent-Type: application/json\r\n".into(),
            "401",
            false,
        ),
        // The Zotero Connector without the opt-in.
        (
            "Origin: chrome-extension://zotero\r\nX-Zotero-Connector-API-Version: 3\r\nContent-Type: application/json\r\n".into(),
            "401",
            false,
        ),
        // The Zotero Connector once the user has opted in.
        (
            "Origin: chrome-extension://zotero\r\nX-Zotero-Connector-API-Version: 3\r\nContent-Type: application/json\r\n".into(),
            "201",
            true,
        ),
    ];
    for (headers, expect, allow_zotero) in cases {
        settings.allow_zotero_connector = allow_zotero;
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let req = format!(
            "POST /connector/saveItems HTTP/1.1\r\nHost: localhost\r\n{headers}Content-Length: {}\r\n\r\n{body}",
            body.len()
        );
        let client = std::thread::spawn(move || {
            let mut stream = std::net::TcpStream::connect(addr).unwrap();
            stream.write_all(req.as_bytes()).unwrap();
            let mut resp = String::new();
            stream.read_to_string(&mut resp).unwrap();
            resp
        });
        let res =
            connector::serve_browser_connector_once(&listener, &settings, &mut engine, &lib.id)
                .unwrap();
        let resp = client.join().unwrap();
        assert!(resp.contains(expect), "{resp}");
        assert_eq!(res.saved, usize::from(expect == "201"));
    }
}

#[test]
fn wave4_full_research_workflow_end_to_end() {
    let dir = tempfile::tempdir().unwrap();
    let mut engine = StudioEngine::open(dir.path()).unwrap();
    let lib1 = engine.ensure_default_library().unwrap();
    let lib2 = engine
        .create_library("Systematic Review Vault", "Secondary library")
        .unwrap();

    let boot = engine.bootstrap_library_state(Some(&lib2.id)).unwrap();
    assert_eq!(boot.libraries.len(), 2);
    assert_eq!(boot.active_library_id, lib2.id);

    // Import BibTeX + RIS & verify duplicate detection
    let bib = r#"
@article{ye2022fsrs,
  author = {Ye, Jarrett},
  title = {Stochastic Shortest Path for FSRS Spaced Repetition},
  journal = {ACM KDD},
  year = {2022},
  doi = {10.1145/3534678.3539081},
  abstract = {Spaced repetition memory optimization using DSR stability and retrievability.}
}
@article{vandeschoot2021asreview,
  author = {van de Schoot, Rens},
  title = {An Open Source Machine Learning Framework for Systematic Reviews},
  journal = {Nature Machine Intelligence},
  year = {2021},
  doi = {10.1038/s42256-020-00287-7},
  abstract = {Active learning screening accelerates systematic literature reviews.}
}
"#;
    let bib_docs = engine
        .import_bibliography_text(&lib1.id, "refs.bib", bib)
        .unwrap();
    assert_eq!(bib_docs.len(), 2);

    let ris = "TY  - JOUR\nTI  - Stochastic Shortest Path for FSRS Spaced Repetition\nAU  - Ye, Jarrett\nPY  - 2022\nDO  - 10.1145/3534678.3539081\nER  -\n";
    let ris_docs = engine
        .import_bibliography_text(&lib1.id, "dup.ris", ris)
        .unwrap();
    assert_eq!(ris_docs.len(), 1);
    let dups = engine.find_duplicate_clusters(&lib1.id).unwrap();
    assert!(!dups.is_empty());

    let exported_ris = engine.export_library_ris(&lib1.id).unwrap();
    assert!(exported_ris.contains("TY  - JOUR"));

    // Upgrade Vanilla Reference in-place by attaching a real PDF
    let pdf_path = dir.path().join("attached.pdf");
    let pdf_bytes = export_ink_notebook_pdf("FSRS Paper PDF", 595.0, 842.0, &[]).unwrap();
    fs::write(&pdf_path, &pdf_bytes).unwrap();
    let upgraded = engine
        .attach_file_to_vanilla_doc(&bib_docs[0].id, &pdf_path)
        .unwrap();
    assert_eq!(upgraded.id, bib_docs[0].id);
    assert_eq!(upgraded.doc_kind, DocKind::Pdf);
    assert!(upgraded.content_blake3.is_some());

    // Real ASReview ELAS screening + persisted decision
    let q1 = engine
        .record_screening_decision(&lib1.id, &bib_docs[0].id, 1, 0.9, "elas_ultra")
        .unwrap();
    assert_eq!(q1.included_count, 1);
    let q2 = engine
        .record_screening_decision(&lib1.id, &bib_docs[1].id, -1, 0.2, "elas_ultra")
        .unwrap();
    assert_eq!(q2.excluded_count, 1);
    // Exclusion reasons are stored; "Maybe" is kept but does not train the model.
    let q3 = engine
        .record_screening_decision_with_reason(
            &lib1.id,
            &bib_docs[1].id,
            -1,
            0.2,
            "elas_ultra",
            "Wrong population",
        )
        .unwrap();
    let ex = q3
        .items
        .iter()
        .find(|i| i.doc_id == bib_docs[1].id)
        .unwrap();
    assert_eq!(ex.reason, "Wrong population");
    let q4 = engine
        .record_screening_decision_with_reason(&lib1.id, &bib_docs[1].id, 2, 0.2, "elas_ultra", "")
        .unwrap();
    assert_eq!(q4.excluded_count, 0);
    assert_eq!(q4.included_count, 1);
    assert_eq!(
        q4.items
            .iter()
            .find(|i| i.doc_id == bib_docs[1].id)
            .unwrap()
            .decision,
        2
    );
    assert!(
        engine
            .record_screening_decision_with_reason(
                &lib1.id,
                &bib_docs[1].id,
                7,
                0.2,
                "elas_ultra",
                ""
            )
            .is_err()
    );

    // Real Expedition + YAKE AutoTags
    let exp = engine
        .run_expedition_and_autotags(
            &lib1.id,
            &["spaced repetition".into()],
            &["paper".into()],
            2,
            true,
        )
        .unwrap();
    assert!(!exp.themes.is_empty());
    assert!(exp.tags_updated > 0);

    // Real Citation Network analysis
    engine
        .store()
        .upsert_citation_edge(&CitationEdge {
            library_id: lib1.id.clone(),
            citing_work_key: "10.1145/3534678.3539081".into(),
            cited_work_key: "10.1038/s42256-020-00287-7".into(),
            source_api: "crossref".into(),
        })
        .unwrap();
    let net = engine.get_citation_network_view(&lib1.id).unwrap();
    assert_eq!(net.analysis.nodes.len(), 2);

    // Real FSRS interval preview + Anki .apkg export/import roundtrip
    let card = engine
        .create_flashcard_simple(
            &lib1.id,
            None,
            "What does FSRS model?",
            "Difficulty, Stability, and Retrievability",
            folio_model::CardKind::Basic,
        )
        .unwrap();
    let prev = engine.preview_srs_card_intervals(&card).unwrap();
    assert!(prev.easy_days >= prev.good_days);
    let apkg = engine.export_library_apkg("Folio Test").unwrap();
    let reimported = engine.import_apkg_bytes(&lib2.id, &apkg).unwrap();
    assert_eq!(reimported.len(), 1);

    // Real Hayagriva CSL bibliography rendering
    let (inlines, bib_lines) = engine
        .render_library_csl_preview(&lib1.id, &["ye2022fsrs".into()], false)
        .unwrap();
    assert_eq!(inlines.len(), 1);
    assert_eq!(bib_lines.len(), 1);
}

#[test]
fn wave5_office_ink_search_refs_and_citations_end_to_end() {
    let dir = tempfile::tempdir().unwrap();
    let mut engine = StudioEngine::open(dir.path()).unwrap();
    let lib = engine.ensure_default_library().unwrap();

    let cited = engine
        .create_vanilla_reference(
            &lib.id,
            "FSRS Memory Stability Model",
            "Jarrett Ye",
            Some(2022),
            "KDD",
            Some("10.1145/3534678.3539081".into()),
            "@article{ye2022fsrs, title={FSRS Memory Stability Model}, author={Ye, Jarrett}, year={2022}}",
        )
        .unwrap();

    // 1. IronCalc Research Evidence Matrix + xlsx export/import roundtrip
    let wb = engine.build_library_evidence_workbook(&lib.id).unwrap();
    assert_eq!(wb.sheets.len(), 1);
    let xlsx_path = dir.path().join("evidence.xlsx");
    let n_xlsx = engine.export_spreadsheet_file(&wb, &xlsx_path).unwrap();
    assert!(n_xlsx > 1500);
    let re_wb = engine.import_spreadsheet_file(&xlsx_path).unwrap();
    assert!(
        re_wb.sheets[0]
            .cells
            .iter()
            .any(|c| c.display.contains("FSRS Memory Stability Model"))
    );

    // 2. Rich Word .docx export with Hayagriva CSL citation formatting + re-import
    let word_doc = WordDocumentModel {
        title: "Draft Synthesis".into(),
        blocks: vec![
            WordBlock::Heading {
                level: 1,
                text: "Draft Synthesis".into(),
            },
            WordBlock::Paragraph {
                text: format!(
                    "Spaced repetition improves retention [@{}].",
                    cited.citekey.as_deref().unwrap()
                ),
                bold: false,
                italic: false,
            },
        ],
    };
    let docx_path = dir.path().join("draft.docx");
    let n_docx = engine
        .export_word_docx_file(&lib.id, &word_doc, true, false, &docx_path)
        .unwrap();
    assert!(n_docx > 600);
    let imported_docx = engine.import_word_docx_file(&docx_path).unwrap();
    assert!(imported_docx.blocks.len() > word_doc.blocks.len());
    assert!(
        matches!(&imported_docx.blocks[1], WordBlock::Paragraph { text, .. } if text.contains("2022") && !text.contains("[@"))
    );

    // 3. Searchable Stylus Ink page transcript + retrieval
    let nb = engine
        .create_ink_notebook(
            &lib.id,
            None,
            "Lecture 04 Memory Curves".into(),
            PaperMode::Fixed,
            PaperTemplate::default(),
        )
        .unwrap();
    engine
        .upsert_ink_page_transcript(
            &lib.id,
            &nb.id,
            2,
            "Handwritten derivation of exponential forgetting curve and FSRS retrievability.",
        )
        .unwrap();
    let saved_t = engine.get_ink_page_transcript(&nb.id, 2).unwrap();
    assert!(saved_t.contains("retrievability"));
    let ink_hits = engine
        .search_ink_notes(&lib.id, "forgetting curve")
        .unwrap();
    assert_eq!(ink_hits.len(), 1);
    assert_eq!(ink_hits[0].notebook_id, nb.id);
    assert_eq!(ink_hits[0].page_index, 2);

    // 4. Manual citation relationship mapping
    let net = engine
        .add_manual_citation_edge(&lib.id, "ye2022fsrs", "wozniak1994sm2")
        .unwrap();
    assert_eq!(net.analysis.nodes.len(), 2);
    assert_eq!(net.edges.len(), 1);
}

fn two_suites() -> std::collections::BTreeMap<String, String> {
    let mut entries = std::collections::BTreeMap::new();
    entries.insert(
        "folio_knowledge_suites_v1".to_string(),
        r#"{"vault":["note"]}"#.to_string(),
    );
    entries.insert(
        "folio_office_stats_lab_v1".to_string(),
        r#"{"writer":{"title":"Draft"}}"#.to_string(),
    );
    entries
}

#[test]
fn pre_restore_copy_keeps_local_data_ahead_of_sqlite_without_publishing_it() {
    let dir = tempfile::tempdir().unwrap();
    let mut engine = StudioEngine::open(dir.path()).unwrap();
    engine
        .save_studio_suite_snapshot(two_suites(), true)
        .unwrap();
    let original = engine.load_studio_suite_snapshot().unwrap().entries;
    let key = "folio_clip_stack_v1";
    let local = std::collections::BTreeMap::from([(
        key.to_owned(),
        r#"{"clips":[{"text":"Still in the autosave interval"}]}"#.to_owned(),
    )]);
    engine.back_up_before_restore(local.clone()).unwrap();
    assert_eq!(
        engine.load_studio_suite_snapshot().unwrap().entries,
        original
    );
    drop(engine);

    let engine = StudioEngine::open(dir.path()).unwrap();
    let list = engine.list_suite_backups().unwrap();
    assert_eq!(list.len(), 1);
    assert_eq!(list[0].kind, "before-restore");
    assert_eq!(list[0].keys, [key]);
    let saved = engine.read_suite_backup(&list[0].file_name).unwrap();
    assert_eq!(saved.entries, local);
}

#[test]
fn pre_restore_failure_leaves_the_vault_untouched() {
    let dir = tempfile::tempdir().unwrap();
    let mut engine = StudioEngine::open(dir.path()).unwrap();
    let blocked = engine.suite_prune_backup_dir();
    std::fs::write(blocked, "unwritable backup directory").unwrap();
    assert!(engine.back_up_before_restore(two_suites()).is_err());
    assert!(
        engine
            .load_studio_suite_snapshot()
            .unwrap()
            .entries
            .is_empty()
    );
}

#[test]
fn non_pruning_save_from_a_window_that_missed_the_vault_keeps_every_suite() {
    // A window whose vault load timed out holds only one suite; its first save must not prune.
    let dir = tempfile::tempdir().unwrap();
    let mut engine = StudioEngine::open(dir.path()).unwrap();
    engine
        .save_studio_suite_snapshot(two_suites(), true)
        .unwrap();
    let mut partial = std::collections::BTreeMap::new();
    partial.insert(
        "folio_office_stats_lab_v1".to_string(),
        r#"{"writer":{"title":"Draft 2"}}"#.to_string(),
    );
    let s = engine.save_studio_suite_snapshot(partial, false).unwrap();
    assert_eq!(s.removed, 0);
    let loaded = engine.load_studio_suite_snapshot().unwrap();
    assert_eq!(loaded.entries.len(), 2);
    assert_eq!(
        loaded.entries["folio_office_stats_lab_v1"],
        r#"{"writer":{"title":"Draft 2"}}"#
    );
    let mirror: StudioSuitesBundle =
        serde_json::from_str(&fs::read_to_string(engine.studio_suites_bundle_path()).unwrap())
            .unwrap();
    assert_eq!(mirror.entries.len(), 2);
    assert!(!engine.suite_prune_backup_dir().exists());
}

#[test]
fn pruning_save_backs_up_removed_suites_first() {
    let dir = tempfile::tempdir().unwrap();
    let mut engine = StudioEngine::open(dir.path()).unwrap();
    engine
        .save_studio_suite_snapshot(two_suites(), true)
        .unwrap();
    let mut only_office = two_suites();
    only_office.remove("folio_knowledge_suites_v1");
    let s = engine
        .save_studio_suite_snapshot(only_office, true)
        .unwrap();
    assert_eq!(s.removed, 1);
    let backups: Vec<_> = fs::read_dir(engine.suite_prune_backup_dir())
        .unwrap()
        .map(|e| e.unwrap().path())
        .collect();
    assert_eq!(backups.len(), 1);
    let saved: StudioSuitesBundle =
        serde_json::from_str(&fs::read_to_string(&backups[0]).unwrap()).unwrap();
    assert_eq!(saved.format, STUDIO_SUITES_BUNDLE_FORMAT);
    assert_eq!(
        saved
            .entries
            .get("folio_knowledge_suites_v1")
            .map(String::as_str),
        Some(r#"{"vault":["note"]}"#)
    );
    assert_eq!(saved.entries.len(), 1);
}

#[test]
fn pruning_save_refuses_when_the_backup_cannot_be_written() {
    let dir = tempfile::tempdir().unwrap();
    let mut engine = StudioEngine::open(dir.path()).unwrap();
    engine
        .save_studio_suite_snapshot(two_suites(), true)
        .unwrap();
    // A plain file where the backup folder should be makes the backup fail.
    fs::write(engine.suite_prune_backup_dir(), b"not a folder").unwrap();
    let err = engine.save_studio_suite_snapshot(std::collections::BTreeMap::new(), true);
    assert!(err.is_err());
    assert_eq!(
        engine.load_studio_suite_snapshot().unwrap().entries.len(),
        2
    );
}

#[test]
fn prune_backups_are_not_trimmed_while_young() {
    // A long session writing many backups must never lose the first one.
    let dir = tempfile::tempdir().unwrap();
    let mut engine = StudioEngine::open(dir.path()).unwrap();
    for i in 0..(SUITE_PRUNE_BACKUP_KEEP + 3) {
        let mut e = std::collections::BTreeMap::new();
        e.insert(format!("folio_round_{i}"), "{}".to_string());
        engine.save_studio_suite_snapshot(e, true).unwrap();
    }
    let n = fs::read_dir(engine.suite_prune_backup_dir())
        .unwrap()
        .count();
    assert_eq!(n, SUITE_PRUNE_BACKUP_KEEP + 2);
}

#[test]
fn trimming_drops_only_old_backups_beyond_the_newest() {
    use crate::engine_suites::trim_suite_backups_at;
    let dir = tempfile::tempdir().unwrap();
    let day = 24 * 60 * 60 * 1000_i64;
    let now = 1_000 * day;
    let total = SUITE_PRUNE_BACKUP_KEEP + 5;
    // Five old files (beyond the newest 50) and 50 recent ones, plus files trimming must ignore.
    for i in 0..total {
        let ms = if i < 5 {
            now - 100 * day + i as i64
        } else {
            now - i as i64
        };
        fs::write(dir.path().join(format!("overwritten-{ms}.json")), b"{}").unwrap();
    }
    fs::write(dir.path().join("overwritten-notatime.json"), b"{}").unwrap();
    fs::write(dir.path().join("overwritten-1-notes.json"), b"{}").unwrap();
    fs::write(
        dir.path().join(format!("removed-{}.json", now - 400 * day)),
        b"{}",
    )
    .unwrap();
    trim_suite_backups_at(dir.path(), "overwritten-", now);
    assert!(dir.path().join("overwritten-1-notes.json").exists());
    let names: Vec<String> = fs::read_dir(dir.path())
        .unwrap()
        .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    let overwritten = names
        .iter()
        .filter(|n| crate::engine_suites::backup_ms_from_name(n, "overwritten-").is_some())
        .count();
    assert_eq!(overwritten, SUITE_PRUNE_BACKUP_KEEP);
    assert!(names.iter().any(|n| n == "overwritten-notatime.json"));
    assert!(names.iter().any(|n| n.starts_with("removed-")));
    // A young file beyond the newest 50 is kept.
    let young = tempfile::tempdir().unwrap();
    for i in 0..(SUITE_PRUNE_BACKUP_KEEP + 1) {
        fs::write(
            young
                .path()
                .join(format!("removed-{}.json", now - i as i64)),
            b"{}",
        )
        .unwrap();
    }
    trim_suite_backups_at(young.path(), "removed-", now);
    assert_eq!(
        fs::read_dir(young.path()).unwrap().count(),
        SUITE_PRUNE_BACKUP_KEEP + 1
    );
}

#[test]
fn listing_reports_an_unreadable_backup_without_failing() {
    let dir = tempfile::tempdir().unwrap();
    let mut engine = StudioEngine::open(dir.path()).unwrap();
    engine
        .save_studio_suite_snapshot(two_suites(), true)
        .unwrap();
    engine
        .save_studio_suite_snapshot(std::collections::BTreeMap::new(), true)
        .unwrap();
    fs::write(
        engine.suite_prune_backup_dir().join("removed-5.json"),
        b"{ not json",
    )
    .unwrap();
    fs::write(engine.suite_prune_backup_dir().join("notes.txt"), b"x").unwrap();
    let listed = engine.list_suite_backups().unwrap();
    assert_eq!(listed.len(), 2);
    let bad = listed
        .iter()
        .find(|b| b.file_name == "removed-5.json")
        .unwrap();
    assert!(
        bad.error
            .as_deref()
            .unwrap_or("")
            .contains("invalid suite backup")
    );
    assert!(bad.keys.is_empty());
    assert!(
        listed
            .iter()
            .any(|b| b.error.is_none() && b.keys.len() == 2)
    );
    assert!(engine.read_suite_backup("removed-5.json").is_err());
}

#[test]
fn reading_a_backup_refuses_crafted_names() {
    let dir = tempfile::tempdir().unwrap();
    let mut engine = StudioEngine::open(dir.path()).unwrap();
    engine
        .save_studio_suite_snapshot(two_suites(), true)
        .unwrap();
    // A real bundle outside suite-backups/ must stay unreachable.
    fs::write(
        dir.path().join("removed-1.json"),
        fs::read(engine.studio_suites_bundle_path()).unwrap(),
    )
    .unwrap();
    for name in [
        "../removed-1.json",
        "removed-../removed-1.json",
        "removed-..\\removed-1.json",
        "removed-1.json/../../removed-1.json",
        "/etc/removed-1.json",
        "overwritten-1.json.tmp",
        "",
    ] {
        assert!(engine.read_suite_backup(name).is_err(), "{name}");
    }
}

#[test]
fn guarded_save_backs_up_vault_values_it_overwrites() {
    // A window that never loaded the vault saves an older value for a suite the vault holds.
    let dir = tempfile::tempdir().unwrap();
    let mut engine = StudioEngine::open(dir.path()).unwrap();
    engine
        .save_studio_suite_snapshot(two_suites(), true)
        .unwrap();
    let mut stale = std::collections::BTreeMap::new();
    stale.insert(
        "folio_office_stats_lab_v1".to_string(),
        r#"{"writer":{"title":"Old"}}"#.to_string(),
    );
    stale.insert(
        "folio_knowledge_suites_v1".to_string(),
        r#"{"vault":["note"]}"#.to_string(),
    );
    let report = engine
        .save_studio_suite_snapshot_guarded(stale, false, true)
        .unwrap();
    assert_eq!(report.removed, 0);
    assert_eq!(report.backups.len(), 1);
    assert!(report.backups[0].contains("overwritten-"));
    let listed = engine.list_suite_backups().unwrap();
    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0].kind, "overwritten");
    // Only the suite whose text changed is backed up.
    assert_eq!(
        listed[0].keys,
        vec!["folio_office_stats_lab_v1".to_string()]
    );
    let backup = engine.read_suite_backup(&listed[0].file_name).unwrap();
    assert_eq!(
        backup.entries["folio_office_stats_lab_v1"],
        r#"{"writer":{"title":"Draft"}}"#
    );
}

#[test]
fn pruning_save_reports_its_backup_and_lists_it() {
    let dir = tempfile::tempdir().unwrap();
    let mut engine = StudioEngine::open(dir.path()).unwrap();
    engine
        .save_studio_suite_snapshot(two_suites(), true)
        .unwrap();
    let report = engine
        .save_studio_suite_snapshot(std::collections::BTreeMap::new(), true)
        .unwrap();
    assert_eq!(report.removed, 2);
    assert_eq!(report.backups.len(), 1);
    let listed = engine.list_suite_backups().unwrap();
    assert_eq!(listed[0].kind, "removed");
    assert_eq!(listed[0].keys.len(), 2);
    assert!(listed[0].error.is_none());
}

#[test]
fn reading_a_suite_backup_refuses_other_files() {
    let dir = tempfile::tempdir().unwrap();
    let engine = StudioEngine::open(dir.path()).unwrap();
    assert!(engine.read_suite_backup("../meta.sqlite").is_err());
    assert!(engine.read_suite_backup("removed-../../x.json").is_err());
    assert!(engine.read_suite_backup("studio-suites.json").is_err());
    assert!(engine.list_suite_backups().unwrap().is_empty());
}

#[test]
fn trimming_removes_only_stale_tmp_files() {
    use crate::engine_suites::remove_stale_tmp_files;
    let dir = tempfile::tempdir().unwrap();
    let stale = dir.path().join("overwritten-1.json.tmp");
    let fresh = dir.path().join("overwritten-2.json.tmp");
    let keep = dir.path().join("overwritten-3.json");
    for p in [&stale, &fresh, &keep] {
        fs::write(p, b"{}").unwrap();
    }
    let two_hours_ago = std::time::SystemTime::now() - std::time::Duration::from_secs(2 * 60 * 60);
    fs::File::options()
        .write(true)
        .open(&stale)
        .unwrap()
        .set_modified(two_hours_ago)
        .unwrap();
    fs::File::options()
        .write(true)
        .open(&keep)
        .unwrap()
        .set_modified(two_hours_ago)
        .unwrap();
    let foreign = [
        "notes.json.tmp",
        "removed-.json.tmp",
        "removed-32-extra.json.tmp",
        "removed-32-0.json.tmp",
        "removed-32-01.json.tmp",
        "overwritten-006.json.tmp",
        "overwritten-9-2-1.json.tmp",
        "overwritten-7b.json.tmp",
        "overwritten-9223372036854775808.json.tmp",
    ];
    for name in foreign.into_iter().chain(["removed-7-2.json.tmp"]) {
        let file = fs::File::create(dir.path().join(name)).unwrap();
        file.set_modified(two_hours_ago).unwrap();
    }
    let subdir = dir.path().join("removed-10.json.tmp");
    fs::create_dir(&subdir).unwrap();
    remove_stale_tmp_files(dir.path());
    for name in foreign {
        assert!(
            dir.path().join(name).exists(),
            "unexpected removal of {name}"
        );
    }
    assert!(subdir.is_dir());
    assert!(!dir.path().join("removed-7-2.json.tmp").exists());
    assert!(
        !stale.exists(),
        "a tmp file untouched for an hour is removed"
    );
    assert!(fresh.exists(), "a tmp file being written is left alone");
    assert!(keep.exists(), "backups themselves are never removed here");
}
