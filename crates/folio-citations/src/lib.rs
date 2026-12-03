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
    #[error("http fetch error: {0}")]
    Http(String),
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
                value:
                    biblatex::DateValue::At(dt)
                    | biblatex::DateValue::After(dt)
                    | biblatex::DateValue::Before(dt),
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
pub fn generate_jabref_citekey(
    ref_item: &ScholarlyReference,
    existing_keys: &HashSet<String>,
) -> String {
    let first_author = ref_item
        .authors
        .first()
        .map(|a| {
            let surname = a
                .split(',')
                .next()
                .unwrap_or(a)
                .split_whitespace()
                .last()
                .unwrap_or("anon");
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

    const STOPWORDS: &[&str] = &[
        "a", "an", "the", "of", "on", "in", "for", "to", "and", "with",
    ];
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
                let clean = val
                    .trim_start_matches("doi:")
                    .trim_start_matches("https://doi.org/");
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

/// Parses a Crossref REST API Work JSON response (`https://api.crossref.org/works/<doi>`).
pub fn parse_crossref_work_json(val: &serde_json::Value) -> (ScholarlyReference, Vec<String>) {
    let msg = val.get("message").unwrap_or(val);
    let title = msg["title"]
        .as_array()
        .and_then(|a| a.first())
        .and_then(|v| v.as_str())
        .unwrap_or_default()
        .to_string();
    let authors: Vec<String> = msg["author"]
        .as_array()
        .map(|arr| {
            arr.iter()
                .filter_map(|a| {
                    let fam = a["family"].as_str()?;
                    let giv = a["given"].as_str().unwrap_or("");
                    if giv.is_empty() {
                        Some(fam.to_string())
                    } else {
                        Some(format!("{fam}, {giv}"))
                    }
                })
                .collect()
        })
        .unwrap_or_default();
    let year = msg["issued"]["date-parts"][0][0]
        .as_i64()
        .or_else(|| msg["published"]["date-parts"][0][0].as_i64())
        .or_else(|| msg["published-print"]["date-parts"][0][0].as_i64())
        .or_else(|| msg["published-online"]["date-parts"][0][0].as_i64())
        .map(|y| y as i32);
    let venue = msg["container-title"]
        .as_array()
        .and_then(|a| a.first())
        .and_then(|v| v.as_str())
        .unwrap_or_default()
        .to_string();
    let doi = msg["DOI"].as_str().map(String::from);
    let ref_dois: Vec<String> = msg["reference"]
        .as_array()
        .map(|arr| {
            arr.iter()
                .filter_map(|r| r["DOI"].as_str().map(String::from))
                .collect()
        })
        .unwrap_or_default();
    let mut r = ScholarlyReference {
        entry_type: "article".into(),
        title,
        authors,
        year,
        venue,
        doi,
        volume: msg["volume"].as_str().map(String::from),
        issue: msg["issue"].as_str().map(String::from),
        pages: msg["page"].as_str().map(String::from),
        ..Default::default()
    };
    r.citekey = generate_jabref_citekey(&r, &HashSet::new());
    (r, ref_dois)
}

/// Parses a Semantic Scholar Academic Graph API Paper JSON payload (`fields=title,authors,year,venue,externalIds,abstract,references,citations`).
pub fn parse_semantic_scholar_json(
    val: &serde_json::Value,
) -> (ScholarlyReference, Vec<String>, Vec<String>) {
    let title = val["title"].as_str().unwrap_or_default().to_string();
    let authors: Vec<String> = val["authors"]
        .as_array()
        .map(|arr| {
            arr.iter()
                .filter_map(|a| a["name"].as_str().map(String::from))
                .collect()
        })
        .unwrap_or_default();
    let year = val["year"].as_i64().map(|y| y as i32);
    let venue = val["venue"].as_str().unwrap_or_default().to_string();
    let doi = val["externalIds"]["DOI"].as_str().map(String::from);
    let arxiv_id = val["externalIds"]["ArXiv"].as_str().map(String::from);
    let abstract_text = val["abstract"].as_str().map(String::from);

    let extract_ids = |key: &str| -> Vec<String> {
        val[key]
            .as_array()
            .map(|arr| {
                arr.iter()
                    .filter_map(|x| {
                        x["externalIds"]["DOI"]
                            .as_str()
                            .or_else(|| x["paperId"].as_str())
                            .map(String::from)
                    })
                    .collect()
            })
            .unwrap_or_default()
    };
    let references = extract_ids("references");
    let citations = extract_ids("citations");

    let mut r = ScholarlyReference {
        entry_type: "article".into(),
        title,
        authors,
        year,
        venue,
        doi,
        arxiv_id,
        abstract_text,
        ..Default::default()
    };
    r.citekey = generate_jabref_citekey(&r, &HashSet::new());
    (r, references, citations)
}

/// Parses an OpenCitations COCI JSON array (`[{"citing":"10...","cited":"10..."}]`).
pub fn parse_opencitations_json(val: &serde_json::Value) -> Vec<(String, String)> {
    val.as_array()
        .map(|arr| {
            arr.iter()
                .filter_map(|item| {
                    let citing = item["citing"].as_str()?.trim();
                    let cited = item["cited"].as_str()?.trim();
                    if citing.is_empty() || cited.is_empty() {
                        None
                    } else {
                        Some((citing.to_string(), cited.to_string()))
                    }
                })
                .collect()
        })
        .unwrap_or_default()
}

/// Parses an arXiv Atom XML API entry (`http://export.arxiv.org/api/query?id_list=...`).
pub fn parse_arxiv_atom_xml(xml: &str) -> Option<ScholarlyReference> {
    static ENTRY_RE: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"(?s)<entry>(.*?)</entry>").unwrap());
    static TITLE_RE: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"(?s)<title>(.*?)</title>").unwrap());
    static SUMMARY_RE: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"(?s)<summary>(.*?)</summary>").unwrap());
    static AUTHOR_RE: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"(?s)<author>\s*<name>(.*?)</name>").unwrap());
    static ID_RE: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"<id>https?://arxiv\.org/abs/([^<]+)</id>").unwrap());
    static PUB_RE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"<published>(\d{4})-").unwrap());

    let entry = ENTRY_RE.captures(xml)?.get(1)?.as_str();
    let title = TITLE_RE
        .captures(entry)
        .and_then(|c| c.get(1))
        .map(|m| m.as_str().split_whitespace().collect::<Vec<_>>().join(" "))
        .unwrap_or_default();
    let abstract_text = SUMMARY_RE
        .captures(entry)
        .and_then(|c| c.get(1))
        .map(|m| m.as_str().split_whitespace().collect::<Vec<_>>().join(" "));
    let authors: Vec<String> = AUTHOR_RE
        .captures_iter(entry)
        .filter_map(|c| c.get(1).map(|m| m.as_str().trim().to_string()))
        .collect();
    let arxiv_id = ID_RE
        .captures(entry)
        .and_then(|c| c.get(1))
        .map(|m| m.as_str().trim().to_string());
    let year = PUB_RE
        .captures(entry)
        .and_then(|c| c.get(1))
        .and_then(|m| m.as_str().parse::<i32>().ok());

    let mut r = ScholarlyReference {
        entry_type: "article".into(),
        title,
        authors,
        year,
        venue: "arXiv".into(),
        arxiv_id,
        abstract_text,
        ..Default::default()
    };
    r.citekey = generate_jabref_citekey(&r, &HashSet::new());
    Some(r)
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

