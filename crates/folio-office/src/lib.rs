//! Open-source Office suite integration for Folio Studio (`MIT OR Apache-2.0`):
//! - **Excel / Spreadsheet Engine:** Powered by pure-Rust [`ironcalc`] (`MIT OR Apache-2.0`),
//!   evaluating 300–500+ Excel-compatible functions (`SUM`, `AVERAGE`, `STDEV`, `MEDIAN`, `IF`,
//!   `COUNTIF`, `SUMIF`, `VLOOKUP`, `XLOOKUP`, `CORREL`, multi-sheet references) with native
//!   `.xlsx` and `.csv` import/export.
//! - **Word Document (`.docx`) Engine:** Pure-Rust OOXML Word `.docx` reader & writer supporting
//!   headings (`H1`–`H3`), styled paragraphs, bullet lists, block quotes, structured tables, and
//!   inline `[@citekey]` academic citation markers compatible with Folio Studio's Hayagriva CSL
//!   1.0.2 formatter.

use std::collections::BTreeMap;
use std::io::{Cursor, Read, Write};

use ironcalc::base::{Model, types::CellType};
use ironcalc::export::save_xlsx_to_writer;
use ironcalc::import::load_from_xlsx_bytes;
use serde::{Deserialize, Serialize};
use thiserror::Error;
use zip::write::SimpleFileOptions;

#[derive(Debug, Error)]
pub enum OfficeError {
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
    #[error("zip error: {0}")]
    Zip(#[from] zip::result::ZipError),
    #[error("xml parse error: {0}")]
    Xml(#[from] roxmltree::Error),
    #[error("spreadsheet engine error: {0}")]
    Spreadsheet(String),
    #[error("invalid docx archive: {0}")]
    InvalidDocx(String),
}

pub type Result<T> = std::result::Result<T, OfficeError>;

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// 1. IRONCALC EXCEL SPREADSHEET ENGINE (.xlsx / .csv + 300+ Excel Formulas)
// ═══════════════════════════════════════════════════════════════════════════════════════════════

/// One cell in a spreadsheet grid carrying both raw user input/formula and evaluated display text.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SpreadsheetCell {
    /// 1-based row index (Excel row 1, 2, 3, ...).
    pub row: u32,
    /// 1-based column index (1 = A, 2 = B, ...).
    pub col: u32,
    /// Raw input entered by the user (e.g. `"=AVERAGE(C2:C8)"` or `"42.5"` or `"Ye (2022)"`).
    pub input: String,
    /// Evaluated formatted display string computed by IronCalc.
    pub display: String,
    /// Text imported as evidence. Do not parse numbers, dates or formulas.
    #[serde(default)]
    pub literal: bool,
}

/// One worksheet inside an IronCalc workbook.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SpreadsheetSheet {
    pub name: String,
    pub rows: u32,
    pub cols: u32,
    pub cells: Vec<SpreadsheetCell>,
}

/// Serializable multi-sheet Excel workbook exchanged between Rust core and desktop UI.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SpreadsheetWorkbook {
    pub title: String,
    pub sheets: Vec<SpreadsheetSheet>,
}

fn build_ironcalc_model<'a>(wb: &'a SpreadsheetWorkbook) -> Result<Model<'a>> {
    let name = if wb.title.trim().is_empty() {
        "FolioWorkbook.xlsx"
    } else {
        wb.title.as_str()
    };
    let mut model = Model::new_empty(name, "en", "UTC", "en").map_err(OfficeError::Spreadsheet)?;
    if wb.sheets.is_empty() {
        return Ok(model);
    }

    for (idx, sheet) in wb.sheets.iter().enumerate() {
        let sheet_name = if sheet.name.trim().is_empty() {
            format!("Sheet{}", idx + 1)
        } else {
            sheet.name.trim().to_string()
        };
        if idx == 0 {
            let _ = model.rename_sheet_by_index(0, &sheet_name);
        } else {
            model
                .add_sheet(&sheet_name)
                .map_err(OfficeError::Spreadsheet)?;
        }
        for cell in &sheet.cells {
            if cell.row == 0 || cell.col == 0 || cell.input.is_empty() {
                continue;
            }
            let pos = (idx as u32, cell.row as i32, cell.col as i32);
            if cell.literal {
                model.update_cell_with_text(pos.0, pos.1, pos.2, &cell.input)
            } else {
                model.set_user_input(pos.0, pos.1, pos.2, cell.input.clone())
            }
            .map_err(OfficeError::Spreadsheet)?;
        }
    }

    model.evaluate();
    Ok(model)
}

