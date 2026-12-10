//! Writes Folio reader annotations into a copy of a PDF as standard PDF annotations
//! (Highlight, Underline, StrikeOut, Squiggly, Square and Ink), each with its own appearance
//! stream so other PDF readers show and print them without regenerating anything.
//!
//! Folio stores positions as fractions of the displayed page (origin top-left, after the page's
//! own `/Rotate`, inside its CropBox). [`norm_to_user`] maps them back to PDF user space; the
//! reader's importer uses the inverse mapping, so an exported file re-imports to the same marks.

use lopdf::{Dictionary, Document, Object, ObjectId, Stream, StringFormat, dictionary};
use serde::{Deserialize, Serialize};

use crate::{PdfError, Result};

/// A rectangle as fractions of the displayed page (0..1, origin top-left).
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
pub struct NormBox {
    pub left: f64,
    pub top: f64,
    pub width: f64,
    pub height: f64,
}

/// A point as fractions of the displayed page (0..1, origin top-left).
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
pub struct NormPoint {
    pub x: f64,
    pub y: f64,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ExportKind {
    Highlight,
    Underline,
    Strikeout,
    Squiggly,
    Square,
    Ink,
}

impl ExportKind {
    fn subtype(self) -> &'static [u8] {
        match self {
            ExportKind::Highlight => b"Highlight",
            ExportKind::Underline => b"Underline",
            ExportKind::Strikeout => b"StrikeOut",
            ExportKind::Squiggly => b"Squiggly",
            ExportKind::Square => b"Square",
            ExportKind::Ink => b"Ink",
        }
    }
}

/// One annotation to write. `page` is 1-based.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportAnnotation {
    pub page: u32,
    pub kind: ExportKind,
    #[serde(default)]
    pub rects: Vec<NormBox>,
    #[serde(default)]
    pub ink: Vec<Vec<NormPoint>>,
    /// `#rrggbb`; anything else falls back to yellow.
    pub color: String,
    #[serde(default)]
    pub contents: String,
    #[serde(default)]
    pub author: String,
    /// Stable id written as `/NM`, so a re-import can recognise Folio's own marks.
    pub nm: String,
    /// Line width in points for ink and box borders.
    #[serde(default)]
    pub line_width: Option<f64>,
    /// ISO date (`2026-12-10T08:30:00Z` or `2026-12-10`) written as `/M`.
    #[serde(default)]
    pub modified: Option<String>,
}

/// What [`write_annotations`] did.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct ExportReport {
    pub written: usize,
    /// Annotations skipped because their page does not exist or they had no geometry.
    pub skipped: usize,
    /// Annotations already in the file that were taken out (replaced by an edited version, or
    /// deleted in Folio).
    #[serde(default)]
    pub removed: usize,
}

/// A page's CropBox (falling back to MediaBox) and rotation, as PDF.js reports them.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct PageGeometry {
    pub x0: f64,
    pub y0: f64,
    pub x1: f64,
    pub y1: f64,
    /// 0, 90, 180 or 270.
    pub rotate: i64,
}

/// Maps a displayed-page fraction to PDF user space.
pub fn norm_to_user(g: &PageGeometry, nx: f64, ny: f64) -> (f64, f64) {
    let w = g.x1 - g.x0;
    let h = g.y1 - g.y0;
    match g.rotate {
        90 => (g.x0 + ny * w, g.y0 + nx * h),
        180 => (g.x1 - nx * w, g.y0 + ny * h),
        270 => (g.x1 - ny * w, g.y1 - nx * h),
        _ => (g.x0 + nx * w, g.y1 - ny * h),
    }
}

fn num(o: &Object) -> Option<f64> {
    match o {
        Object::Integer(i) => Some(*i as f64),
        Object::Real(r) => Some(f64::from(*r)),
        _ => None,
    }
}

/// Looks a page attribute up the page tree (MediaBox, CropBox and Rotate are inheritable).
fn inherited<'a>(doc: &'a Document, page: ObjectId, key: &[u8]) -> Option<&'a Object> {
    let mut cur = doc.get_dictionary(page).ok()?;
    for _ in 0..32 {
        if let Ok(v) = cur.get(key) {
            return doc.dereference(v).ok().map(|(_, o)| o);
        }
        let parent = cur.get(b"Parent").ok()?.as_reference().ok()?;
        cur = doc.get_dictionary(parent).ok()?;
    }
    None
}

