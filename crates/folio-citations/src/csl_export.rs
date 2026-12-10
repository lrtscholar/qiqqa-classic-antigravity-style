//! BibTeX/BibLaTeX and RIS export from structured item data (CSL-JSON), the same mapping the
//! app's browser build uses (`csl_formats.ts`): item types, every CSL creator role, full dates
//! and the type-specific fields survive. A record's flat fields (title, authors, year, venue,
//! DOI), which other parts of the app edit directly, win over stale item data
//! ([`csl_item_for_record`]).

use serde_json::{Map, Value};

/// CSL 1.0.2 name variables, in display order, with their labels.
pub const CREATOR_ROLES: &[(&str, &str)] = &[
    ("author", "Author"),
    ("container-author", "Book author"),
    ("editor", "Editor"),
    ("translator", "Translator"),
    ("collection-editor", "Series editor"),
    ("contributor", "Contributor"),
    ("reviewed-author", "Reviewed author"),
    ("editorial-director", "Editorial director"),
    ("editor-translator", "Editor and translator"),
    ("original-author", "Original author"),
    ("director", "Director"),
    ("producer", "Producer"),
    ("executive-producer", "Executive producer"),
    ("script-writer", "Scriptwriter"),
    ("series-creator", "Series creator"),
    ("host", "Host"),
    ("guest", "Guest"),
    ("narrator", "Narrator"),
    ("performer", "Performer"),
    ("composer", "Composer"),
    ("illustrator", "Illustrator"),
    ("interviewer", "Interviewer"),
    ("recipient", "Recipient"),
    ("chair", "Chair"),
    ("compiler", "Compiler"),
    ("curator", "Curator"),
    ("organizer", "Organizer"),
];

/// Item types with their own field sets (as the item editor knows them).
const ITEM_TYPES: &[&str] = &[
    "article-journal",
    "article-magazine",
    "article-newspaper",
    "book",
    "chapter",
    "paper-conference",
    "thesis",
    "report",
    "webpage",
    "dataset",
    "software",
    "patent",
    "manuscript",
    "article",
    "legal_case",
    "legislation",
    "speech",
    "interview",
    "motion_picture",
    "map",
    "entry-encyclopedia",
    "entry-dictionary",
    "review",
    "personal_communication",
    "standard",
    "broadcast",
    "document",
];

/// Text fields (CSL variables) in the item editor's order.
const ITEM_FIELDS: &[&str] = &[
    "title",
    "title-short",
    "container-title",
    "container-title-short",
    "collection-title",
    "collection-number",
    "volume",
    "issue",
    "page",
    "number-of-pages",
    "number-of-volumes",
    "edition",
    "publisher",
    "publisher-place",
    "number",
    "genre",
    "medium",
    "section",
    "authority",
    "dimensions",
    "scale",
    "version",
    "status",
    "event",
    "event-place",
    "ISBN",
    "ISSN",
    "DOI",
    "URL",
    "language",
    "archive",
    "archive_location",
    "call-number",
    "license",
    "note",
];

/// Older and alternative CSL type names, read as the type the app uses.
pub fn normalize_item_type(t: &str) -> &'static str {
    let t = t.trim();
    if let Some(known) = ITEM_TYPES.iter().find(|k| **k == t) {
        return known;
    }
    match t {
        "posted-content" | "preprint" => "article",
        "post-weblog" => "webpage",
        "entry" => "entry-encyclopedia",
        "bill" | "regulation" => "legislation",
        "personal-communication" => "personal_communication",
        "motion-picture" => "motion_picture",
        "legal-case" => "legal_case",
        "presentation" => "speech",
        "book-section" => "chapter",
        "" => "article-journal",
        _ => "document",
    }
}

/// A text field's value ("" when absent); numbers read as text, dates as EDTF text.
pub fn field_text(item: &Value, key: &str) -> String {
    if key == "issued" || key == "accessed" {
        return format_item_date(item.get(key));
    }
    match item.get(key) {
        Some(Value::String(s)) => s.clone(),
        Some(Value::Number(n)) => n.to_string(),
        _ => String::new(),
    }
}

fn part_text(v: &Value) -> Option<String> {
    match v {
        Value::Number(n) => Some(n.to_string()),
        Value::String(s) if !s.trim().is_empty() => Some(s.trim().to_string()),
        _ => None,
    }
}

