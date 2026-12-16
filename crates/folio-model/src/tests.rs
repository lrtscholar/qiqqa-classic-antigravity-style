use super::*;

#[test]
fn hlc_sortable_roundtrip_preserves_order() {
    let a = HlcTimestamp::new(1_700_000_000_000, 0, "DEV_A");
    let b = HlcTimestamp::new(1_700_000_000_000, 1, "DEV_A");
    let c = HlcTimestamp::new(1_700_000_000_001, 0, "DEV_A");
    assert!(a.to_sortable_string() < b.to_sortable_string());
    assert!(b.to_sortable_string() < c.to_sortable_string());
    assert_eq!(HlcTimestamp::parse(&b.to_sortable_string()), Some(b));
}

#[test]
fn library_model_ops_are_extension_ops_and_roundtrip() {
    let c = Collection::new("lib1", None, "Methods");
    let ops = vec![
        OpPayload::UpsertCollection(Box::new(c.clone())),
        OpPayload::SetCollectionMembership {
            collection_id: c.id.clone(),
            doc_id: "d1".into(),
            present: true,
        },
        OpPayload::SetItemRelation {
            doc_a: "d1".into(),
            doc_b: "d2".into(),
            present: true,
        },
        OpPayload::PurgeDocument {
            doc_id: "d1".into(),
        },
        OpPayload::PurgeCollection {
            collection_id: c.id.clone(),
            confirmed_trashed: true,
        },
        OpPayload::SetLibraryMark {
            mark: LIBRARY_MARK_NOT_DUPLICATE.into(),
            key: "d1|d2".into(),
            present: true,
        },
        OpPayload::UpsertCollection(Box::new(c.clone().changing(&[Collection::FIELD_NAME]))),
    ];
    for op in ops {
        assert!(op.is_extension());
        let json = serde_json::to_string(&op).unwrap();
        let back: OpPayload = serde_json::from_str(&json).unwrap();
        assert_eq!(serde_json::to_string(&back).unwrap(), json);
    }
    let back: OpPayload = serde_json::from_str(
        &serde_json::to_string(&OpPayload::UpsertCollection(Box::new(c.clone()))).unwrap(),
    )
    .unwrap();
    match back {
        OpPayload::UpsertCollection(b) => assert_eq!(*b, c),
        _ => panic!("wrong op"),
    }
    // A whole-record change carries no field list (older builds read it unchanged), and a
    // record written before field lists existed reads as a change of every field.
    let json = serde_json::to_string(&c).unwrap();
    assert!(!json.contains("changed"));
    let renamed = c.clone().changing(&[Collection::FIELD_NAME]);
    assert!(renamed.sets("name") && !renamed.sets("parent"));
    assert!(c.sets("trash"));
}

#[test]
fn attachment_ops_are_extension_ops_and_old_records_decode() {
    let a = Attachment {
        id: "a1".into(),
        library_id: "lib".into(),
        doc_id: "d1".into(),
        kind: AttachmentKind::Snapshot,
        title: "Snapshot".into(),
        file_name: "page.html".into(),
        content_blake3: Some("ab".repeat(32)),
        ext: "html".into(),
        link_path: None,
        link_relative: false,
        mime: "text/html".into(),
        size_bytes: 3,
        source_url: "https://example.org".into(),
        highlights: vec![],
        added_at_ms: 1,
        modified_at_ms: 1,
        deleted_hlc: None,
    };
    for op in [
        OpPayload::UpsertAttachment(Box::new(a.clone())),
        OpPayload::PurgeAttachment {
            attachment_id: "a1".into(),
        },
    ] {
        assert!(op.is_extension());
        let json = serde_json::to_string(&op).unwrap();
        let back: OpPayload = serde_json::from_str(&json).unwrap();
        assert_eq!(serde_json::to_string(&back).unwrap(), json);
    }
    // A record written without the optional fields still decodes.
    let minimal = r#"{"op":"upsert_attachment","id":"a2","library_id":"l","doc_id":"d","kind":"linked","title":"T","added_at_ms":1,"modified_at_ms":1}"#;
    match serde_json::from_str::<OpPayload>(minimal).unwrap() {
        OpPayload::UpsertAttachment(b) => {
            assert_eq!(b.kind, AttachmentKind::Linked);
            assert!(b.highlights.is_empty());
        }
        _ => panic!("wrong op"),
    }
}

#[test]
fn universal_anchor_serializes_cleanly() {
    let anchor = Anchor {
        id: new_id(),
        library_id: "lib1".into(),
        target_id: "doc1".into(),
        locator: AnchorLocator::EpubCfi {
            cfi: "epubcfi(/6/14!/4/2/1:12,/4/2/3:45)".into(),
            spine_idx: 6,
        },
        quote: Some(TextQuoteSelector {
            exact: "active recall".into(),
            prefix: "evidence for ".into(),
            suffix: " in long-term".into(),
        }),
        created_at_ms: now_ms(),
        deleted_hlc: None,
    };
    let json = serde_json::to_string(&anchor).unwrap();
    let back: Anchor = serde_json::from_str(&json).unwrap();
    assert_eq!(back.locator, anchor.locator);
    assert_eq!(back.quote, anchor.quote);
}

#[test]
fn unversioned_pdf_anchors_round_trip_without_assuming_the_current_file() {
    let mut doc = Document::new_minimal("library", DocKind::Pdf, "Current");
    doc.content_blake3 = Some("a".repeat(64));
    for mut json in [
        serde_json::json!({"kind":"pdf_region","page":2,"quads":[],"rotation":0}),
        serde_json::json!({"kind":"pdf_rect","page":1,"rect":{"x":0.1,"y":0.2,"w":0.4,"h":0.5},"region_type":"figure"}),
    ] {
        let old: AnchorLocator = serde_json::from_value(json.clone()).unwrap();
        assert_eq!(serde_json::to_value(&old).unwrap(), json);
        assert!(!old.matches_document_file(&doc));
        json["content_blake3"] = serde_json::json!(doc.content_blake3);
        let current: AnchorLocator = serde_json::from_value(json.clone()).unwrap();
        assert_eq!(serde_json::to_value(&current).unwrap(), json);
        assert!(current.matches_document_file(&doc));
        let mut switched = doc.clone();
        switched.content_blake3 = Some("b".repeat(64));
        assert!(!current.matches_document_file(&switched));
    }
}