fn read_box(o: Option<&Object>) -> Option<[f64; 4]> {
    let arr = o?.as_array().ok()?;
    if arr.len() != 4 {
        return None;
    }
    let v: Vec<f64> = arr.iter().filter_map(num).collect();
    if v.len() != 4 {
        return None;
    }
    Some([
        v[0].min(v[2]),
        v[1].min(v[3]),
        v[0].max(v[2]),
        v[1].max(v[3]),
    ])
}

/// The page's visible box (CropBox clipped to MediaBox, as PDF.js does) and its rotation.
pub fn page_geometry(doc: &Document, page: ObjectId) -> PageGeometry {
    let media = read_box(inherited(doc, page, b"MediaBox")).unwrap_or([0.0, 0.0, 612.0, 792.0]);
    let b = match read_box(inherited(doc, page, b"CropBox")) {
        Some(c) => {
            let i = [
                c[0].max(media[0]),
                c[1].max(media[1]),
                c[2].min(media[2]),
                c[3].min(media[3]),
            ];
            if i[2] > i[0] && i[3] > i[1] { i } else { media }
        }
        None => media,
    };
    let rot = inherited(doc, page, b"Rotate").and_then(num).unwrap_or(0.0) as i64;
    PageGeometry {
        x0: b[0],
        y0: b[1],
        x1: b[2],
        y1: b[3],
        rotate: rot.rem_euclid(360) / 90 * 90,
    }
}

/// `#rrggbb` → RGB in 0..1.
pub fn parse_hex_color(hex: &str) -> [f64; 3] {
    let h = hex.trim().trim_start_matches('#');
    if h.len() == 6 && h.chars().all(|c| c.is_ascii_hexdigit()) {
        let c = |i: usize| f64::from(u8::from_str_radix(&h[i..i + 2], 16).unwrap_or(0)) / 255.0;
        return [c(0), c(2), c(4)];
    }
    [1.0, 0.83, 0.0]
}

/// A PDF text string: plain bytes for ASCII, UTF-16BE with a byte-order mark otherwise.
fn text_string(s: &str) -> Object {
    if s.is_ascii() {
        return Object::String(s.as_bytes().to_vec(), StringFormat::Literal);
    }
    let mut out = vec![0xFE, 0xFF];
    for u in s.encode_utf16() {
        out.extend_from_slice(&u.to_be_bytes());
    }
    Object::String(out, StringFormat::Hexadecimal)
}

/// `2026-12-10T08:30:00Z` → `D:20261210083000Z`; unknown formats are left out.
fn pdf_date(iso: &str) -> Option<String> {
    let digits: String = iso
        .chars()
        .filter(|c| c.is_ascii_digit())
        .take(14)
        .collect();
    if digits.len() < 8 {
        return None;
    }
    Some(format!("D:{digits}Z"))
}

fn f(v: f64) -> String {
    let r = (v * 1000.0).round() / 1000.0;
    if r == r.trunc() {
        format!("{}", r as i64)
    } else {
        format!("{r}")
    }
}

/// The four corners of a displayed rectangle in user space: upper-left, upper-right,
/// lower-left, lower-right (the QuadPoints order other readers expect).
fn quad(g: &PageGeometry, r: &NormBox) -> [(f64, f64); 4] {
    [
        norm_to_user(g, r.left, r.top),
        norm_to_user(g, r.left + r.width, r.top),
        norm_to_user(g, r.left, r.top + r.height),
        norm_to_user(g, r.left + r.width, r.top + r.height),
    ]
}

fn bbox(points: &[(f64, f64)], pad: f64) -> [f64; 4] {
    let mut b = [f64::MAX, f64::MAX, f64::MIN, f64::MIN];
    for &(x, y) in points {
        b[0] = b[0].min(x);
        b[1] = b[1].min(y);
        b[2] = b[2].max(x);
        b[3] = b[3].max(y);
    }
    [b[0] - pad, b[1] - pad, b[2] + pad, b[3] + pad]
}

fn lerp(a: (f64, f64), b: (f64, f64), t: f64) -> (f64, f64) {
    (a.0 + (b.0 - a.0) * t, a.1 + (b.1 - a.1) * t)
}

fn dist(a: (f64, f64), b: (f64, f64)) -> f64 {
    ((a.0 - b.0).powi(2) + (a.1 - b.1).powi(2)).sqrt()
}

