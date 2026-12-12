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
pub(crate) const ITEM_FIELDS: &[&str] = &[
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

/// Plain text of a CSL rich-text value: case protection and every other tag removed (the
/// markup is parsed, so `<span style="font-variant:small-caps;">` goes too).
pub fn strip_nocase(s: &str) -> String {
    crate::csl_latex::rich_to_plain(s)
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

#[cfg(test)]
#[path = "csl_export_tests.rs"]
mod tests;
