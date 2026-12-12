//! Maps a Zotero item (item type, field values, creators with their creator types) to a CSL-JSON
//! item: the CSL type, CSL variables, creators by CSL role, full dates and the citation key.
//!
//! The tables below are Folio's own, written from the public CSL 1.0.2 variable list and the
//! public Zotero data model (field and creator-type names). Fields with no CSL variable are kept
//! as `name: value` lines in the CSL `note` (Zotero's "Extra"), so nothing is lost.

use serde_json::{Map, Value, json};

/// A creator as read from `creators` + `itemCreators` + `creatorTypes`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ZCreator {
    pub first: String,
    pub last: String,
    /// Zotero's one-field (institutional) name.
    pub single_field: bool,
    pub creator_type: String,
}

/// Zotero item type → CSL type (limited to the types Folio's item editor knows).
pub fn csl_type(zotero_type: &str) -> &'static str {
    match zotero_type {
        "journalArticle" => "article-journal",
        "magazineArticle" => "article-magazine",
        "newspaperArticle" => "article-newspaper",
        "book" => "book",
        "bookSection" => "chapter",
        "conferencePaper" => "paper-conference",
        "thesis" => "thesis",
        "report" => "report",
        "webpage" | "blogPost" | "forumPost" => "webpage",
        "dataset" => "dataset",
        "computerProgram" => "software",
        "patent" => "patent",
        "manuscript" => "manuscript",
        "preprint" => "article",
        "case" => "legal_case",
        "statute" | "bill" | "hearing" | "regulation" => "legislation",
        "presentation" => "speech",
        "interview" => "interview",
        "film" | "videoRecording" => "motion_picture",
        "tvBroadcast" | "radioBroadcast" | "podcast" => "broadcast",
        "map" => "map",
        "encyclopediaArticle" => "entry-encyclopedia",
        "dictionaryEntry" => "entry-dictionary",
        "letter" | "email" | "instantMessage" => "personal_communication",
        "standard" => "standard",
        _ => "document",
    }
}

/// Zotero field name → CSL variable. `None` means "no CSL variable" (kept in the note).
pub fn csl_variable(field: &str) -> Option<&'static str> {
    Some(match field {
        "title" | "caseName" | "nameOfAct" | "subject" => "title",
        "abstractNote" => "abstract",
        "publicationTitle" | "bookTitle" | "proceedingsTitle" | "encyclopediaTitle"
        | "dictionaryTitle" | "websiteTitle" | "blogTitle" | "forumTitle" | "programTitle"
        | "code" | "reporter" => "container-title",
        "series" | "seriesTitle" => "collection-title",
        "seriesNumber" => "collection-number",
        "volume" | "codeVolume" | "reporterVolume" => "volume",
        "issue" => "issue",
        "pages" | "codePages" | "firstPage" => "page",
        "numPages" => "number-of-pages",
        "numberOfVolumes" => "number-of-volumes",
        "edition" => "edition",
        "place" => "publisher-place",
        "publisher" | "university" | "institution" | "company" | "label" | "distributor"
        | "studio" | "network" | "repository" => "publisher",
        "date" | "dateDecided" | "dateEnacted" | "issueDate" => "issued",
        "accessDate" => "accessed",
        "filingDate" => "submitted",
        "url" => "URL",
        "DOI" => "DOI",
        "ISBN" => "ISBN",
        "ISSN" => "ISSN",
        "language" => "language",
        "shortTitle" => "title-short",
        "journalAbbreviation" => "container-title-short",
        "archive" => "archive",
        "archiveLocation" => "archive_location",
        "callNumber" | "applicationNumber" => "call-number",
        "rights" => "license",
        "extra" => "note",
        "thesisType" | "reportType" | "websiteType" | "manuscriptType" | "letterType"
        | "presentationType" | "genre" | "postType" | "mapType" | "type" => "genre",
        "medium"
        | "artworkMedium"
        | "audioRecordingFormat"
        | "videoRecordingFormat"
        | "interviewMedium"
        | "audioFileType"
        | "format" => "medium",
        "number" | "reportNumber" | "billNumber" | "docketNumber" | "patentNumber"
        | "episodeNumber" | "documentNumber" | "publicLawNumber" | "archiveID" | "identifier" => {
            "number"
        }
        "section" | "committee" => "section",
        "court" | "authority" | "legislativeBody" | "issuingAuthority" | "organization" => {
            "authority"
        }
        "meetingName" | "conferenceName" => "event",
        "runningTime" | "artworkSize" => "dimensions",
        "scale" => "scale",
        "versionNumber" => "version",
        "status" | "legalStatus" => "status",
        "history" | "references" => "references",
        "libraryCatalog" => "source",
        "citationKey" => "citation-key",
        "country" => "jurisdiction",
        _ => return None,
    })
}

