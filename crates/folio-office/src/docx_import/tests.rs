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
fn read_visible_ranges_not_settings_or_deleted_runs() {
    let p = r#"<w:p><w:pPr><w:tabs><w:tab w:pos="540"/></w:tabs></w:pPr>
      <w:r><w:t>10</w:t><w:noBreakHyphen/></w:r>
      <w:del><w:r><w:t>11</w:t><w:br/></w:r></w:del>
      <w:moveFrom><w:r><w:t>13</w:t></w:r></w:moveFrom>
      <w:r><w:rPr><w:vanish/></w:rPr><w:t>14</w:t></w:r>
      <w:ins><w:hyperlink><w:r><w:t>12</w:t><w:tab/><w:t>out</w:t><w:softHyphen/><w:t>come</w:t></w:r></w:hyperlink></w:ins>
      </w:p>"#;
    let model = parse_body(&format!("{p}<w:tbl><w:tr><w:tc>{p}</w:tc></w:tr></w:tbl>")).unwrap();
    let expected = "10\u{2011}12\tout\u{ad}come";
    assert!(matches!(&model.blocks[0], WordBlock::Paragraph {text,..} if text == expected));
    assert_eq!(
        model.blocks[1],
        WordBlock::Table {
            rows: vec![vec![expected.to_owned()]]
        }
    );
    assert_eq!(
        import_docx_bytes(&export_docx_bytes(&model).unwrap(), "").unwrap(),
        model
    );
    assert!(parse_body("<w:p><w:pPr><w:tabs><w:tab/></w:tabs></w:pPr></w:p>").is_err());
}

#[test]
fn wrapped_blocks_and_table_cells_keep_visible_document_order() {
    let model = parse_body(
        r#"<w:p><w:r><w:t>Introduction</w:t></w:r></w:p>
        <w:sdt><w:sdtPr><w:p><w:r><w:t>Property</w:t></w:r></w:p></w:sdtPr><w:sdtContent>
          <w:p><w:r><w:t>The primary endpoint FAILED.</w:t></w:r></w:p>
          <w:del><w:p><w:r><w:t>Deleted</w:t></w:r></w:p></w:del>
          <w:customXml><w:tbl><w:sdt><w:sdtContent><w:tr>
            <w:sdt><w:sdtContent><w:tc><w:p><w:r><w:t>Visible cell</w:t></w:r></w:p></w:tc></w:sdtContent></w:sdt>
            <w:tc><w:p><w:r><w:t>Next cell</w:t></w:r></w:p></w:tc>
          </w:tr></w:sdtContent></w:sdt></w:tbl></w:customXml>
          <w:ins><w:sdt><w:sdtContent><w:p><w:r><w:t>Details</w:t></w:r></w:p></w:sdtContent></w:sdt></w:ins>
        </w:sdtContent></w:sdt>
        <w:moveFrom><w:p><w:r><w:t>Moved</w:t></w:r></w:p></w:moveFrom>
        <w:p><w:r><w:t>Conclusion</w:t></w:r></w:p>"#,
    )
    .unwrap();
    let paragraph = |text: &str| WordBlock::Paragraph {
        text: text.into(),
        bold: false,
        italic: false,
    };
    assert_eq!(
        model.blocks,
        vec![
            paragraph("Introduction"),
            paragraph("The primary endpoint FAILED."),
            WordBlock::Table {
                rows: vec![vec!["Visible cell".into(), "Next cell".into()]]
            },
            paragraph("Details"),
            paragraph("Conclusion"),
        ]
    );
    assert_eq!(
        import_docx_bytes(&export_docx_bytes(&model).unwrap(), "").unwrap(),
        model
    );
}

#[test]
fn each_heading_references_a_defined_style_and_outline_level() {
    let model = WordDocumentModel {
        title: String::new(),
        blocks: (1..=9)
            .map(|level| WordBlock::Heading {
                level,
                text: format!("Section {level}"),
            })
            .collect(),
    };
    let bytes = export_docx_bytes(&model).unwrap();
    assert_eq!(import_docx_bytes(&bytes, "").unwrap(), model);
    let mut zip = zip::ZipArchive::new(Cursor::new(&bytes)).unwrap();
    let mut xml = String::new();
    zip.by_name("word/styles.xml")
        .unwrap()
        .read_to_string(&mut xml)
        .unwrap();
    let styles = Document::parse(&xml).unwrap();
    for level in 1..=9 {
        let id = format!("Heading{level}");
        let matches: Vec<_> = styles
            .descendants()
            .filter(|n| n.attribute((MAIN, "styleId")) == Some(id.as_str()))
            .collect();
        assert_eq!(matches.len(), 1);
        let outline = matches[0]
            .descendants()
            .find(|n| tagged(*n, MAIN, "outlineLvl"))
            .unwrap();
        assert_eq!(
            outline.attribute((MAIN, "val")),
            Some((level - 1).to_string().as_str())
        );
    }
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
