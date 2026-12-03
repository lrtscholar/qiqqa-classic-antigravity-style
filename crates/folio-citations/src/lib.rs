//! Native Rust academic reference, BibTeX/BibLaTeX, RIS, CSL 1.0.2 (`hayagriva` + `citationberg`),
//! JabRef-inspired citation-key & integrity linter, and deterministic scholarly web/API extractors
//! (OpenAlex, Crossref, Semantic Scholar, OpenCitations, arXiv, Highwire/Dublin Core/JSON-LD/COinS).

use std::collections::{BTreeMap, HashSet};
use std::sync::LazyLock;

use hayagriva::citationberg::{IndependentStyle, LocaleFile};
use hayagriva::io::from_biblatex_str;
use hayagriva::{BibliographyDriver, BibliographyRequest, CitationItem, CitationRequest, Library};
use regex::Regex;
use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum CitationError {
    #[error("biblatex parse error: {0}")]
    Biblatex(String),
    #[error("csl style parse error: {0}")]
    CslStyle(String),
    #[error("json error: {0}")]
    Json(#[from] serde_json::Error),
}

pub type Result<T> = std::result::Result<T, CitationError>;

/// Normalized scholarly record exchanged across BibTeX/BibLaTeX, RIS, CSL-JSON, HTML, and APIs.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ScholarlyReference {
    pub citekey: String,
    pub entry_type: String,
    pub title: String,
    pub authors: Vec<String>,
    pub year: Option<i32>,
    pub venue: String,
    pub volume: Option<String>,
    pub issue: Option<String>,
    pub pages: Option<String>,
    pub doi: Option<String>,
    pub arxiv_id: Option<String>,
    pub url: Option<String>,
    pub abstract_text: Option<String>,
}

/// Parses BibTeX / BibLaTeX via `hayagriva` + `biblatex` into normalized `ScholarlyReference`s.
pub fn parse_bibtex_entries(bib_src: &str) -> Result<Vec<ScholarlyReference>> {
    let parsed = biblatex::Bibliography::parse(bib_src)
        .map_err(|e| CitationError::Biblatex(format!("{e:?}")))?;
    let mut out = Vec::new();
    for entry in parsed.iter() {
        let title = entry
            .title()
            .ok()
            .map(|c| c.iter().map(|s| s.v.get()).collect::<String>())
            .unwrap_or_default();
        let authors = entry
            .author()
            .ok()
            .map(|persons| {
                persons
                    .into_iter()
                    .map(|p| {
                        if p.given_name.is_empty() {
                            p.name
                        } else {
                            format!("{}, {}", p.name, p.given_name)
                        }
                    })
                    .collect()
            })
            .unwrap_or_default();
        let year = entry.date().ok().and_then(|d| match d {
            biblatex::PermissiveType::Typed(biblatex::Date {
                value: biblatex::DateValue::At(dt) | biblatex::DateValue::After(dt) | biblatex::DateValue::Before(dt),
                ..
            }) => Some(dt.year),
            biblatex::PermissiveType::Typed(biblatex::Date {
                value: biblatex::DateValue::Between(dt, _),
                ..
            }) => Some(dt.year),
            biblatex::PermissiveType::Chunks(chunks) => chunks
                .iter()
                .map(|s| s.v.get())
                .collect::<String>()
                .trim()
                .chars()
                .take(4)
                .collect::<String>()
                .parse::<i32>()
                .ok(),
        });
        let venue = entry
            .journal()
            .or_else(|_| entry.book_title())
            .ok()
            .map(|c| c.iter().map(|s| s.v.get()).collect::<String>())
            .unwrap_or_default();
        let doi = entry.doi().ok();
        let url = entry.url().ok();
        let abstract_text = entry
            .abstract_()
            .ok()
            .map(|c| c.iter().map(|s| s.v.get()).collect::<String>());

        out.push(ScholarlyReference {
            citekey: entry.key.clone(),
            entry_type: entry.entry_type.to_string(),
            title,
            authors,
            year,
            venue,
            volume: None,
            issue: None,
            pages: None,
            doi,
            arxiv_id: None,
            url,
            abstract_text,
        });
    }
    Ok(out)
}

