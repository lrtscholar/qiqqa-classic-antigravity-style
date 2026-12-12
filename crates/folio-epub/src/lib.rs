//! First-class headless EPUB 2/3 (reflowable & fixed-layout) parser,
//! canonical **EPUB CFI** parser/comparator, and **W3C `TextQuoteSelector`** fuzzy re-anchorer.

use std::cmp::Ordering;
use std::collections::HashMap;
use std::io::{Cursor, Read};

use folio_model::{DocKind, TextQuoteSelector};
use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum EpubError {
    #[error("zip error: {0}")]
    Zip(#[from] zip::result::ZipError),
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
    #[error("xml error: {0}")]
    Xml(#[from] roxmltree::Error),
    #[error("invalid epub structure: {0}")]
    Invalid(String),
    #[error("invalid epub cfi: {0}")]
    InvalidCfi(String),
}

pub type Result<T> = std::result::Result<T, EpubError>;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EpubChapter {
    pub spine_index: u32,
    pub href: String,
    pub title: Option<String>,
    pub plain_text: String,
    pub word_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ParsedEpub {
    pub title: String,
    pub authors: Vec<String>,
    pub language: Option<String>,
    pub identifier: Option<String>,
    pub doc_kind: DocKind,
    pub chapters: Vec<EpubChapter>,
}

/// Parses an EPUB 2 or EPUB 3 archive from memory, detecting reflowable vs fixed-layout
/// and extracting ordered spine chapter text for indexing, SpeedRead, TTS, and CFI anchoring.
pub fn parse_epub_bytes(bytes: &[u8]) -> Result<ParsedEpub> {
    parse_archive(bytes, false)
}

/// Keep original block boundaries when reading. A paragraph separator occupies
/// the same one UTF-16 unit as the existing space, so older anchors stay valid.
/// Search, indexing and text export continue to receive their original text.
pub fn parse_epub_for_reader(bytes: &[u8]) -> Result<ParsedEpub> {
    parse_archive(bytes, true)
}

fn parse_archive(bytes: &[u8], for_reader: bool) -> Result<ParsedEpub> {
    let mut archive = zip::ZipArchive::new(Cursor::new(bytes))?;
    let container_xml = read_zip_text(&mut archive, "META-INF/container.xml")?;
    let container_doc = roxmltree::Document::parse(&container_xml)?;

    let opf_path = container_doc
        .descendants()
        .find(|n| n.has_tag_name("rootfile"))
        .and_then(|n| n.attribute("full-path"))
        .ok_or_else(|| EpubError::Invalid("missing rootfile full-path in container.xml".into()))?
        .to_string();

    let opf_dir = opf_path
        .rsplit_once('/')
        .map(|(d, _)| format!("{d}/"))
        .unwrap_or_default();

    let opf_xml = read_zip_text(&mut archive, &opf_path)?;
    let opf_doc = roxmltree::Document::parse(&opf_xml)?;

    let mut title = String::new();
    let mut authors = Vec::new();
    let mut language = None;
    let mut identifier = None;
    let mut is_fixed_layout = false;

    for node in opf_doc.descendants() {
        match node.tag_name().name() {
            "title" if title.is_empty() => {
                if let Some(t) = node.text() {
                    title = t.trim().to_string();
                }
            }
            "creator" => {
                if let Some(a) = node.text() {
                    let t = a.trim();
                    if !t.is_empty() {
                        authors.push(t.to_string());
                    }
                }
            }
            "language" if language.is_none() => {
                language = node.text().map(|s| s.trim().to_string());
            }
            "identifier" if identifier.is_none() => {
                identifier = node.text().map(|s| s.trim().to_string());
            }
            "meta"
                if node.attribute("property") == Some("rendition:layout")
                    && node.text().map(str::trim) == Some("pre-paginated") =>
            {
                is_fixed_layout = true;
            }
            _ => {}
        }
    }

    let mut manifest: HashMap<String, String> = HashMap::new();
    for node in opf_doc.descendants().filter(|n| n.has_tag_name("item")) {
        if let (Some(id), Some(href)) = (node.attribute("id"), node.attribute("href")) {
            manifest.insert(id.to_string(), href.to_string());
        }
    }

    let mut chapters = Vec::new();
    for (idx, itemref) in opf_doc
        .descendants()
        .filter(|n| n.has_tag_name("itemref"))
        .enumerate()
    {
        let Some(idref) = itemref.attribute("idref") else {
            continue;
        };
        let Some(href) = manifest.get(idref) else {
            continue;
        };
        let full_path = format!("{opf_dir}{href}");
        let raw_xhtml = read_zip_text(&mut archive, &full_path).unwrap_or_default();
        let (chap_title, plain_text) = chapter_text(&raw_xhtml, for_reader);
        let word_count = plain_text.split_whitespace().count();
        chapters.push(EpubChapter {
            spine_index: idx as u32,
            href: href.clone(),
            title: chap_title,
            plain_text,
            word_count,
        });
    }

    Ok(ParsedEpub {
        title: if title.is_empty() {
            "Untitled EPUB".into()
        } else {
            title
        },
        authors,
        language,
        identifier,
        doc_kind: if is_fixed_layout {
            DocKind::EpubFixed
        } else {
            DocKind::EpubReflow
        },
        chapters,
    })
}

fn read_zip_text(archive: &mut zip::ZipArchive<Cursor<&[u8]>>, path: &str) -> Result<String> {
    let mut f = archive.by_name(path)?;
    let mut s = String::new();
    f.read_to_string(&mut s)?;
    Ok(s)
}

/// Strips XHTML markup cleanly via `roxmltree` (with fallback tag stripper for loose HTML5).
pub fn extract_xhtml_text(xhtml: &str) -> (Option<String>, String) {
    chapter_text(xhtml, false)
}

fn chapter_text(xhtml: &str, for_reader: bool) -> (Option<String>, String) {
    if let Ok(doc) = roxmltree::Document::parse(xhtml) {
        let mut title = None;
        let mut text = String::new();
        let mut paragraph = false;
        let mut blocks = Vec::new();
        for node in doc.descendants() {
            // Descendants are in source order. End a block before any later
            // sibling text, even when the sibling is just an inline element.
            while blocks.last().is_some_and(|end| node.range().start >= *end) {
                blocks.pop();
                paragraph = true;
            }
            if for_reader
                && matches!(
                    node.tag_name().name(),
                    "p" | "br"
                        | "hr"
                        | "div"
                        | "li"
                        | "dt"
                        | "dd"
                        | "blockquote"
                        | "h1"
                        | "h2"
                        | "h3"
                        | "h4"
                        | "h5"
                        | "h6"
                        | "pre"
                        | "tr"
                        | "section"
                        | "article"
                        | "aside"
                        | "figcaption"
                        | "figure"
                )
            {
                blocks.push(node.range().end);
                paragraph = true;
            }
            if title.is_none() && matches!(node.tag_name().name(), "title" | "h1" | "h2") {
                let t: String = node
                    .descendants()
                    .filter(|d| d.is_text())
                    .filter_map(|d| d.text())
                    .collect::<Vec<_>>()
                    .join(" ");
                let trimmed = t.trim();
                if !trimmed.is_empty() {
                    title = Some(trimmed.to_string());
                }
            }
            if node.is_text() {
                let parent_tag = node.parent().map(|p| p.tag_name().name()).unwrap_or("");
                if matches!(parent_tag, "script" | "style" | "title") {
                    continue;
                }
                if let Some(t) = node.text() {
                    let trimmed = t.trim();
                    if !trimmed.is_empty() {
                        if !text.is_empty() {
                            text.push(if paragraph { '\u{2029}' } else { ' ' });
                        }
                        text.push_str(trimmed);
                        paragraph = false;
                    }
                }
            }
        }
        return (title, text);
    }

    // Fallback loose HTML stripper
    let mut out = String::with_capacity(xhtml.len());
    let mut in_tag = false;
    for ch in xhtml.chars() {
        match ch {
            '<' => {
                in_tag = true;
                out.push(' ');
            }
            '>' => in_tag = false,
            _ if !in_tag => out.push(ch),
            _ => {}
        }
    }
    let collapsed = out.split_whitespace().collect::<Vec<_>>().join(" ");
    (None, collapsed)
}

/// Single step inside an EPUB Canonical Fragment Identifier (`/step[assertion]`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CfiStep {
    pub index: u32,
    pub assertion: Option<String>,
}

/// Parsed EPUB CFI path (one or more `!`-indirected path segments + optional `:offset`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CfiPath {
    pub segments: Vec<Vec<CfiStep>>,
    pub char_offset: Option<u32>,
}

/// Parsed EPUB CFI supporting both single points and highlight ranges (`epubcfi(parent,start,end)`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct EpubCfi {
    pub base: CfiPath,
    pub range: Option<(CfiPath, CfiPath)>,
}

