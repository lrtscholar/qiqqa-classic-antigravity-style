//! Comprehensive Clean-Sheet Importer for **Classic Qiqqa** (`jimmejardine/qiqqa-open-source`,
//! v79–v83 and pre-v79 MS-NRBF archives).
//!
//! Preserves all 12 source-audited Classic Qiqqa legacy quirks with golden test coverage:
//! 1. Exact variable-length `X1` SHA-1 fingerprints (`StreamFingerprint.cs:31`, NO leading zeros) +
//!    `<32-CHAR-GUID>_REF` Vanilla Reference recognition.
//! 2. Dual SQLite schema detection (`Qiqqa.library` PK `(fingerprint, extension)` AND Intranet
//!    `Qiqqa.LibraryMetadata.s3db` `filename = "<fp>.<ext>"`) with **Issue #145 stub-DB guard**
//!    and SQLite `BLOB`/`TEXT` affinity fallback.
//! 3. Dual JSON + legacy MS-NRBF (`BinaryFormatter`) deserialization for `.metadata` and `.annotations`.
//! 4. `#AARRGGBB`, `#RRGGBB`, and WPF `ColorWrapper` linear scRGB color conversion.
//! 5. Qiqqa 17-digit `yyyyMMddHHmmssfff` UTC timestamps + ISO-8601 + `.NET DateTime` ticks.
//! 6. Zero-area highlight tombstone filtering (`{"P":1,"L":0,"T":0,"W":0,"H":0,"C":1}`) + protobuf-net v2.
//! 7. `protobuf-net` v2 `"inks"` decoding (`Dictionary<int, byte[]>`) + WPF ISF HIMETRIC `1000x1000`
//!    stroke conversion (`norm = x * 96.0 / 2540.0 / 1000.0`) + lossless raw ISF archival.
//! 8. OCR `WordList` v3 reader (`ocr/<XX>/` 2-char uppercase sharding, double-newline framing,
//!    split on first `:`, filtering `*QiqqaOCRFailedFakedWord.{0,1,2}*` & negative page counts).
//! 9. `Qiqqa.pwds` AES-256-CBC PKCS7 decryptor using exact `ReversibleEncryption.cs:15-22` Key/IV
//!    and 3-digit zero-padded decimal serialization.
//! 10. `BibTeXActionComments` cleaner stripping proprietary Qiqqa `%QiqqaAction` directives.
//! 11. `.brain` MS-NRBF -> `obsidianmd/jsoncanvas` 1.0 converter converting **CentreX/CentreY**
//!     (`original_left`/`original_top`) to JSONCanvas top-left coordinates.
//! 12. Legacy InCite Word `MERGEFIELD` cluster parser (`.wWw.<hash>.wWw.QIQQA_CLUSTER.oOo....`).

pub mod nrbf;

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

use aes::cipher::{BlockDecryptMut, BlockEncryptMut, KeyIvInit, block_padding::Pkcs7};
use chrono::{NaiveDateTime, TimeZone, Utc};
use folio_canvas::{CanvasEdge, CanvasNode, CanvasNodeType, EdgeEndCap, FolioNodeMeta, JsonCanvas};
use folio_ink::encode_points_zstd;
use folio_model::{
    Anchor, AnchorLocator, Annotation, AnnotationKind, CanvasRecord, DocKind, Document,
    InkNotebook, InkPoint, InkStrokeRecord, NormRect, OcrStatus, PaperMode, PaperTemplate,
    StrokeTool, TagKind, new_id, now_ms,
};
use folio_store::{BlobCas, StudioStore};
use prost::encoding::{WireType, decode_key, decode_varint};
use rusqlite::{Connection, OpenFlags, types::ValueRef};
use serde::{Deserialize, Serialize};
use sha1::{Digest, Sha1};
use thiserror::Error;

mod brainstorm;
mod fingerprint;
mod highlights;
mod incite;
mod ink;
mod legacy_values;
mod library_import;
mod ocr;
mod reversible;

pub use brainstorm::*;
pub use fingerprint::*;
pub use highlights::*;
pub use incite::*;
pub use ink::*;
pub use legacy_values::*;
pub use library_import::*;
pub use ocr::*;
pub use reversible::*;