/// Zotero creator type → CSL name variable.
pub fn csl_role(creator_type: &str) -> &'static str {
    match creator_type {
        "editor" => "editor",
        "seriesEditor" => "collection-editor",
        "bookAuthor" => "container-author",
        "translator" => "translator",
        "contributor" | "cosponsor" | "attorneyAgent" => "contributor",
        "reviewedAuthor" => "reviewed-author",
        "director" => "director",
        "interviewer" => "interviewer",
        "recipient" => "recipient",
        "composer" => "composer",
        "illustrator" => "illustrator",
        "producer" => "producer",
        "executiveProducer" => "executive-producer",
        "scriptwriter" => "script-writer",
        "guest" => "guest",
        "host" => "host",
        "castMember" | "performer" => "performer",
        "commenter" => "commenter",
        // author, programmer, inventor, artist, interviewee, presenter, podcaster, sponsor,
        // cartographer, counsel, wordsBy and anything unknown: the work's author.
        _ => "author",
    }
}

/// Order in which roles feed the display "authors" text.
const DISPLAY_ROLES: [&str; 4] = ["author", "editor", "collection-editor", "contributor"];

/// A Zotero date. Zotero stores dates as `YYYY-MM-DD original text` (00 for unknown parts);
/// access dates as `YYYY-MM-DD hh:mm:ss`. Returns CSL `date-parts`, or `raw` text when the
/// value has no usable year.
pub fn csl_date(value: &str) -> Option<Value> {
    let v = value.trim();
    if v.is_empty() {
        return None;
    }
    let head: String = v.chars().take(10).collect();
    let parts: Vec<&str> = head.split('-').collect();
    if parts.len() == 3
        && parts[0].len() == 4
        && parts.iter().all(|p| p.chars().all(|c| c.is_ascii_digit()))
    {
        let y: i64 = parts[0].parse().unwrap_or(0);
        let m: i64 = parts[1].parse().unwrap_or(0);
        let d: i64 = parts[2].parse().unwrap_or(0);
        if y > 0 {
            let mut dp = vec![y];
            if (1..=12).contains(&m) {
                dp.push(m);
                if (1..=31).contains(&d) {
                    dp.push(d);
                }
            }
            return Some(json!({ "date-parts": [dp] }));
        }
    }
    // Not in Zotero's stored form: keep the original text (after the SQL part when present).
    let original = v
        .split_once(' ')
        .filter(|(a, _)| a.len() == 10 && a.starts_with("0000"))
        .map_or(v, |(_, b)| b.trim());
    if original.is_empty() {
        None
    } else {
        Some(json!({ "raw": original }))
    }
}

/// The first year in a CSL date.
pub fn year_of(date: &Value) -> Option<i32> {
    if let Some(y) = date
        .get("date-parts")
        .and_then(|d| d.get(0))
        .and_then(|p| p.get(0))
        .and_then(Value::as_i64)
    {
        return i32::try_from(y).ok();
    }
    let raw = date.get("raw").and_then(Value::as_str)?;
    let b = raw.as_bytes();
    b.windows(4).find_map(|w| {
        (w.iter().all(u8::is_ascii_digit))
            .then(|| std::str::from_utf8(w).ok()?.parse::<i32>().ok())
            .flatten()
            .filter(|y| (1000..=2999).contains(y))
    })
}