impl EpubCfi {
    /// Parses a standard `epubcfi(...)` point or range string.
    pub fn parse(input: &str) -> Result<Self> {
        let inner = input
            .trim()
            .strip_prefix("epubcfi(")
            .and_then(|s| s.strip_suffix(')'))
            .ok_or_else(|| EpubError::InvalidCfi("must be wrapped in epubcfi(...)".into()))?;

        let parts = split_top_level_commas(inner);
        match parts.len() {
            1 => Ok(Self {
                base: parse_cfi_path(parts[0])?,
                range: None,
            }),
            3 => Ok(Self {
                base: parse_cfi_path(parts[0])?,
                range: Some((parse_cfi_path(parts[1])?, parse_cfi_path(parts[2])?)),
            }),
            _ => Err(EpubError::InvalidCfi(format!(
                "expected 1 or 3 comma-separated components, found {}",
                parts.len()
            ))),
        }
    }

    pub fn to_cfi_string(&self) -> String {
        match &self.range {
            None => format!("epubcfi({})", format_cfi_path(&self.base)),
            Some((s, e)) => format!(
                "epubcfi({},{},{})",
                format_cfi_path(&self.base),
                format_cfi_path(s),
                format_cfi_path(e)
            ),
        }
    }

    /// Compares two CFIs in document reading order (essential for Annotation Reports & sorting).
    pub fn cmp_reading_order(&self, other: &Self) -> Ordering {
        cmp_cfi_paths(&self.base, &other.base).then_with(|| match (&self.range, &other.range) {
            (Some((s1, _)), Some((s2, _))) => cmp_cfi_paths(s1, s2),
            (None, Some(_)) => Ordering::Less,
            (Some(_), None) => Ordering::Greater,
            (None, None) => Ordering::Equal,
        })
    }
}