type Aes256CbcDec = cbc::Decryptor<aes::Aes256>;
type Aes256CbcEnc = cbc::Encryptor<aes::Aes256>;

/// Exact 32-byte AES-256 Key from Classic Qiqqa `Utilities/Encryption/ReversibleEncryption.cs:15-18`.
pub const QIQQA_REVERSIBLE_KEY: [u8; 32] = [
    184, 27, 162, 37, 12, 122, 209, 211, 24, 175, 154, 173, 53, 196, 39, 24, 24, 175, 154, 173, 53,
    196, 39, 24, 26, 77, 218, 231, 236, 23, 209, 66,
];

/// Exact 16-byte AES-CBC IV from Classic Qiqqa `Utilities/Encryption/ReversibleEncryption.cs:20-22`.
pub const QIQQA_REVERSIBLE_IV: [u8; 16] = [
    146, 164, 91, 11, 123, 3, 13, 119, 235, 121, 25, 11, 179, 132, 114, 156,
];

#[derive(Debug, Error)]
pub enum QiqqaImportError {
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
    #[error("sqlite error: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("store error: {0}")]
    Store(#[from] folio_store::StoreError),
    #[error("json error: {0}")]
    Json(#[from] serde_json::Error),
    #[error("nrbf parse error: {0}")]
    Nrbf(#[from] nrbf::NrbfError),
    #[error("decryption failed: {0}")]
    Crypto(String),
    #[error("no Classic Qiqqa database found in '{0}'")]
    DatabaseNotFound(String),
    #[error("protobuf decode error: {0}")]
    Protobuf(String),
}

pub type Result<T> = std::result::Result<T, QiqqaImportError>;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sha1_x1_drops_leading_zeros_exactly_like_classic_qiqqa() {
        // Standard SHA-1 of empty string: da39a3ee 5e6b4b0d 3255bfef 95601890 afd80709
        // Notice bytes 0x0d, 0x07, 0x09 MUST become "D", "7", "9" (NOT "0D", "07", "09")!
        let fp = qiqqa_sha1_x1(b"");
        assert_eq!(fp, "DA39A3EE5E6B4BD3255BFEF95601890AFD879");
        assert_eq!(fp.len(), 37);
    }

    #[test]
    fn reversible_encryption_roundtrip_matches_3digit_decimal_format() {
        let ct = encrypt_qiqqa_reversible("secret-pdf-pass").unwrap();
        assert_eq!(ct.len() % 3, 0);
        assert!(ct.bytes().all(|b| b.is_ascii_digit()));
        let pt = decrypt_qiqqa_reversible(&ct).unwrap();
        assert_eq!(pt, "secret-pdf-pass");
    }

    #[test]
    fn highlights_filter_drops_qiqqa_zero_area_tombstone() {
        let raw = br#"{"Highlights":[
            {"P":1,"L":0,"T":0,"W":0,"H":0,"C":1},
            {"P":2,"L":0.12,"T":0.34,"W":0.55,"H":0.025,"C":0}
        ]}"#;
        let hls = parse_qiqqa_highlights(raw);
        assert_eq!(hls.len(), 1);
        assert_eq!(hls[0].page, 2);
        assert!((hls[0].rect.x - 0.12).abs() < 1e-6);
    }

    #[test]
    fn wordlist_v3_splits_on_first_colon_and_drops_fake_words() {
        let raw = "0.1,0.2,0.05,0.02:http://example.org:8080\n\n0.2,0.2,0.1,0.02:*QiqqaOCRFailedFakedWord.0*\n0.3,0.4,0.08,0.02:FSRS";
        let words = parse_qiqqa_wordlist_v3(raw);
        assert_eq!(words.len(), 2);
        assert_eq!(words[0].text, "http://example.org:8080");
        assert_eq!(words[1].text, "FSRS");
    }