/// Appearance content for one annotation, drawn in user space.
fn appearance(
    kind: ExportKind,
    quads: &[[(f64, f64); 4]],
    ink: &[Vec<(f64, f64)>],
    rgb: [f64; 3],
    lw: f64,
) -> String {
    let [r, g, b] = rgb;
    let mut s = String::from("/GS0 gs\n");
    match kind {
        ExportKind::Highlight => {
            s.push_str(&format!("{} {} {} rg\n", f(r), f(g), f(b)));
            for q in quads {
                let [ul, ur, ll, lr] = *q;
                s.push_str(&format!(
                    "{} {} m {} {} l {} {} l {} {} l h f\n",
                    f(ul.0),
                    f(ul.1),
                    f(ur.0),
                    f(ur.1),
                    f(lr.0),
                    f(lr.1),
                    f(ll.0),
                    f(ll.1)
                ));
            }
        }
        ExportKind::Underline | ExportKind::Strikeout | ExportKind::Squiggly => {
            s.push_str(&format!("{} {} {} RG\n", f(r), f(g), f(b)));
            for q in quads {
                let [ul, ur, ll, lr] = *q;
                let height = dist(ul, ll).max(1.0);
                let w = (height * 0.07).clamp(0.6, 2.5);
                s.push_str(&format!("{} w 1 J\n", f(w)));
                match kind {
                    ExportKind::Strikeout => {
                        let a = lerp(ul, ll, 0.55);
                        let z = lerp(ur, lr, 0.55);
                        s.push_str(&format!(
                            "{} {} m {} {} l S\n",
                            f(a.0),
                            f(a.1),
                            f(z.0),
                            f(z.1)
                        ));
                    }
                    ExportKind::Underline => {
                        let a = lerp(ll, ul, 0.08);
                        let z = lerp(lr, ur, 0.08);
                        s.push_str(&format!(
                            "{} {} m {} {} l S\n",
                            f(a.0),
                            f(a.1),
                            f(z.0),
                            f(z.1)
                        ));
                    }
                    _ => {
                        // Zig-zag along the baseline, one wave per ~quarter of the line height.
                        let len = dist(ll, lr);
                        let step = (height * 0.25).max(1.5);
                        let n = ((len / step).ceil() as usize).clamp(2, 4000);
                        for i in 0..=n {
                            let t = i as f64 / n as f64;
                            let base = lerp(ll, lr, t);
                            let up = lerp(ll, ul, if i % 2 == 0 { 0.02 } else { 0.14 });
                            let p = (base.0 + (up.0 - ll.0), base.1 + (up.1 - ll.1));
                            s.push_str(&format!(
                                "{} {} {}\n",
                                f(p.0),
                                f(p.1),
                                if i == 0 { "m" } else { "l" }
                            ));
                        }
                        s.push_str("S\n");
                    }
                }
            }
        }
        ExportKind::Square => {
            s.push_str(&format!(
                "{} {} {} RG {} {} {} rg {} w\n",
                f(r),
                f(g),
                f(b),
                f(r),
                f(g),
                f(b),
                f(lw)
            ));
            for q in quads {
                let [ul, ur, ll, lr] = *q;
                s.push_str(&format!(
                    "{} {} m {} {} l {} {} l {} {} l h S\n",
                    f(ul.0),
                    f(ul.1),
                    f(ur.0),
                    f(ur.1),
                    f(lr.0),
                    f(lr.1),
                    f(ll.0),
                    f(ll.1)
                ));
                s.push_str(&format!(
                    "/GS1 gs {} {} m {} {} l {} {} l {} {} l h f /GS0 gs\n",
                    f(ul.0),
                    f(ul.1),
                    f(ur.0),
                    f(ur.1),
                    f(lr.0),
                    f(lr.1),
                    f(ll.0),
                    f(ll.1)
                ));
            }
        }
        ExportKind::Ink => {
            s.push_str(&format!(
                "{} {} {} RG {} w 1 J 1 j\n",
                f(r),
                f(g),
                f(b),
                f(lw)
            ));
            for path in ink {
                for (i, p) in path.iter().enumerate() {
                    s.push_str(&format!(
                        "{} {} {}\n",
                        f(p.0),
                        f(p.1),
                        if i == 0 { "m" } else { "l" }
                    ));
                }
                s.push_str("S\n");
            }
        }
    }
    s
}

