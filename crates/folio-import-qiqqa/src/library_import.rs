//! Classic Qiqqa library database detection and the full library import.

use super::*;

// ============================================================================
// 9. Full Classic Qiqqa Library Importer (with Issue #145 Guard)
// ============================================================================

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum QiqqaDbKind {
    LocalLibrary,
    IntranetLibrary,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct QiqqaImportReport {
    pub db_kind: Option<QiqqaDbKind>,
    pub db_path: String,
    pub documents_imported: usize,
    pub vanilla_references_imported: usize,
    pub pdf_files_copied: usize,
    pub annotations_imported: usize,
    pub highlights_imported: usize,
    pub ink_pages_imported: usize,
    pub ocr_pages_imported: usize,
    pub brainstorms_converted: usize,
    pub passwords_decrypted: usize,
}

/// Detects the active Classic Qiqqa metadata SQLite DB inside `qiqqa_dir`, explicitly guarding
/// against **GitHub Issue #145** where an Intranet library folder contains a `<6 KB` empty stub
/// `Qiqqa.library` alongside the real `Qiqqa.LibraryMetadata.s3db` + `Qiqqa.LibraryDetail.txt`.
pub fn detect_qiqqa_database(qiqqa_dir: &Path) -> Result<(PathBuf, QiqqaDbKind)> {
    let intranet_db = qiqqa_dir.join("Qiqqa.LibraryMetadata.s3db");
    let local_db = qiqqa_dir.join("Qiqqa.library");

    // Issue #145 guard: prefer populated Intranet DB when present, especially if Qiqqa.library is a stub (<6 KB).
    if intranet_db.is_file() {
        let local_is_stub = !local_db.is_file()
            || fs::metadata(&local_db)
                .map(|m| m.len() < 6144)
                .unwrap_or(true);
        if local_is_stub || qiqqa_dir.join("Qiqqa.LibraryDetail.txt").is_file() {
            return Ok((intranet_db, QiqqaDbKind::IntranetLibrary));
        }
    }
    if local_db.is_file() {
        return Ok((local_db, QiqqaDbKind::LocalLibrary));
    }
    if intranet_db.is_file() {
        return Ok((intranet_db, QiqqaDbKind::IntranetLibrary));
    }
    Err(QiqqaImportError::DatabaseNotFound(
        qiqqa_dir.display().to_string(),
    ))
}

/// Imports an entire Classic Qiqqa library directory into Folio Studio's unified SQLite + BLAKE3 CAS.
pub fn import_qiqqa_library(
    qiqqa_dir: impl AsRef<Path>,
    library_id: &str,
    store: &StudioStore,
    cas: &BlobCas,
) -> Result<QiqqaImportReport> {
    let root = qiqqa_dir.as_ref();
    let (db_path, db_kind) = detect_qiqqa_database(root)?;
    let mut report = QiqqaImportReport {
        db_kind: Some(db_kind),
        db_path: db_path.display().to_string(),
        ..Default::default()
    };

    // Decrypt Qiqqa.pwds if present.
    let pwds_path = root.join("Qiqqa.pwds");
    if pwds_path.is_file()
        && let Ok(raw) = fs::read_to_string(&pwds_path)
    {
        let map = parse_qiqqa_pwds(&raw);
        report.passwords_decrypted = map.len();
    }

    // Load all LibraryItem rows safely in read-only mode, accepting both BLOB and TEXT data affinity.
    let conn = Connection::open_with_flags(&db_path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    let mut by_fp: HashMap<String, HashMap<String, Vec<u8>>> = HashMap::new();

    match db_kind {
        QiqqaDbKind::LocalLibrary => {
            let mut stmt = conn.prepare("SELECT fingerprint, extension, data FROM LibraryItem")?;
            let mut rows = stmt.query([])?;
            while let Some(row) = rows.next()? {
                let fp: String = row.get(0)?;
                let ext: String = row.get(1)?;
                let bytes = read_blob_or_text(row.get_ref(2)?);
                by_fp
                    .entry(fp)
                    .or_default()
                    .insert(ext.to_ascii_lowercase(), bytes);
            }
        }
        QiqqaDbKind::IntranetLibrary => {
            let mut stmt = conn.prepare("SELECT filename, data FROM LibraryItem")?;
            let mut rows = stmt.query([])?;
            while let Some(row) = rows.next()? {
                let filename: String = row.get(0)?;
                let bytes = read_blob_or_text(row.get_ref(1)?);
                if let Some((fp, ext)) = filename.rsplit_once('.') {
                    by_fp
                        .entry(fp.to_string())
                        .or_default()
                        .insert(ext.to_ascii_lowercase(), bytes);
                }
            }
        }
    }

    // Process every document fingerprint.
    for (fp, extensions) in by_fp {
        let meta_json = extensions
            .get("metadata")
            .and_then(|b| decode_qiqqa_dictionary(b));

        let is_deleted = meta_json
            .as_ref()
            .and_then(|m| m.get("Deleted").and_then(|v| v.as_bool()))
            .unwrap_or(false);
        if is_deleted {
            continue;
        }

        let is_vanilla = is_vanilla_reference_fp(&fp);
        let title = meta_json
            .as_ref()
            .and_then(|m| {
                m.get("Title")
                    .or_else(|| m.get("TitleSuggested"))
                    .and_then(|v| v.as_str())
            })
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(&fp)
            .to_string();

        let mut doc = Document::new_minimal(
            library_id,
            if is_vanilla {
                DocKind::Vanilla
            } else {
                DocKind::Pdf
            },
            title,
        );
        doc.legacy_qiqqa_fp = Some(fp.clone());

        if let Some(ref m) = meta_json {
            if let Some(a) = m
                .get("Authors")
                .or_else(|| m.get("AuthorsSuggested"))
                .and_then(|v| v.as_str())
            {
                doc.authors_display = a.to_string();
            }
            if let Some(y) = m
                .get("Year")
                .or_else(|| m.get("YearSuggested"))
                .and_then(|v| v.as_str())
            {
                doc.year = y.trim().parse::<i32>().ok();
            } else if let Some(y) = m.get("Year").and_then(|v| v.as_i64()) {
                doc.year = Some(y as i32);
            }
            if let Some(bib) = m.get("BibTex").and_then(|v| v.as_str()) {
                doc.bibtex_raw = clean_qiqqa_bibtex(bib);
            }
            if let Some(stage) = m.get("ReadingStage").and_then(|v| v.as_str())
                && !stage.trim().is_empty()
            {
                doc.reading_stage = stage.to_string();
            }
            if let Some(rating) = m
                .get("Rating")
                .and_then(|v| v.as_str())
                .and_then(|s| s.parse::<u8>().ok())
            {
                doc.rating = rating.min(5);
            } else if let Some(rating) = m.get("Rating").and_then(|v| v.as_u64()) {
                doc.rating = (rating as u8).min(5);
            }
            if let Some(fav) = m.get("IsFavourite").and_then(|v| v.as_bool()) {
                doc.is_favourite = fav;
            }
            if let Some(hc) = m.get("HaveHardcopy").and_then(|v| v.as_bool()) {
                doc.have_hardcopy = hc;
            }
            if let Some(cval) = m.get("Color") {
                doc.color_argb = parse_qiqqa_color(cval);
            }
            if let Some(added) = m
                .get("DateAddedToDatabase")
                .and_then(|v| v.as_str())
                .and_then(parse_qiqqa_timestamp_ms)
            {
                doc.added_at_ms = added;
            }
            if let Some(pc) = m.get("PageCount").and_then(|v| v.as_i64()) {
                let (pages, ocr_st) = sanitize_qiqqa_page_count(pc);
                doc.page_or_spine_cnt = pages;
                doc.ocr_status = ocr_st;
            }
        }

        // Locate physical PDF inside `documents/<FIRST_CHAR>/<fp>.pdf` (or flat `documents/<fp>.pdf`).
        if !is_vanilla {
            let shard = qiqqa_doc_shard(&fp);
            let candidates = [
                root.join("documents")
                    .join(&shard)
                    .join(format!("{fp}.pdf")),
                root.join("documents").join(format!("{fp}.pdf")),
            ];
            for path in candidates {
                if path.is_file() {
                    let bytes = fs::read(&path)?;
                    let (hash, _) = cas.put_bytes(&bytes, "pdf")?;
                    doc.content_blake3 = Some(hash);
                    doc.file_size_bytes = bytes.len() as u64;
                    report.pdf_files_copied += 1;
                    break;
                }
            }
        }

        store.upsert_document(&doc)?;
        if is_vanilla {
            report.vanilla_references_imported += 1;
        } else {
            report.documents_imported += 1;
        }

        // Tags (`Tags` semicolon-delimited string) + `AutoTags`.
        if let Some(ref m) = meta_json
            && let Some(tag_str) = m.get("Tags").and_then(|v| v.as_str())
        {
            for t in tag_str
                .split(';')
                .map(|s| s.trim())
                .filter(|s| !s.is_empty())
            {
                store.add_document_tag(library_id, &doc.id, t, TagKind::Manual, 1.0)?;
            }
        }

        // Annotations (`.annotations` JSON array or NRBF).
        if let Some(ann_bytes) = extensions.get("annotations") {
            let anns = parse_qiqqa_annotations(ann_bytes);
            for la in anns {
                let anchor_id = new_id();
                let anchor = Anchor {
                    id: anchor_id.clone(),
                    library_id: library_id.to_string(),
                    target_id: doc.id.clone(),
                    locator: AnchorLocator::PdfRect {
                        content_blake3: doc.content_blake3.clone(),
                        page: la.page,
                        rect: la.rect,
                        region_type: "legacy_annotation".into(),
                    },
                    quote: None,
                    created_at_ms: la.created_at_ms,
                    deleted_hlc: None,
                };
                store.upsert_anchor(&anchor)?;
                let ann = Annotation {
                    id: new_id(),
                    library_id: library_id.to_string(),
                    anchor_id,
                    ann_kind: AnnotationKind::Note,
                    color_argb: la.color_argb,
                    body_md: la.text,
                    tags: la.tags,
                    rating: la.rating,
                    follow_up_ms: None,
                    suppress_in_report: la.suppress,
                    legacy_pdf_native: la.legacy_pdf_native,
                    created_at_ms: la.created_at_ms,
                    modified_at_ms: la.created_at_ms,
                    deleted_hlc: None,
                };
                store.upsert_annotation(&ann)?;
                report.annotations_imported += 1;
            }
        }

        // Highlights (`.highlights` with zero-area tombstone drop).
        if let Some(hl_bytes) = extensions.get("highlights") {
            for hl in parse_qiqqa_highlights(hl_bytes) {
                let anchor_id = new_id();
                let anchor = Anchor {
                    id: anchor_id.clone(),
                    library_id: library_id.to_string(),
                    target_id: doc.id.clone(),
                    locator: AnchorLocator::PdfRegion {
                        content_blake3: doc.content_blake3.clone(),
                        page: hl.page,
                        quads: vec![hl.rect],
                        rotation: 0,
                    },
                    quote: None,
                    created_at_ms: now_ms(),
                    deleted_hlc: None,
                };
                store.upsert_anchor(&anchor)?;
                let ann = Annotation {
                    id: new_id(),
                    library_id: library_id.to_string(),
                    anchor_id,
                    ann_kind: AnnotationKind::Highlight,
                    color_argb: qiqqa_highlight_palette_argb(hl.color_index),
                    body_md: String::new(),
                    tags: Vec::new(),
                    rating: 0,
                    follow_up_ms: None,
                    suppress_in_report: false,
                    legacy_pdf_native: false,
                    created_at_ms: now_ms(),
                    modified_at_ms: now_ms(),
                    deleted_hlc: None,
                };
                store.upsert_annotation(&ann)?;
                report.highlights_imported += 1;
            }
        }

        // Inks (`.inks` protobuf-net v2 -> InkNotebook + InkStrokeRecord preserving raw ISF blob).
        if let Some(ink_bytes) = extensions.get("inks") {
            let pages = parse_qiqqa_inks_proto(ink_bytes);
            if !pages.is_empty() {
                let nb_id = new_id();
                let nb = InkNotebook {
                    id: nb_id.clone(),
                    library_id: library_id.to_string(),
                    attached_doc_id: Some(doc.id.clone()),
                    title: format!("Legacy Inks — {}", doc.title),
                    paper_mode: PaperMode::Fixed,
                    template: PaperTemplate::default(),
                    created_at_ms: now_ms(),
                    modified_at_ms: now_ms(),
                    deleted_hlc: None,
                };
                store.upsert_notebook(&nb)?;
                for (page, raw_isf) in pages {
                    let parsed_strokes = parse_isf_strokes_best_effort(&raw_isf);
                    if parsed_strokes.is_empty() {
                        // Preserve lossless archive record even when opaque binary ISF compression is present.
                        let rec = InkStrokeRecord {
                            id: new_id(),
                            notebook_id: nb_id.clone(),
                            page_index: page,
                            layer_id: "legacy_isf".into(),
                            tool_kind: StrokeTool::Pen,
                            color_argb: 0xFF1A1A1A,
                            base_width: 2.0,
                            bbox: [0.0, 0.0, 1.0, 1.0],
                            points_zstd: Vec::new(),
                            recording_id: None,
                            audio_offset_ms: None,
                            legacy_isf_blob: Some(raw_isf),
                            created_at_ms: now_ms(),
                            deleted_hlc: None,
                        };
                        store.upsert_ink_stroke(&rec)?;
                    } else {
                        for pts in parsed_strokes {
                            let encoded = encode_points_zstd(&pts).unwrap_or_default();
                            let rec = InkStrokeRecord {
                                id: new_id(),
                                notebook_id: nb_id.clone(),
                                page_index: page,
                                layer_id: "legacy_isf".into(),
                                tool_kind: StrokeTool::Pen,
                                color_argb: 0xFF1A1A1A,
                                base_width: 2.0,
                                bbox: [0.0, 0.0, 1.0, 1.0],
                                points_zstd: encoded,
                                recording_id: None,
                                audio_offset_ms: None,
                                legacy_isf_blob: Some(raw_isf.clone()),
                                created_at_ms: now_ms(),
                                deleted_hlc: None,
                            };
                            store.upsert_ink_stroke(&rec)?;
                        }
                    }
                    report.ink_pages_imported += 1;
                }
            }
        }

        // Count existing OCR WordList v3 pages on disk (`ocr/<XX>/<fp>.text.<page>.txt`).
        let ocr_dir = root.join("ocr").join(qiqqa_ocr_shard(&fp));
        if ocr_dir.is_dir()
            && let Ok(entries) = fs::read_dir(&ocr_dir)
        {
            let prefix = format!("{fp}.text.");
            for entry in entries.flatten() {
                if let Some(name) = entry.file_name().to_str()
                    && name.starts_with(&prefix)
                    && name.ends_with(".txt")
                    && let Ok(raw) = fs::read_to_string(entry.path())
                    && !parse_qiqqa_wordlist_v3(&raw).is_empty()
                {
                    report.ocr_pages_imported += 1;
                }
            }
        }
    }

    // Convert any `.brain` Brainstorm files located in the library root or `brainstorms/`.
    for search_dir in [root.to_path_buf(), root.join("brainstorms")] {
        if search_dir.is_dir()
            && let Ok(entries) = fs::read_dir(search_dir)
        {
            for entry in entries.flatten() {
                let path = entry.path();
                if path
                    .extension()
                    .and_then(|e| e.to_str())
                    .is_some_and(|e| e.eq_ignore_ascii_case("brain"))
                    && let Ok(bytes) = fs::read(&path)
                    && let Ok(conv) = convert_qiqqa_brain_to_jsoncanvas(&bytes)
                    && let Ok(json_blob) = conv.canvas.to_pretty_json()
                {
                    let rec = CanvasRecord {
                        id: new_id(),
                        library_id: library_id.to_string(),
                        title: conv.title,
                        jsoncanvas_blob: json_blob,
                        created_at_ms: now_ms(),
                        modified_at_ms: now_ms(),
                        deleted_hlc: None,
                    };
                    store.upsert_canvas(&rec)?;
                    report.brainstorms_converted += 1;
                }
            }
        }
    }

    Ok(report)
}

fn read_blob_or_text(v: ValueRef<'_>) -> Vec<u8> {
    match v {
        ValueRef::Blob(b) => b.to_vec(),
        ValueRef::Text(t) => t.to_vec(),
        _ => Vec::new(),
    }
}

fn decode_qiqqa_dictionary(bytes: &[u8]) -> Option<serde_json::Map<String, serde_json::Value>> {
    if let Ok(s) = std::str::from_utf8(bytes) {
        let trimmed = s.trim_start_matches('\u{FEFF}').trim();
        if trimmed.starts_with('{')
            && let Ok(serde_json::Value::Object(map)) = serde_json::from_str(trimmed)
        {
            return Some(map);
        }
    }
    // Fallback: legacy pre-v79 MS-NRBF DictionaryBasedObject
    if let Ok(graph) = nrbf::parse_nrbf(bytes)
        && let Some(root) = graph.root()
    {
        let dict = graph.extract_dictionary(root);
        let mut map = serde_json::Map::new();
        for (k, v) in dict {
            let jv = match v {
                nrbf::NrbfValue::String(s) => serde_json::Value::String(s.clone()),
                nrbf::NrbfValue::Bool(b) => serde_json::Value::Bool(*b),
                nrbf::NrbfValue::Int32(n) => serde_json::Value::from(*n),
                nrbf::NrbfValue::Int64(n) => serde_json::Value::from(*n),
                nrbf::NrbfValue::Double(f) => serde_json::Value::from(*f),
                _ => continue,
            };
            map.insert(k, jv);
        }
        if !map.is_empty() {
            return Some(map);
        }
    }
    None
}

struct LegacyAnnotation {
    page: u32,
    rect: NormRect,
    color_argb: u32,
    text: String,
    tags: Vec<String>,
    rating: u8,
    suppress: bool,
    legacy_pdf_native: bool,
    created_at_ms: i64,
}

fn parse_qiqqa_annotations(bytes: &[u8]) -> Vec<LegacyAnnotation> {
    let mut out = Vec::new();
    let Ok(s) = std::str::from_utf8(bytes) else {
        return out;
    };
    let trimmed = s.trim_start_matches('\u{FEFF}').trim();
    let Ok(serde_json::Value::Array(arr)) = serde_json::from_str(trimmed) else {
        return out;
    };
    for item in arr {
        if item
            .get("Deleted")
            .and_then(|v| v.as_bool())
            .unwrap_or(false)
        {
            continue;
        }
        let page = item.get("Page").and_then(|v| v.as_u64()).unwrap_or(1) as u32;
        let l = item.get("Left").and_then(|v| v.as_f64()).unwrap_or(0.0);
        let t = item.get("Top").and_then(|v| v.as_f64()).unwrap_or(0.0);
        let w = item
            .get("Width")
            .and_then(|v| v.as_f64())
            .unwrap_or(0.1)
            .max(0.001);
        let h = item
            .get("Height")
            .and_then(|v| v.as_f64())
            .unwrap_or(0.05)
            .max(0.001);
        let color_argb = item
            .get("Color")
            .and_then(parse_qiqqa_color)
            .unwrap_or(0xFFFFD54F);
        let text = item
            .get("Text")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let tags = item
            .get("Tags")
            .and_then(|v| v.as_str())
            .map(|s| {
                s.split(';')
                    .map(|t| t.trim().to_string())
                    .filter(|t| !t.is_empty())
                    .collect()
            })
            .unwrap_or_default();
        let rating = item
            .get("Rating")
            .and_then(|v| v.as_str())
            .and_then(|s| s.parse::<u8>().ok())
            .unwrap_or(0);
        let suppress = item
            .get("AnnotationReportSuppressText")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
        let legacy_pdf_native = item
            .get("Legacy")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
        let created_at_ms = item
            .get("DateCreated")
            .and_then(|v| v.as_str())
            .and_then(parse_qiqqa_timestamp_ms)
            .unwrap_or_else(now_ms);

        out.push(LegacyAnnotation {
            page,
            rect: NormRect::new(l, t, w, h),
            color_argb,
            text,
            tags,
            rating,
            suppress,
            legacy_pdf_native,
            created_at_ms,
        });
    }
    out
}
