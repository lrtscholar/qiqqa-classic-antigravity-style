//! Tests for annot_export (kept apart so the module stays under 1,000 lines).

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
    let (again, _) = write_annotations(&out, &[ann(1, ExportKind::Underline, "folio-b")]).unwrap();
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

#[test]
fn removing_an_original_takes_its_popup_and_replies() {
    let mut doc = Document::load_mem(&sample_pdf()).unwrap();
    let page = doc.get_pages()[&1];
    let rect = || vec![10.into(), 10.into(), 30.into(), 30.into()];
    let note = doc.add_object(dictionary! {
        "Type" => "Annot", "Subtype" => "Text", "Rect" => rect(), "NM" => Object::string_literal("note"),
    });
    let popup = doc.add_object(dictionary! {
        "Type" => "Annot", "Subtype" => "Popup", "Rect" => rect(), "Parent" => note,
        "NM" => Object::string_literal("popup"),
    });
    doc.get_dictionary_mut(note).unwrap().set("Popup", popup);
    let reply = doc.add_object(dictionary! {
        "Type" => "Annot", "Subtype" => "Text", "Rect" => rect(), "IRT" => note,
        "NM" => Object::string_literal("reply"),
    });
    let reply2 = doc.add_object(dictionary! {
        "Type" => "Annot", "Subtype" => "Text", "Rect" => rect(), "IRT" => reply,
        "NM" => Object::string_literal("reply-to-reply"),
    });
    let other = doc.add_object(dictionary! {
        "Type" => "Annot", "Subtype" => "Square", "Rect" => rect(), "NM" => Object::string_literal("other"),
    });
    let annots: Vec<Object> = [reply2, other, reply, popup, note]
        .into_iter()
        .map(Object::Reference)
        .collect();
    doc.get_dictionary_mut(page).unwrap().set("Annots", annots);
    let mut bytes = Vec::new();
    doc.save_to(&mut bytes).unwrap();

    let (out, rep) = write_annotations_replacing(&bytes, &[], &[format!("{}R", note.0)]).unwrap();
    assert_eq!(rep.removed, 4);
    let nms: Vec<String> = list_annotations(&out)
        .unwrap()
        .into_iter()
        .map(|a| a.nm)
        .collect();
    assert_eq!(nms, ["other"]);
}