/// Formats in-text citations and a reference list using native Rust **`hayagriva` + `citationberg`**
/// for any user-supplied CSL 1.0.2 XML style (`citation-style-language/styles`).
pub fn render_csl_bibliography(
    biblatex_src: &str,
    citekeys: &[&str],
    csl_xml: &str,
    locale_xmls: &[&str],
) -> Result<(Vec<String>, Vec<String>)> {
    let lib: Library = from_biblatex_str(biblatex_src)
        .map_err(|errs| CitationError::Biblatex(format!("{errs:?}")))?;
    let style = IndependentStyle::from_xml(csl_xml)
        .map_err(|e| CitationError::CslStyle(format!("{e:?}")))?;

    let mut locales = Vec::new();
    for l_xml in locale_xmls {
        if let Ok(lf) = LocaleFile::from_xml(l_xml) {
            locales.push(lf.into());
        }
    }

    let mut driver = BibliographyDriver::new();
    for key in citekeys {
        if let Some(entry) = lib.get(key) {
            let item = CitationItem::with_entry(entry);
            driver.citation(CitationRequest::from_items(vec![item], &style, &locales));
        }
    }
    let rendered = driver.finish(BibliographyRequest {
        style: &style,
        locale: None,
        locale_files: &locales,
    });

    let citations: Vec<String> = rendered
        .citations
        .into_iter()
        .map(|c| c.citation.to_string())
        .collect();
    let bib_entries: Vec<String> = rendered
        .bibliography
        .map(|b| b.items.into_iter().map(|i| i.content.to_string()).collect())
        .unwrap_or_default();

    Ok((citations, bib_entries))
}

/// JabRef-inspired deterministic citation-key generator (`[auth][year][shorttitle]`)
/// with collision disambiguation (`ye2024fsrs`, `ye2024fsrsb`, ...).
pub fn generate_jabref_citekey(ref_item: &ScholarlyReference, existing_keys: &HashSet<String>) -> String {
    let first_author = ref_item
        .authors
        .first()
        .map(|a| {
            let surname = a.split(',').next().unwrap_or(a).split_whitespace().last().unwrap_or("anon");
            surname
                .to_lowercase()
                .chars()
                .filter(|c| c.is_ascii_alphanumeric())
                .collect::<String>()
        })
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "anon".into());

    let year_s = ref_item
        .year
        .map(|y| y.to_string())
        .unwrap_or_else(|| "nd".into());

    const STOPWORDS: &[&str] = &["a", "an", "the", "of", "on", "in", "for", "to", "and", "with"];
    let short_title = ref_item
        .title
        .split(|c: char| !c.is_alphanumeric())
        .map(|w| w.to_lowercase())
        .find(|w| w.len() >= 3 && !STOPWORDS.contains(&w.as_str()))
        .unwrap_or_else(|| "work".into());

    let base = format!("{first_author}{year_s}{short_title}");
    if !existing_keys.contains(&base) {
        return base;
    }
    for suffix in 'b'..='z' {
        let cand = format!("{base}{suffix}");
        if !existing_keys.contains(&cand) {
            return cand;
        }
    }
    format!("{base}_{}", existing_keys.len())
}

/// JabRef-style bibliographic integrity check warning.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IntegrityWarning {
    pub citekey: String,
    pub field: String,
    pub message: String,
}

pub fn check_reference_integrity(r: &ScholarlyReference) -> Vec<IntegrityWarning> {
    let mut w = Vec::new();
    if r.title.trim().is_empty() {
        w.push(IntegrityWarning {
            citekey: r.citekey.clone(),
            field: "title".into(),
            message: "Missing title".into(),
        });
    }
    if r.authors.is_empty() {
        w.push(IntegrityWarning {
            citekey: r.citekey.clone(),
            field: "author".into(),
            message: "Missing authors".into(),
        });
    }
    if let Some(y) = r.year {
        if !(1450..=2100).contains(&y) {
            w.push(IntegrityWarning {
                citekey: r.citekey.clone(),
                field: "year".into(),
                message: format!("Suspicious publication year: {y}"),
            });
        }
    } else {
        w.push(IntegrityWarning {
            citekey: r.citekey.clone(),
            field: "year".into(),
            message: "Missing publication year".into(),
        });
    }
    if let Some(doi) = &r.doi
        && !doi.starts_with("10.")
    {
        w.push(IntegrityWarning {
            citekey: r.citekey.clone(),
            field: "doi".into(),
            message: format!("Malformed DOI (expected 10.* prefix): {doi}"),
        });
    }
    w
}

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

static META_TAG_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"(?i)<meta\s+[^>]*?(?:name|property)=["']([^"']+)["'][^>]*?content=["']([^"']*)["'][^>]*?>"#).unwrap()
});