/// Parses a Zotero Connector (`POST /connector/saveItems`) or Folio Browser Extension capture
/// JSON payload into normalized [`ScholarlyReference`] records.
pub fn parse_browser_capture_payload(payload: &serde_json::Value) -> Vec<ScholarlyReference> {
    let items = payload["items"]
        .as_array()
        .cloned()
        .unwrap_or_else(|| vec![payload.clone()]);
    let mut out = Vec::new();
    for item in items {
        let title = item["title"]
            .as_str()
            .unwrap_or_default()
            .trim()
            .to_string();
        if title.is_empty() {
            continue;
        }
        let mut authors = Vec::new();
        if let Some(creators) = item["creators"].as_array() {
            for c in creators {
                if let Some(last) = c["lastName"].as_str() {
                    let first = c["firstName"].as_str().unwrap_or("");
                    authors.push(if first.is_empty() {
                        last.to_string()
                    } else {
                        format!("{last}, {first}")
                    });
                } else if let Some(name) = c["name"].as_str() {
                    authors.push(name.to_string());
                }
            }
        } else if let Some(arr) = item["authors"].as_array() {
            for a in arr {
                if let Some(s) = a.as_str() {
                    authors.push(s.to_string());
                }
            }
        }
        let year = item["year"].as_i64().map(|y| y as i32).or_else(|| {
            item["date"]
                .as_str()
                .and_then(|d| d.get(0..4))
                .and_then(|y| y.parse::<i32>().ok())
        });
        let mut r = ScholarlyReference {
            entry_type: "article".into(),
            title,
            authors,
            year,
            venue: item["publicationTitle"]
                .as_str()
                .or_else(|| item["venue"].as_str())
                .unwrap_or_default()
                .to_string(),
            doi: item["DOI"]
                .as_str()
                .or_else(|| item["doi"].as_str())
                .map(String::from),
            arxiv_id: item["arxivId"].as_str().map(String::from),
            url: item["pdfUrl"]
                .as_str()
                .or_else(|| item["url"].as_str())
                .map(String::from),
            abstract_text: item["abstractNote"]
                .as_str()
                .or_else(|| item["abstract"].as_str())
                .map(String::from),
            ..Default::default()
        };
        r.citekey = generate_jabref_citekey(&r, &HashSet::new());
        out.push(r);
    }
    out
}

