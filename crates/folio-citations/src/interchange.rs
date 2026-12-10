//! RIS import/export, CSL-JSON and BibTeX export.

use super::*;

/// Parses standard RIS (`.ris`) reference files (Zotero, EndNote, PubMed, Scopus, Web of Science).
pub fn parse_ris(ris_text: &str) -> Vec<ScholarlyReference> {
    let mut refs = Vec::new();
    let mut cur: Option<ScholarlyReference> = None;

    for raw_line in ris_text.lines() {
        let line = raw_line.trim_end();
        if line.len() < 6 || &line[2..6] != "  - " {
            continue;
        }
        let tag = &line[0..2];
        let val = line[6..].trim();
        match tag {
            "TY" => {
                if let Some(prev) = cur.take() {
                    refs.push(prev);
                }
                let r = ScholarlyReference {
                    entry_type: match val {
                        "JOUR" => "article",
                        "BOOK" => "book",
                        "CONF" | "CPAPER" => "inproceedings",
                        "THES" => "phdthesis",
                        _ => "misc",
                    }
                    .to_string(),
                    ..Default::default()
                };
                cur = Some(r);
            }
            "ER" => {
                if let Some(done) = cur.take() {
                    refs.push(done);
                }
            }
            _ => {
                if let Some(r) = cur.as_mut() {
                    match tag {
                        "TI" | "T1" if r.title.is_empty() => r.title = val.to_string(),
                        "AU" | "A1" => r.authors.push(val.to_string()),
                        "PY" | "Y1" if r.year.is_none() => {
                            r.year = val.chars().take(4).collect::<String>().parse().ok();
                        }
                        "JO" | "JF" | "T2" if r.venue.is_empty() => r.venue = val.to_string(),
                        "VL" => r.volume = Some(val.to_string()),
                        "IS" => r.issue = Some(val.to_string()),
                        "DO" => r.doi = Some(val.to_string()),
                        "UR" => r.url = Some(val.to_string()),
                        "AB" | "N2" => r.abstract_text = Some(val.to_string()),
                        _ => {}
                    }
                }
            }
        }
    }
    if let Some(done) = cur.take() {
        refs.push(done);
    }
    refs
}

/// BibTeX entry type for a CSL item type.
pub fn bibtex_type_for_csl(csl_type: &str) -> &'static str {
    match csl_type {
        "article-journal" | "article-magazine" | "article-newspaper" | "review" | "review-book" => {
            "article"
        }
        "book" => "book",
        "chapter" | "entry-encyclopedia" | "entry-dictionary" => "incollection",
        "paper-conference" => "inproceedings",
        "thesis" => "phdthesis",
        "report" => "techreport",
        "manuscript" => "unpublished",
        _ => "misc",
    }
}

fn csl_text(v: &serde_json::Value) -> Option<String> {
    let s = match v {
        serde_json::Value::String(s) => s.trim().to_string(),
        serde_json::Value::Number(n) => n.to_string(),
        serde_json::Value::Array(a) => return a.first().and_then(csl_text),
        _ => return None,
    };
    (!s.is_empty()).then_some(s)
}

/// Fills a reference built from a record's flat fields from its structured item data
/// (`csl_json`). The flat title, authors, year, venue and DOI win when they are set (other parts
/// of the app edit them directly, so the item data can be older); the item fills the ones that
/// are empty and the fields the flat record lacks. An empty or non-object `csl` changes
/// nothing. Exports use [`csl_item_for_record`] and [`csl_to_bibtex`]/[`csl_to_ris`], which keep
/// every creator role and field.
pub fn apply_csl_json(r: &mut ScholarlyReference, csl: &serde_json::Value) {
    let Some(obj) = csl.as_object() else { return };
    if obj.is_empty() {
        return;
    }
    if let Some(t) = obj.get("type").and_then(|t| t.as_str()) {
        r.entry_type = bibtex_type_for_csl(t).into();
    }
    if let Some(t) = obj.get("title").and_then(csl_text)
        && r.title.trim().is_empty()
    {
        r.title = strip_nocase(&t);
    }
    if let Some(list) = obj
        .get("author")
        .and_then(|a| a.as_array())
        .filter(|_| r.authors.is_empty())
    {
        let names: Vec<String> = list
            .iter()
            .filter_map(|a| {
                let fam = a.get("family").and_then(csl_text);
                let giv = a.get("given").and_then(csl_text);
                match (fam, giv) {
                    (Some(f), Some(g)) => Some(format!("{f}, {g}")),
                    (Some(f), None) => Some(f),
                    _ => a.get("literal").and_then(csl_text),
                }
            })
            .collect();
        if !names.is_empty() {
            r.authors = names;
        }
    }
    if let Some(y) = obj
        .get("issued")
        .and_then(|d| d.get("date-parts"))
        .and_then(|p| p.get(0))
        .and_then(|p| p.get(0))
        .and_then(|y| {
            y.as_i64()
                .or_else(|| y.as_str().and_then(|s| s.trim().parse().ok()))
        })
        .filter(|y| (1..=9999).contains(y))
        && r.year.is_none()
    {
        r.year = Some(y as i32);
    }
    if let Some(v) = obj.get("container-title").and_then(csl_text)
        && r.venue.trim().is_empty()
    {
        r.venue = v;
    }
    let opt = |key: &str, slot: &mut Option<String>| {
        if let Some(v) = obj.get(key).and_then(csl_text)
            && slot.as_deref().is_none_or(|s| s.trim().is_empty())
        {
            *slot = Some(v);
        }
    };
    opt("volume", &mut r.volume);
    opt("issue", &mut r.issue);
    opt("page", &mut r.pages);
    if r.doi.as_deref().is_none_or(|d| d.trim().is_empty()) {
        opt("DOI", &mut r.doi);
    }
    opt("URL", &mut r.url);
    opt("abstract", &mut r.abstract_text);
}