fn split_top_level_commas(s: &str) -> Vec<&str> {
    let mut parts = Vec::new();
    let mut depth = 0usize;
    let mut start = 0usize;
    let bytes = s.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'^' => i += 1, // CFI escape
            b'[' => depth += 1,
            b']' => depth = depth.saturating_sub(1),
            b',' if depth == 0 => {
                parts.push(&s[start..i]);
                start = i + 1;
            }
            _ => {}
        }
        i += 1;
    }
    parts.push(&s[start..]);
    parts
}

fn parse_cfi_path(raw: &str) -> Result<CfiPath> {
    let (path_part, offset_part) = match raw.rsplit_once(':') {
        Some((p, off)) if off.chars().all(|c| c.is_ascii_digit()) && !off.is_empty() => (
            p,
            Some(
                off.parse::<u32>()
                    .map_err(|_| EpubError::InvalidCfi(raw.into()))?,
            ),
        ),
        _ => (raw, None),
    };

    let mut segments = Vec::new();
    for seg in path_part.split('!') {
        let mut steps = Vec::new();
        for piece in seg.split('/').filter(|p| !p.is_empty()) {
            let (num_s, assertion) = match piece.find('[') {
                Some(idx) => {
                    let end = piece
                        .rfind(']')
                        .ok_or_else(|| EpubError::InvalidCfi(piece.into()))?;
                    (&piece[..idx], Some(piece[idx + 1..end].to_string()))
                }
                None => (piece, None),
            };
            let index = num_s
                .parse::<u32>()
                .map_err(|_| EpubError::InvalidCfi(format!("non-numeric step '{piece}'")))?;
            steps.push(CfiStep { index, assertion });
        }
        segments.push(steps);
    }

    Ok(CfiPath {
        segments,
        char_offset: offset_part,
    })
}

