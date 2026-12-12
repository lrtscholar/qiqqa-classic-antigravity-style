//! BibTeX/BibLaTeX export of structured item data (the browser build's `cslToBibtex`).

use crate::csl_export::*;
use crate::csl_latex::{rich_to_latex, rich_to_plain};
use serde_json::Value;

fn csl_to_bib_type(t: &str) -> &'static str {
    match t {
        "article-journal" | "article-magazine" | "article-newspaper" => "article",
        "review" => "review",
        "book" => "book",
        "chapter" => "incollection",
        "paper-conference" => "inproceedings",
        "thesis" => "phdthesis",
        "report" => "techreport",
        "webpage" => "online",
        "dataset" => "dataset",
        "software" => "software",
        "patent" => "patent",
        "manuscript" => "unpublished",
        "legal_case" => "jurisdiction",
        "legislation" => "legislation",
        "motion_picture" => "movie",
        "entry-encyclopedia" | "entry-dictionary" => "inreference",
        "personal_communication" => "letter",
        "standard" => "standard",
        _ => "misc",
    }
}

/// The CSL type an importer reads back from a BibTeX entry type (without `entrysubtype`).
fn bib_to_csl_type(t: &str) -> &'static str {
    match t {
        "article" => "article-journal",
        "review" => "review",
        "book" => "book",
        "incollection" => "chapter",
        "inproceedings" => "paper-conference",
        "phdthesis" | "mastersthesis" => "thesis",
        "techreport" => "report",
        "online" => "webpage",
        "dataset" => "dataset",
        "software" => "software",
        "patent" => "patent",
        "unpublished" => "manuscript",
        "jurisdiction" => "legal_case",
        "legislation" => "legislation",
        "movie" => "motion_picture",
        "inreference" => "entry-encyclopedia",
        "letter" => "personal_communication",
        "standard" => "standard",
        _ => "document",
    }
}

const ARTICLE_LIKE: &[&str] = &[
    "article-journal",
    "article-magazine",
    "article-newspaper",
    "review",
    "webpage",
];
const IN_BOOK: &[&str] = &[
    "chapter",
    "paper-conference",
    "entry-encyclopedia",
    "entry-dictionary",
];
const SERIES_NUMBER: &[&str] = &[
    "book",
    "chapter",
    "entry-encyclopedia",
    "entry-dictionary",
    "map",
];

fn bib_number_source(t: &str) -> &'static str {
    if ARTICLE_LIKE.contains(&t) {
        "issue"
    } else if SERIES_NUMBER.contains(&t) {
        "collection-number"
    } else {
        "number"
    }
}

const BIB_SIMPLE: &[(&str, &str)] = &[
    ("title", "title"),
    ("title-short", "shorttitle"),
    ("container-title-short", "shortjournal"),
    ("collection-title", "series"),
    ("volume", "volume"),
    ("number-of-pages", "pagetotal"),
    ("number-of-volumes", "volumes"),
    ("edition", "edition"),
    ("publisher-place", "address"),
    ("genre", "type"),
    ("medium", "howpublished"),
    ("version", "version"),
    ("status", "pubstate"),
    ("event", "eventtitle"),
    ("event-place", "venue"),
    ("ISBN", "isbn"),
    ("ISSN", "issn"),
    ("DOI", "doi"),
    ("URL", "url"),
    ("language", "language"),
    ("note", "note"),
    ("abstract", "abstract"),
    ("PMID", "pmid"),
    ("PMCID", "pmcid"),
];

const BIB_RAW: &[&str] = &[
    "section",
    "authority",
    "dimensions",
    "scale",
    "archive",
    "archive_location",
    "call-number",
    "license",
];

/// Roles with a BibTeX field of their own; every other role goes to `editora`/`editorb`/
/// `editorc` (with its type) and, past three, to a field named after the CSL role.
const BIB_ROLE_FIELDS: &[(&str, &str)] = &[
    ("author", "author"),
    ("editor", "editor"),
    ("translator", "translator"),
    ("container-author", "bookauthor"),
];

/// The `editor?type` label written for a role (the CSL name without hyphens).
pub fn bib_role_label(role: &str) -> String {
    role.replace('-', "")
}

/// Keeps braces balanced so one stray brace cannot swallow the rest of the file.
pub fn balance_braces(s: &str) -> String {
    let mut out: Vec<char> = Vec::with_capacity(s.len());
    let mut open: Vec<usize> = Vec::new();
    let mut escaped = false;
    for ch in s.chars() {
        if escaped {
            out.push(ch);
            escaped = false;
        } else if ch == '\\' {
            out.push(ch);
            escaped = true;
        } else if ch == '{' {
            open.push(out.len());
            out.push(ch);
        } else if ch == '}' {
            if open.pop().is_some() {
                out.push(ch);
            }
        } else {
            out.push(ch);
        }
    }
    for i in open.into_iter().rev() {
        out.remove(i);
    }
    out.into_iter().collect()
}

/// Fields BibLaTeX reads verbatim: written as is (braces kept balanced), never escaped.
const VERBATIM_FIELDS: &[&str] = &["url", "doi", "eprint", "file"];

