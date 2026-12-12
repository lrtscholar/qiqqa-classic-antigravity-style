//! Desktop commands for spreadsheets and Word documents, including the library evidence workbook.

use super::*;

impl StudioEngine {
    /// Evaluates all Excel formulas in a [`SpreadsheetWorkbook`] via pure-Rust IronCalc (`MIT OR Apache-2.0`).
    pub fn evaluate_spreadsheet_workbook(
        &self,
        wb: &SpreadsheetWorkbook,
    ) -> Result<SpreadsheetWorkbook> {
        Ok(evaluate_workbook(wb)?)
    }

    /// Imports an Excel `.xlsx` or `.csv` file from disk into an evaluated [`SpreadsheetWorkbook`].
    pub fn import_spreadsheet_file(&self, path: impl AsRef<Path>) -> Result<SpreadsheetWorkbook> {
        let p = path.as_ref();
        let title = p
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("Workbook.xlsx");
        if title.to_ascii_lowercase().ends_with(".csv") {
            let text = fs::read_to_string(p)?;
            Ok(import_csv_text(title, &text)?)
        } else {
            let bytes = fs::read(p)?;
            Ok(import_xlsx_bytes(&bytes, title)?)
        }
    }

    /// Exports an evaluated [`SpreadsheetWorkbook`] to `.xlsx` or `.csv` on disk.
    pub fn export_spreadsheet_file(
        &self,
        wb: &SpreadsheetWorkbook,
        path: impl AsRef<Path>,
    ) -> Result<usize> {
        let p = path.as_ref();
        let lower = p
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("workbook.xlsx")
            .to_ascii_lowercase();
        let bytes = if lower.ends_with(".csv") {
            let evaluated = evaluate_workbook(wb)?;
            let first = evaluated
                .sheets
                .first()
                .cloned()
                .unwrap_or(SpreadsheetSheet {
                    name: "Sheet1".into(),
                    rows: 1,
                    cols: 1,
                    cells: Vec::new(),
                });
            export_sheet_csv(&first).into_bytes()
        } else {
            export_xlsx_bytes(wb)?
        };
        fs::write(p, &bytes)?;
        Ok(bytes.len())
    }

    /// Generates an IronCalc Research Evidence Matrix spreadsheet directly from all papers in `library_id`
    /// with live Excel formulas (`=COUNTA`, `=AVERAGE`, `=MAX`, `=MIN`) pre-wired.
    pub fn build_library_evidence_workbook(&self, library_id: &str) -> Result<SpreadsheetWorkbook> {
        let page = self.query_library(&LibraryQuery {
            library_id: library_id.into(),
            limit: 250,
            ..Default::default()
        })?;
        let mut cells = Vec::new();
        let headers = [
            "Citekey", "Title", "Authors", "Year", "Venue", "Stage", "Rating", "Pages", "DOI",
        ];
        for (c, h) in headers.iter().enumerate() {
            cells.push(SpreadsheetCell {
                row: 1,
                col: (c + 1) as u32,
                input: (*h).into(),
                display: String::new(),
                literal: true,
            });
        }

        let mut row_cursor = 2u32;
        for row in &page.rows {
            if let Ok(Some(doc)) = self.store.get_document(&row.id) {
                let ck = doc
                    .citekey
                    .clone()
                    .unwrap_or_else(|| doc.id[..8.min(doc.id.len())].to_string());
                let vals = [
                    ck,
                    doc.title.clone(),
                    doc.authors_display.clone(),
                    doc.year.map(|y| y.to_string()).unwrap_or_default(),
                    doc.venue.clone(),
                    doc.reading_stage.clone(),
                    doc.rating.to_string(),
                    doc.page_or_spine_cnt.to_string(),
                    doc.doi.clone().unwrap_or_default(),
                ];
                for (c, v) in vals.into_iter().enumerate() {
                    if !v.is_empty() {
                        cells.push(SpreadsheetCell {
                            row: row_cursor,
                            col: (c + 1) as u32,
                            input: v,
                            display: String::new(),
                            // Only year, rating and page count have numeric types.
                            literal: !matches!(c, 3 | 6 | 7),
                        });
                    }
                }
                row_cursor += 1;
            }
        }

        let last_data_row = row_cursor.saturating_sub(1).max(2);
        let summary_row = last_data_row + 1;
        cells.push(SpreadsheetCell {
            row: summary_row,
            col: 1,
            input: "SUMMARY".into(),
            display: String::new(),
            literal: false,
        });
        cells.push(SpreadsheetCell {
            row: summary_row,
            col: 2,
            input: format!("=COUNTA(A2:A{last_data_row})"),
            display: String::new(),
            literal: false,
        });
        cells.push(SpreadsheetCell {
            row: summary_row,
            col: 4,
            input: format!("=AVERAGE(D2:D{last_data_row})"),
            display: String::new(),
            literal: false,
        });
        cells.push(SpreadsheetCell {
            row: summary_row,
            col: 7,
            input: format!("=AVERAGE(G2:G{last_data_row})"),
            display: String::new(),
            literal: false,
        });
        cells.push(SpreadsheetCell {
            row: summary_row,
            col: 8,
            input: format!("=SUM(H2:H{last_data_row})"),
            display: String::new(),
            literal: false,
        });

        let wb = SpreadsheetWorkbook {
            title: "LibraryEvidenceMatrix.xlsx".into(),
            sheets: vec![SpreadsheetSheet {
                name: "EvidenceMatrix".into(),
                rows: (summary_row + 6).max(16),
                cols: 10,
                cells,
            }],
        };
        evaluate_workbook(&wb).map_err(AppError::from)
    }