fn real(v: f64) -> Object {
    Object::Real(v as f32)
}

fn build_annotation(
    doc: &mut Document,
    page_id: ObjectId,
    g: &PageGeometry,
    a: &ExportAnnotation,
) -> Option<ObjectId> {
    let rgb = parse_hex_color(&a.color);
    let lw = a.line_width.unwrap_or(1.5).clamp(0.3, 12.0);
    let quads: Vec<[(f64, f64); 4]> = a
        .rects
        .iter()
        .filter(|r| r.width > 0.0 && r.height > 0.0)
        .map(|r| quad(g, r))
        .collect();
    let ink: Vec<Vec<(f64, f64)>> = a
        .ink
        .iter()
        .filter(|p| p.len() >= 2)
        .map(|p| p.iter().map(|pt| norm_to_user(g, pt.x, pt.y)).collect())
        .collect();
    let all: Vec<(f64, f64)> = if a.kind == ExportKind::Ink {
        ink.iter().flatten().copied().collect()
    } else {
        quads.iter().flatten().copied().collect()
    };
    if all.is_empty() {
        return None;
    }
    let pad = if a.kind == ExportKind::Ink || a.kind == ExportKind::Square {
        lw
    } else {
        1.0
    };
    let rect = bbox(&all, pad);
    let opacity = match a.kind {
        ExportKind::Highlight => 0.4,
        _ => 1.0,
    };

    // Opacity lives on the annotation (/CA) only: viewers apply it to the whole appearance, so
    // the appearance itself draws opaque (a highlight still multiplies with the text below).
    let mut gs0 = dictionary! { "Type" => "ExtGState" };
    if a.kind == ExportKind::Highlight {
        gs0.set("BM", Object::Name(b"Multiply".to_vec()));
    }
    let gs1 = dictionary! { "Type" => "ExtGState", "CA" => real(0.15), "ca" => real(0.15) };
    let ap_dict = dictionary! {
        "Type" => "XObject",
        "Subtype" => "Form",
        "FormType" => 1,
        "BBox" => vec![real(rect[0]), real(rect[1]), real(rect[2]), real(rect[3])],
        "Resources" => dictionary! { "ExtGState" => dictionary! { "GS0" => gs0, "GS1" => gs1 } },
    };
    let content = appearance(a.kind, &quads, &ink, rgb, lw);
    let ap_id = doc.add_object(Stream::new(ap_dict, content.into_bytes()));

    let mut d = Dictionary::new();
    d.set("Type", Object::Name(b"Annot".to_vec()));
    d.set("Subtype", Object::Name(a.kind.subtype().to_vec()));
    d.set(
        "Rect",
        vec![real(rect[0]), real(rect[1]), real(rect[2]), real(rect[3])],
    );
    d.set("C", vec![real(rgb[0]), real(rgb[1]), real(rgb[2])]);
    d.set("CA", real(opacity));
    d.set("F", 4); // Print: the mark is printed too.
    d.set("P", Object::Reference(page_id));
    d.set("NM", text_string(&a.nm));
    if !a.contents.trim().is_empty() {
        d.set("Contents", text_string(a.contents.trim()));
    }
    if !a.author.trim().is_empty() {
        d.set("T", text_string(a.author.trim()));
    }
    if let Some(m) = a.modified.as_deref().and_then(pdf_date) {
        d.set("M", Object::String(m.into_bytes(), StringFormat::Literal));
    }
    match a.kind {
        ExportKind::Ink => {
            let list: Vec<Object> = ink
                .iter()
                .map(|p| Object::Array(p.iter().flat_map(|&(x, y)| [real(x), real(y)]).collect()))
                .collect();
            d.set("InkList", list);
            d.set("BS", dictionary! { "W" => real(lw), "S" => "S" });
        }
        ExportKind::Square => {
            d.set("BS", dictionary! { "W" => real(lw), "S" => "S" });
        }
        _ => {
            let qp: Vec<Object> = quads
                .iter()
                .flat_map(|q| q.iter().flat_map(|&(x, y)| [real(x), real(y)]))
                .collect();
            d.set("QuadPoints", qp);
        }
    }
    d.set("AP", dictionary! { "N" => Object::Reference(ap_id) });
    Some(doc.add_object(d))
}