fn extract_workbook_from_model(
    title: &str,
    model: &Model<'_>,
    fallback_dims: Option<&[(u32, u32)]>,
) -> SpreadsheetWorkbook {
    let props = model.get_worksheets_properties();
    let mut sheets = Vec::with_capacity(props.len().max(1));

    for (idx, prop) in props.iter().enumerate() {
        let ws = &model.workbook.worksheets[idx];
        let mut max_row = fallback_dims
            .and_then(|d| d.get(idx))
            .map(|(r, _)| *r)
            .unwrap_or(16)
            .max(12);
        let mut max_col = fallback_dims
            .and_then(|d| d.get(idx))
            .map(|(_, c)| *c)
            .unwrap_or(8)
            .max(6);

        let mut coords: BTreeMap<(u32, u32), ()> = BTreeMap::new();
        for (r, c, _) in ws.sheet_data.cells() {
            if r <= 0 || c <= 0 {
                continue;
            }
            let ru = r as u32;
            let cu = c as u32;
            max_row = max_row.max(ru);
            max_col = max_col.max(cu);
            coords.insert((ru, cu), ());
        }

        let mut cells = Vec::with_capacity(coords.len());
        for (ru, cu) in coords.keys().copied() {
            let display = model
                .get_formatted_cell_value(idx as u32, ru as i32, cu as i32)
                .unwrap_or_default();
            let formula = model
                .get_cell_formula(idx as u32, ru as i32, cu as i32)
                .ok()
                .flatten();
            // Retain the distinction on native evaluation and XLSX re-import,
            // including text that resembles a formula or a numeric identifier.
            let literal = formula.is_none()
                && model.get_cell_type(idx as u32, ru as i32, cu as i32) == Ok(CellType::Text);
            let input = formula.unwrap_or_else(|| display.clone());
            if input.is_empty() && display.is_empty() {
                continue;
            }
            cells.push(SpreadsheetCell {
                row: ru,
                col: cu,
                input,
                display,
                literal,
            });
        }

        sheets.push(SpreadsheetSheet {
            name: prop.name.clone(),
            rows: max_row.min(500),
            cols: max_col.min(52),
            cells,
        });
    }

    SpreadsheetWorkbook {
        title: title.to_string(),
        sheets,
    }
}

/// Evaluates all Excel formulas in a [`SpreadsheetWorkbook`] using the pure-Rust IronCalc engine.
pub fn evaluate_workbook(wb: &SpreadsheetWorkbook) -> Result<SpreadsheetWorkbook> {
    let model = build_ironcalc_model(wb)?;
    let dims: Vec<(u32, u32)> = wb.sheets.iter().map(|s| (s.rows, s.cols)).collect();
    Ok(extract_workbook_from_model(&wb.title, &model, Some(&dims)))
}

/// Imports a real Excel `.xlsx` binary archive into an evaluated [`SpreadsheetWorkbook`].
pub fn import_xlsx_bytes(bytes: &[u8], title: &str) -> Result<SpreadsheetWorkbook> {
    let workbook = load_from_xlsx_bytes(bytes, title, "en", "UTC")
        .map_err(|e| OfficeError::Spreadsheet(format!("{e:?}")))?;
    let mut model = Model::from_workbook(workbook, "en").map_err(OfficeError::Spreadsheet)?;
    model.evaluate();
    Ok(extract_workbook_from_model(title, &model, None))
}

