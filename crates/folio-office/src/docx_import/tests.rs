use super::*;
use crate::export_docx_bytes;
use std::io::Write;
use zip::{ZipWriter, write::SimpleFileOptions};

fn archive(xml: &str) -> Vec<u8> {
    let mut out = ZipWriter::new(Cursor::new(Vec::new()));
    out.start_file("word/document.xml", SimpleFileOptions::default())
        .unwrap();
    out.write_all(xml.as_bytes()).unwrap();
    out.finish().unwrap().into_inner()
}

fn parse_body(body: &str) -> Result<WordDocumentModel> {
    let xml = format!(r#"<w:document xmlns:w="{STRICT}"><w:body>{body}</w:body></w:document>"#);
    import_docx_bytes(&archive(&xml), "Not document text")
}

#[test]
fn runs_are_adjacent_and_cell_paragraphs_are_distinct() {
    let model = parse_body(
        r#"<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Before </w:t></w:r><w:r><w:t>after</w:t></w:r></w:p>
        <w:tbl><w:tr><w:tc>
        <w:p><w:r><w:t>1</w:t></w:r><w:r><w:t>2</w:t></w:r></w:p>
        <w:p><w:r><w:t>34</w:t><w:br/><w:t>56</w:t><w:tab/><w:t>x</w:t><w:cr/></w:r></w:p>
        <w:p/><w:p><w:r><w:t>  </w:t></w:r></w:p>
        </w:tc></w:tr></w:tbl>"#,
    )
    .unwrap();
    assert_eq!(model.title, "");
    assert_eq!(
        model.blocks[0],
        WordBlock::Paragraph {
            text: "Before after".into(),
            bold: false,
            italic: false
        }
    );
    assert_eq!(
        model.blocks[1],
        WordBlock::Table {
            rows: vec![vec!["12\n34\n56\tx\n\n\n  ".into()]]
        }
    );
    assert_eq!(
        import_docx_bytes(&export_docx_bytes(&model).unwrap(), "X").unwrap(),
        model
    );
}

#[test]
fn two_cycles_preserve_blanks_authored_bullets_title_whitespace_and_breaks() {
    let mut model = parse_body(
        r#"<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Heading</w:t></w:r></w:p>
        <w:p/><w:p><w:r><w:t>  </w:t></w:r></w:p>
        <w:p><w:pPr><w:pStyle w:val="ListBullet"/></w:pPr><w:r><w:t>• Literal</w:t></w:r></w:p>
        <w:p><w:r><w:t>• Prose</w:t></w:r></w:p>"#,
    )
    .unwrap();
    assert_eq!(model.title, "");
    assert_eq!(model.blocks.len(), 5);
    assert_eq!(
        model.blocks[3],
        WordBlock::Bullet {
            text: "• Literal".into()
        }
    );
    assert!(matches!(&model.blocks[4], WordBlock::Paragraph {text,..} if text == "• Prose"));
    model.blocks.push(WordBlock::Paragraph {
        text: "\n\t  🔬 <> &\n  ".into(),
        bold: true,
        italic: true,
    });
    for title in ["", " A distinct & authored title\nsecond line "] {
        model.title = title.into();
        let mut loaded = model.clone();
        for _ in 0..2 {
            let encoded = export_docx_bytes(&loaded).unwrap();
            loaded = import_docx_bytes(&encoded, "Never use this").unwrap();
            assert_eq!(loaded, model);
        }
    }
}

#[test]
fn malformed_or_unsupported_documents_do_not_create_drafts() {
    for body in [
        "",
        "<w:sectPr/>",
        "<w:p><w:r><w:drawing/></w:r></w:p>",
        "<w:altChunk/>",
        "<w:p><w:r><w:t>before</w:t></w:r></w:p><w:p></w:t><w:p>after</w:p>",
    ] {
        assert!(parse_body(body).is_err());
    }
    for xml in [
        r#"<document><body><p><t>Foreign</t></p></body></document>"#,
        &format!(
            r#"<!DOCTYPE document><w:document xmlns:w="{MAIN}"><w:body><w:p><w:r><w:t>text</w:t></w:r></w:p></w:body></w:document>"#
        ),
        &format!(r#"<w:document xmlns:w="{MAIN}"><w:body/><w:body/></w:document>"#),
    ] {
        assert!(import_docx_bytes(&archive(xml), "Unrelated").is_err());
    }
}

#[test]
fn sizes_and_structure_are_bounded() {
    let oversized = archive(&"x".repeat(MAX_XML as usize + 1));
    assert!(
        import_docx_bytes(&oversized, "")
            .unwrap_err()
            .to_string()
            .contains("12 MB")
    );
    assert!(
        import_docx_bytes(&vec![0; MAX_DOCX as usize + 1], "")
            .unwrap_err()
            .to_string()
            .contains("64 MB")
    );
    let paragraphs = "<w:p><w:r><w:t>a</w:t></w:r></w:p>".repeat(5001);
    assert!(
        parse_body(&paragraphs)
            .unwrap_err()
            .to_string()
            .contains("5,000")
    );
    let cells = format!(
        "<w:tbl><w:tr>{}</w:tr></w:tbl>",
        "<w:tc><w:p/></w:tc>".repeat(10_001)
    );
    assert!(
        parse_body(&cells)
            .unwrap_err()
            .to_string()
            .contains("10,000")
    );
}