/// Adds the annotations to the page's `/Annots` (a direct array or a referenced one).
fn append_to_page(doc: &mut Document, page_id: ObjectId, ids: Vec<ObjectId>) -> Result<()> {
    let existing = doc.get_dictionary(page_id)?.get(b"Annots").ok().cloned();
    let refs = ids.into_iter().map(Object::Reference);
    match existing {
        Some(Object::Reference(arr_id)) => {
            let obj = doc.get_object_mut(arr_id)?;
            match obj {
                Object::Array(a) => a.extend(refs),
                _ => {
                    return Err(PdfError::Invalid(
                        "page /Annots does not point to an array".into(),
                    ));
                }
            }
        }
        Some(Object::Array(mut a)) => {
            a.extend(refs);
            doc.get_dictionary_mut(page_id)?.set("Annots", a);
        }
        _ => {
            doc.get_dictionary_mut(page_id)?
                .set("Annots", refs.collect::<Vec<Object>>());
        }
    }
    Ok(())
}

/// Returns a copy of `bytes` with the annotations added. Encrypted PDFs are refused (Folio does
/// not rewrite them), as are files lopdf cannot parse.
pub fn write_annotations(
    bytes: &[u8],
    annots: &[ExportAnnotation],
) -> Result<(Vec<u8>, ExportReport)> {
    write_annotations_replacing(bytes, annots, &[])
}

/// Reads a PDF.js annotation id (`12R`, or `12R3` for generation 3) as an object id.
pub fn parse_pdfjs_ref(id: &str) -> Option<ObjectId> {
    let (num, generation) = id.trim().split_once('R')?;
    let num: u32 = num.parse().ok()?;
    let generation: u16 = if generation.is_empty() {
        0
    } else {
        generation.parse().ok()?
    };
    (num > 0).then_some((num, generation))
}

/// Takes the annotations with these object ids out of every page's `/Annots`. Returns how many
/// were removed.
fn remove_from_pages(
    doc: &mut Document,
    pages: &std::collections::BTreeMap<u32, ObjectId>,
    remove: &std::collections::HashSet<ObjectId>,
) -> Result<usize> {
    if remove.is_empty() {
        return Ok(0);
    }
    let keep = |o: &Object| !matches!(o, Object::Reference(id) if remove.contains(id));
    let mut removed = 0;
    for &page_id in pages.values() {
        let existing = doc.get_dictionary(page_id)?.get(b"Annots").ok().cloned();
        match existing {
            Some(Object::Reference(arr_id)) => {
                if let Ok(Object::Array(a)) = doc.get_object_mut(arr_id) {
                    let before = a.len();
                    a.retain(keep);
                    removed += before - a.len();
                }
            }
            Some(Object::Array(mut a)) => {
                let before = a.len();
                a.retain(keep);
                if a.len() != before {
                    removed += before - a.len();
                    doc.get_dictionary_mut(page_id)?.set("Annots", a);
                }
            }
            _ => {}
        }
    }
    Ok(removed)
}

/// Like [`write_annotations`], but first takes out the existing annotations named by
/// `remove_refs` (PDF.js ids such as `12R`): originals that Folio imported and the user then
/// edited (the edited version is in `annots`) or deleted. Ids that do not parse are ignored.
pub fn write_annotations_replacing(
    bytes: &[u8],
    annots: &[ExportAnnotation],
    remove_refs: &[String],
) -> Result<(Vec<u8>, ExportReport)> {
    let mut doc = Document::load_mem(bytes)?;
    if doc.was_encrypted() || doc.is_encrypted() {
        return Err(PdfError::Invalid(
            "this PDF is encrypted, so Folio does not rewrite it; use Print with annotations instead".into(),
        ));
    }
    let pages = doc.get_pages();
    let mut report = ExportReport::default();
    let remove: std::collections::HashSet<ObjectId> = remove_refs
        .iter()
        .filter_map(|r| parse_pdfjs_ref(r))
        .collect();
    report.removed = remove_from_pages(&mut doc, &pages, &remove)?;
    let mut by_page: std::collections::BTreeMap<u32, Vec<ObjectId>> =
        std::collections::BTreeMap::new();
    for a in annots {
        let Some(&page_id) = pages.get(&a.page) else {
            report.skipped += 1;
            continue;
        };
        let g = page_geometry(&doc, page_id);
        match build_annotation(&mut doc, page_id, &g, a) {
            Some(id) => {
                by_page.entry(a.page).or_default().push(id);
                report.written += 1;
            }
            None => report.skipped += 1,
        }
    }
    for (p, ids) in by_page {
        append_to_page(&mut doc, pages[&p], ids)?;
    }
    let mut out = Vec::with_capacity(bytes.len() + 4096);
    doc.save_to(&mut out)
        .map_err(|e| PdfError::Invalid(format!("could not write the PDF: {e}")))?;
    Ok((out, report))
}