/// Serializes normalized references back to clean RIS format.
pub fn export_ris(refs: &[ScholarlyReference]) -> String {
    let mut out = String::new();
    for r in refs {
        let ty = match r.entry_type.as_str() {
            "article" => "JOUR",
            "book" => "BOOK",
            "inproceedings" => "CONF",
            "incollection" => "CHAP",
            "phdthesis" => "THES",
            "techreport" => "RPRT",
            "unpublished" => "UNPB",
            _ => "GEN",
        };
        out.push_str(&format!("TY  - {ty}\n"));
        if !r.title.is_empty() {
            out.push_str(&format!("TI  - {}\n", r.title));
        }
        for a in &r.authors {
            out.push_str(&format!("AU  - {a}\n"));
        }
        if let Some(y) = r.year {
            out.push_str(&format!("PY  - {y}\n"));
        }
        if !r.venue.is_empty() {
            out.push_str(&format!("JO  - {}\n", r.venue));
        }
        if let Some(v) = &r.volume {
            out.push_str(&format!("VL  - {v}\n"));
        }
        if let Some(v) = &r.issue {
            out.push_str(&format!("IS  - {v}\n"));
        }
        if let Some(p) = &r.pages {
            let (sp, ep) = p.split_once(['-', '\u{2013}']).unwrap_or((p.as_str(), ""));
            out.push_str(&format!("SP  - {}\n", sp.trim()));
            if !ep.trim().is_empty() {
                out.push_str(&format!("EP  - {}\n", ep.trim()));
            }
        }
        if let Some(doi) = &r.doi {
            out.push_str(&format!("DO  - {doi}\n"));
        }
        if let Some(u) = &r.url {
            out.push_str(&format!("UR  - {u}\n"));
        }
        if let Some(abs) = &r.abstract_text {
            out.push_str(&format!("AB  - {abs}\n"));
        }
        out.push_str("ER  - \n\n");
    }
    out
}

/// Converts a `ScholarlyReference` to canonical CSL-JSON (Zotero / Citeproc / Word Office.js).
pub fn to_csl_json(r: &ScholarlyReference) -> serde_json::Value {
    let authors: Vec<serde_json::Value> = r
        .authors
        .iter()
        .map(|a| {
            if let Some((fam, giv)) = a.split_once(',') {
                serde_json::json!({ "family": fam.trim(), "given": giv.trim() })
            } else {
                serde_json::json!({ "literal": a.trim() })
            }
        })
        .collect();
    let mut map = BTreeMap::new();
    map.insert("id", serde_json::json!(r.citekey));
    map.insert(
        "type",
        serde_json::json!(match r.entry_type.as_str() {
            "article" => "article-journal",
            "book" => "book",
            "inproceedings" => "paper-conference",
            _ => "document",
        }),
    );
    map.insert("title", serde_json::json!(r.title));
    map.insert("author", serde_json::json!(authors));
    if let Some(y) = r.year {
        map.insert("issued", serde_json::json!({ "date-parts": [[y]] }));
    }
    if !r.venue.is_empty() {
        map.insert("container-title", serde_json::json!(r.venue));
    }
    if let Some(doi) = &r.doi {
        map.insert("DOI", serde_json::json!(doi));
    }
    serde_json::to_value(map).unwrap_or_default()
}