/// A citation key from the Extra field ("Citation Key: …", one line, any case).
pub fn citekey_from_extra(extra: &str) -> Option<String> {
    extra.lines().find_map(|line| {
        let (k, v) = line.split_once(':')?;
        (k.trim().eq_ignore_ascii_case("citation key") && !v.trim().is_empty())
            .then(|| v.trim().to_string())
    })
}

/// A labelled identifier from the Extra field ("DOI: …", "arXiv: …").
pub fn extra_value(extra: &str, label: &str) -> Option<String> {
    extra.lines().find_map(|line| {
        let (k, v) = line.split_once(':')?;
        (k.trim().eq_ignore_ascii_case(label) && !v.trim().is_empty()).then(|| v.trim().to_string())
    })
}

/// CSL name object for a creator.
fn csl_name(c: &ZCreator) -> Option<Value> {
    let last = c.last.trim();
    let first = c.first.trim();
    if c.single_field {
        return (!last.is_empty()).then(|| json!({ "literal": last }));
    }
    match (last.is_empty(), first.is_empty()) {
        (true, true) => None,
        (false, true) => Some(json!({ "family": last })),
        (true, false) => Some(json!({ "family": first })),
        (false, false) => Some(json!({ "family": last, "given": first })),
    }
}

/// "Family, Given" (or the literal name) for the display text.
fn display_name(n: &Value) -> String {
    if let Some(l) = n.get("literal").and_then(Value::as_str) {
        return l.to_string();
    }
    let fam = n.get("family").and_then(Value::as_str).unwrap_or("");
    match n.get("given").and_then(Value::as_str) {
        Some(g) if !g.is_empty() => format!("{fam}, {g}"),
        _ => fam.to_string(),
    }
}

/// The CSL item and the values Folio keeps in its own columns.
#[derive(Debug, Clone, Default)]
pub struct MappedItem {
    pub csl: Map<String, Value>,
    pub title: String,
    pub authors_display: String,
    pub year: Option<i32>,
    pub venue: String,
    pub doi: Option<String>,
    pub isbn: Option<String>,
    pub arxiv_id: Option<String>,
    pub abstract_text: String,
    pub citekey: Option<String>,
    /// Field names that had no CSL variable (kept in the note).
    pub unmapped_fields: Vec<String>,
}