/// A CSL date as EDTF-style text ("2019-04-12", "2019/2020", "1850~"), or the raw text kept.
pub fn format_item_date(d: Option<&Value>) -> String {
    let Some(d) = d.and_then(Value::as_object) else {
        return String::new();
    };
    for k in ["raw", "literal"] {
        if let Some(s) = d
            .get(k)
            .and_then(Value::as_str)
            .filter(|s| !s.trim().is_empty())
        {
            return s.trim().to_string();
        }
    }
    let Some(parts) = d.get("date-parts").and_then(Value::as_array) else {
        return String::new();
    };
    let one = |p: &Vec<Value>| -> String {
        p.iter()
            .filter_map(part_text)
            .enumerate()
            .map(|(i, x)| if i == 0 { x } else { format!("{x:0>2}") })
            .collect::<Vec<_>>()
            .join("-")
    };
    let txt = parts
        .iter()
        .filter_map(Value::as_array)
        .map(one)
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join("/");
    let circa = d
        .get("circa")
        .is_some_and(|c| !matches!(c, Value::Null | Value::Bool(false)));
    if !txt.is_empty() && circa {
        format!("{txt}~")
    } else {
        txt
    }
}

/// The year of a CSL date (the first year of a range), if any.
pub fn year_of_item_date(d: Option<&Value>) -> Option<i32> {
    let d = d?;
    if let Some(y) = d
        .get("date-parts")
        .and_then(|p| p.get(0))
        .and_then(|p| p.get(0))
        .and_then(|y| {
            y.as_i64()
                .or_else(|| y.as_str().and_then(|s| s.trim().parse().ok()))
        })
        .filter(|y| *y != 0)
    {
        return i32::try_from(y).ok();
    }
    let text = d
        .get("raw")
        .or_else(|| d.get("literal"))
        .and_then(Value::as_str)?;
    let bytes = text.as_bytes();
    (0..bytes.len().saturating_sub(3))
        .find(|&i| bytes[i..i + 4].iter().all(u8::is_ascii_digit))
        .and_then(|i| text[i..i + 4].parse().ok())
}

/// One creator: a two-field name, or a one-field (`literal`) name.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Creator {
    pub family: String,
    pub given: String,
    pub literal: String,
    pub role: String,
}

impl Creator {
    fn display(&self) -> String {
        if !self.literal.is_empty() {
            self.literal.clone()
        } else if self.given.is_empty() {
            self.family.clone()
        } else {
            format!("{}, {}", self.family, self.given)
        }
    }
}

/// The item's creators, grouped by role in the order of [`CREATOR_ROLES`].
pub fn creators_of(item: &Value) -> Vec<Creator> {
    let mut out = Vec::new();
    for (role, _) in CREATOR_ROLES {
        let Some(list) = item.get(*role).and_then(Value::as_array) else {
            continue;
        };
        for n in list {
            let s = |k: &str| {
                n.get(k)
                    .and_then(Value::as_str)
                    .map(|v| v.trim().to_string())
                    .unwrap_or_default()
            };
            let (family, given, literal) = (s("family"), s("given"), s("literal"));
            if family.is_empty() && given.is_empty() && literal.is_empty() {
                continue;
            }
            out.push(
                if !literal.is_empty() && family.is_empty() && given.is_empty() {
                    Creator {
                        family: String::new(),
                        given: String::new(),
                        literal,
                        role: role.to_string(),
                    }
                } else {
                    Creator {
                        family,
                        given,
                        literal: String::new(),
                        role: role.to_string(),
                    }
                },
            );
        }
    }
    out
}

fn set_creators(item: &mut Map<String, Value>, creators: &[Creator]) {
    for (role, _) in CREATOR_ROLES {
        item.remove(*role);
    }
    for c in creators {
        let name = if !c.literal.is_empty() {
            serde_json::json!({ "literal": c.literal })
        } else if c.given.is_empty() {
            serde_json::json!({ "family": c.family })
        } else {
            serde_json::json!({ "family": c.family, "given": c.given })
        };
        if let Value::Array(list) = item
            .entry(c.role.clone())
            .or_insert_with(|| Value::Array(Vec::new()))
        {
            list.push(name);
        }
    }
}