/// One annotation found in a PDF: page (1-based), subtype and `/NM`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FoundAnnotation {
    pub page: u32,
    pub subtype: String,
    pub nm: String,
}

/// Lists the annotations of every page (used to verify an export).
pub fn list_annotations(bytes: &[u8]) -> Result<Vec<FoundAnnotation>> {
    let doc = Document::load_mem(bytes)?;
    let mut out = Vec::new();
    for (p, id) in doc.get_pages() {
        for a in doc.get_page_annotations(id).unwrap_or_default() {
            let subtype = a
                .get(b"Subtype")
                .and_then(Object::as_name)
                .map(|n| String::from_utf8_lossy(n).into_owned())
                .unwrap_or_default();
            let nm = match a.get(b"NM") {
                Ok(Object::String(s, _)) => decode_text(s),
                _ => String::new(),
            };
            out.push(FoundAnnotation {
                page: p,
                subtype,
                nm,
            });
        }
    }
    Ok(out)
}

fn decode_text(s: &[u8]) -> String {
    if s.len() >= 2 && s[0] == 0xFE && s[1] == 0xFF {
        let units: Vec<u16> = s[2..]
            .chunks(2)
            .filter(|c| c.len() == 2)
            .map(|c| u16::from_be_bytes([c[0], c[1]]))
            .collect();
        return String::from_utf16_lossy(&units);
    }
    String::from_utf8_lossy(s).into_owned()
}

#[cfg(test)]
mod tests_support {
    use super::*;
    use lopdf::content::{Content, Operation};

    /// A two-page PDF; page 2 is rotated 90°.
    pub fn sample_pdf() -> Vec<u8> {
        let mut doc = Document::with_version("1.7");
        let pages_id = doc.new_object_id();
        let font_id = doc.add_object(
            dictionary! { "Type" => "Font", "Subtype" => "Type1", "BaseFont" => "Helvetica" },
        );
        let resources_id =
            doc.add_object(dictionary! { "Font" => dictionary! { "F1" => font_id } });
        let mut kids = vec![];
        for (i, rot) in [0, 90].iter().enumerate() {
            let content = Content {
                operations: vec![
                    Operation::new("BT", vec![]),
                    Operation::new("Tf", vec!["F1".into(), 24.into()]),
                    Operation::new("Td", vec![72.into(), 700.into()]),
                    Operation::new(
                        "Tj",
                        vec![Object::string_literal(format!("Page {}", i + 1))],
                    ),
                    Operation::new("ET", vec![]),
                ],
            };
            let c_id = doc.add_object(Stream::new(dictionary! {}, content.encode().unwrap()));
            let page_id = doc.add_object(dictionary! {
                "Type" => "Page",
                "Parent" => pages_id,
                "Contents" => c_id,
                "Rotate" => *rot,
            });
            kids.push(Object::Reference(page_id));
        }
        doc.objects.insert(
            pages_id,
            Object::Dictionary(dictionary! {
                "Type" => "Pages",
                "Kids" => kids,
                "Count" => 2,
                "Resources" => resources_id,
                "MediaBox" => vec![0.into(), 0.into(), 612.into(), 792.into()],
            }),
        );
        let catalog_id = doc.add_object(dictionary! { "Type" => "Catalog", "Pages" => pages_id });
        doc.trailer.set("Root", catalog_id);
        let mut out = Vec::new();
        doc.save_to(&mut out).unwrap();
        out
    }

    pub fn ann(page: u32, kind: ExportKind, nm: &str) -> ExportAnnotation {
        ExportAnnotation {
            page,
            kind,
            rects: vec![NormBox {
                left: 0.1,
                top: 0.1,
                width: 0.3,
                height: 0.02,
            }],
            ink: vec![vec![
                NormPoint { x: 0.2, y: 0.5 },
                NormPoint { x: 0.3, y: 0.55 },
                NormPoint { x: 0.4, y: 0.5 },
            ]],
            color: "#ffd400".into(),
            contents: "Note with ünïcode".into(),
            author: "Folio".into(),
            nm: nm.into(),
            line_width: Some(2.0),
            modified: Some("2026-12-10T08:30:00Z".into()),
        }
    }