fn format_cfi_path(path: &CfiPath) -> String {
    let mut out = path
        .segments
        .iter()
        .map(|steps| {
            steps
                .iter()
                .map(|st| match &st.assertion {
                    Some(a) => format!("/{}[{a}]", st.index),
                    None => format!("/{}", st.index),
                })
                .collect::<String>()
        })
        .collect::<Vec<_>>()
        .join("!");
    if let Some(off) = path.char_offset {
        out.push(':');
        out.push_str(&off.to_string());
    }
    out
}

fn cmp_cfi_paths(a: &CfiPath, b: &CfiPath) -> Ordering {
    for (sa, sb) in a.segments.iter().zip(b.segments.iter()) {
        for (xa, xb) in sa.iter().zip(sb.iter()) {
            let ord = xa.index.cmp(&xb.index);
            if ord != Ordering::Equal {
                return ord;
            }
        }
        let ord = sa.len().cmp(&sb.len());
        if ord != Ordering::Equal {
            return ord;
        }
    }
    a.segments
        .len()
        .cmp(&b.segments.len())
        .then_with(|| a.char_offset.unwrap_or(0).cmp(&b.char_offset.unwrap_or(0)))
}

/// Deterministic W3C `TextQuoteSelector` fuzzy re-anchorer.
/// Returns `(byte_start, byte_end, confidence_0_to_1)` in `chapter_text`.
pub fn resolve_text_quote(
    chapter_text: &str,
    selector: &TextQuoteSelector,
) -> Option<(usize, usize, f32)> {
    if selector.exact.is_empty() {
        return None;
    }

    // 1. Exact substring search scored by prefix + suffix context agreement
    let mut best: Option<(usize, usize, f32)> = None;
    let mut search_from = 0usize;
    while let Some(rel) = chapter_text[search_from..].find(&selector.exact) {
        let start = search_from + rel;
        let end = start + selector.exact.len();
        // Context windows are measured in bytes, so widen them to the nearest character boundary.
        let mut pre_start = start.saturating_sub(selector.prefix.len().max(16));
        while !chapter_text.is_char_boundary(pre_start) {
            pre_start -= 1;
        }
        let mut suf_end = (end + selector.suffix.len().max(16)).min(chapter_text.len());
        while !chapter_text.is_char_boundary(suf_end) {
            suf_end += 1;
        }
        let pre_slice = &chapter_text[pre_start..start];
        let suf_slice = &chapter_text[end..suf_end];

        let mut score = 0.70f32;
        if !selector.prefix.is_empty() && pre_slice.ends_with(&selector.prefix) {
            score += 0.15;
        }
        if !selector.suffix.is_empty() && suf_slice.starts_with(&selector.suffix) {
            score += 0.15;
        }
        if best.is_none_or(|b| score > b.2) {
            best = Some((start, end, score));
        }
        search_from = start + selector.exact.chars().next().map_or(1, char::len_utf8);
    }
    if best.is_some() {
        return best;
    }

    // 2. Case-folded whitespace-normalized fallback for minor EPUB edition edits
    let norm_needle = selector
        .exact
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase();
    let lower_hay = chapter_text.to_lowercase();
    if let Some(pos) = lower_hay.find(&norm_needle) {
        let end = (pos + norm_needle.len()).min(chapter_text.len());
        // Lower-casing can change byte lengths; only return offsets that are valid in the original.
        if chapter_text.is_char_boundary(pos) && chapter_text.is_char_boundary(end) {
            return Some((pos, end, 0.65));
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn build_minimal_epub() -> Vec<u8> {
        let mut buf = Cursor::new(Vec::new());
        {
            let mut z = zip::ZipWriter::new(&mut buf);
            let opts = zip::write::SimpleFileOptions::default();
            z.start_file("META-INF/container.xml", opts).unwrap();
            z.write_all(br#"<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>"#).unwrap();

            z.start_file("OEBPS/content.opf", opts).unwrap();
            z.write_all(br#"<?xml version="1.0"?><package version="3.0" xmlns="http://www.idpf.org/2007/opf" xmlns:dc="http://purl.org/dc/elements/1.1/"><metadata><dc:title>Spaced Repetition Handbook</dc:title><dc:creator>Ada Scholar</dc:creator><dc:language>en</dc:language></metadata><manifest><item id="ch1" href="ch1.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="ch1"/></spine></package>"#).unwrap();

            z.start_file("OEBPS/ch1.xhtml", opts).unwrap();
            z.write_all(br#"<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>Chapter 1</title></head><body><h1>Chapter 1: Memory</h1><p>Evidence for active recall in long-term retention is overwhelming.</p></body></html>"#).unwrap();
            z.finish().unwrap();
        }
        buf.into_inner()
    }

    #[test]
    fn parses_epub3_and_resolves_cfi_and_fuzzy_quote() {
        let epub_bytes = build_minimal_epub();
        let parsed = parse_epub_bytes(&epub_bytes).unwrap();
        assert_eq!(parsed.title, "Spaced Repetition Handbook");
        assert_eq!(parsed.authors, vec!["Ada Scholar"]);
        assert_eq!(parsed.doc_kind, DocKind::EpubReflow);
        assert_eq!(parsed.chapters.len(), 1);
        assert!(parsed.chapters[0].plain_text.contains("active recall"));

        let c1 = EpubCfi::parse("epubcfi(/6/14[ch1]!/4/2,/1:12,/3:45)").unwrap();
        let c2 = EpubCfi::parse("epubcfi(/6/16[ch2]!/4/2/1:0)").unwrap();
        assert_eq!(c1.to_cfi_string(), "epubcfi(/6/14[ch1]!/4/2,/1:12,/3:45)");
        assert_eq!(c1.cmp_reading_order(&c2), Ordering::Less);

        let hit = resolve_text_quote(
            &parsed.chapters[0].plain_text,
            &TextQuoteSelector {
                exact: "active recall".into(),
                prefix: "Evidence for ".into(),
                suffix: " in long-term".into(),
            },
        )
        .unwrap();
        assert!(hit.2 >= 0.99);
    }

    #[test]
    fn reader_respects_blocks_without_moving_legacy_offsets() {
        let xhtml = "<html><head><title>Part three</title></head><body>\
            <p>Early: same phrase.</p><p>Later: <em>same</em> phrase.</p>\
            <p>Next<br/>line.</p><div>One</div>Two</body></html>";
        let (title, plain) = extract_xhtml_text(xhtml);
        let (reader_title, flow) = chapter_text(xhtml, true);
        assert_eq!(title, reader_title);
        assert_eq!(
            flow.split('\u{2029}').collect::<Vec<_>>(),
            [
                "Early: same phrase.",
                "Later: same phrase.",
                "Next",
                "line.",
                "One",
                "Two",
            ]
        );
        assert_eq!(flow.replace('\u{2029}', " "), plain);
        assert_eq!(flow.encode_utf16().count(), plain.encode_utf16().count());
        assert_eq!(
            chapter_text("<p>Unclosed", true),
            extract_xhtml_text("<p>Unclosed")
        );
    }

    #[test]
    fn non_epub_bytes_are_an_error() {
        assert!(parse_epub_bytes(b"not a zip").is_err());
    }

    #[test]
    fn xhtml_text_skips_scripts_and_styles_and_falls_back_for_loose_html() {
        let (title, text) = extract_xhtml_text(
            "<html><head><title>T</title><style>p{}</style></head><body><h1>Heading</h1><script>x()</script><p>Body text.</p></body></html>",
        );
        assert_eq!(title.as_deref(), Some("T"));
        assert_eq!(text, "Heading Body text.");
        let (title, text) = extract_xhtml_text("<p>Loose <br> HTML5<p>still   works");
        assert_eq!(title, None);
        assert_eq!(text, "Loose HTML5 still works");
    }

    #[test]
    fn cfi_parsing_rejects_malformed_input() {
        assert!(EpubCfi::parse("/6/4!/2").is_err(), "missing wrapper");
        assert!(EpubCfi::parse("epubcfi(/6/a)").is_err(), "non-numeric step");
        assert!(
            EpubCfi::parse("epubcfi(/6/4,/1:2)").is_err(),
            "two components"
        );
        assert!(EpubCfi::parse("epubcfi(/6/4[unclosed)").is_err());
    }

    #[test]
    fn cfi_round_trips_assertions_with_commas_and_offsets() {
        let raw = "epubcfi(/6/4[chap,01]!/4/10/3:7)";
        let cfi = EpubCfi::parse(raw).unwrap();
        assert_eq!(cfi.base.segments.len(), 2);
        assert_eq!(
            cfi.base.segments[0][1].assertion.as_deref(),
            Some("chap,01")
        );
        assert_eq!(cfi.base.char_offset, Some(7));
        assert_eq!(cfi.to_cfi_string(), raw);
    }

    #[test]
    fn reading_order_compares_steps_depth_and_offsets() {
        let p = |s: &str| EpubCfi::parse(s).unwrap();
        assert_eq!(
            p("epubcfi(/6/4!/2:5)").cmp_reading_order(&p("epubcfi(/6/4!/2:9)")),
            Ordering::Less
        );
        assert_eq!(
            p("epubcfi(/6/4!/2)").cmp_reading_order(&p("epubcfi(/6/4!/2/1)")),
            Ordering::Less
        );
        assert_eq!(
            p("epubcfi(/6/10)").cmp_reading_order(&p("epubcfi(/6/8!/99)")),
            Ordering::Greater
        );
        assert_eq!(
            p("epubcfi(/6/4!/2)").cmp_reading_order(&p("epubcfi(/6/4!/2,/1:0,/1:4)")),
            Ordering::Less,
            "a point sorts before a range on the same base"
        );
        let mut v = [p("epubcfi(/6/8)"), p("epubcfi(/6/2)"), p("epubcfi(/6/4)")];
        v.sort_by(|a, b| a.cmp_reading_order(b));
        assert_eq!(v[0].to_cfi_string(), "epubcfi(/6/2)");
    }

    #[test]
    fn text_quotes_prefer_the_occurrence_with_matching_context() {
        let text = "trust matters. Later, repair of trust matters most.";
        let sel = TextQuoteSelector {
            exact: "trust matters".into(),
            prefix: "repair of ".into(),
            suffix: " most".into(),
        };
        let (start, end, conf) = resolve_text_quote(text, &sel).unwrap();
        assert_eq!(&text[start..end], "trust matters");
        assert!(start > 10);
        assert!(conf > 0.99);
    }

    #[test]
    fn text_quotes_fall_back_to_case_and_space_insensitive_matches() {
        let sel = TextQuoteSelector {
            exact: "Active   Recall".into(),
            prefix: String::new(),
            suffix: String::new(),
        };
        let (start, end, conf) = resolve_text_quote("Use active recall daily.", &sel).unwrap();
        assert_eq!((start, end), (4, 17));
        assert_eq!(conf, 0.65);
        let empty = TextQuoteSelector {
            exact: String::new(),
            prefix: String::new(),
            suffix: String::new(),
        };
        assert!(resolve_text_quote("anything", &empty).is_none());
    }

    #[test]
    fn text_quotes_near_multibyte_characters_do_not_panic() {
        // The 16-byte context windows before and after the match start inside a two-byte "é".
        let text = "ééééééééééé active recall éééééééééé";
        let sel = TextQuoteSelector {
            exact: "active recall".into(),
            prefix: "é ".into(),
            suffix: " é".into(),
        };
        let (start, end, _) = resolve_text_quote(text, &sel).unwrap();
        assert_eq!(&text[start..end], "active recall");
    }
}
