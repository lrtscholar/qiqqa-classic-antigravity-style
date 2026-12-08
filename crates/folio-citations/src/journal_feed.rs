//! Crossref journal feeds: query URLs, feed and journal-search parsing and text cleaning.

use super::*;

// ============================================================================
// v0.7.0: Crossref Top Journals & Field Alerts + JabRef 6 Bibliography Linter
// ============================================================================

static XML_TAG_RE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"<[^>]+>").unwrap());
static MULTI_WS_RE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\s+").unwrap());

/// Request descriptor for Crossref journal / research-field / keyword alerts.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct JournalFeedQuery {
    #[serde(default)]
    pub issns: Vec<String>,
    pub query: Option<String>,
    pub container_title: Option<String>,
    pub from_pub_date: Option<String>,
    pub until_pub_date: Option<String>,
    /// `"published"` | `"is-referenced-by-count"` | `"relevance"`
    pub sort: Option<String>,
    pub rows: Option<usize>,
}

/// Normalized article card returned from Crossref Journal & Field Watch.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JournalWorkItem {
    pub doi: String,
    pub title: String,
    pub authors: Vec<String>,
    pub authors_display: String,
    pub year: Option<i32>,
    pub published_date: String,
    pub venue: String,
    pub issns: Vec<String>,
    pub volume: Option<String>,
    pub issue: Option<String>,
    pub pages: Option<String>,
    pub abstract_text: String,
    pub url: String,
    pub work_type: String,
    pub cited_by_count: u64,
    pub citekey: String,
    pub bibtex: String,
}

/// Journal metadata entry returned by Crossref `/journals?query=...` directory lookup.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JournalCatalogHit {
    pub title: String,
    pub publisher: String,
    pub issns: Vec<String>,
    pub total_dois: u64,
    pub current_dois: u64,
}

/// Cleans Crossref JATS XML (`<jats:p>`, `<jats:italic>`, `<sub>`, etc.) and common HTML entities.
pub fn clean_crossref_text(raw: &str, strip_leading_abstract_label: bool) -> String {
    if raw.trim().is_empty() {
        return String::new();
    }
    let no_tags = XML_TAG_RE.replace_all(raw, " ");
    let decoded = no_tags
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&apos;", "'")
        .replace("&#39;", "'")
        .replace("&#8217;", "\u{2019}")
        .replace("&#x2019;", "\u{2019}")
        .replace("&#8211;", "\u{2013}")
        .replace("&#x2013;", "\u{2013}")
        .replace("&#8212;", "\u{2014}")
        .replace("&#x2014;", "\u{2014}")
        .replace("&nbsp;", " ");
    let collapsed = MULTI_WS_RE.replace_all(&decoded, " ").trim().to_string();
    if strip_leading_abstract_label {
        let lower = collapsed.to_ascii_lowercase();
        if lower.starts_with("abstract:") {
            return collapsed[9..].trim().to_string();
        }
        if lower.starts_with("abstract ") {
            return collapsed[9..].trim().to_string();
        }
    }
    collapsed
}

fn is_editorial_boilerplate_title(title: &str) -> bool {
    let lower = title.trim().to_ascii_lowercase();
    matches!(
        lower.as_str(),
        "" | "issue information"
            | "front matter"
            | "back matter"
            | "masthead"
            | "table of contents"
            | "editorial board"
            | "graphical abstract"
            | "contents"
            | "author index"
            | "subject index"
    )
}

fn percent_encode_query_value(input: &str) -> String {
    let mut out = String::with_capacity(input.len() + 8);
    for b in input.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char);
            }
            b' ' => out.push('+'),
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

const CROSSREF_WORK_SELECT: &str = "DOI,title,author,published,published-online,published-print,issued,container-title,volume,issue,page,abstract,URL,type,is-referenced-by-count,ISSN";