/// Maps one Zotero item. `fields` are (fieldName, value) in any order.
pub fn map_item(
    zotero_type: &str,
    fields: &[(String, String)],
    creators: &[ZCreator],
) -> MappedItem {
    let mut out = MappedItem::default();
    let mut csl = Map::new();
    csl.insert("type".into(), Value::String(csl_type(zotero_type).into()));
    let mut extra_lines: Vec<String> = Vec::new();
    let mut unmapped: Vec<String> = Vec::new();
    let mut sorted: Vec<&(String, String)> = fields.iter().collect();
    // Prefer the main field when two fields map to one variable (e.g. "date" over "filingDate").
    sorted.sort_by_key(|(name, _)| (name != "title" && name != "date", name.clone()));
    for (name, value) in sorted {
        let value = value.trim();
        if value.is_empty() {
            continue;
        }
        if name == "extra" {
            extra_lines.extend(value.lines().map(str::to_string));
            continue;
        }
        match csl_variable(name) {
            Some(var @ ("issued" | "accessed" | "submitted")) => {
                if !csl.contains_key(var)
                    && let Some(d) = csl_date(value)
                {
                    csl.insert(var.into(), d);
                }
            }
            Some(var) if !csl.contains_key(var) => {
                csl.insert(var.into(), Value::String(value.to_string()));
            }
            // No variable, or its variable is taken by a more specific field.
            _ => {
                unmapped.push(name.clone());
                extra_lines.push(format!("{name}: {value}"));
            }
        }
    }
    // Creators, in Zotero's order within each role.
    let mut roles: Vec<(&'static str, Vec<Value>)> = Vec::new();
    for c in creators {
        let Some(n) = csl_name(c) else { continue };
        let role = csl_role(&c.creator_type);
        match roles.iter_mut().find(|(r, _)| *r == role) {
            Some((_, list)) => list.push(n),
            None => roles.push((role, vec![n])),
        }
    }
    let lead = DISPLAY_ROLES
        .iter()
        .find_map(|r| roles.iter().find(|(x, _)| x == r))
        .or_else(|| roles.first());
    out.authors_display = lead
        .map(|(_, names)| {
            names
                .iter()
                .map(display_name)
                .collect::<Vec<_>>()
                .join("; ")
        })
        .unwrap_or_default();
    for (role, names) in roles {
        csl.insert(role.into(), Value::Array(names));
    }

    let extra = extra_lines.join("\n");
    if !extra.trim().is_empty() {
        csl.insert("note".into(), Value::String(extra.clone()));
    }
    out.title = sget(&csl, "title").unwrap_or_default();
    out.year = csl.get("issued").and_then(year_of);
    out.venue = sget(&csl, "container-title")
        .or_else(|| {
            matches!(zotero_type, "book" | "thesis" | "report")
                .then(|| sget(&csl, "publisher"))
                .flatten()
        })
        .unwrap_or_default();
    out.doi = sget(&csl, "DOI").or_else(|| extra_value(&extra, "DOI"));
    if out.doi.is_some() && !csl.contains_key("DOI") {
        csl.insert(
            "DOI".into(),
            Value::String(out.doi.clone().unwrap_or_default()),
        );
    }
    out.isbn = sget(&csl, "ISBN");
    out.abstract_text = sget(&csl, "abstract").unwrap_or_default();
    out.citekey = sget(&csl, "citation-key").or_else(|| citekey_from_extra(&extra));
    if let Some(k) = &out.citekey {
        csl.insert("citation-key".into(), Value::String(k.clone()));
    }
    out.arxiv_id = arxiv_of(
        sget(&csl, "number").as_deref(),
        sget(&csl, "URL").as_deref(),
        &extra,
    );
    out.unmapped_fields = unmapped;
    out.csl = csl;
    out
}

fn sget(m: &Map<String, Value>, k: &str) -> Option<String> {
    m.get(k).and_then(Value::as_str).map(str::to_string)
}

/// An arXiv id from "arXiv:2101.00001", an arxiv.org URL or an "arXiv:" Extra line.
fn arxiv_of(number: Option<&str>, url: Option<&str>, extra: &str) -> Option<String> {
    if let Some(n) = number
        && let Some(rest) = n.trim().strip_prefix("arXiv:")
    {
        return Some(rest.trim().to_string());
    }
    if let Some(u) = url
        && let Some(i) = u.find("arxiv.org/abs/")
    {
        let id = u[i + 14..].trim_end_matches('/').to_string();
        if !id.is_empty() {
            return Some(id);
        }
    }
    extra_value(extra, "arXiv")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn c(first: &str, last: &str, t: &str) -> ZCreator {
        ZCreator {
            first: first.into(),
            last: last.into(),
            single_field: false,
            creator_type: t.into(),
        }
    }

    #[test]
    fn dates_keep_known_parts_only() {
        assert_eq!(
            csl_date("2019-04-12 April 12, 2019"),
            Some(json!({"date-parts": [[2019, 4, 12]]}))
        );
        assert_eq!(
            csl_date("2019-00-00 2019"),
            Some(json!({"date-parts": [[2019]]}))
        );
        assert_eq!(
            csl_date("2019-05-00 May 2019"),
            Some(json!({"date-parts": [[2019, 5]]}))
        );
        assert_eq!(
            csl_date("0000-00-00 Spring term"),
            Some(json!({"raw": "Spring term"}))
        );
        assert_eq!(
            csl_date("2021-03-04 10:11:12"),
            Some(json!({"date-parts": [[2021, 3, 4]]}))
        );
        assert_eq!(csl_date(""), None);
    }

    #[test]
    fn citekey_from_bbt_extra_line() {
        assert_eq!(
            citekey_from_extra("tex.x: y\nCitation Key: smith2020\n"),
            Some("smith2020".into())
        );
        assert_eq!(citekey_from_extra("nothing"), None);
    }

    #[test]
    fn maps_book_section_with_roles_and_unmapped_fields() {
        let fields = vec![
            ("title".to_string(), "A chapter".to_string()),
            ("bookTitle".to_string(), "The book".to_string()),
            ("date".to_string(), "2001-00-00 2001".to_string()),
            ("pages".to_string(), "10-20".to_string()),
            ("place".to_string(), "Oslo".to_string()),
            ("extra".to_string(), "Citation Key: doe2001".to_string()),
            ("madeUpField".to_string(), "kept".to_string()),
        ];
        let creators = vec![
            c("Jane", "Doe", "author"),
            c("Ed", "Itor", "editor"),
            c("Sam", "Series", "seriesEditor"),
            c("Tom", "Trans", "translator"),
            c("Bo", "Book", "bookAuthor"),
            ZCreator {
                first: String::new(),
                last: "World Health Organization".into(),
                single_field: true,
                creator_type: "contributor".into(),
            },
        ];
        let m = map_item("bookSection", &fields, &creators);
        assert_eq!(m.csl["type"], "chapter");
        assert_eq!(m.csl["container-title"], "The book");
        assert_eq!(m.csl["page"], "10-20");
        assert_eq!(m.csl["publisher-place"], "Oslo");
        assert_eq!(m.csl["issued"], json!({"date-parts": [[2001]]}));
        assert_eq!(m.csl["author"], json!([{"family": "Doe", "given": "Jane"}]));
        assert_eq!(m.csl["editor"], json!([{"family": "Itor", "given": "Ed"}]));
        assert_eq!(m.csl["collection-editor"][0]["family"], "Series");
        assert_eq!(m.csl["translator"][0]["family"], "Trans");
        assert_eq!(m.csl["container-author"][0]["family"], "Book");
        assert_eq!(
            m.csl["contributor"],
            json!([{"literal": "World Health Organization"}])
        );
        assert_eq!(m.citekey.as_deref(), Some("doe2001"));
        assert_eq!(m.csl["citation-key"], "doe2001");
        assert!(
            m.csl["note"]
                .as_str()
                .unwrap()
                .contains("madeUpField: kept")
        );
        assert_eq!(m.authors_display, "Doe, Jane");
        assert_eq!(m.venue, "The book");
        assert_eq!(m.year, Some(2001));
    }

    #[test]
    fn edited_book_shows_editors_and_doi_from_extra() {
        let fields = vec![
            ("title".to_string(), "Handbook".to_string()),
            ("publisher".to_string(), "Press".to_string()),
            ("extra".to_string(), "DOI: 10.1/abc".to_string()),
        ];
        let m = map_item("book", &fields, &[c("A", "Ed", "editor")]);
        assert_eq!(m.authors_display, "Ed, A");
        assert_eq!(m.venue, "Press");
        assert_eq!(m.doi.as_deref(), Some("10.1/abc"));
        assert_eq!(m.csl["DOI"], "10.1/abc");
    }

    #[test]
    fn zotero8_citation_key_field_and_arxiv() {
        let fields = vec![
            ("title".to_string(), "P".to_string()),
            ("citationKey".to_string(), "key8".to_string()),
            ("archiveID".to_string(), "arXiv:2101.00001".to_string()),
            ("repository".to_string(), "arXiv".to_string()),
        ];
        let m = map_item("preprint", &fields, &[]);
        assert_eq!(m.csl["type"], "article");
        assert_eq!(m.citekey.as_deref(), Some("key8"));
        assert_eq!(m.arxiv_id.as_deref(), Some("2101.00001"));
        assert_eq!(m.csl["publisher"], "arXiv");
    }
}
