//! Zotero PDF annotations (`itemAnnotations`) → Folio reader annotations, in the shapes the
//! reader stores per document (`folio_qiqqa_doc_extra_v5`: `highlights`, `boxAnnotations`,
//! `inkStrokes`).
//!
//! Zotero keeps positions as PDF user-space rectangles per page index; Folio keeps fractions of
//! the displayed page (origin top-left, after the page's /Rotate, inside its CropBox). The page
//! geometry comes from the PDF itself (`folio_pdf::annot_export::page_geometry`), and the mapping
//! is the inverse of `norm_to_user` there (the reader's own importer uses the same mapping).

use folio_pdf::annot_export::{PageGeometry, page_geometry};
use serde_json::{Value, json};

/// Zotero annotation types (the `type` column).
pub const ANN_HIGHLIGHT: i64 = 1;
pub const ANN_NOTE: i64 = 2;
pub const ANN_IMAGE: i64 = 3;
pub const ANN_INK: i64 = 4;
pub const ANN_UNDERLINE: i64 = 5;
pub const ANN_TEXT: i64 = 6;

/// One row of `itemAnnotations` with its item key, tags and dates.
#[derive(Debug, Clone, Default)]
pub struct ZAnnotation {
    pub item_id: i64,
    pub key: String,
    pub parent_item_id: i64,
    pub ann_type: i64,
    pub author: String,
    pub text: String,
    pub comment: String,
    pub color: String,
    pub page_label: String,
    pub sort_index: String,
    pub position: String,
    pub date_added: String,
    pub tags: Vec<String>,
    pub deleted: bool,
}

/// The pages of one PDF: geometry per 0-based page index.
#[derive(Debug, Clone, Default)]
pub struct PdfPages {
    pub pages: Vec<PageGeometry>,
}

impl PdfPages {
    /// Reads page boxes and rotations from PDF bytes. None when the file cannot be parsed.
    pub fn from_pdf_bytes(bytes: &[u8]) -> Option<Self> {
        let doc = lopdf::Document::load_mem(bytes).ok()?;
        let pages = doc
            .get_pages()
            .values()
            .map(|id| page_geometry(&doc, *id))
            .collect::<Vec<_>>();
        (!pages.is_empty()).then_some(Self { pages })
    }
}

/// PDF user space → displayed-page fraction (inverse of `norm_to_user`).
pub fn user_to_norm(g: &PageGeometry, ux: f64, uy: f64) -> (f64, f64) {
    let w = (g.x1 - g.x0).abs().max(f64::EPSILON);
    let h = (g.y1 - g.y0).abs().max(f64::EPSILON);
    match g.rotate {
        90 => ((uy - g.y0) / h, (ux - g.x0) / w),
        180 => ((g.x1 - ux) / w, (uy - g.y0) / h),
        270 => ((g.y1 - uy) / h, (g.x1 - ux) / w),
        _ => ((ux - g.x0) / w, (g.y1 - uy) / h),
    }
}

fn clamp01(v: f64) -> f64 {
    v.clamp(0.0, 1.0)
}

fn round6(v: f64) -> f64 {
    (v * 1_000_000.0).round() / 1_000_000.0
}

/// A user-space rectangle [x1, y1, x2, y2] → `{left, top, width, height}` fractions.
pub fn rect_to_norm(g: &PageGeometry, r: &[f64]) -> Option<Value> {
    if r.len() < 4 {
        return None;
    }
    let corners = [(r[0], r[1]), (r[2], r[3]), (r[0], r[3]), (r[2], r[1])];
    let pts: Vec<(f64, f64)> = corners
        .iter()
        .map(|(x, y)| user_to_norm(g, *x, *y))
        .collect();
    let l = clamp01(pts.iter().map(|p| p.0).fold(f64::INFINITY, f64::min));
    let rr = clamp01(pts.iter().map(|p| p.0).fold(f64::NEG_INFINITY, f64::max));
    let t = clamp01(pts.iter().map(|p| p.1).fold(f64::INFINITY, f64::min));
    let b = clamp01(pts.iter().map(|p| p.1).fold(f64::NEG_INFINITY, f64::max));
    if rr - l <= 0.0 || b - t <= 0.0 {
        return None;
    }
    Some(
        json!({ "left": round6(l), "top": round6(t), "width": round6(rr - l), "height": round6(b - t) }),
    )
}