/// Exports a [`SpreadsheetWorkbook`] (with live evaluated values & formulas) to Excel `.xlsx` bytes.
pub fn export_xlsx_bytes(wb: &SpreadsheetWorkbook) -> Result<Vec<u8>> {
    let model = build_ironcalc_model(wb)?;
    let cursor = save_xlsx_to_writer(&model, Cursor::new(Vec::new()))
        .map_err(|e| OfficeError::Spreadsheet(format!("{e:?}")))?;
    Ok(cursor.into_inner())
}

/// Parses RFC-4180 CSV text into an evaluated single-sheet [`SpreadsheetWorkbook`].
pub fn import_csv_text(title: &str, csv_text: &str) -> Result<SpreadsheetWorkbook> {
    let mut cells = Vec::new();
    let mut max_row = 12u32;
    let mut max_col = 6u32;

    let mut chars = csv_text.chars().peekable();
    let records = std::iter::from_fn(|| {
        chars.peek()?;
        Some(parse_csv_record(&mut chars))
    });
    for (r_idx, fields) in records.enumerate() {
        let row_num = (r_idx + 1) as u32;
        max_row = max_row.max(row_num);
        max_col = max_col.max(fields.len() as u32);
        for (c_idx, val) in fields.into_iter().enumerate() {
            if val.is_empty() {
                continue;
            }
            cells.push(SpreadsheetCell {
                row: row_num,
                col: (c_idx + 1) as u32,
                input: val.clone(),
                display: val,
                literal: false,
            });
        }
    }

    let wb = SpreadsheetWorkbook {
        title: title.to_string(),
        sheets: vec![SpreadsheetSheet {
            name: "Data".into(),
            rows: max_row.max(16),
            cols: max_col.max(8),
            cells,
        }],
    };
    evaluate_workbook(&wb)
}

/// Exports a single worksheet's evaluated display values as RFC-4180 CSV text.
pub fn export_sheet_csv(sheet: &SpreadsheetSheet) -> String {
    let mut grid = BTreeMap::new();
    let mut max_r = 0u32;
    let mut max_c = 0u32;
    for cell in &sheet.cells {
        if !cell.display.is_empty() {
            grid.insert((cell.row, cell.col), cell);
            max_r = max_r.max(cell.row);
            max_c = max_c.max(cell.col);
        }
    }
    let mut out = String::new();
    for r in 1..=max_r {
        for c in 1..=max_c {
            if c > 1 {
                out.push(',');
            }
            let Some(cell) = grid.get(&(r, c)) else {
                continue;
            };
            let val = cell.display.as_str();
            // CSV has no cell types. Protect literal text when another spreadsheet
            // opens the file. A quote marker belongs inside RFC-4180 field quoting.
            let start = val.trim_start_matches(|ch: char| ch.is_whitespace() || ch == '\u{feff}');
            let guarded;
            let val = if cell.literal && start.starts_with(['=', '+', '-', '@', '\'']) {
                guarded = format!("'{val}");
                guarded.as_str()
            } else {
                val
            };
            if val.contains([',', '"', '\n', '\r']) {
                out.push('"');
                out.push_str(&val.replace('"', "\"\""));
                out.push('"');
            } else {
                out.push_str(val);
            }
        }
        out.push('\n');
    }
    out
}

fn parse_csv_record(chars: &mut std::iter::Peekable<std::str::Chars<'_>>) -> Vec<String> {
    let mut fields = Vec::new();
    let mut cur = String::new();
    let mut in_quotes = false;
    while let Some(ch) = chars.next() {
        if in_quotes {
            if ch == '"' {
                if chars.peek() == Some(&'"') {
                    chars.next();
                    cur.push('"');
                } else {
                    in_quotes = false;
                }
            } else {
                cur.push(ch);
            }
        } else if ch == '"' {
            in_quotes = true;
        } else if ch == '\n' || ch == '\r' {
            if ch == '\r' && chars.peek() == Some(&'\n') {
                chars.next();
            }
            break;
        } else if ch == ',' {
            fields.push(std::mem::take(&mut cur));
        } else {
            cur.push(ch);
        }
    }
    fields.push(cur);
    fields
}

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// 2. RICH WORD DOCUMENT (.docx) OPEN-SOURCE OOXML EDITOR ENGINE (Pure Rust, MIT/Apache-2.0)
// ═══════════════════════════════════════════════════════════════════════════════════════════════

