//! Clean-sheet PDF academic reading & structural intelligence engine:
//! - Fast pure-Rust metadata, text, DOI, and arXiv extraction (`lopdf`)
//! - **XY-Cut++** hierarchical multi-column reading-order recovery (arXiv:2504.10258)
//! - **KOReader-inspired** smart margin auto-cropping & column reflow viewports
//! - **Sioyek-inspired** Smart Jump target & callout detection (Figures, Tables, Equations, Citations)
//! - Pluggable `PdfTileRenderer` trait ready for Chromium `pdfium-render` high-DPI tile streaming.

use std::collections::HashMap;
use std::sync::LazyLock;

use folio_model::NormRect;
use regex::Regex;
use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum PdfError {
    #[error("lopdf error: {0}")]
    Lopdf(#[from] lopdf::Error),
    #[error("invalid pdf: {0}")]
    Invalid(String),
}

pub type Result<T> = std::result::Result<T, PdfError>;

/// Extracted academic metadata and per-page text from a PDF file.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ExtractedPdf {
    pub page_count: u32,
    pub title: Option<String>,
    pub author: Option<String>,
    pub subject: Option<String>,
    pub doi: Option<String>,
    pub arxiv_id: Option<String>,
    pub pages: Vec<ExtractedPdfPage>,
    pub needs_ocr: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExtractedPdfPage {
    pub page: u32,
    pub text: String,
    pub word_count: usize,
}

static DOI_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)\b(10\.\d{4,9}/[-._;()/:A-Z0-9]+)\b").unwrap());
static ARXIV_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)\barXiv[:\s]+(\d{4}\.\d{4,5}(?:v\d+)?)\b").unwrap());

/// Extracts metadata, embedded page text, DOI, arXiv ID, and OCR credibility check from PDF bytes.
pub fn extract_pdf_from_bytes(bytes: &[u8]) -> Result<ExtractedPdf> {
    let doc = lopdf::Document::load_mem(bytes)?;
    let pages_map = doc.get_pages();
    let page_count = pages_map.len() as u32;

    let mut title = None;
    let mut author = None;
    let mut subject = None;

    if let Ok(info_ref) = doc.trailer.get(b"Info")
        && let Ok(info_dict) = doc.dereference(info_ref).and_then(|(_, obj)| obj.as_dict())
    {
        title = read_pdf_info_str(info_dict, b"Title");
        author = read_pdf_info_str(info_dict, b"Author");
        subject = read_pdf_info_str(info_dict, b"Subject");
    }

    let mut pages = Vec::with_capacity(page_count as usize);
    let mut total_words = 0usize;
    let mut doi = None;
    let mut arxiv_id = None;

    for page_num in 1..=page_count {
        let text = doc.extract_text(&[page_num]).unwrap_or_default();
        let wc = text.split_whitespace().count();
        total_words += wc;
        if page_num <= 2 {
            if doi.is_none()
                && let Some(c) = DOI_RE.captures(&text)
            {
                doi = Some(c[1].trim_end_matches(['.', ',', ';', ')']).to_string());
            }
            if arxiv_id.is_none()
                && let Some(c) = ARXIV_RE.captures(&text)
            {
                arxiv_id = Some(c[1].to_string());
            }
        }
        pages.push(ExtractedPdfPage {
            page: page_num,
            text,
            word_count: wc,
        });
    }

    // Credibility heuristic (modeled after QiqqaOCR WordListCredibility): <15 words/page implies scan.
    let needs_ocr = page_count > 0 && (total_words as f64 / page_count as f64) < 15.0;

    Ok(ExtractedPdf {
        page_count,
        title,
        author,
        subject,
        doi,
        arxiv_id,
        pages,
        needs_ocr,
    })
}

fn read_pdf_info_str(dict: &lopdf::Dictionary, key: &[u8]) -> Option<String> {
    let obj = dict.get(key).ok()?;
    let bytes = obj.as_str().ok()?;
    let s = if bytes.starts_with(&[0xFE, 0xFF]) {
        let u16s: Vec<u16> = bytes[2..]
            .as_chunks::<2>()
            .0
            .iter()
            .map(|c| u16::from_be_bytes([c[0], c[1]]))
            .collect();
        String::from_utf16_lossy(&u16s)
    } else {
        String::from_utf8_lossy(bytes).into_owned()
    };
    let trimmed = s.trim();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed.to_string())
    }
}

/// Semantic layout block kind used by XY-Cut++ reading order and KOReader column reflow.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BlockKind {
    Title,
    Heading,
    Body,
    Figure,
    Table,
    Equation,
    Caption,
    Header,
    Footer,
    Footnote,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LayoutBlock {
    pub id: usize,
    pub rect: NormRect,
    pub kind: BlockKind,
    pub text: String,
}