/// Reads "Family, Given", "Given Family" or one word into a creator.
pub fn parse_creator_name(text: &str, role: &str) -> Option<Creator> {
    let s = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if s.is_empty() {
        return None;
    }
    let mk = |family: &str, given: &str, literal: &str| Creator {
        family: family.trim().to_string(),
        given: given.trim().to_string(),
        literal: literal.trim().to_string(),
        role: role.to_string(),
    };
    if s.starts_with('{') && s.ends_with('}') && s.len() >= 2 {
        return Some(mk("", "", &s[1..s.len() - 1]));
    }
    if let Some((f, g)) = s.split_once(',') {
        return Some(mk(f, g, ""));
    }
    match s.rsplit_once(' ') {
        Some((given, family)) => Some(mk(family, given, "")),
        None => Some(mk(&s, "", "")),
    }
}

/// "Family, Given; Family, Given" for the record's lead creators: the authors, or (an edited
/// book) the editors.
fn creators_display(creators: &[Creator]) -> String {
    let authors: Vec<&Creator> = creators.iter().filter(|c| c.role == "author").collect();
    let lead: Vec<&Creator> = if authors.is_empty() {
        creators.iter().filter(|c| c.role == "editor").collect()
    } else {
        authors
    };
    lead.iter()
        .map(|c| c.display())
        .collect::<Vec<_>>()
        .join("; ")
}

fn names_from_display(display: &str, role: &str) -> Vec<Creator> {
    static SPLIT: std::sync::LazyLock<regex::Regex> =
        std::sync::LazyLock::new(|| regex::Regex::new(r"(?i);|\band\b").expect("static regex"));
    SPLIT
        .split(display)
        .filter_map(|p| parse_creator_name(p, role))
        .filter(|c| !c.display().eq_ignore_ascii_case("unknown author"))
        .collect()
}

fn norm_name(s: &str) -> String {
    s.chars()
        .filter(|c| c.is_alphanumeric())
        .flat_map(char::to_lowercase)
        .collect()
}

/// Removes the CSL case-protection markup (`<span class="nocase">…</span>`) for plain text.
pub fn strip_nocase(s: &str) -> String {
    s.replace("<span class=\"nocase\">", "")
        .replace("</span>", "")
}

/// The flat fields of a record, as the library list shows and edits them.
#[derive(Debug, Clone, Default)]
pub struct FlatRecord<'a> {
    pub title: &'a str,
    pub authors_display: &'a str,
    pub year: Option<i32>,
    pub venue: &'a str,
    pub doi: Option<&'a str>,
    pub abstract_text: &'a str,
}

const PUBLISHER_VENUE: &[&str] = &[
    "book",
    "thesis",
    "report",
    "software",
    "dataset",
    "map",
    "manuscript",
    "document",
    "standard",
    "article",
    "motion_picture",
];