/// Structured block inside an editable Word `.docx` document.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum WordBlock {
    Heading {
        level: u8,
        text: String,
    },
    Paragraph {
        text: String,
        #[serde(default)]
        bold: bool,
        #[serde(default)]
        italic: bool,
    },
    Bullet {
        text: String,
    },
    Quote {
        text: String,
    },
    Table {
        rows: Vec<Vec<String>>,
    },
}

/// Editable Word document representation exchanged between Rust OOXML codec & desktop WYSIWYG pane.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct WordDocumentModel {
    pub title: String,
    pub blocks: Vec<WordBlock>,
}

/// Parses a Microsoft Word `.docx` binary archive into an editable [`WordDocumentModel`].
pub fn import_docx_bytes(bytes: &[u8], fallback_title: &str) -> Result<WordDocumentModel> {
    let mut archive = zip::ZipArchive::new(Cursor::new(bytes))?;
    let mut xml = String::new();
    archive
        .by_name("word/document.xml")
        .map_err(|_| OfficeError::InvalidDocx("missing word/document.xml".into()))?
        .read_to_string(&mut xml)?;

    let doc = roxmltree::Document::parse(&xml)?;
    let Some(body) = doc.descendants().find(|n| n.has_tag_name("body")) else {
        return Err(OfficeError::InvalidDocx("missing w:body element".into()));
    };

    let mut blocks = Vec::new();
    let mut title = fallback_title.to_string();

    for child in body.children().filter(|n| n.is_element()) {
        match child.tag_name().name() {
            "p" => {
                let mut text = String::new();
                let mut bold = false;
                let mut italic = false;
                let mut style_val = String::new();
                let mut has_numpr = false;

                for desc in child.descendants() {
                    if desc.has_tag_name("pStyle")
                        && let Some(val) = desc
                            .attributes()
                            .find(|a| a.name() == "val")
                            .map(|a| a.value())
                    {
                        style_val = val.to_ascii_lowercase();
                    } else if desc.has_tag_name("numPr") {
                        has_numpr = true;
                    } else if desc.has_tag_name("b") {
                        bold = true;
                    } else if desc.has_tag_name("i") {
                        italic = true;
                    } else if desc.has_tag_name("t")
                        && let Some(t) = desc.text()
                    {
                        text.push_str(t);
                    } else if desc.has_tag_name("tab") {
                        text.push('\t');
                    } else if desc.has_tag_name("br") {
                        text.push('\n');
                    }
                }

                let trimmed = text.trim();
                if trimmed.is_empty() {
                    continue;
                }

                if style_val.contains("heading1") || style_val == "title" {
                    if title == fallback_title {
                        title = trimmed.to_string();
                    }
                    blocks.push(WordBlock::Heading {
                        level: 1,
                        text: trimmed.to_string(),
                    });
                } else if style_val.contains("heading2") || style_val == "subtitle" {
                    blocks.push(WordBlock::Heading {
                        level: 2,
                        text: trimmed.to_string(),
                    });
                } else if style_val.contains("heading3") {
                    blocks.push(WordBlock::Heading {
                        level: 3,
                        text: trimmed.to_string(),
                    });
                } else if style_val.contains("quote") || style_val.contains("intensequote") {
                    blocks.push(WordBlock::Quote {
                        text: trimmed.to_string(),
                    });
                } else if has_numpr || style_val.contains("list") {
                    blocks.push(WordBlock::Bullet {
                        text: trimmed.to_string(),
                    });
                } else {
                    blocks.push(WordBlock::Paragraph {
                        text: trimmed.to_string(),
                        bold,
                        italic,
                    });
                }
            }
            "tbl" => {
                let mut rows = Vec::new();
                for tr in child.children().filter(|n| n.has_tag_name("tr")) {
                    let mut row = Vec::new();
                    for tc in tr.children().filter(|n| n.has_tag_name("tc")) {
                        let cell_text: String = tc
                            .descendants()
                            .filter(|n| n.has_tag_name("t"))
                            .filter_map(|n| n.text())
                            .collect::<Vec<_>>()
                            .join(" ");
                        row.push(cell_text.trim().to_string());
                    }
                    if !row.is_empty() {
                        rows.push(row);
                    }
                }
                if !rows.is_empty() {
                    blocks.push(WordBlock::Table { rows });
                }
            }
            _ => {}
        }
    }

    if blocks.is_empty() {
        blocks.push(WordBlock::Heading {
            level: 1,
            text: title.clone(),
        });
        blocks.push(WordBlock::Paragraph {
            text: String::new(),
            bold: false,
            italic: false,
        });
    }

    Ok(WordDocumentModel { title, blocks })
}

