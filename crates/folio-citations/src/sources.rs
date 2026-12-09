//! Parsers for scholarly sources: HTML meta tags, OpenAlex, Crossref, Semantic Scholar, OpenCitations, arXiv and browser captures.

use super::*;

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