/// Clean-sheet MIT/Apache-2.0 minimal Author-Year CSL 1.0.2 style (avoids CC-BY-SA archive).
pub const CLEAN_SHEET_AUTHOR_YEAR_CSL: &str = r#"<?xml version="1.0" encoding="utf-8"?>
<style xmlns="http://purl.org/net/xbiblio/csl" class="in-text" version="1.0">
  <info>
    <title>Folio Author-Year</title>
    <id>http://folio-studio.local/styles/author-year</id>
    <updated>2026-01-01T00:00:00+00:00</updated>
  </info>
  <citation>
    <layout prefix="(" suffix=")" delimiter="; ">
      <group delimiter=", ">
        <names variable="author"><name form="short" and="symbol"/></names>
        <date variable="issued"><date-part name="year"/></date>
      </group>
    </layout>
  </citation>
  <bibliography>
    <layout suffix=".">
      <group delimiter=". ">
        <names variable="author"><name name-as-sort-order="all" and="symbol" delimiter=", "/></names>
        <date variable="issued" prefix="(" suffix=")"><date-part name="year"/></date>
        <text variable="title"/>
        <text variable="container-title" font-style="italic"/>
      </group>
    </layout>
  </bibliography>
</style>"#;

/// Clean-sheet MIT/Apache-2.0 minimal Numeric (IEEE-like) CSL 1.0.2 style.
pub const CLEAN_SHEET_NUMERIC_CSL: &str = r#"<?xml version="1.0" encoding="utf-8"?>
<style xmlns="http://purl.org/net/xbiblio/csl" class="in-text" version="1.0">
  <info>
    <title>Folio Numeric</title>
    <id>http://folio-studio.local/styles/numeric</id>
    <updated>2026-01-01T00:00:00+00:00</updated>
  </info>
  <citation>
    <layout prefix="[" suffix="]" delimiter=", ">
      <text variable="citation-number"/>
    </layout>
  </citation>
  <bibliography>
    <layout suffix=".">
      <text variable="citation-number" prefix="[" suffix="] "/>
      <group delimiter=", ">
        <names variable="author"><name delimiter=", "/></names>
        <text variable="title" quotes="true"/>
        <text variable="container-title" font-style="italic"/>
        <date variable="issued"><date-part name="year"/></date>
      </group>
    </layout>
  </bibliography>
</style>"#;

fn scholarly_http_agent() -> ureq::Agent {
    let cfg = ureq::Agent::config_builder()
        .timeout_global(Some(std::time::Duration::from_secs(12)))
        .user_agent("FolioStudio/0.1 (Clean-Sheet Local Research Manager)")
        .build();
    cfg.into()
}

/// Fetches JSON from a scholarly HTTP endpoint with clean timeout and User-Agent header.
pub fn fetch_json_url(url: &str) -> Result<serde_json::Value> {
    let agent = scholarly_http_agent();
    let body = agent
        .get(url)
        .call()
        .map_err(|e| CitationError::Http(e.to_string()))?
        .body_mut()
        .read_to_string()
        .map_err(|e| CitationError::Http(e.to_string()))?;
    Ok(serde_json::from_str(&body)?)
}

/// Fetches raw UTF-8 text (e.g., Atom XML / BibTeX) from a scholarly HTTP endpoint.
pub fn fetch_text_url(url: &str) -> Result<String> {
    let agent = scholarly_http_agent();
    agent
        .get(url)
        .call()
        .map_err(|e| CitationError::Http(e.to_string()))?
        .body_mut()
        .read_to_string()
        .map_err(|e| CitationError::Http(e.to_string()))
}

/// Live Crossref REST lookup by DOI returning normalized metadata + cited reference DOIs.
pub fn fetch_crossref_by_doi(doi: &str) -> Result<(ScholarlyReference, Vec<String>)> {
    let clean = doi.trim().trim_start_matches("https://doi.org/");
    let val = fetch_json_url(&format!("https://api.crossref.org/works/{clean}"))?;
    Ok(parse_crossref_work_json(&val))
}