fn xml_escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

/// Serializes a [`WordDocumentModel`] into a valid Microsoft Word `.docx` OOXML archive.
pub fn export_docx_bytes(doc: &WordDocumentModel) -> Result<Vec<u8>> {
    let mut body_xml = String::new();

    for block in &doc.blocks {
        match block {
            WordBlock::Heading { level, text } => {
                let lvl = (*level).clamp(1, 3);
                let sz = match lvl {
                    1 => 34,
                    2 => 26,
                    _ => 22,
                };
                body_xml.push_str(&format!(
                    r#"<w:p><w:pPr><w:pStyle w:val="Heading{lvl}"/><w:spacing w:before="200" w:after="100"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="{sz}"/></w:rPr><w:t xml:space="preserve">{}</w:t></w:r></w:p>"#,
                    xml_escape(text)
                ));
            }
            WordBlock::Paragraph { text, bold, italic } => {
                let mut rpr = String::new();
                if *bold {
                    rpr.push_str("<w:b/>");
                }
                if *italic {
                    rpr.push_str("<w:i/>");
                }
                let rpr_xml = if rpr.is_empty() {
                    String::new()
                } else {
                    format!("<w:rPr>{rpr}</w:rPr>")
                };
                body_xml.push_str(&format!(
                    r#"<w:p><w:pPr><w:spacing w:after="120"/></w:pPr><w:r>{rpr_xml}<w:t xml:space="preserve">{}</w:t></w:r></w:p>"#,
                    xml_escape(text)
                ));
            }
            WordBlock::Bullet { text } => {
                body_xml.push_str(&format!(
                    r#"<w:p><w:pPr><w:pStyle w:val="ListParagraph"/><w:ind w:left="420"/></w:pPr><w:r><w:t xml:space="preserve">• {}</w:t></w:r></w:p>"#,
                    xml_escape(text)
                ));
            }
            WordBlock::Quote { text } => {
                body_xml.push_str(&format!(
                    r#"<w:p><w:pPr><w:pStyle w:val="Quote"/><w:ind w:left="540" w:right="360"/></w:pPr><w:r><w:rPr><w:i/></w:rPr><w:t xml:space="preserve">{}</w:t></w:r></w:p>"#,
                    xml_escape(text)
                ));
            }
            WordBlock::Table { rows } => {
                body_xml.push_str(
                    r#"<w:tbl><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4" w:color="BDB6A8"/><w:bottom w:val="single" w:sz="4" w:color="BDB6A8"/><w:left w:val="single" w:sz="4" w:color="BDB6A8"/><w:right w:val="single" w:sz="4" w:color="BDB6A8"/><w:insideH w:val="single" w:sz="4" w:color="DED8CC"/><w:insideV w:val="single" w:sz="4" w:color="DED8CC"/></w:tblBorders></w:tblPr>"#,
                );
                for (r_idx, row) in rows.iter().enumerate() {
                    body_xml.push_str("<w:tr>");
                    for cell in row {
                        let rpr = if r_idx == 0 {
                            "<w:rPr><w:b/></w:rPr>"
                        } else {
                            ""
                        };
                        body_xml.push_str(&format!(
                            r#"<w:tc><w:p><w:r>{rpr}<w:t xml:space="preserve">{}</w:t></w:r></w:p></w:tc>"#,
                            xml_escape(cell)
                        ));
                    }
                    body_xml.push_str("</w:tr>");
                }
                body_xml.push_str("</w:tbl>");
            }
        }
    }

    let document_xml = format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>{body_xml}<w:sectPr/></w:body>
</w:document>"#
    );

    let content_types = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>"#;

    let rels = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>"#;

    let word_rels = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>"#;

    let styles_xml = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:rPr><w:b/><w:sz w:val="34"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:rPr><w:b/><w:sz w:val="26"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:rPr><w:b/><w:sz w:val="22"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/></w:style>
  <w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:rPr><w:i/></w:rPr></w:style>