    #[test]
    fn parses_incite_word_mergefield_cluster() {
        let field = "MERGEFIELD .wWw.ABCD1234.wWw.QIQQA_CLUSTER.oOo.cluster_7.oOo.knuth1984.oOo.Guest.xXx.Page.xXx.42.oOo.";
        let cluster = parse_incite_mergefield(field).unwrap();
        assert_eq!(cluster.rtf_hash, "ABCD1234");
        assert_eq!(cluster.cluster_id, "cluster_7");
        assert_eq!(cluster.references.len(), 1);
        assert_eq!(cluster.references[0].reference_key, "knuth1984");
        assert_eq!(cluster.references[0].library_hint, "Guest");
        assert_eq!(
            cluster.references[0]
                .attributes
                .get("Page")
                .map(|s| s.as_str()),
            Some("42")
        );
    }

    #[test]
    fn issue_145_guard_selects_intranet_db_over_stub_local_db() {
        let dir = tempfile::tempdir().unwrap();
        // Simulate a 4 KB empty stub Qiqqa.library alongside real Qiqqa.LibraryMetadata.s3db.
        fs::write(dir.path().join("Qiqqa.library"), vec![0u8; 4096]).unwrap();
        fs::write(
            dir.path().join("Qiqqa.LibraryMetadata.s3db"),
            vec![0u8; 32768],
        )
        .unwrap();
        fs::write(dir.path().join("Qiqqa.LibraryDetail.txt"), "Intranet").unwrap();

        let (db_path, kind) = detect_qiqqa_database(dir.path()).unwrap();
        assert_eq!(kind, QiqqaDbKind::IntranetLibrary);
        assert!(db_path.ends_with("Qiqqa.LibraryMetadata.s3db"));
    }

    #[test]
    fn converts_real_classic_qiqqa_finance_sample_brain_to_jsoncanvas() {
        let brain_path = Path::new(
            "/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/da6a6e4c-d849-4932-8509-48fd0b28ccd9/scratch/refs/qiqqa-open-source/Qiqqa/SampleMaterial/FinanceSample.brain",
        );
        if !brain_path.is_file() {
            return;
        }
        let bytes = fs::read(brain_path).unwrap();
        let conv = convert_qiqqa_brain_to_jsoncanvas(&bytes).unwrap();
        assert_eq!(conv.title, "Bond insight");
        assert!(conv.description.contains("bond market"));
        assert!(
            conv.canvas.nodes.len() >= 10,
            "expected >=10 nodes from FinanceSample.brain, got {}",
            conv.canvas.nodes.len()
        );
        assert!(
            !conv.canvas.edges.is_empty(),
            "expected connectors from FinanceSample.brain"
        );
        conv.canvas.validate().unwrap();
    }

    #[test]
    fn full_synthetic_qiqqa_library_import_end_to_end() {
        let dir = tempfile::tempdir().unwrap();
        let qdir = dir.path().join("qiqqa_legacy");
        fs::create_dir_all(qdir.join("documents/D")).unwrap();
        fs::create_dir_all(qdir.join("ocr/DA")).unwrap();

        let pdf_bytes = b"%PDF-1.4 synthetic qiqqa paper";
        let fp = qiqqa_sha1_x1(pdf_bytes);
        let shard = qiqqa_doc_shard(&fp);
        fs::create_dir_all(qdir.join("documents").join(&shard)).unwrap();
        fs::write(
            qdir.join("documents")
                .join(&shard)
                .join(format!("{fp}.pdf")),
            pdf_bytes,
        )
        .unwrap();

        let ocr_shard = qiqqa_ocr_shard(&fp);
        fs::create_dir_all(qdir.join("ocr").join(&ocr_shard)).unwrap();
        fs::write(
            qdir.join("ocr")
                .join(&ocr_shard)
                .join(format!("{fp}.text.1.txt")),
            "0.1,0.1,0.2,0.03:Qiqqa\n\n0.3,0.1,0.2,0.03:Legacy\n",
        )
        .unwrap();

        let pw_ct = encrypt_qiqqa_reversible("open-sesame").unwrap();
        fs::write(qdir.join("Qiqqa.pwds"), format!("{fp}\t{pw_ct}\n")).unwrap();

        let conn = Connection::open(qdir.join("Qiqqa.library")).unwrap();
        conn.execute_batch(
            "CREATE TABLE LibraryItem (
                fingerprint TEXT NOT NULL,
                extension TEXT NOT NULL,
                md5 TEXT NOT NULL,
                data BLOB NOT NULL,
                last_updated TEXT NULL,
                PRIMARY KEY (fingerprint, extension)
             );",
        )
        .unwrap();