/// A field value as LaTeX: CSL rich text as LaTeX commands, case protection as braces and
/// LaTeX's special characters escaped (verbatim fields stay as they are).
pub fn bib_field_value(key: &str, v: &str) -> String {
    if VERBATIM_FIELDS.contains(&key) {
        balance_braces(v)
    } else {
        rich_to_latex(v)
    }
}

/// One name as LaTeX ("Family, Given", or a one-field name in braces).
fn bib_name(c: &Creator) -> String {
    if !c.literal.is_empty() {
        format!("{{{}}}", rich_to_latex(&c.literal))
    } else if c.given.is_empty() && rich_to_plain(&c.family).contains(char::is_whitespace) {
        // A family-only name with spaces ("World Health Organization") is braced, so BibTeX
        // does not split it into a given and a family name.
        format!("{{{}}}", rich_to_latex(&c.family))
    } else if c.given.is_empty() {
        rich_to_latex(&c.family)
    } else {
        format!("{}, {}", rich_to_latex(&c.family), rich_to_latex(&c.given))
    }
}

/// Writes an item as one BibTeX/BibLaTeX entry (the browser build's `cslToBibtex`).
pub fn csl_to_bibtex(item: &Value, citekey: &str, keywords: &[String]) -> String {
    let ty = normalize_item_type(item.get("type").and_then(Value::as_str).unwrap_or(""));
    let mut bib_type = csl_to_bib_type(ty);
    let genre = field_text(item, "genre");
    if ty == "thesis" && genre.to_lowercase().contains("master") {
        bib_type = "mastersthesis";
    }
    let mut lines = vec![format!("@{bib_type}{{{citekey},")];
    // `field` takes field text; `names` takes names already written as LaTeX.
    let mut put = |k: &str, latex: &str| lines.push(format!("  {k} = {{{latex}}},"));
    macro_rules! field {
        ($k:expr, $v:expr $(,)?) => {{
            let k: &str = $k;
            put(k, &bib_field_value(k, $v))
        }};
    }
    if bib_to_csl_type(bib_type) != ty {
        field!("entrysubtype", ty);
    }
    for (csl, bib) in BIB_SIMPLE {
        let v = field_text(item, csl);
        if !v.is_empty() {
            field!(bib, &v);
        }
    }
    let creators = creators_of(item);
    for (role, key) in BIB_ROLE_FIELDS {
        let names: Vec<String> = creators
            .iter()
            .filter(|c| c.role == *role)
            .map(bib_name)
            .collect();
        if !names.is_empty() {
            put(key, &names.join(" and "));
        }
    }
    let mut slot = 0;
    for (role, _) in CREATOR_ROLES {
        if BIB_ROLE_FIELDS.iter().any(|(r, _)| r == role) {
            continue;
        }
        let names: Vec<String> = creators
            .iter()
            .filter(|c| c.role == *role)
            .map(bib_name)
            .collect();
        if names.is_empty() {
            continue;
        }
        if slot < 3 {
            let key = ["editora", "editorb", "editorc"][slot];
            put(key, &names.join(" and "));
            field!(&format!("{key}type"), &bib_role_label(role));
            slot += 1;
        } else {
            put(role, &names.join(" and "));
        }
    }
    let container = field_text(item, "container-title");
    if !container.is_empty() {
        field!(
            if IN_BOOK.contains(&ty) {
                "booktitle"
            } else {
                "journal"
            },
            &container,
        );
    }
    let pages = field_text(item, "page");
    if !pages.is_empty() {
        // Each part is escaped; the range dash is LaTeX's `--`.
        let p = pages
            .split(['-', '\u{2013}'])
            .filter(|part| !part.is_empty())
            .map(rich_to_latex)
            .collect::<Vec<_>>()
            .join("--");
        put("pages", &p);
    }
    let publisher = field_text(item, "publisher");
    if !publisher.is_empty() {
        let key = match ty {
            "thesis" => "school",
            "report" => "institution",
            _ => "publisher",
        };
        field!(key, &publisher);
    }
    let num_src = bib_number_source(ty);
    for k in ["issue", "number", "collection-number"] {
        let v = field_text(item, k);
        if v.is_empty() {
            continue;
        }
        let key = if k == num_src {
            "number"
        } else if k == "number" {
            "csl-number"
        } else {
            k
        };
        field!(key, &v);
    }
    let date = format_item_date(item.get("issued"));
    if !date.is_empty() {
        field!("date", &date);
        let has_parts = item
            .get("issued")
            .and_then(|d| d.get("date-parts"))
            .is_some();
        let digits: String = date
            .chars()
            .enumerate()
            .take_while(|(i, c)| c.is_ascii_digit() || (*i == 0 && *c == '-'))
            .map(|(_, c)| c)
            .take(5)
            .collect();
        if has_parts && digits.chars().any(|c| c.is_ascii_digit()) {
            field!("year", &digits);
        }
    }
    let accessed = format_item_date(item.get("accessed"));
    if !accessed.is_empty() {
        field!("urldate", &accessed);
    }
    for k in BIB_RAW {
        let v = field_text(item, k);
        if !v.is_empty() {
            field!(k, &v);
        }
    }
    if !keywords.is_empty() {
        field!("keywords", &keywords.join(", "));
    }
    lines.push("}".into());
    lines.join("\n")
}