/// **XY-Cut++** hierarchical reading-order recovery (arXiv:2504.10258).
///
/// 1. Pre-masks headers, footers, and wide cross-column spans (titles/full-width figures) so they
///    never block vertical gutter detection between academic journal columns.
/// 2. Recursively partitions remaining blocks using whitespace projection profiles, prioritizing
///    vertical column splits when a clear vertical gutter exists, otherwise horizontal splits.
/// 3. Re-attaches masked spanning elements in vertical-order slots (headers first, cross-column
///    titles/figures at their exact Y anchor, footers/footnotes last).
pub fn xy_cut_plus_plus(blocks: &[LayoutBlock]) -> Vec<usize> {
    if blocks.is_empty() {
        return Vec::new();
    }

    let mut headers = Vec::new();
    let mut footers = Vec::new();
    let mut spanning = Vec::new();
    let mut column_items = Vec::new();

    for (idx, b) in blocks.iter().enumerate() {
        match b.kind {
            BlockKind::Header => headers.push(idx),
            BlockKind::Footer | BlockKind::Footnote => footers.push(idx),
            _ => {
                // Cross-column spanning title/figure/table (> 62% of page width, centered across midline)
                let crosses_mid = b.rect.x < 0.42 && (b.rect.x + b.rect.w) > 0.58;
                if b.rect.w > 0.62 && crosses_mid {
                    spanning.push(idx);
                } else {
                    column_items.push(idx);
                }
            }
        }
    }

    headers.sort_by(|&a, &b| blocks[a].rect.y.total_cmp(&blocks[b].rect.y));
    footers.sort_by(|&a, &b| blocks[a].rect.y.total_cmp(&blocks[b].rect.y));
    spanning.sort_by(|&a, &b| blocks[a].rect.y.total_cmp(&blocks[b].rect.y));

    // Partition page vertically into horizontal bands separated by cross-column spanning elements!
    let mut ordered = Vec::with_capacity(blocks.len());
    ordered.extend(headers);

    let mut y_cursor = f64::NEG_INFINITY;
    for span_idx in spanning {
        let span_y = blocks[span_idx].rect.y;
        let band: Vec<usize> = column_items
            .iter()
            .copied()
            .filter(|&i| {
                let cy = blocks[i].rect.y + blocks[i].rect.h * 0.5;
                cy >= y_cursor && cy < span_y
            })
            .collect();
        ordered.extend(recursive_xy_cut(blocks, &band, 0));
        ordered.push(span_idx);
        y_cursor = span_y;
    }

    let tail_band: Vec<usize> = column_items
        .iter()
        .copied()
        .filter(|&i| {
            let cy = blocks[i].rect.y + blocks[i].rect.h * 0.5;
            cy >= y_cursor
        })
        .collect();
    ordered.extend(recursive_xy_cut(blocks, &tail_band, 0));
    ordered.extend(footers);
    ordered
}

fn recursive_xy_cut(blocks: &[LayoutBlock], indices: &[usize], depth: usize) -> Vec<usize> {
    if indices.len() <= 1 || depth > 16 {
        return indices.to_vec();
    }

    // Prefer vertical split (column gutter) when a clear X-gap exists between left & right clusters.
    if let Some((left, right)) = find_best_vertical_split(blocks, indices, 0.015) {
        let mut out = recursive_xy_cut(blocks, &left, depth + 1);
        out.extend(recursive_xy_cut(blocks, &right, depth + 1));
        return out;
    }

    // Otherwise try horizontal split along Y whitespace.
    if let Some((top, bottom)) = find_best_horizontal_split(blocks, indices, 0.008) {
        let mut out = recursive_xy_cut(blocks, &top, depth + 1);
        out.extend(recursive_xy_cut(blocks, &bottom, depth + 1));
        return out;
    }

    // Fallback deterministic reading order: top-to-bottom, then left-to-right.
    let mut sorted = indices.to_vec();
    sorted.sort_by(|&a, &b| {
        blocks[a]
            .rect
            .y
            .total_cmp(&blocks[b].rect.y)
            .then_with(|| blocks[a].rect.x.total_cmp(&blocks[b].rect.x))
    });
    sorted
}