/// Live OpenAlex REST lookup by DOI returning normalized metadata + referenced work IDs.
pub fn fetch_openalex_by_doi(doi: &str) -> Result<(ScholarlyReference, Vec<String>)> {
    let clean = doi.trim().trim_start_matches("https://doi.org/");
    let val = fetch_json_url(&format!(
        "https://api.openalex.org/works/https://doi.org/{clean}"
    ))?;
    Ok(parse_openalex_work_json(&val))
}

/// Live Semantic Scholar Graph API lookup returning metadata, backward references, and forward citations.
pub fn fetch_semantic_scholar_by_doi(
    doi: &str,
) -> Result<(ScholarlyReference, Vec<String>, Vec<String>)> {
    let clean = doi.trim().trim_start_matches("https://doi.org/");
    let val = fetch_json_url(&format!(
        "https://api.semanticscholar.org/graph/v1/paper/DOI:{clean}?fields=title,authors,year,venue,abstract,externalIds,references.externalIds,citations.externalIds"
    ))?;
    Ok(parse_semantic_scholar_json(&val))
}

/// Live OpenCitations COCI lookup returning `(citing_doi, cited_doi)` edges.
pub fn fetch_opencitations_links(doi: &str) -> Result<Vec<(String, String)>> {
    let clean = doi.trim().trim_start_matches("https://doi.org/");
    let val = fetch_json_url(&format!(
        "https://opencitations.net/index/api/v2/citations/doi:{clean}"
    ))?;
    Ok(parse_opencitations_json(&val))
}

/// Live arXiv Atom API lookup by arXiv identifier (e.g., `2504.10258` or `arXiv:2504.10258`).
pub fn fetch_arxiv_by_id(arxiv_id: &str) -> Result<ScholarlyReference> {
    let clean = arxiv_id
        .trim()
        .trim_start_matches("arXiv:")
        .trim_start_matches("arxiv:");
    let xml = fetch_text_url(&format!(
        "https://export.arxiv.org/api/query?id_list={clean}"
    ))?;
    parse_arxiv_atom_xml(&xml)
        .ok_or_else(|| CitationError::Http(format!("arXiv entry not found for {clean}")))
}