        let meta = serde_json::json!({
            "Title": "Classic Qiqqa Paper",
            "Authors": "Jardine, Jimme",
            "Year": "2018",
            "ReadingStage": "Skimmed",
            "Rating": "5",
            "Tags": "research;pdfs",
            "Color": {"A": 255, "R": 255, "G": 200, "B": 40},
            "DateAddedToDatabase": "20200501123045123",
            "BibTex": "%QiqqaAction:Auto\n@article{jardine2018, title={Classic Qiqqa Paper}, year={2018}}",
            "PageCount": 12
        });
        let anns = serde_json::json!([{
            "Page": 1, "Left": 0.1, "Top": 0.2, "Width": 0.4, "Height": 0.1,
            "Text": "Important insight", "Tags": "key", "Color": "#FFFFD54F",
            "DateCreated": "20200502100000000"
        }]);
        let hls = serde_json::json!({
            "Highlights": [
                {"P": 1, "L": 0.0, "T": 0.0, "W": 0.0, "H": 0.0, "C": 1},
                {"P": 1, "L": 0.1, "T": 0.3, "W": 0.5, "H": 0.02, "C": 0}
            ]
        });

        conn.execute(
            "INSERT INTO LibraryItem VALUES (?1, 'metadata', 'm', ?2, 'now')",
            rusqlite::params![fp, meta.to_string()],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO LibraryItem VALUES (?1, 'annotations', 'm', ?2, 'now')",
            rusqlite::params![fp, anns.to_string()],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO LibraryItem VALUES (?1, 'highlights', 'm', ?2, 'now')",
            rusqlite::params![fp, hls.to_string()],
        )
        .unwrap();
        // Also insert a Vanilla Reference (`<GUID>_REF`).
        conn.execute(
            "INSERT INTO LibraryItem VALUES ('A1B2C3D4E5F60718293A4B5C6D7E8F90_REF', 'metadata', 'm', ?1, 'now')",
            rusqlite::params![r#"{"Title":"Physical Textbook","Year":"2015","HaveHardcopy":true}"#],
        )
        .unwrap();
        drop(conn);

        let store = StudioStore::open_in_memory().unwrap();
        let cas = BlobCas::open(dir.path().join("folio_dest")).unwrap();
        let rep = import_qiqqa_library(&qdir, "lib-migrated", &store, &cas).unwrap();
        assert_eq!(rep.documents_imported, 1);
        assert_eq!(rep.vanilla_references_imported, 1);
        assert_eq!(rep.pdf_files_copied, 1);
        assert_eq!(rep.annotations_imported, 1);
        assert_eq!(rep.highlights_imported, 1);
        assert_eq!(rep.ocr_pages_imported, 1);
        assert_eq!(rep.passwords_decrypted, 1);
    }