/// `#rrggbb` (Zotero's colours), else Zotero's default yellow.
fn color_of(c: &str) -> String {
    let c = c.trim().to_ascii_lowercase();
    let ok = c.len() == 7 && c.starts_with('#') && c[1..].chars().all(|x| x.is_ascii_hexdigit());
    if ok { c } else { "#ffd400".into() }
}

/// "2024-01-02 03:04:05" (UTC) → "2024-01-02T03:04:05Z".
pub fn iso_of(sql: &str) -> String {
    let s = sql.trim();
    if s.len() >= 19 {
        format!("{}T{}Z", &s[..10], &s[11..19])
    } else {
        s.to_string()
    }
}

/// What one Zotero annotation became.
#[derive(Debug, Clone, PartialEq)]
pub enum Mapped {
    Highlight(Value),
    Box(Value),
    /// (1-based page, strokes)
    Ink(u32, Vec<Value>),
}

/// Why an annotation was not imported.
pub type SkipReason = String;

/// Maps one annotation using the PDF's pages. The ids are `zotero-<key>` so a re-import
/// replaces instead of duplicating.
pub fn map_annotation(a: &ZAnnotation, pdf: &PdfPages) -> Result<Mapped, SkipReason> {
    let pos: Value = serde_json::from_str(&a.position)
        .map_err(|_| "its position could not be read".to_string())?;
    let page_index = pos
        .get("pageIndex")
        .and_then(Value::as_u64)
        .ok_or_else(|| "it has no page".to_string())? as usize;
    let g = pdf
        .pages
        .get(page_index)
        .ok_or_else(|| format!("page {} is not in the PDF", page_index + 1))?;
    let page = page_index as u32 + 1;
    let id = format!("zotero-{}", a.key);
    let color = color_of(&a.color);
    let created = iso_of(&a.date_added);
    let rects: Vec<Value> = pos
        .get("rects")
        .and_then(Value::as_array)
        .map(|rs| {
            rs.iter()
                .filter_map(|r| {
                    let v: Vec<f64> = r.as_array()?.iter().filter_map(Value::as_f64).collect();
                    rect_to_norm(g, &v)
                })
                .collect()
        })
        .unwrap_or_default();
    let label = if a.author.trim().is_empty() {
        "Zotero".to_string()
    } else {
        format!("Zotero ({})", a.author.trim())
    };
    match a.ann_type {
        ANN_HIGHLIGHT | ANN_UNDERLINE => {
            if rects.is_empty() {
                return Err("it has no area on the page".into());
            }
            let mut v = json!({
                "id": id, "page": page, "rects": rects, "color": color,
                "semanticLabel": label, "text": a.text.trim(), "comment": a.comment.trim(),
                "tags": a.tags, "createdAt": created,
            });
            if a.ann_type == ANN_UNDERLINE {
                v["style"] = json!("underline");
            }
            Ok(Mapped::Highlight(v))
        }
        ANN_NOTE | ANN_TEXT | ANN_IMAGE => {
            let r = rects
                .first()
                .ok_or_else(|| "it has no area on the page".to_string())?;
            let f = |k: &str| r.get(k).and_then(Value::as_f64).unwrap_or(0.0);
            let (mut left, mut top, mut width, mut height) =
                (f("left"), f("top"), f("width"), f("height"));
            if a.ann_type != ANN_IMAGE {
                // Sticky notes and text boxes: a readable minimum size.
                width = width.max(0.05).min(1.0 - left.min(0.95));
                height = height.max(0.035).min(1.0 - top.min(0.965));
                left = left.min(1.0 - width);
                top = top.min(1.0 - height);
            }
            let mut v = json!({
                "id": id, "page": page,
                "left": round6(left), "top": round6(top), "width": round6(width), "height": round6(height),
                "color": color, "text": a.comment.trim(), "tags": a.tags, "createdAt": created,
            });
            if !a.author.trim().is_empty() {
                v["creator"] = json!(a.author.trim());
            }
            if a.ann_type != ANN_IMAGE {
                v["commentAlwaysVisible"] = json!(true);
            }
            Ok(Mapped::Box(v))
        }
        ANN_INK => {
            let width_pt = pos.get("width").and_then(Value::as_f64).unwrap_or(2.0);
            // Folio's ink width is on-screen CSS px; PDF points are 0.75 of that.
            let width = (width_pt / 0.75).clamp(0.5, 16.0);
            let strokes: Vec<Value> = pos
                .get("paths")
                .and_then(Value::as_array)
                .map(|ps| {
                    ps.iter()
                        .filter_map(|p| {
                            let xs: Vec<f64> =
                                p.as_array()?.iter().filter_map(Value::as_f64).collect();
                            let pts: Vec<Value> = xs
                                .as_chunks::<2>()
                                .0
                                .iter()
                                .map(|&[cx, cy]| {
                                    let (x, y) = user_to_norm(g, cx, cy);
                                    json!({ "x": round6(clamp01(x)), "y": round6(clamp01(y)) })
                                })
                                .collect();
                            (pts.len() >= 2).then(
                                || json!({ "color": color, "width": round6(width), "points": pts }),
                            )
                        })
                        .collect()
                })
                .unwrap_or_default();
            if strokes.is_empty() {
                return Err("its ink has no strokes".into());
            }
            Ok(Mapped::Ink(page, strokes))
        }
        other => Err(format!("annotation type {other} is not known")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn letter(rotate: i64) -> PageGeometry {
        PageGeometry {
            x0: 0.0,
            y0: 0.0,
            x1: 612.0,
            y1: 792.0,
            rotate,
        }
    }

    fn ann(t: i64, pos: &str) -> ZAnnotation {
        ZAnnotation {
            key: "ANN1".into(),
            ann_type: t,
            text: "quoted".into(),
            comment: "my note".into(),
            color: "#2ea8e5".into(),
            position: pos.into(),
            date_added: "2024-01-02 03:04:05".into(),
            tags: vec!["t1".into()],
            ..Default::default()
        }
    }

    #[test]
    fn user_to_norm_inverts_norm_to_user_for_every_rotation() {
        for rot in [0, 90, 180, 270] {
            let g = PageGeometry {
                x0: 10.0,
                y0: 20.0,
                x1: 600.0,
                y1: 800.0,
                rotate: rot,
            };
            let (ux, uy) = folio_pdf::annot_export::norm_to_user(&g, 0.25, 0.4);
            let (nx, ny) = user_to_norm(&g, ux, uy);
            assert!(
                (nx - 0.25).abs() < 1e-9 && (ny - 0.4).abs() < 1e-9,
                "rot {rot}"
            );
        }
    }

    #[test]
    fn highlight_rects_become_top_left_fractions() {
        let pdf = PdfPages {
            pages: vec![letter(0), letter(0)],
        };
        let a = ann(
            ANN_HIGHLIGHT,
            r#"{"pageIndex":1,"rects":[[61.2,712.8,306,732.6]]}"#,
        );
        let Mapped::Highlight(v) = map_annotation(&a, &pdf).unwrap() else {
            panic!()
        };
        assert_eq!(v["id"], "zotero-ANN1");
        assert_eq!(v["page"], 2);
        assert_eq!(v["color"], "#2ea8e5");
        assert_eq!(v["text"], "quoted");
        assert_eq!(v["comment"], "my note");
        assert_eq!(v["createdAt"], "2024-01-02T03:04:05Z");
        let r = &v["rects"][0];
        assert!((r["left"].as_f64().unwrap() - 0.1).abs() < 1e-6);
        assert!((r["top"].as_f64().unwrap() - 0.075).abs() < 1e-6);
        assert!((r["width"].as_f64().unwrap() - 0.4).abs() < 1e-6);
        assert!((r["height"].as_f64().unwrap() - 0.025).abs() < 1e-6);
        assert!(v.get("style").is_none());
    }

    #[test]
    fn underline_note_image_text_and_ink() {
        let pdf = PdfPages {
            pages: vec![letter(0)],
        };
        let Mapped::Highlight(u) = map_annotation(
            &ann(ANN_UNDERLINE, r#"{"pageIndex":0,"rects":[[0,0,100,10]]}"#),
            &pdf,
        )
        .unwrap() else {
            panic!()
        };
        assert_eq!(u["style"], "underline");
        let Mapped::Box(n) = map_annotation(
            &ann(ANN_NOTE, r#"{"pageIndex":0,"rects":[[100,700,122,722]]}"#),
            &pdf,
        )
        .unwrap() else {
            panic!()
        };
        assert_eq!(n["text"], "my note");
        assert_eq!(n["commentAlwaysVisible"], true);
        assert!(n["width"].as_f64().unwrap() >= 0.05);
        let Mapped::Box(img) = map_annotation(
            &ann(ANN_IMAGE, r#"{"pageIndex":0,"rects":[[0,392,306,792]]}"#),
            &pdf,
        )
        .unwrap() else {
            panic!()
        };
        assert!((img["width"].as_f64().unwrap() - 0.5).abs() < 1e-6);
        assert!(img.get("commentAlwaysVisible").is_none());
        let Mapped::Box(_) = map_annotation(
            &ann(
                ANN_TEXT,
                r#"{"pageIndex":0,"rects":[[10,10,200,40]],"fontSize":12}"#,
            ),
            &pdf,
        )
        .unwrap() else {
            panic!()
        };
        let Mapped::Ink(page, strokes) = map_annotation(
            &ann(
                ANN_INK,
                r#"{"pageIndex":0,"width":3,"paths":[[0,792,612,0],[5]]}"#,
            ),
            &pdf,
        )
        .unwrap() else {
            panic!()
        };
        assert_eq!(page, 1);
        assert_eq!(strokes.len(), 1);
        assert_eq!(strokes[0]["width"], 4.0);
        assert_eq!(strokes[0]["points"][0], json!({"x": 0.0, "y": 0.0}));
        assert_eq!(strokes[0]["points"][1], json!({"x": 1.0, "y": 1.0}));
    }

    #[test]
    fn missing_pages_and_bad_positions_are_reasons() {
        let pdf = PdfPages {
            pages: vec![letter(0)],
        };
        assert!(
            map_annotation(
                &ann(ANN_HIGHLIGHT, r#"{"pageIndex":5,"rects":[[0,0,1,1]]}"#),
                &pdf
            )
            .unwrap_err()
            .contains("page 6")
        );
        assert!(map_annotation(&ann(ANN_HIGHLIGHT, "not json"), &pdf).is_err());
        assert!(
            map_annotation(&ann(ANN_HIGHLIGHT, r#"{"pageIndex":0,"rects":[]}"#), &pdf).is_err()
        );
    }

    #[test]
    fn rotated_page_maps_rects_inside_the_page() {
        let pdf = PdfPages {
            pages: vec![letter(90)],
        };
        let Mapped::Highlight(v) = map_annotation(
            &ann(ANN_HIGHLIGHT, r#"{"pageIndex":0,"rects":[[0,0,306,396]]}"#),
            &pdf,
        )
        .unwrap() else {
            panic!()
        };
        let r = &v["rects"][0];
        assert_eq!(r["left"], 0.0);
        assert_eq!(r["top"], 0.0);
        assert!((r["width"].as_f64().unwrap() - 0.5).abs() < 1e-6);
        assert!((r["height"].as_f64().unwrap() - 0.5).abs() < 1e-6);
    }
}