/// The record's item data for export: its stored CSL item (or one built from the flat fields
/// when it has none), brought in step with the flat fields. Title, authors, year, DOI and venue
/// win when they differ from the item, the same rule the app's item model uses.
pub fn csl_item_for_record(csl: &Value, flat: &FlatRecord<'_>) -> Value {
    let stored = csl.as_object().filter(|o| {
        o.get("type")
            .and_then(Value::as_str)
            .is_some_and(|t| !t.is_empty())
    });
    let mut item: Map<String, Value> = match stored {
        Some(o) => {
            let mut m = o.clone();
            let t = normalize_item_type(m.get("type").and_then(Value::as_str).unwrap_or(""));
            m.insert("type".into(), Value::String(t.into()));
            m
        }
        None => {
            let mut m = Map::new();
            m.insert("type".into(), Value::String("article-journal".into()));
            m
        }
    };
    let ty = item
        .get("type")
        .and_then(Value::as_str)
        .unwrap_or("document")
        .to_string();
    let title = flat.title.trim();
    if !title.is_empty()
        && strip_nocase(&field_text(&Value::Object(item.clone()), "title")) != title
    {
        item.insert("title".into(), Value::String(title.into()));
    }
    let creators = creators_of(&Value::Object(item.clone()));
    let display = if flat
        .authors_display
        .trim()
        .eq_ignore_ascii_case("unknown author")
    {
        ""
    } else {
        flat.authors_display
    };
    if norm_name(&creators_display(&creators)) != norm_name(display) {
        let lead = if creators.iter().any(|c| c.role == "author")
            || !creators.iter().any(|c| c.role == "editor")
        {
            "author"
        } else {
            "editor"
        };
        let mut next = names_from_display(display, lead);
        next.extend(creators.into_iter().filter(|c| c.role != lead));
        set_creators(&mut item, &next);
    }
    if flat.year != year_of_item_date(item.get("issued")) {
        match flat.year {
            Some(y) => {
                item.insert("issued".into(), serde_json::json!({ "date-parts": [[y]] }));
            }
            None => {
                item.remove("issued");
            }
        }
    }
    let doi = flat.doi.map(str::trim).unwrap_or("");
    if doi != field_text(&Value::Object(item.clone()), "DOI") {
        if doi.is_empty() {
            item.remove("DOI");
        } else {
            item.insert("DOI".into(), Value::String(doi.into()));
        }
    }
    let venue = flat.venue.trim();
    if !venue.is_empty() && venue != "Local Vault" {
        let as_item = Value::Object(item.clone());
        let container = field_text(&as_item, "container-title");
        let current = if container.is_empty() {
            field_text(&as_item, "publisher")
        } else {
            container.clone()
        };
        if venue != current {
            let key = if !container.is_empty() || !PUBLISHER_VENUE.contains(&ty.as_str()) {
                "container-title"
            } else {
                "publisher"
            };
            item.insert(key.into(), Value::String(venue.into()));
        }
    }
    if !flat.abstract_text.trim().is_empty() {
        item.insert(
            "abstract".into(),
            Value::String(flat.abstract_text.trim().into()),
        );
    }
    Value::Object(item)
}

// ---------------------------------------------------------------------------------------------
// BibTeX
// ---------------------------------------------------------------------------------------------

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

/// CSL case protection (`<span class="nocase">DNA</span>`) as BibTeX braces (`{DNA}`).
fn bib_text(v: &str) -> String {
    balance_braces(
        &v.replace("<span class=\"nocase\">", "{")
            .replace("</span>", "}"),
    )
}

fn bib_name(c: &Creator) -> String {
    if !c.literal.is_empty() {
        format!("{{{}}}", c.literal)
    } else if c.given.is_empty() {
        c.family.clone()
    } else {
        format!("{}, {}", c.family, c.given)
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
    let mut field = |k: &str, v: &str| lines.push(format!("  {k} = {{{}}},", bib_text(v)));
    if bib_to_csl_type(bib_type) != ty {
        field("entrysubtype", ty);
    }
    for (csl, bib) in BIB_SIMPLE {
        let v = field_text(item, csl);
        if !v.is_empty() {
            field(bib, &v);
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
            field(key, &names.join(" and "));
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
            field(key, &names.join(" and "));
            field(&format!("{key}type"), &bib_role_label(role));
            slot += 1;
        } else {
            field(role, &names.join(" and "));
        }
    }
    let container = field_text(item, "container-title");
    if !container.is_empty() {
        field(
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
        let mut p = String::new();
        let mut in_dash = false;
        for ch in pages.chars() {
            if ch == '-' || ch == '\u{2013}' {
                if !in_dash {
                    p.push_str("--");
                }
                in_dash = true;
            } else {
                p.push(ch);
                in_dash = false;
            }
        }
        field("pages", &p);
    }
    let publisher = field_text(item, "publisher");
    if !publisher.is_empty() {
        let key = match ty {
            "thesis" => "school",
            "report" => "institution",
            _ => "publisher",
        };
        field(key, &publisher);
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
        field(key, &v);
    }
    let date = format_item_date(item.get("issued"));
    if !date.is_empty() {
        field("date", &date);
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
            field("year", &digits);
        }
    }
    let accessed = format_item_date(item.get("accessed"));
    if !accessed.is_empty() {
        field("urldate", &accessed);
    }
    for k in BIB_RAW {
        let v = field_text(item, k);
        if !v.is_empty() {
            field(k, &v);
        }
    }
    if !keywords.is_empty() {
        field("keywords", &keywords.join(", "));
    }
    lines.push("}".into());
    lines.join("\n")
}

// ---------------------------------------------------------------------------------------------
// RIS
// ---------------------------------------------------------------------------------------------

fn csl_to_ris_type(t: &str) -> &'static str {
    match t {
        "article-journal" => "JOUR",
        "article-magazine" => "MGZN",
        "article-newspaper" => "NEWS",
        "book" => "BOOK",
        "chapter" => "CHAP",
        "paper-conference" => "CPAPER",
        "thesis" => "THES",
        "report" => "RPRT",
        "webpage" => "ELEC",
        "dataset" => "DATA",
        "software" => "COMP",
        "patent" => "PAT",
        "manuscript" => "MANSCPT",
        "article" => "UNPB",
        "legal_case" => "CASE",
        "legislation" => "STAT",
        "speech" => "SLIDE",
        "motion_picture" => "MPCT",
        "map" => "MAP",
        "entry-encyclopedia" => "ENCYC",
        "entry-dictionary" => "DICT",
        "personal_communication" => "PCOMM",
        "standard" => "STAND",
        _ => "GEN",
    }
}