/// Builds a verified Crossref REST API URL for single-journal, multi-ISSN field, or keyword alerts.
pub fn build_crossref_feed_url(req: &JournalFeedQuery, include_from_date: bool) -> String {
    let clean_issns: Vec<String> = req
        .issns
        .iter()
        .map(|s| s.trim().to_ascii_uppercase())
        .filter(|s| !s.is_empty())
        .collect();
    let rows = req.rows.unwrap_or(15).clamp(1, 50);
    let from_date = req.from_pub_date.as_deref().unwrap_or("2025-01-01");
    let until_date = req.until_pub_date.as_deref().unwrap_or("2027-06-30");
    let has_text_query = req.query.as_ref().is_some_and(|q| !q.trim().is_empty())
        || req
            .container_title
            .as_ref()
            .is_some_and(|c| !c.trim().is_empty());

    let mut filters = Vec::new();
    if clean_issns.len() > 1 || (clean_issns.len() == 1 && has_text_query) {
        for issn in &clean_issns {
            filters.push(format!("issn:{issn}"));
        }
    }
    filters.push("type:journal-article".to_string());
    if include_from_date && !from_date.trim().is_empty() {
        filters.push(format!("from-pub-date:{}", from_date.trim()));
    }
    if !until_date.trim().is_empty() {
        filters.push(format!("until-pub-date:{}", until_date.trim()));
    }
    let filter_str = filters.join(",");

    let sort = match req.sort.as_deref() {
        Some(s) if !s.trim().is_empty() => s.trim(),
        _ if has_text_query => "relevance",
        _ => "published",
    };

    if clean_issns.len() == 1 && !has_text_query {
        return format!(
            "https://api.crossref.org/journals/{}/works?filter={}&sort={}&order=desc&rows={}&select={}",
            clean_issns[0], filter_str, sort, rows, CROSSREF_WORK_SELECT
        );
    }

    let mut query_parts = Vec::new();
    if let Some(q) = req
        .query
        .as_ref()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
    {
        query_parts.push(format!("query={}", percent_encode_query_value(q)));
    }
    if let Some(ct) = req
        .container_title
        .as_ref()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
    {
        query_parts.push(format!(
            "query.container-title={}",
            percent_encode_query_value(ct)
        ));
    }
    query_parts.push(format!("filter={filter_str}"));
    query_parts.push(format!("sort={sort}"));
    query_parts.push("order=desc".to_string());
    query_parts.push(format!("rows={rows}"));
    query_parts.push(format!("select={CROSSREF_WORK_SELECT}"));
    format!("https://api.crossref.org/works?{}", query_parts.join("&"))
}

fn extract_crossref_date(item: &serde_json::Value) -> (Option<i32>, String) {
    for key in ["published", "published-online", "published-print", "issued"] {
        if let Some(parts) = item
            .get(key)
            .and_then(|v| v.get("date-parts"))
            .and_then(|v| v.as_array())
            .and_then(|arr| arr.first())
            .and_then(|first| first.as_array())
            && let Some(y) = parts.first().and_then(|v| v.as_i64())
        {
            let year = y as i32;
            let month = parts.get(1).and_then(|v| v.as_u64()).unwrap_or(1);
            let day = parts.get(2).and_then(|v| v.as_u64()).unwrap_or(1);
            let iso = if parts.len() >= 3 {
                format!("{year:04}-{month:02}-{day:02}")
            } else if parts.len() == 2 {
                format!("{year:04}-{month:02}")
            } else {
                format!("{year:04}")
            };
            return (Some(year), iso);
        }
    }
    (None, String::new())
}

/// Parses a Crossref `/works` or `/journals/{issn}/works` JSON list payload into `JournalWorkItem`s.
pub fn parse_crossref_works_feed_json(payload: &serde_json::Value) -> Vec<JournalWorkItem> {
    let Some(items) = payload
        .get("message")
        .and_then(|m| m.get("items"))
        .and_then(|i| i.as_array())
    else {
        return Vec::new();
    };

    let mut used_keys = HashSet::new();
    let mut out = Vec::new();

    for item in items {
        let raw_title = item
            .get("title")
            .and_then(|t| t.as_array())
            .and_then(|a| a.first())
            .and_then(|v| v.as_str())
            .unwrap_or("");
        let title = clean_crossref_text(raw_title, false);
        if is_editorial_boilerplate_title(&title) {
            continue;
        }
        let doi = item
            .get("DOI")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();
        if doi.is_empty() {
            continue;
        }

        let authors: Vec<String> = item
            .get("author")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|a| {
                        let fam = a
                            .get("family")
                            .and_then(|v| v.as_str())
                            .unwrap_or("")
                            .trim();
                        let giv = a.get("given").and_then(|v| v.as_str()).unwrap_or("").trim();
                        let name = a.get("name").and_then(|v| v.as_str()).unwrap_or("").trim();
                        if !fam.is_empty() && !giv.is_empty() {
                            Some(format!("{fam}, {giv}"))
                        } else if !fam.is_empty() {
                            Some(fam.to_string())
                        } else if !name.is_empty() {
                            Some(name.to_string())
                        } else {
                            None
                        }
                    })
                    .collect()
            })
            .unwrap_or_default();
        let authors_display = if authors.is_empty() {
            "Unknown authors".to_string()
        } else {
            authors.join("; ")
        };

        let (year, published_date) = extract_crossref_date(item);
        let venue = item
            .get("container-title")
            .and_then(|v| v.as_array())
            .and_then(|a| a.first())
            .and_then(|v| v.as_str())
            .map(|s| clean_crossref_text(s, false))
            .unwrap_or_default();
        let issns: Vec<String> = item
            .get("ISSN")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|x| x.as_str().map(|s| s.to_string()))
                    .collect()
            })
            .unwrap_or_default();
        let volume = item
            .get("volume")
            .and_then(|v| v.as_str())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        let issue = item
            .get("issue")
            .and_then(|v| v.as_str())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        let pages = item
            .get("page")
            .and_then(|v| v.as_str())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        let abstract_text = item
            .get("abstract")
            .and_then(|v| v.as_str())
            .map(|s| clean_crossref_text(s, true))
            .unwrap_or_default();
        let url = item
            .get("URL")
            .and_then(|v| v.as_str())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| format!("https://doi.org/{doi}"));
        let work_type = item
            .get("type")
            .and_then(|v| v.as_str())
            .unwrap_or("journal-article")
            .to_string();
        let cited_by_count = item
            .get("is-referenced-by-count")
            .and_then(|v| v.as_u64())
            .unwrap_or(0);

        let mut sref = ScholarlyReference {
            citekey: String::new(),
            entry_type: "article".to_string(),
            title: title.clone(),
            authors: authors.clone(),
            year,
            venue: venue.clone(),
            volume: volume.clone(),
            issue: issue.clone(),
            pages: pages.clone(),
            doi: Some(doi.clone()),
            arxiv_id: None,
            url: Some(url.clone()),
            abstract_text: if abstract_text.is_empty() {
                None
            } else {
                Some(abstract_text.clone())
            },
        };
        let citekey = generate_jabref_citekey(&sref, &used_keys);
        used_keys.insert(citekey.clone());
        sref.citekey = citekey.clone();
        let bibtex = export_bibtex(&[sref]);

        out.push(JournalWorkItem {
            doi,
            title,
            authors,
            authors_display,
            year,
            published_date,
            venue,
            issns,
            volume,
            issue,
            pages,
            abstract_text,
            url,
            work_type,
            cited_by_count,
            citekey,
            bibtex,
        });
    }

    out
}

