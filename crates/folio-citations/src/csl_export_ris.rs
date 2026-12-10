//! RIS export of structured item data (the browser build's `cslToRis`).

use crate::csl_export::*;
use crate::csl_latex::rich_to_plain;
use serde_json::Value;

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
            notes.push(format!("{RIS_NOTE_PREFIX}genre: {}", one_line(&genre)));
        } else {
            lines.push(format!("M3  - {}", one_line(&genre)));
        }
    }
    let creators = creators_of(item);
    for (role, t) in RIS_ROLES {
        for c in creators.iter().filter(|c| c.role == *role) {
            let name = if !c.literal.is_empty() {
                c.literal.clone()
            } else if c.given.is_empty() && rich_to_plain(&c.family).contains(char::is_whitespace) {
                // A family-only name with spaces ("World Health Organization") is one field.
                c.family.clone()
            } else if c.given.is_empty() {
                format!("{},", c.family)
            } else {
                format!("{}, {}", c.family, c.given)
            };
            lines.push(format!("{t}  - {}", one_line(&name)));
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
        notes.push(format!("{RIS_NOTE_PREFIX}{}: {}", c.role, one_line(&name)));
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
    notes.extend(note.lines().map(strip_nocase));
    for n in notes {
        lines.push(format!("N1  - {n}"));
    }
    lines.push("ER  - ".into());
    lines.join("\n")
}