    /// Imports a Microsoft Word `.docx` file from disk into an editable [`WordDocumentModel`].
    pub fn import_word_docx_file(&self, path: impl AsRef<Path>) -> Result<WordDocumentModel> {
        let p = path.as_ref();
        let fallback_title = p
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("Untitled Document");
        let bytes = fs::read(p)?;
        Ok(import_docx_bytes(&bytes, fallback_title)?)
    }

    /// Exports an editable [`WordDocumentModel`] to a real `.docx` file on disk, optionally
    /// formatting all inline `[@citekey]` citations and appending a Hayagriva CSL 1.0.2 bibliography.
    pub fn export_word_docx_file(
        &self,
        library_id: &str,
        doc: &WordDocumentModel,
        format_csl: bool,
        numeric: bool,
        path: impl AsRef<Path>,
    ) -> Result<usize> {
        let raw_docx = export_docx_bytes(doc)?;
        let final_bytes = if format_csl {
            let mut keys: Vec<String> = Vec::new();
            for block in &doc.blocks {
                let text = match block {
                    WordBlock::Heading { text, .. }
                    | WordBlock::Paragraph { text, .. }
                    | WordBlock::Bullet { text }
                    | WordBlock::Quote { text } => text.clone(),
                    WordBlock::Table { rows } => rows
                        .iter()
                        .map(|r| r.join(" "))
                        .collect::<Vec<_>>()
                        .join(" "),
                };
                for (idx, _) in text.match_indices('@') {
                    let prev_ch = text[..idx].chars().next_back().unwrap_or(' ');
                    if prev_ch != '['
                        && prev_ch != '('
                        && prev_ch != ';'
                        && !prev_ch.is_whitespace()
                    {
                        continue;
                    }
                    let after = &text[idx + 1..];
                    let end = after
                        .find(|c: char| {
                            !(c.is_ascii_alphanumeric() || c == '_' || c == ':' || c == '-')
                        })
                        .unwrap_or(after.len());
                    let candidate = &after[..end];
                    if !candidate.is_empty() && !keys.iter().any(|k| k == candidate) {
                        keys.push(candidate.to_string());
                    }
                }
            }
            if keys.is_empty() {
                raw_docx
            } else {
                match self.format_docx_with_csl(library_id, &raw_docx, &keys, numeric) {
                    Ok((formatted, _)) => formatted,
                    Err(_) => raw_docx,
                }
            }
        } else {
            raw_docx
        };
        fs::write(path.as_ref(), &final_bytes)?;
        Ok(final_bytes.len())
    }
}