/// Smart live online resolver accepting either a DOI (`10.xxxx/...`) or arXiv ID (`2504.10258`),
/// cascading Crossref → OpenAlex → Semantic Scholar cleanly so references enrich reliably.
pub fn enrich_reference_online(identifier: &str) -> Result<(ScholarlyReference, Vec<String>)> {
    let trimmed = identifier.trim();
    if trimmed.to_lowercase().starts_with("arxiv:")
        || (trimmed.contains('.')
            && !trimmed.contains('/')
            && trimmed.chars().take(4).all(|c| c.is_ascii_digit()))
    {
        let r = fetch_arxiv_by_id(trimmed)?;
        return Ok((r, Vec::new()));
    }
    if let Ok(res) = fetch_crossref_by_doi(trimmed) {
        return Ok(res);
    }
    if let Ok(res) = fetch_openalex_by_doi(trimmed) {
        return Ok(res);
    }
    let (r, refs, _cits) = fetch_semantic_scholar_by_doi(trimmed)?;
    Ok((r, refs))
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
        assert_eq!(
            generate_jabref_citekey(&parsed[0], &used),
            "ye2024stochasticb"
        );

        let exported_bib = export_bibtex(&parsed);
        assert!(exported_bib.contains("@article{ye2024fsrs,"));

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

    #[test]
    fn parses_crossref_semantic_scholar_opencitations_arxiv_browser_and_renders_csl() {
        let cr = serde_json::json!({
            "message": {
                "title": ["Active Learning Reviews"],
                "author": [{"family": "van de Schoot", "given": "Rens"}],
                "issued": {"date-parts": [[2021]]},
                "container-title": ["Nature Machine Intelligence"],
                "DOI": "10.1038/s42256-020-00287-7",
                "reference": [{"DOI": "10.1000/ref1"}]
            }
        });
        let (cr_ref, cr_refs) = parse_crossref_work_json(&cr);
        assert_eq!(cr_ref.year, Some(2021));
        assert_eq!(cr_refs, vec!["10.1000/ref1"]);

        let s2 = serde_json::json!({
            "title": "FSRS Scheduling",
            "authors": [{"name": "Jarrett Ye"}],
            "year": 2022,
            "venue": "KDD",
            "externalIds": {"DOI": "10.1145/3534678.3539081", "ArXiv": "2206.00001"},
            "references": [{"externalIds": {"DOI": "10.1000/wozniak"}}],
            "citations": [{"paperId": "s2-cite-1"}]
        });
        let (s2_ref, refs, cits) = parse_semantic_scholar_json(&s2);
        assert_eq!(s2_ref.arxiv_id.as_deref(), Some("2206.00001"));
        assert_eq!(refs, vec!["10.1000/wozniak"]);
        assert_eq!(cits, vec!["s2-cite-1"]);

        let oc = serde_json::json!([{"citing": "10.1/a", "cited": "10.1/b"}]);
        assert_eq!(
            parse_opencitations_json(&oc),
            vec![("10.1/a".into(), "10.1/b".into())]
        );

        let atom = r#"<feed><entry>
            <id>http://arxiv.org/abs/2504.10258v1</id>
            <published>2025-04-14T12:00:00Z</published>
            <title>XY-Cut++: Layout Ordering</title>
            <summary>Multi-column PDF ordering.</summary>
            <author><name>Wei Liu</name></author>
        </entry></feed>"#;
        let ax = parse_arxiv_atom_xml(atom).unwrap();
        assert_eq!(ax.arxiv_id.as_deref(), Some("2504.10258v1"));
        assert_eq!(ax.year, Some(2025));

        let cap = serde_json::json!({
            "items": [{
                "title": "Browser Captured Paper",
                "creators": [{"firstName": "Ada", "lastName": "Lovelace"}],
                "date": "2025-01-10",
                "DOI": "10.1000/browser.1"
            }]
        });
        let captured = parse_browser_capture_payload(&cap);
        assert_eq!(captured.len(), 1);
        assert_eq!(captured[0].citekey, "lovelace2025browser");

        // End-to-end Hayagriva + Citationberg CSL 1.0.2 rendering with clean-sheet MIT styles!
        let ck = cr_ref.citekey.clone();
        let bib = export_bibtex(&[cr_ref]);
        let (inlines, bib_entries) =
            render_csl_bibliography(&bib, &[ck.as_str()], CLEAN_SHEET_AUTHOR_YEAR_CSL, &[])
                .unwrap();
        assert_eq!(inlines.len(), 1);
        assert!(inlines[0].contains("2021"));
        assert_eq!(bib_entries.len(), 1);
        assert!(bib_entries[0].contains("Active Learning Reviews"));

        let (num_inlines, num_bib) =
            render_csl_bibliography(&bib, &[ck.as_str()], CLEAN_SHEET_NUMERIC_CSL, &[]).unwrap();
        assert_eq!(num_inlines.len(), 1);
        assert!(num_inlines[0].contains('1'));
        assert_eq!(num_bib.len(), 1);
    }

    #[test]
    fn live_http_fetch_parses_crossref_and_arxiv_from_loopback() {
        use std::io::{Read, Write};
        use std::net::TcpListener;

        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let srv = std::thread::spawn(move || {
            for _ in 0..2 {
                let (mut sock, _) = listener.accept().unwrap();
                let mut buf = [0u8; 2048];
                let n = sock.read(&mut buf).unwrap();
                let req = String::from_utf8_lossy(&buf[..n]);
                let (ct, body) = if req.contains("/crossref") {
                    (
                        "application/json",
                        r#"{"message":{"title":["Live Crossref Paper"],"author":[{"given":"Grace","family":"Hopper"}],"published":{"date-parts":[[2024]]},"container-title":["ACM Computing"],"DOI":"10.1000/live.1","reference":[{"DOI":"10.1000/ref.0"}]}}"#,
                    )
                } else {
                    (
                        "application/atom+xml",
                        r#"<feed><entry><id>http://arxiv.org/abs/2504.10258v1</id><published>2025-04-14T00:00:00Z</published><title>XY-Cut++ Live</title><summary>Layout.</summary><author><name>Wei Liu</name></author></entry></feed>"#,
                    )
                };
                let resp = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: {ct}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                );
                sock.write_all(resp.as_bytes()).unwrap();
            }
        });

        let cr_json = fetch_json_url(&format!("http://{addr}/crossref")).unwrap();
        let (cr_ref, cr_refs) = parse_crossref_work_json(&cr_json);
        assert_eq!(cr_ref.title, "Live Crossref Paper");
        assert_eq!(cr_ref.year, Some(2024));
        assert_eq!(cr_refs, vec!["10.1000/ref.0".to_string()]);

        let ax_xml = fetch_text_url(&format!("http://{addr}/arxiv")).unwrap();
        let ax_ref = parse_arxiv_atom_xml(&ax_xml).unwrap();
        assert_eq!(ax_ref.title, "XY-Cut++ Live");
        assert_eq!(ax_ref.arxiv_id.as_deref(), Some("2504.10258v1"));

        srv.join().unwrap();
    }
}