const RIS_SIMPLE: &[(&str, &str)] = &[
    ("title", "TI"),
    ("title-short", "ST"),
    ("container-title", "T2"),
    ("container-title-short", "J2"),
    ("collection-title", "T3"),
    ("volume", "VL"),
    ("issue", "IS"),
    ("edition", "ET"),
    ("publisher", "PB"),
    ("publisher-place", "CY"),
    ("number", "M1"),
    ("number-of-volumes", "NV"),
    ("URL", "UR"),
    ("DOI", "DO"),
    ("language", "LA"),
    ("call-number", "CN"),
    ("abstract", "AB"),
];

const RIS_ROLES: &[(&str, &str)] = &[
    ("author", "AU"),
    ("editor", "A2"),
    ("collection-editor", "A3"),
    ("translator", "A4"),
];

/// Prefix of the note lines that carry fields and roles RIS has no tag for, so a user's own
/// note line ("volume: 99") is never read back as a field.
pub const RIS_NOTE_PREFIX: &str = "CSL: ";

fn one_line(v: &str) -> String {
    strip_nocase(v)
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
}

/// Writes an item as one RIS record (the browser build's `cslToRis`).
pub fn csl_to_ris(item: &Value, keywords: &[String]) -> String {
    let ty = normalize_item_type(item.get("type").and_then(Value::as_str).unwrap_or(""));
    let tag = csl_to_ris_type(ty);
    let mut lines = vec![format!("TY  - {tag}")];
    let mut notes: Vec<String> = Vec::new();
    if tag == "GEN" && ty != "document" {
        lines.push(format!("M3  - {ty}"));
    }
    let mut done: Vec<&str> = vec![
        "type", "page", "ISBN", "ISSN", "genre", "issued", "accessed", "note",
    ];
    for (csl, t) in RIS_SIMPLE {
        done.push(csl);
        let v = field_text(item, csl);
        if !v.is_empty() {
            lines.push(format!("{t}  - {}", one_line(&v)));
        }
    }
    let genre = field_text(item, "genre");
    if !genre.is_empty() {
        if tag == "GEN" {
            notes.push(format!("{RIS_NOTE_PREFIX}genre: {genre}"));
        } else {
            lines.push(format!("M3  - {genre}"));
        }
    }
    let creators = creators_of(item);
    for (role, t) in RIS_ROLES {
        for c in creators.iter().filter(|c| c.role == *role) {
            let name = if !c.literal.is_empty() {
                c.literal.clone()
            } else if c.given.is_empty() {
                format!("{},", c.family)
            } else {
                format!("{}, {}", c.family, c.given)
            };
            lines.push(format!("{t}  - {name}"));
        }
    }
    for c in creators
        .iter()
        .filter(|c| !RIS_ROLES.iter().any(|(r, _)| *r == c.role))
    {
        let name = if !c.literal.is_empty() {
            c.literal.clone()
        } else if c.given.is_empty() {
            c.family.clone()
        } else {
            format!("{} || {}", c.family, c.given)
        };
        notes.push(format!("{RIS_NOTE_PREFIX}{}: {name}", c.role));
    }
    let page = field_text(item, "page");
    if !page.is_empty() {
        let mut parts = page
            .split(['-', '\u{2013}'])
            .map(str::trim)
            .filter(|s| !s.is_empty());
        if let Some(sp) = parts.next() {
            lines.push(format!("SP  - {sp}"));
        }
        if let Some(ep) = parts.next() {
            lines.push(format!("EP  - {ep}"));
        }
    }
    for k in ["ISBN", "ISSN"] {
        let v = field_text(item, k);
        if !v.is_empty() {
            lines.push(format!("SN  - {v}"));
        }
    }
    let date = format_item_date(item.get("issued"));
    if !date.is_empty() {
        let year: String = date
            .chars()
            .enumerate()
            .take_while(|(i, c)| c.is_ascii_digit() || (*i == 0 && *c == '-'))
            .map(|(_, c)| c)
            .take(5)
            .collect();
        if year.chars().any(|c| c.is_ascii_digit()) {
            lines.push(format!("PY  - {year}"));
        }
        lines.push(format!("DA  - {date}"));
    }
    let accessed = format_item_date(item.get("accessed"));
    if !accessed.is_empty() {
        lines.push(format!("Y2  - {accessed}"));
    }
    for k in ITEM_FIELDS {
        if done.contains(k) {
            continue;
        }
        let v = field_text(item, k);
        if !v.is_empty() {
            notes.push(format!("{RIS_NOTE_PREFIX}{k}: {}", one_line(&v)));
        }
    }
    for kw in keywords {
        lines.push(format!("KW  - {kw}"));
    }
    let note = field_text(item, "note");
    notes.extend(note.lines().map(str::to_string));
    for n in notes {
        lines.push(format!("N1  - {n}"));
    }
    lines.push("ER  - ".into());
    lines.join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn an_edited_book_keeps_its_editors_and_fields() {
        let item = json!({
            "type": "book", "title": "Handbook of <span class=\"nocase\">DNA</span> repair",
            "editor": [{"family": "Poe", "given": "Ed"}],
            "container-author": [{"family": "Roe", "given": "Ann"}],
            "translator": [{"literal": "Translation Bureau"}],
            "director": [{"family": "Lee"}],
            "composer": [{"family": "Bach", "given": "J. S."}],
            "interviewer": [{"family": "Ives"}],
            "recipient": [{"family": "Rex"}],
            "publisher": "Press", "publisher-place": "Oslo", "edition": "2",
            "ISBN": "978-0-00-000000-2", "collection-number": "4",
            "issued": {"date-parts": [[2019, 4, 2]]}, "accessed": {"date-parts": [[2024, 1]]}
        });
        let bib = csl_to_bibtex(&item, "poe2019", &["methods".into()]);
        for want in [
            "@book{poe2019,",
            "title = {Handbook of {DNA} repair},",
            "editor = {Poe, Ed},",
            "translator = {{Translation Bureau}},",
            "bookauthor = {Roe, Ann},",
            "editora = {Lee},",
            "editoratype = {director},",
            "editorb = {Bach, J. S.},",
            "editorbtype = {composer},",
            "editorc = {Ives},",
            "editorctype = {interviewer},",
            "recipient = {Rex},",
            "publisher = {Press},",
            "address = {Oslo},",
            "edition = {2},",
            "isbn = {978-0-00-000000-2},",
            "number = {4},",
            "date = {2019-04-02},",
            "year = {2019},",
            "urldate = {2024-01},",
            "keywords = {methods},",
        ] {
            assert!(bib.contains(want), "{want} missing in\n{bib}");
        }
        assert!(!bib.contains("author = {Poe"), "{bib}");
        let ris = csl_to_ris(&item, &[]);
        for want in [
            "TY  - BOOK",
            "TI  - Handbook of DNA repair",
            "A2  - Poe, Ed",
            "A4  - Translation Bureau",
            "PB  - Press",
            "CY  - Oslo",
            "ET  - 2",
            "SN  - 978-0-00-000000-2",
            "PY  - 2019",
            "DA  - 2019-04-02",
            "Y2  - 2024-01",
            "N1  - CSL: container-author: Roe || Ann",
            "N1  - CSL: director: Lee",
            "N1  - CSL: collection-number: 4",
        ] {
            assert!(ris.contains(want), "{want} missing in\n{ris}");
        }
    }

    #[test]
    fn types_without_a_ris_tag_and_unknown_types() {
        let ris = csl_to_ris(
            &json!({"type": "interview", "title": "T", "genre": "Radio"}),
            &[],
        );
        assert!(ris.starts_with("TY  - GEN\nM3  - interview"), "{ris}");
        assert!(ris.contains("N1  - CSL: genre: Radio"), "{ris}");
        let bib = csl_to_bibtex(&json!({"type": "posted-content", "title": "P"}), "k", &[]);
        assert!(
            bib.starts_with("@misc{k,\n  entrysubtype = {article},"),
            "{bib}"
        );
        let thesis = csl_to_bibtex(
            &json!({"type": "thesis", "genre": "Master's thesis", "publisher": "Uni"}),
            "t",
            &[],
        );
        assert!(thesis.starts_with("@mastersthesis{t,") && thesis.contains("school = {Uni}"));
    }

    #[test]
    fn flat_fields_win_over_stale_item_data() {
        let stored = json!({
            "type": "chapter", "title": "Old title",
            "author": [{"family": "Old", "given": "A."}],
            "editor": [{"family": "Ed", "given": "E."}],
            "issued": {"date-parts": [[2001, 5]]}, "DOI": "10.1/old",
            "container-title": "The book", "page": "1-9"
        });
        let flat = FlatRecord {
            title: "Corrected title",
            authors_display: "New, Ann; Second Person",
            year: Some(2002),
            venue: "The book",
            doi: Some("10.1/new"),
            abstract_text: "",
        };
        let item = csl_item_for_record(&stored, &flat);
        assert_eq!(item["title"], "Corrected title");
        assert_eq!(item["DOI"], "10.1/new");
        assert_eq!(item["issued"], json!({"date-parts": [[2002]]}));
        assert_eq!(
            item["author"],
            json!([{"family": "New", "given": "Ann"}, {"family": "Person", "given": "Second"}])
        );
        assert_eq!(item["editor"], json!([{"family": "Ed", "given": "E."}]));
        assert_eq!(item["page"], "1-9");
        // Unchanged flat fields keep the item's richer data (the full date stays).
        let same = FlatRecord {
            title: "Old title",
            authors_display: "Old, A.",
            year: Some(2001),
            venue: "The book",
            doi: Some("10.1/old"),
            abstract_text: "",
        };
        assert_eq!(csl_item_for_record(&stored, &same), stored);
        // A protected title is the same title.
        let prot = json!({"type": "book", "title": "<span class=\"nocase\">DNA</span>"});
        let kept = csl_item_for_record(
            &prot,
            &FlatRecord {
                title: "DNA",
                ..Default::default()
            },
        );
        assert_eq!(kept["title"], prot["title"]);
        // No item data: built from the flat fields.
        let built = csl_item_for_record(&json!({}), &flat);
        assert_eq!(built["type"], "article-journal");
        assert_eq!(built["container-title"], "The book");
        // An edited book lists its editors as the record's authors.
        let book = json!({"type": "book", "editor": [{"family": "Ed", "given": "E."}]});
        let b = csl_item_for_record(
            &book,
            &FlatRecord {
                authors_display: "Ed, E.",
                ..Default::default()
            },
        );
        assert!(b.get("author").is_none());
    }

    #[test]
    fn dates_and_braces() {
        assert_eq!(
            format_item_date(Some(&json!({"date-parts": [[1850]], "circa": true}))),
            "1850~"
        );
        assert_eq!(
            format_item_date(Some(&json!({"date-parts": [[2019], [2020]]}))),
            "2019/2020"
        );
        assert_eq!(
            format_item_date(Some(&json!({"raw": "Spring 1999"}))),
            "Spring 1999"
        );
        assert_eq!(
            year_of_item_date(Some(&json!({"raw": "Spring 1999"}))),
            Some(1999)
        );
        assert_eq!(balance_braces("a {b} } {c"), "a {b}  c");
        assert_eq!(
            names_from_display("Doe, J. and Roe, A.; WHO", "author").len(),
            3
        );
    }
}