    /// One of each kind on page 1 and a highlight on the rotated page 2.
    pub fn fixture_annotations() -> Vec<ExportAnnotation> {
        let kinds = [
            ExportKind::Highlight,
            ExportKind::Underline,
            ExportKind::Strikeout,
            ExportKind::Squiggly,
            ExportKind::Square,
            ExportKind::Ink,
        ];
        let mut v: Vec<ExportAnnotation> = kinds
            .iter()
            .enumerate()
            .map(|(i, k)| ann(1, *k, &format!("folio-a{i}")))
            .collect();
        v.push(ann(2, ExportKind::Highlight, "folio-rot"));
        v
    }
}

#[cfg(test)]
mod tests {
    use super::tests_support::*;
    use super::*;

    #[test]
    fn norm_to_user_handles_every_rotation() {
        let g = |rotate| PageGeometry {
            x0: 0.0,
            y0: 0.0,
            x1: 600.0,
            y1: 800.0,
            rotate,
        };
        assert_eq!(norm_to_user(&g(0), 0.0, 0.0), (0.0, 800.0));
        assert_eq!(norm_to_user(&g(0), 1.0, 1.0), (600.0, 0.0));
        // Rotated 90° clockwise: the displayed top-left is the user-space bottom-left.
        assert_eq!(norm_to_user(&g(90), 0.0, 0.0), (0.0, 0.0));
        assert_eq!(norm_to_user(&g(90), 1.0, 0.0), (0.0, 800.0));
        assert_eq!(norm_to_user(&g(180), 0.0, 0.0), (600.0, 0.0));
        assert_eq!(norm_to_user(&g(270), 0.0, 0.0), (600.0, 800.0));
        assert_eq!(norm_to_user(&g(270), 0.0, 1.0), (0.0, 800.0));
    }

    #[test]
    fn export_then_list_round_trips_every_kind() {
        let src = sample_pdf();
        let kinds = [
            ExportKind::Highlight,
            ExportKind::Underline,
            ExportKind::Strikeout,
            ExportKind::Squiggly,
            ExportKind::Square,
            ExportKind::Ink,
        ];
        let mut annots: Vec<ExportAnnotation> = kinds
            .iter()
            .enumerate()
            .map(|(i, k)| ann(1, *k, &format!("folio-a{i}")))
            .collect();
        annots.push(ann(2, ExportKind::Highlight, "folio-rot"));
        annots.push(ann(9, ExportKind::Highlight, "folio-missing-page"));
        let (out, rep) = write_annotations(&src, &annots).unwrap();
        assert_eq!(
            rep,
            ExportReport {
                written: 7,
                skipped: 1,
                removed: 0,
            }
        );
        let found = list_annotations(&out).unwrap();
        assert_eq!(found.len(), 7);
        let subtypes: Vec<&str> = found
            .iter()
            .filter(|a| a.page == 1)
            .map(|a| a.subtype.as_str())
            .collect();
        assert_eq!(
            subtypes,
            [
                "Highlight",
                "Underline",
                "StrikeOut",
                "Squiggly",
                "Square",
                "Ink"
            ]
        );
        assert!(found.iter().any(|a| a.page == 2 && a.nm == "folio-rot"));

        // A second export appends to the existing /Annots instead of replacing it.
        let (again, _) =
            write_annotations(&out, &[ann(1, ExportKind::Underline, "folio-b")]).unwrap();
        assert_eq!(list_annotations(&again).unwrap().len(), 8);
    }

    #[test]
    fn written_annotations_carry_geometry_appearance_and_text() {
        let (out, _) =
            write_annotations(&sample_pdf(), &[ann(1, ExportKind::Highlight, "folio-x")]).unwrap();
        let doc = Document::load_mem(&out).unwrap();
        let page = doc.get_pages()[&1];
        let a = doc.get_page_annotations(page).unwrap()[0].clone();
        let qp: Vec<f64> = a
            .get(b"QuadPoints")
            .unwrap()
            .as_array()
            .unwrap()
            .iter()
            .filter_map(num)
            .collect();
        assert_eq!(qp.len(), 8);
        // Upper-left corner: left 10% of 612, top 10% of 792 from the top.
        assert!((qp[0] - 61.2).abs() < 0.01 && (qp[1] - 712.8).abs() < 0.01);
        assert!(a.get(b"AP").is_ok());
        assert_eq!(a.get(b"F").unwrap().as_i64().unwrap(), 4);
        match a.get(b"Contents").unwrap() {
            Object::String(s, _) => assert_eq!(decode_text(s), "Note with ünïcode"),
            _ => panic!("contents"),
        }
    }