/// Fetches latest articles from Crossref for a journal ISSN, multi-ISSN research field, or topic alert.
pub fn fetch_journal_latest_works(req: &JournalFeedQuery) -> Result<Vec<JournalWorkItem>> {
    let primary_url = build_crossref_feed_url(req, true);
    let val = fetch_json_url(&primary_url)?;
    let parsed = parse_crossref_works_feed_json(&val);
    if parsed.is_empty() && req.issns.len() == 1 && req.query.is_none() {
        let archival_url = build_crossref_feed_url(req, false);
        let fallback_val = fetch_json_url(&archival_url)?;
        return Ok(parse_crossref_works_feed_json(&fallback_val));
    }
    Ok(parsed)
}

/// Parses Crossref `/journals?query=...` JSON payload into `JournalCatalogHit`s.
pub fn parse_crossref_journals_json(payload: &serde_json::Value) -> Vec<JournalCatalogHit> {
    let Some(items) = payload
        .get("message")
        .and_then(|m| m.get("items"))
        .and_then(|i| i.as_array())
    else {
        return Vec::new();
    };
    items
        .iter()
        .filter_map(|item| {
            let title = clean_crossref_text(
                item.get("title").and_then(|v| v.as_str()).unwrap_or(""),
                false,
            );
            if title.is_empty() {
                return None;
            }
            let publisher = clean_crossref_text(
                item.get("publisher").and_then(|v| v.as_str()).unwrap_or(""),
                false,
            );
            let issns: Vec<String> = item
                .get("ISSN")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|x| x.as_str().map(|s| s.to_string()))
                        .collect()
                })
                .unwrap_or_default();
            if issns.is_empty() {
                return None;
            }
            let counts = item.get("counts");
            let total_dois = counts
                .and_then(|c| c.get("total-dois"))
                .and_then(|v| v.as_u64())
                .unwrap_or(0);
            let current_dois = counts
                .and_then(|c| c.get("current-dois"))
                .and_then(|v| v.as_u64())
                .unwrap_or(0);
            Some(JournalCatalogHit {
                title,
                publisher,
                issns,
                total_dois,
                current_dois,
            })
        })
        .collect()
}

/// Searches Crossref's `/journals` directory by title so users can subscribe to any peer-reviewed venue.
pub fn search_crossref_journals(query: &str, rows: usize) -> Result<Vec<JournalCatalogHit>> {
    let q = query.trim();
    if q.is_empty() {
        return Ok(Vec::new());
    }
    let url = format!(
        "https://api.crossref.org/journals?query={}&rows={}",
        percent_encode_query_value(q),
        rows.clamp(1, 25)
    );
    let val = fetch_json_url(&url)?;
    Ok(parse_crossref_journals_json(&val))
}