fn find_best_vertical_split(
    blocks: &[LayoutBlock],
    indices: &[usize],
    min_gap: f64,
) -> Option<(Vec<usize>, Vec<usize>)> {
    let mut by_x = indices.to_vec();
    by_x.sort_by(|&a, &b| blocks[a].rect.x.total_cmp(&blocks[b].rect.x));

    let mut max_right = blocks[by_x[0]].rect.x + blocks[by_x[0]].rect.w;
    let mut best_gap = min_gap;
    let mut best_cut = None;

    for pos in 1..by_x.len() {
        let left_edge = blocks[by_x[pos]].rect.x;
        let gap = left_edge - max_right;
        if gap > best_gap {
            best_gap = gap;
            best_cut = Some(pos);
        }
        let right_edge = blocks[by_x[pos]].rect.x + blocks[by_x[pos]].rect.w;
        if right_edge > max_right {
            max_right = right_edge;
        }
    }

    let cut = best_cut?;
    Some((by_x[..cut].to_vec(), by_x[cut..].to_vec()))
}

fn find_best_horizontal_split(
    blocks: &[LayoutBlock],
    indices: &[usize],
    min_gap: f64,
) -> Option<(Vec<usize>, Vec<usize>)> {
    let mut by_y = indices.to_vec();
    by_y.sort_by(|&a, &b| blocks[a].rect.y.total_cmp(&blocks[b].rect.y));

    let mut max_bottom = blocks[by_y[0]].rect.y + blocks[by_y[0]].rect.h;
    let mut best_gap = min_gap;
    let mut best_cut = None;

    for pos in 1..by_y.len() {
        let top_edge = blocks[by_y[pos]].rect.y;
        let gap = top_edge - max_bottom;
        if gap > best_gap {
            best_gap = gap;
            best_cut = Some(pos);
        }
        let bottom_edge = blocks[by_y[pos]].rect.y + blocks[by_y[pos]].rect.h;
        if bottom_edge > max_bottom {
            max_bottom = bottom_edge;
        }
    }

    let cut = best_cut?;
    Some((by_y[..cut].to_vec(), by_y[cut..].to_vec()))
}

/// KOReader-inspired smart margin crop & detected journal column viewports.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SmartCropResult {
    pub content_bbox: NormRect,
    pub columns: Vec<NormRect>,
}

pub fn compute_smart_crop(blocks: &[LayoutBlock], pad: f64) -> SmartCropResult {
    let body_blocks: Vec<&LayoutBlock> = blocks
        .iter()
        .filter(|b| !matches!(b.kind, BlockKind::Header | BlockKind::Footer))
        .collect();
    let active: Vec<&LayoutBlock> = if body_blocks.is_empty() {
        blocks.iter().collect()
    } else {
        body_blocks
    };

    if active.is_empty() {
        return SmartCropResult {
            content_bbox: NormRect::new(0.0, 0.0, 1.0, 1.0),
            columns: vec![NormRect::new(0.0, 0.0, 1.0, 1.0)],
        };
    }

    let mut bbox = active[0].rect;
    for b in &active[1..] {
        bbox = bbox.union(&b.rect);
    }
    let padded = NormRect::new(
        (bbox.x - pad).max(0.0),
        (bbox.y - pad).max(0.0),
        (bbox.w + 2.0 * pad).min(1.0 - (bbox.x - pad).max(0.0)),
        (bbox.h + 2.0 * pad).min(1.0 - (bbox.y - pad).max(0.0)),
    );

    // Detect 2-column academic split if non-spanning blocks cleanly separate around x=0.5.
    let left: Vec<&LayoutBlock> = active
        .iter()
        .copied()
        .filter(|b| b.rect.x + b.rect.w <= 0.52)
        .collect();
    let right: Vec<&LayoutBlock> = active
        .iter()
        .copied()
        .filter(|b| b.rect.x >= 0.48)
        .collect();

    let columns = if !left.is_empty() && !right.is_empty() {
        let mut lbox = left[0].rect;
        for b in &left[1..] {
            lbox = lbox.union(&b.rect);
        }
        let mut rbox = right[0].rect;
        for b in &right[1..] {
            rbox = rbox.union(&b.rect);
        }
        vec![lbox, rbox]
    } else {
        vec![padded]
    };

    SmartCropResult {
        content_bbox: padded,
        columns,
    }
}

/// Sioyek-style Smart Jump target (Figure, Table, Equation, Reference) & in-text link pair.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SmartJumpLink {
    pub label: String,
    pub kind: String,
    pub source_page: u32,
    pub target_page: u32,
    pub target_snippet: String,
}

static CAPTION_DEF_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?im)^(Figure|Fig\.?|Table|Eq\.?|Equation)\s+(\d+[a-z]?)\s*[:.]\s*(.{0,120})").unwrap()
});
static CALLOUT_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)\b(Figure|Fig\.?|Table|Eq\.?|Equation)\s+\(?(\d+[a-z]?)\)?").unwrap()
});