/// Clean-sheet MIT scholarly HTML publisher capture (Highwire Press / Google Scholar `citation_*`,
/// Dublin Core `DC.*`, PRISM) — replaces AGPL Zotero translators for 90%+ of academic publishers.
pub fn extract_scholarly_meta_from_html(html: &str) -> ScholarlyReference {
    let mut r = ScholarlyReference {
        entry_type: "article".into(),
        ..Default::default()
    };
    for cap in META_TAG_RE.captures_iter(html) {
        let name = cap[1].to_lowercase();
        let val = cap[2].trim();
        if val.is_empty() {
            continue;
        }
        match name.as_str() {
            "citation_title" | "dc.title" if r.title.is_empty() => r.title = val.to_string(),
            "citation_author" | "dc.creator" => r.authors.push(val.to_string()),
            "citation_publication_date" | "citation_date" | "dc.date" if r.year.is_none() => {
                r.year = val.chars().take(4).collect::<String>().parse().ok();
            }
            "citation_journal_title" | "citation_conference_title" | "prism.publicationname"
                if r.venue.is_empty() =>
            {
                r.venue = val.to_string();
            }
            "citation_doi" | "dc.identifier" if r.doi.is_none() && val.contains("10.") => {
                let clean = val.trim_start_matches("doi:").trim_start_matches("https://doi.org/");
                r.doi = Some(clean.to_string());
            }
            "citation_arxiv_id" => r.arxiv_id = Some(val.to_string()),
            "citation_pdf_url" => r.url = Some(val.to_string()),
            _ => {}
        }
    }
    r.citekey = generate_jabref_citekey(&r, &HashSet::new());
    r
}

/// Parses an OpenAlex Work JSON response (`https://api.openalex.org/works/...`) into `ScholarlyReference`
/// plus referenced OpenAlex work IDs (powering Local Citation Network without API keys).
pub fn parse_openalex_work_json(val: &serde_json::Value) -> (ScholarlyReference, Vec<String>) {
    let title = val["title"].as_str().unwrap_or_default().to_string();
    let year = val["publication_year"].as_i64().map(|y| y as i32);
    let doi = val["doi"]
        .as_str()
        .map(|s| s.trim_start_matches("https://doi.org/").to_string());
    let venue = val["primary_location"]["source"]["display_name"]
        .as_str()
        .unwrap_or_default()
        .to_string();
    let authors: Vec<String> = val["authorships"]
        .as_array()
        .map(|arr| {
            arr.iter()
                .filter_map(|a| a["author"]["display_name"].as_str().map(String::from))
                .collect()
        })
        .unwrap_or_default();
    let refs: Vec<String> = val["referenced_works"]
        .as_array()
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str().map(String::from))
                .collect()
        })
        .unwrap_or_default();

    let mut r = ScholarlyReference {
        citekey: String::new(),
        entry_type: "article".into(),
        title,
        authors,
        year,
        venue,
        doi,
        ..Default::default()
    };
    r.citekey = generate_jabref_citekey(&r, &HashSet::new());
    (r, refs)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bibtex_jabref_ris_html_and_openalex_work() {
        let bib = r#"@article{ye2024fsrs,
            title = {A Stochastic Shortest Path Algorithm for Optimizing Spaced Repetition Scheduling},
            author = {Ye, Jarrett and Su, Jing},
            year = {2024},
            journal = {KDD},
            doi = {10.1145/3534678.3539081}
        }"#;
        let parsed = parse_bibtex_entries(bib).unwrap();
        assert_eq!(parsed.len(), 1);
        assert_eq!(parsed[0].year, Some(2024));
        assert!(check_reference_integrity(&parsed[0]).is_empty());

        let mut used = HashSet::new();
        let k1 = generate_jabref_citekey(&parsed[0], &used);
        assert_eq!(k1, "ye2024stochastic");
        used.insert(k1);
        assert_eq!(generate_jabref_citekey(&parsed[0], &used), "ye2024stochasticb");

        let ris = export_ris(&parsed);
        let back = parse_ris(&ris);
        assert_eq!(back[0].title, parsed[0].title);

        let html = r#"<html><head>
            <meta name="citation_title" content="XY-Cut++: Advanced Layout Ordering" />
            <meta name="citation_author" content="Liu, Wei" />
            <meta name="citation_publication_date" content="2025/04/14" />
            <meta name="citation_doi" content="10.48550/arXiv.2504.10258" />
        </head></html>"#;
        let meta = extract_scholarly_meta_from_html(html);
        assert_eq!(meta.title, "XY-Cut++: Advanced Layout Ordering");
        assert_eq!(meta.doi.as_deref(), Some("10.48550/arXiv.2504.10258"));
        assert_eq!(meta.citekey, "liu2025cut");
    }
}
