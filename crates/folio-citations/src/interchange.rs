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

/// Serializes normalized references back to clean RIS format.
pub fn export_ris(refs: &[ScholarlyReference]) -> String {
    let mut out = String::new();
    for r in refs {
        let ty = match r.entry_type.as_str() {
            "article" => "JOUR",
            "book" => "BOOK",
            "inproceedings" => "CONF",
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
        if let Some(doi) = &r.doi {
            out.push_str(&format!("DO  - {doi}\n"));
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
            let _ = writeln!(out, "  title = {{{}}},", r.title);
        }
        if !r.authors.is_empty() {
            let _ = writeln!(out, "  author = {{{}}},", r.authors.join(" and "));
        }
        if let Some(y) = r.year {
            let _ = writeln!(out, "  year = {{{y}}},");
        }
        if !r.venue.is_empty() {
            let field = if etype == "inproceedings" {
                "booktitle"
            } else {
                "journal"
            };
            let _ = writeln!(out, "  {field} = {{{}}},", r.venue);
        }
        if let Some(ref v) = r.volume {
            let _ = writeln!(out, "  volume = {{{v}}},");
        }
        if let Some(ref p) = r.pages {
            let _ = writeln!(out, "  pages = {{{p}}},");
        }
        if let Some(ref d) = r.doi {
            let _ = writeln!(out, "  doi = {{{d}}},");
        }
        if let Some(ref a) = r.arxiv_id {
            let _ = writeln!(out, "  eprint = {{{a}}},");
        }
        if let Some(ref u) = r.url {
            let _ = writeln!(out, "  url = {{{u}}},");
        }
        out.push_str("}\n\n");
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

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