/// Automatically detects Sioyek-style Portal / Smart Jump links between in-text references
/// (`Fig. 2`, `Table 1`, `Eq. (4)`) and their defining pages across a document.
pub fn detect_smart_jump_links(pages: &[ExtractedPdfPage]) -> Vec<SmartJumpLink> {
    let mut defs: HashMap<(String, String), (u32, String)> = HashMap::new();
    for p in pages {
        for cap in CAPTION_DEF_RE.captures_iter(&p.text) {
            let kind = normalize_jump_kind(&cap[1]);
            let num = cap[2].to_lowercase();
            let snippet = format!("{} {}: {}", kind, num, cap[3].trim());
            defs.entry((kind, num)).or_insert((p.page, snippet));
        }
    }

    let mut links = Vec::new();
    for p in pages {
        for cap in CALLOUT_RE.captures_iter(&p.text) {
            let kind = normalize_jump_kind(&cap[1]);
            let num = cap[2].to_lowercase();
            if let Some((target_page, snippet)) = defs.get(&(kind.clone(), num.clone()))
                && *target_page != p.page
            {
                links.push(SmartJumpLink {
                    label: format!("{kind} {num}"),
                    kind,
                    source_page: p.page,
                    target_page: *target_page,
                    target_snippet: snippet.clone(),
                });
            }
        }
    }
    links.sort_by(|a, b| a.source_page.cmp(&b.source_page).then(a.label.cmp(&b.label)));
    links.dedup_by(|a, b| a.source_page == b.source_page && a.label == b.label);
    links
}

fn normalize_jump_kind(raw: &str) -> String {
    let low = raw.to_lowercase();
    if low.starts_with("fig") {
        "Figure".into()
    } else if low.starts_with("tab") {
        "Table".into()
    } else {
        "Equation".into()
    }
}

/// Pluggable high-DPI PDF page tile renderer interface (implemented by `pdfium-render` in desktop).
pub trait PdfTileRenderer: Send + Sync {
    fn render_page_rgba(&self, pdf_bytes: &[u8], page_index: u32, dpi: f32) -> Result<(u32, u32, Vec<u8>)>;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn xy_cut_plus_plus_recovers_two_column_academic_reading_order() {
        let blocks = vec![
            LayoutBlock { id: 0, rect: NormRect::new(0.10, 0.02, 0.80, 0.03), kind: BlockKind::Header, text: "IEEE Trans.".into() },
            LayoutBlock { id: 1, rect: NormRect::new(0.10, 0.08, 0.80, 0.08), kind: BlockKind::Title, text: "Spanning Paper Title".into() },
            // Right column put BEFORE left column in raw stream to verify reordering!
            LayoutBlock { id: 2, rect: NormRect::new(0.54, 0.22, 0.36, 0.25), kind: BlockKind::Body, text: "Right Col Top".into() },
            LayoutBlock { id: 3, rect: NormRect::new(0.54, 0.50, 0.36, 0.25), kind: BlockKind::Body, text: "Right Col Bottom".into() },
            LayoutBlock { id: 4, rect: NormRect::new(0.10, 0.22, 0.36, 0.25), kind: BlockKind::Body, text: "Left Col Top".into() },
            LayoutBlock { id: 5, rect: NormRect::new(0.10, 0.50, 0.36, 0.25), kind: BlockKind::Body, text: "Left Col Bottom".into() },
            LayoutBlock { id: 6, rect: NormRect::new(0.10, 0.92, 0.80, 0.04), kind: BlockKind::Footer, text: "Page 1".into() },
        ];
        let order = xy_cut_plus_plus(&blocks);
        assert_eq!(order, vec![0, 1, 4, 5, 2, 3, 6]);

        let crop = compute_smart_crop(&blocks, 0.01);
        assert_eq!(crop.columns.len(), 2);
    }

    #[test]
    fn smart_jump_links_figures_and_tables_across_pages() {
        let pages = vec![
            ExtractedPdfPage {
                page: 1,
                text: "As shown in Fig. 2 and Table 1, our FSRS model reduces review load.".into(),
                word_count: 13,
            },
            ExtractedPdfPage {
                page: 4,
                text: "Figure 2: Retention curve across 100,000 simulated reviews.\nTable 1: Benchmark results.".into(),
                word_count: 11,
            },
        ];
        let links = detect_smart_jump_links(&pages);
        assert_eq!(links.len(), 2);
        assert_eq!(links[0].label, "Figure 2");
        assert_eq!(links[0].target_page, 4);
        assert_eq!(links[1].label, "Table 1");
        assert_eq!(links[1].target_page, 4);
    }
}