/// Serializes normalized scholarly references to canonical JabRef-friendly BibTeX.
pub fn export_bibtex(refs: &[ScholarlyReference]) -> String {
    use std::fmt::Write;
    let mut out = String::new();
    let mut seen = HashSet::new();
    for r in refs {
        let key = if r.citekey.trim().is_empty() {
            generate_jabref_citekey(r, &seen)
        } else {
            r.citekey.clone()
        };
        seen.insert(key.clone());
        let etype = if r.entry_type.is_empty() {
            "article"
        } else {
            r.entry_type.as_str()
        };
        let _ = writeln!(out, "@{etype}{{{key},");
        if !r.title.is_empty() {
            let _ = writeln!(out, "  title = {{{}}},", escape_latex(&r.title));
        }
        if !r.authors.is_empty() {
            let names: Vec<String> = r.authors.iter().map(|a| escape_latex(a)).collect();
            let _ = writeln!(out, "  author = {{{}}},", names.join(" and "));
        }
        if let Some(y) = r.year {
            let _ = writeln!(out, "  year = {{{y}}},");
        }
        if !r.venue.is_empty() {
            let field = if etype == "inproceedings" || etype == "incollection" {
                "booktitle"
            } else {
                "journal"
            };
            let _ = writeln!(out, "  {field} = {{{}}},", escape_latex(&r.venue));
        }
        if let Some(ref v) = r.volume {
            let _ = writeln!(out, "  volume = {{{}}},", escape_latex(v));
        }
        if let Some(ref n) = r.issue {
            let _ = writeln!(out, "  number = {{{}}},", escape_latex(n));
        }
        if let Some(ref p) = r.pages {
            let _ = writeln!(out, "  pages = {{{}}},", escape_latex(p));
        }
        if let Some(ref d) = r.doi {
            let _ = writeln!(out, "  doi = {{{}}},", balance_braces(d));
        }
        if let Some(ref a) = r.arxiv_id {
            let _ = writeln!(out, "  eprint = {{{}}},", balance_braces(a));
        }
        if let Some(ref u) = r.url {
            let _ = writeln!(out, "  url = {{{}}},", balance_braces(u));
        }
        out.push_str("}\n\n");
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn flat_fields_win_and_item_data_fills_the_rest() {
        let mut edited = ScholarlyReference {
            title: "Corrected title".into(),
            authors: vec!["Flat, Author".into()],
            year: Some(1999),
            venue: "Flat venue".into(),
            doi: Some("10.1/flat".into()),
            ..Default::default()
        };
        apply_csl_json(
            &mut edited,
            &serde_json::json!({"type": "article-journal", "title": "Stale title",
                "author": [{"family": "Stale"}], "issued": {"date-parts": [[1990]]},
                "container-title": "Stale venue", "DOI": "10.1/stale", "volume": "3"}),
        );
        assert_eq!(edited.title, "Corrected title");
        assert_eq!(edited.authors, vec!["Flat, Author".to_string()]);
        assert_eq!(edited.year, Some(1999));
        assert_eq!(edited.venue, "Flat venue");
        assert_eq!(edited.doi.as_deref(), Some("10.1/flat"));
        assert_eq!(edited.volume.as_deref(), Some("3"));
    }

    #[test]
    fn structured_item_data_fills_empty_flat_fields_in_exports() {
        let mut r = ScholarlyReference {
            citekey: "k".into(),
            entry_type: "article".into(),
            ..Default::default()
        };
        apply_csl_json(&mut r, &serde_json::json!({}));
        assert_eq!(r.title, "");
        apply_csl_json(
            &mut r,
            &serde_json::json!({
                "type": "chapter",
                "title": "A chapter",
                "author": [{"family": "Doe", "given": "Jane"}, {"literal": "WHO"}],
                "editor": [{"family": "Ed"}],
                "issued": {"date-parts": [["2021", 3]]},
                "container-title": "The book",
                "volume": 2, "issue": "4", "page": "10-20",
                "DOI": "10.1/x", "URL": "https://example.org/x"
            }),
        );
        assert_eq!(r.entry_type, "incollection");
        assert_eq!(r.authors, vec!["Doe, Jane".to_string(), "WHO".to_string()]);
        assert_eq!(r.year, Some(2021));
        assert_eq!(r.volume.as_deref(), Some("2"));
        let bib = export_bibtex(std::slice::from_ref(&r));
        assert!(bib.starts_with("@incollection{k,"), "{bib}");
        assert!(bib.contains("booktitle = {The book}"), "{bib}");
        assert!(bib.contains("number = {4}"));
        let ris = export_ris(&[r]);
        for line in [
            "TY  - CHAP",
            "AU  - Doe, Jane",
            "PY  - 2021",
            "VL  - 2",
            "IS  - 4",
            "SP  - 10",
            "EP  - 20",
            "UR  - https://example.org/x",
        ] {
            assert!(ris.contains(line), "{line} missing in {ris}");
        }
        assert_eq!(bibtex_type_for_csl("article"), "misc");
    }

    #[test]
    fn ris_export_round_trips_through_the_parser() {
        let r = ScholarlyReference {
            entry_type: "article".into(),
            title: "Voice and Silence".into(),
            authors: vec![
                "Morrison, Elizabeth W.".into(),
                "Milliken, Frances J.".into(),
            ],
            year: Some(2000),
            venue: "Academy of Management Review".into(),
            doi: Some("10.5465/amr.2000.3707697".into()),
            ..Default::default()
        };
        let ris = export_ris(std::slice::from_ref(&r));
        assert!(ris.starts_with("TY  - JOUR\n"));
        let back = parse_ris(&ris);
        assert_eq!(back.len(), 1);
        assert_eq!(back[0].title, r.title);
        assert_eq!(back[0].authors, r.authors);
        assert_eq!(back[0].year, r.year);
        assert_eq!(back[0].venue, r.venue);
        assert_eq!(back[0].doi, r.doi);
    }

    #[test]
    fn unknown_entry_types_export_as_generic_ris() {
        let r = ScholarlyReference {
            entry_type: "misc".into(),
            title: "T".into(),
            ..Default::default()
        };
        assert!(export_ris(&[r]).starts_with("TY  - GEN\n"));
    }
}