    #[test]
    fn highlight_opacity_is_set_once() {
        let (out, _) =
            write_annotations(&sample_pdf(), &[ann(1, ExportKind::Highlight, "folio-o")]).unwrap();
        let doc = Document::load_mem(&out).unwrap();
        let page = doc.get_pages()[&1];
        let a = doc.get_page_annotations(page).unwrap()[0].clone();
        assert!((num(a.get(b"CA").unwrap()).unwrap() - 0.4).abs() < 1e-6);
        let ap = a
            .get(b"AP")
            .unwrap()
            .as_dict()
            .unwrap()
            .get(b"N")
            .unwrap()
            .as_reference()
            .unwrap();
        let stream = doc.get_object(ap).unwrap().as_stream().unwrap();
        let res = stream.dict.get(b"Resources").unwrap().as_dict().unwrap();
        let gs0 = res
            .get(b"ExtGState")
            .unwrap()
            .as_dict()
            .unwrap()
            .get(b"GS0")
            .unwrap()
            .as_dict()
            .unwrap();
        assert!(gs0.get(b"CA").is_err() && gs0.get(b"ca").is_err());
        assert_eq!(gs0.get(b"BM").unwrap().as_name().unwrap(), b"Multiply");
    }

    #[test]
    fn replaces_and_removes_existing_annotations_by_ref() {
        assert_eq!(parse_pdfjs_ref("12R"), Some((12, 0)));
        assert_eq!(parse_pdfjs_ref("7R2"), Some((7, 2)));
        assert_eq!(parse_pdfjs_ref("x"), None);
        assert_eq!(parse_pdfjs_ref("0R"), None);
        // A file that already has two annotations on page 1.
        let (first, _) = write_annotations(
            &sample_pdf(),
            &[
                ann(1, ExportKind::Highlight, "orig-a"),
                ann(1, ExportKind::Square, "orig-b"),
            ],
        )
        .unwrap();
        let doc = Document::load_mem(&first).unwrap();
        let page = doc.get_pages()[&1];
        let refs: Vec<String> = match doc.get_dictionary(page).unwrap().get(b"Annots").unwrap() {
            Object::Array(a) => a
                .iter()
                .filter_map(|o| o.as_reference().ok())
                .map(|(n, g)| {
                    if g == 0 {
                        format!("{n}R")
                    } else {
                        format!("{n}R{g}")
                    }
                })
                .collect(),
            other => panic!("annots {other:?}"),
        };
        assert_eq!(refs.len(), 2);
        // Replace the first (edited in Folio) and keep the second.
        let (out, rep) = write_annotations_replacing(
            &first,
            &[ann(1, ExportKind::Highlight, "folio-edited")],
            &[refs[0].clone(), "nonsense".into()],
        )
        .unwrap();
        assert_eq!(rep.removed, 1);
        assert_eq!(rep.written, 1);
        let nms: Vec<String> = list_annotations(&out)
            .unwrap()
            .into_iter()
            .map(|a| a.nm)
            .collect();
        assert_eq!(nms, ["orig-b", "folio-edited"]);
    }

    #[test]
    fn garbage_is_an_error_not_a_panic() {
        assert!(write_annotations(b"not a pdf", &[]).is_err());
    }
}

#[cfg(test)]
mod fixture {
    use super::tests_support::*;
    use super::*;

    /// Regenerates the fixture the desktop unit tests re-import with PDF.js:
    /// `FOLIO_PDF_FIXTURE_OUT=apps/desktop/tests/unit/fixtures/annotated_export.pdf cargo test -p folio-pdf fixture`
    #[test]
    fn write_fixture_for_desktop_tests() {
        let Ok(path) = std::env::var("FOLIO_PDF_FIXTURE_OUT") else {
            return;
        };
        let (out, rep) = write_annotations(&sample_pdf(), &fixture_annotations()).unwrap();
        assert_eq!(rep.skipped, 0);
        std::fs::write(path, out).unwrap();
    }
}