</w:styles>"#;

    let mut cursor = Cursor::new(Vec::new());
    {
        let mut zip = zip::ZipWriter::new(&mut cursor);
        let opts = SimpleFileOptions::default();
        zip.start_file("[Content_Types].xml", opts)?;
        zip.write_all(content_types.as_bytes())?;
        zip.start_file("_rels/.rels", opts)?;
        zip.write_all(rels.as_bytes())?;
        zip.start_file("word/_rels/document.xml.rels", opts)?;
        zip.write_all(word_rels.as_bytes())?;
        zip.start_file("word/styles.xml", opts)?;
        zip.write_all(styles_xml.as_bytes())?;
        zip.start_file("word/document.xml", opts)?;
        zip.write_all(document_xml.as_bytes())?;
        zip.finish()?;
    }
    Ok(cursor.into_inner())
}

/// Converts a [`WordDocumentModel`] into clean Markdown preserving headings, quotes, lists & tables.
pub fn word_document_to_markdown(doc: &WordDocumentModel) -> String {
    let mut out = String::new();
    for block in &doc.blocks {
        match block {
            WordBlock::Heading { level, text } => {
                let hashes = "#".repeat((*level).clamp(1, 3) as usize);
                out.push_str(&format!("{hashes} {text}\n\n"));
            }
            WordBlock::Paragraph { text, bold, italic } => {
                if *bold && *italic {
                    out.push_str(&format!("***{text}***\n\n"));
                } else if *bold {
                    out.push_str(&format!("**{text}**\n\n"));
                } else if *italic {
                    out.push_str(&format!("*{text}*\n\n"));
                } else {
                    out.push_str(&format!("{text}\n\n"));
                }
            }
            WordBlock::Bullet { text } => out.push_str(&format!("- {text}\n")),
            WordBlock::Quote { text } => out.push_str(&format!("> {text}\n\n")),
            WordBlock::Table { rows } => {
                for (idx, row) in rows.iter().enumerate() {
                    out.push_str("| ");
                    out.push_str(&row.join(" | "));
                    out.push_str(" |\n");
                    if idx == 0 {
                        out.push_str("| ");
                        out.push_str(&vec!["---"; row.len()].join(" | "));
                        out.push_str(" |\n");
                    }
                }
                out.push('\n');
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clipped_evidence_remains_text_when_recalculated_and_reopened() {
        let texts = [
            "=SUM(C2:C2)",
            "0017",
            "5/6",
            "> 5 mg/L",
            "- 3.15",
            "a, b\n=SUM(C2:C2)",
        ];
        let mut cells: Vec<_> = texts
            .iter()
            .enumerate()
            .map(|(i, value)| SpreadsheetCell {
                row: i as u32 + 2,
                col: 4,
                input: value.to_string(),
                display: String::new(),
                literal: true,
            })
            .collect();
        cells.push(SpreadsheetCell {
            row: 2,
            col: 3,
            input: "3".into(),
            display: String::new(),
            literal: false,
        });
        cells.push(SpreadsheetCell {
            row: 2,
            col: 5,
            input: "=SUM(C2:C2)".into(),
            display: String::new(),
            literal: false,
        });
        let wb = SpreadsheetWorkbook {
            title: "Quotes".into(),
            sheets: vec![SpreadsheetSheet {
                name: "Evidence".into(),
                rows: 12,
                cols: 8,
                cells,
            }],
        };
        let calculated = evaluate_workbook(&wb).unwrap();
        let reopened =
            import_xlsx_bytes(&export_xlsx_bytes(&calculated).unwrap(), "Evidence.xlsx").unwrap();
        let again = evaluate_workbook(&reopened).unwrap();
        for book in [&calculated, &reopened, &again] {
            let cells = &book.sheets[0].cells;
            for (i, text) in texts.iter().enumerate() {
                let c = cells
                    .iter()
                    .find(|c| c.row == i as u32 + 2 && c.col == 4)
                    .unwrap();
                assert_eq!(&c.input, text);
                assert_eq!(&c.display, text);
                assert!(c.literal);
            }
            let formula = cells.iter().find(|c| c.col == 5).unwrap();
            assert!(!formula.literal);
            assert_eq!(formula.display, "3");
        }
        let csv = export_sheet_csv(&again.sheets[0]);
        assert!(csv.contains(",'=SUM(C2:C2),3"));
        let recovered = import_csv_text("Quotes", &csv).unwrap();
        let cells = &recovered.sheets[0].cells;
        assert!(
            cells
                .iter()
                .any(|c| c.row == 2 && c.col == 4 && c.literal && c.display == texts[0])
        );
        assert!(
            cells
                .iter()
                .any(|c| c.row == 7 && c.col == 4 && c.display == texts[5])
        );
    }

    #[test]
    fn ironcalc_evaluates_formulas_and_roundtrips_real_xlsx() {
        let wb = SpreadsheetWorkbook {
            title: "EvidenceMatrix.xlsx".into(),
            sheets: vec![
                SpreadsheetSheet {
                    name: "Studies".into(),
                    rows: 10,
                    cols: 5,
                    cells: vec![
                        SpreadsheetCell {
                            row: 1,
                            col: 1,
                            input: "Study".into(),
                            display: String::new(),
                            literal: false,
                        },
                        SpreadsheetCell {
                            row: 1,
                            col: 2,
                            input: "SampleN".into(),
                            display: String::new(),
                            literal: false,
                        },
                        SpreadsheetCell {
                            row: 1,
                            col: 3,
                            input: "EffectSize".into(),
                            display: String::new(),
                            literal: false,
                        },
                        SpreadsheetCell {
                            row: 2,
                            col: 1,
                            input: "Ye2022".into(),
                            display: String::new(),
                            literal: false,
                        },
                        SpreadsheetCell {
                            row: 2,
                            col: 2,
                            input: "120".into(),
                            display: String::new(),
                            literal: false,
                        },
                        SpreadsheetCell {
                            row: 2,
                            col: 3,
                            input: "0.74".into(),
                            display: String::new(),
                            literal: false,
                        },
                        SpreadsheetCell {
                            row: 3,
                            col: 1,
                            input: "Liu2025".into(),
                            display: String::new(),
                            literal: false,
                        },
                        SpreadsheetCell {
                            row: 3,
                            col: 2,
                            input: "80".into(),
                            display: String::new(),
                            literal: false,
                        },
                        SpreadsheetCell {
                            row: 3,
                            col: 3,
                            input: "0.86".into(),
                            display: String::new(),
                            literal: false,
                        },
                        SpreadsheetCell {
                            row: 4,
                            col: 1,
                            input: "Total".into(),
                            display: String::new(),
                            literal: false,
                        },
                        SpreadsheetCell {
                            row: 4,
                            col: 2,
                            input: "=SUM(B2:B3)".into(),
                            display: String::new(),
                            literal: false,
                        },
                        SpreadsheetCell {
                            row: 4,
                            col: 3,
                            input: "=AVERAGE(C2:C3)".into(),
                            display: String::new(),
                            literal: false,
                        },
                        SpreadsheetCell {
                            row: 5,
                            col: 2,
                            input: "=IF(B4>=200,\"Adequate\",\"Small\")".into(),
                            display: String::new(),
                            literal: false,
                        },
                    ],
                },
                SpreadsheetSheet {
                    name: "Summary".into(),
                    rows: 6,
                    cols: 4,
                    cells: vec![
                        SpreadsheetCell {
                            row: 1,
                            col: 1,
                            input: "DoubledN".into(),
                            display: String::new(),
                            literal: false,
                        },
                        SpreadsheetCell {
                            row: 1,
                            col: 2,
                            input: "=Studies!B4*2".into(),
                            display: String::new(),
                            literal: false,
                        },
                    ],
                },
            ],
        };

        let evaluated = evaluate_workbook(&wb).unwrap();
        let studies = &evaluated.sheets[0];
        let sum_cell = studies
            .cells
            .iter()
            .find(|c| c.row == 4 && c.col == 2)
            .unwrap();
        let avg_cell = studies
            .cells
            .iter()
            .find(|c| c.row == 4 && c.col == 3)
            .unwrap();
        let if_cell = studies
            .cells
            .iter()
            .find(|c| c.row == 5 && c.col == 2)
            .unwrap();
        assert_eq!(sum_cell.display, "200");
        assert_eq!(avg_cell.display, "0.8");
        assert_eq!(if_cell.display, "Adequate");

        let summary_cell = evaluated.sheets[1]
            .cells
            .iter()
            .find(|c| c.row == 1 && c.col == 2)
            .unwrap();
        assert_eq!(summary_cell.display, "400");

        let xlsx = export_xlsx_bytes(&wb).unwrap();
        assert!(xlsx.len() > 2000 && &xlsx[..2] == b"PK");

        let reloaded = import_xlsx_bytes(&xlsx, "Reloaded.xlsx").unwrap();
        assert_eq!(reloaded.sheets.len(), 2);
        let reloaded_sum = reloaded.sheets[0]
            .cells
            .iter()
            .find(|c| c.row == 4 && c.col == 2)
            .unwrap();
        assert_eq!(reloaded_sum.display, "200");
        assert!(reloaded_sum.input.to_ascii_uppercase().contains("SUM"));
    }

    #[test]
    fn docx_blocks_roundtrip_headings_tables_and_citations() {
        let doc = WordDocumentModel {
            title: "Systematic Review Synthesis".into(),
            blocks: vec![
                WordBlock::Heading {
                    level: 1,
                    text: "Systematic Review Synthesis".into(),
                },
                WordBlock::Paragraph {
                    text:
                        "Spaced repetition scheduling outperforms static intervals [@ye2022fsrs]."
                            .into(),
                    bold: false,
                    italic: false,
                },
                WordBlock::Quote {
                    text: "Active recall coupled with FSRS halves total study time.".into(),
                },
                WordBlock::Bullet {
                    text: "Key finding verified across 10,000 review logs.".into(),
                },
                WordBlock::Table {
                    rows: vec![
                        vec!["Paper".into(), "Method".into(), "Score".into()],
                        vec!["Ye (2022)".into(), "FSRS".into(), "0.91".into()],
                    ],
                },
            ],
        };

        let bytes = export_docx_bytes(&doc).unwrap();
        assert!(bytes.len() > 600 && &bytes[..2] == b"PK");

        let parsed = import_docx_bytes(&bytes, "Fallback").unwrap();
        assert_eq!(parsed.title, "Systematic Review Synthesis");
        assert_eq!(parsed.blocks.len(), 5);
        assert!(matches!(
            &parsed.blocks[0],
            WordBlock::Heading { level: 1, .. }
        ));
        assert!(matches!(&parsed.blocks[4], WordBlock::Table { rows } if rows.len() == 2));

        let md = word_document_to_markdown(&parsed);
        assert!(md.contains("[@ye2022fsrs]"));
        assert!(md.contains("| Ye (2022) | FSRS | 0.91 |"));
    }

    #[test]
    fn csv_import_and_export_work() {
        let csv = "Item,Score\nAlpha,10\nBeta,20\nTotal,=SUM(B2:B3)\n";
        let wb = import_csv_text("Scores.csv", csv).unwrap();
        let total = wb.sheets[0]
            .cells
            .iter()
            .find(|c| c.row == 4 && c.col == 2)
            .unwrap();
        assert_eq!(total.display, "30");
        let out_csv = export_sheet_csv(&wb.sheets[0]);
        assert!(out_csv.contains("Total,30"));
    }
}