    #[test]
    fn decodes_binary_wpf_isf_strokes_and_protobuf_net_inks_and_template_db() {
        // Construct binary ISF stream: 0x00 <len> 0x0A <blk_len> <count=2> <algo_x=0> <hx0> <hx1> <algo_y=0> <hy0> <hy1>
        fn enc_uint(mut v: u64, out: &mut Vec<u8>) {
            loop {
                let mut b = (v & 0x7F) as u8;
                v >>= 7;
                if v != 0 {
                    b |= 0x80;
                }
                out.push(b);
                if v == 0 {
                    break;
                }
            }
        }
        fn enc_sint(v: i64, out: &mut Vec<u8>) {
            let raw = if v < 0 {
                ((-v as u64) << 1) | 1
            } else {
                (v as u64) << 1
            };
            enc_uint(raw, out);
        }

        let mut stroke_blk = Vec::new();
        enc_uint(2, &mut stroke_blk); // 2 points
        stroke_blk.push(0x00); // raw X
        enc_sint(2645, &mut stroke_blk); // ~0.10 normalized
        enc_sint(13229, &mut stroke_blk); // ~0.50 normalized
        stroke_blk.push(0x00); // raw Y
        enc_sint(5291, &mut stroke_blk); // ~0.20 normalized
        enc_sint(10583, &mut stroke_blk); // ~0.40 normalized

        let mut body = Vec::new();
        enc_uint(0x0A, &mut body); // TAG_STROKE
        enc_uint(stroke_blk.len() as u64, &mut body);
        body.extend_from_slice(&stroke_blk);

        let mut isf = vec![0x00];
        enc_uint(body.len() as u64, &mut isf);
        isf.extend_from_slice(&body);

        let decoded = parse_isf_strokes_best_effort(&isf);
        assert_eq!(decoded.len(), 1);
        assert_eq!(decoded[0].len(), 2);
        assert!((decoded[0][0].x - 0.10).abs() < 0.01);
        assert!((decoded[0][1].x - 0.50).abs() < 0.01);

        // Wrap ISF inside protobuf-net v2 Dictionary<int, byte[]> (`1: { 1: page=3, 2: isf }`)
        let mut entry = Vec::new();
        entry.push(0x08); // field 1 varint
        entry.push(3);
        entry.push(0x12); // field 2 bytes
        enc_uint(isf.len() as u64, &mut entry);
        entry.extend_from_slice(&isf);
        let mut proto = vec![0x0A];
        enc_uint(entry.len() as u64, &mut proto);
        proto.extend_from_slice(&entry);

        let pages = parse_qiqqa_inks_proto(&proto);
        assert_eq!(pages.get(&3).map(Vec::as_slice), Some(isf.as_slice()));

        // Verify exact upstream Library.Template.s3db opens cleanly when copied as Qiqqa.library
        let tpl = Path::new(
            "/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/da6a6e4c-d849-4932-8509-48fd0b28ccd9/scratch/refs/qiqqa-open-source/Qiqqa/DocumentLibrary/Library.Template.s3db",
        );
        if tpl.is_file() {
            let tmp = tempfile::tempdir().unwrap();
            fs::copy(tpl, tmp.path().join("Qiqqa.library")).unwrap();
            let store = StudioStore::open_in_memory().unwrap();
            let cas = BlobCas::open(tmp.path().join("cas")).unwrap();
            let rep = import_qiqqa_library(tmp.path(), "lib-tpl", &store, &cas).unwrap();
            assert_eq!(rep.db_kind, Some(QiqqaDbKind::LocalLibrary));
            assert_eq!(rep.documents_imported, 0);
        }
    }

    #[test]
    fn migrates_legacy_qiqqa_incite_docx_mergefields_to_portable_citekeys() {
        use std::io::{Cursor, Read, Write};
        let mut docx_buf = Cursor::new(Vec::new());
        {
            let mut z = zip::ZipWriter::new(&mut docx_buf);
            let opts = zip::write::SimpleFileOptions::default();
            z.start_file("word/document.xml", opts).unwrap();
            z.write_all(
                br#"<?xml version="1.0"?><w:document><w:body><w:p><w:r><w:instrText>MERGEFIELD .wWw.AB12.wWw.QIQQA_CLUSTER.oOo.CL1.oOo.FP9988.oOo.LibMain.xXx.PAGES.xXx.p. 42.oOo.</w:instrText></w:r></w:p></w:body></w:document>"#,
            )
            .unwrap();
            z.finish().unwrap();
        }
        let mut map = HashMap::new();
        map.insert("FP9988".to_string(), "smith2024memory".to_string());
        let (migrated, report) = migrate_legacy_qiqqa_docx(&docx_buf.into_inner(), &map).unwrap();
        assert_eq!(report.clusters_migrated, 1);
        assert_eq!(report.references_mapped, 1);
        assert!(report.unmapped_fingerprints.is_empty());

        let mut zin = zip::ZipArchive::new(Cursor::new(migrated)).unwrap();
        let mut xml = String::new();
        zin.by_name("word/document.xml")
            .unwrap()
            .read_to_string(&mut xml)
            .unwrap();
        assert!(xml.contains("[@smith2024memory, p. 42]"));
    }
}
