//! BibTeX/BibLaTeX parsing, CSL bibliography rendering, JabRef-style citekeys and reference integrity checks.

use super::*;

/// Each entry's fields as raw LaTeX source (citekey → lower-case field name → value), for the
/// fields written as one literal value (no `@string` abbreviations, which only the full parser
/// resolves).
fn raw_bibtex_fields(
    bib_src: &str,
) -> std::collections::HashMap<String, std::collections::HashMap<String, String>> {
    let mut out = std::collections::HashMap::new();
    let Ok(raw) = biblatex::RawBibliography::parse(bib_src) else {
        return out;
    };
    // `@string` values as LaTeX source, each resolved from the definitions before it.
    let mut strings: std::collections::HashMap<&str, String> = std::collections::HashMap::new();
    for def in &raw.abbreviations {
        if let Some(text) = raw_chunks_text(&def.value.v, &strings) {
            strings.insert(def.key.v, text);
        }
    }
    for entry in &raw.entries {
        let mut fields = std::collections::HashMap::new();
        for pair in &entry.v.fields {
            if let Some(text) = raw_chunks_text(&pair.value.v, &strings) {
                fields.insert(pair.key.v.to_ascii_lowercase(), text);
            }
        }
        out.insert(entry.v.key.v.to_string(), fields);
    }
    out
}

/// The LaTeX source of a field value, with `@string` abbreviations replaced by their source.
/// `None` when it uses an abbreviation that is not defined (such as a month name), so the
/// caller falls back to the parsed value.
fn raw_chunks_text(
    chunks: &[biblatex::Spanned<biblatex::RawChunk<'_>>],
    strings: &std::collections::HashMap<&str, String>,
) -> Option<String> {
    let mut text = String::new();
    for chunk in chunks {
        match &chunk.v {
            biblatex::RawChunk::Normal(s) => text.push_str(s),
            biblatex::RawChunk::Abbreviation(a) => text.push_str(strings.get(a)?),
        }
    }
    Some(text)
}

/// The title of each entry as CSL rich text (citekey, title): `\textit{}`/`\emph{}`,
/// `\textbf{}`, `\textsc{}`, `\textsuperscript{}` and `\textsubscript{}` become tags, top-level
/// brace groups become `<span class="nocase">`, escapes and accents become Unicode. The item
/// data keeps what [`parse_bibtex_entries`] flattens to plain text. Entries whose title has no
/// markup are left out.
pub fn bibtex_rich_titles(bib_src: &str) -> Vec<(String, String)> {
    let mut out: Vec<(String, String)> = raw_bibtex_fields(bib_src)
        .into_iter()
        .filter_map(|(key, f)| {
            let rich = latex_to_rich(f.get("title")?, true);
            rich.contains('<').then_some((key, rich))
        })
        .collect();
    out.sort();
    out
}

/// Rich-text CSL fields of each entry (citekey → [(CSL field, rich text)]): the title, the
/// container title (`journal`, `journaltitle`, `booktitle`) and the abstract, read from their
/// LaTeX source with formatting and (in title-like fields) case protection kept. Fields whose
/// value has no markup are left out (the flat values already say the same).
pub fn bibtex_rich_fields(bib_src: &str) -> Vec<(String, Vec<(String, String)>)> {
    const FIELDS: [(&str, &[&str], bool); 3] = [
        ("title", &["title"], true),
        (
            "container-title",
            &["journaltitle", "journal", "booktitle"],
            true,
        ),
        ("abstract", &["abstract"], false),
    ];
    let mut out: Vec<(String, Vec<(String, String)>)> = raw_bibtex_fields(bib_src)
        .into_iter()
        .filter_map(|(key, f)| {
            let rich: Vec<(String, String)> = FIELDS
                .iter()
                .filter_map(|(csl, names, protect)| {
                    let src = names.iter().find_map(|n| f.get(*n))?;
                    let rich = latex_to_rich(src, *protect);
                    rich.contains('<').then(|| (csl.to_string(), rich))
                })
                .collect();
            (!rich.is_empty()).then_some((key, rich))
        })
        .collect();
    out.sort();
    out
}

/// The source text of each entry (citekey → text), exactly as written, so stored raw BibTeX
/// keeps every field's case protection and markup. An entry that uses `@string`
/// abbreviations gets the definitions it uses written before it, so the text stands alone.
pub fn bibtex_entry_sources(bib_src: &str) -> std::collections::HashMap<String, String> {
    let mut out = std::collections::HashMap::new();
    let Ok(raw) = biblatex::RawBibliography::parse(bib_src) else {
        return out;
    };
    let slice = |r: &std::ops::Range<usize>| bib_src.get(r.clone()).unwrap_or("");
    for entry in &raw.entries {
        let mut text = String::new();
        let mut used: Vec<&str> = Vec::new();
        for pair in &entry.v.fields {
            for chunk in &pair.value.v {
                if let biblatex::RawChunk::Abbreviation(a) = &chunk.v
                    && !used.contains(a)
                {
                    used.push(a);
                }
            }
        }
        // Definitions can use other definitions: collect them until nothing new is found.
        let mut i = 0;
        while i < used.len() {
            if let Some(def) = raw.abbreviations.iter().find(|p| p.key.v == used[i]) {
                for chunk in &def.value.v {
                    if let biblatex::RawChunk::Abbreviation(a) = &chunk.v
                        && !used.contains(a)
                    {
                        used.push(a);
                    }
                }
            }
            i += 1;
        }
        // Written in definition order, so each one is defined before it is used.
        for def in raw.abbreviations.iter().filter(|p| used.contains(&p.key.v)) {
            text.push_str(&format!(
                "@string{{{} = {}}}\n",
                def.key.v,
                slice(&def.value.span)
            ));
        }
        // The entry's span stops before its closing delimiter: take that too.
        let mut end = entry.span.end;
        if let Some(rest) = bib_src.get(end..) {
            let ws = rest.len() - rest.trim_start().len();
            if rest.trim_start().starts_with(['}', ')']) {
                end += ws + 1;
            }
        }
        let body = slice(&(entry.span.start..end)).trim();
        if body.is_empty() {
            continue;
        }
        if !body.starts_with('@') {
            text.push('@');
        }
        text.push_str(body);
        out.insert(entry.v.key.v.to_string(), text);
    }
    out
}

/// Parses BibTeX / BibLaTeX via `hayagriva` + `biblatex` into normalized `ScholarlyReference`s.
pub fn parse_bibtex_entries(bib_src: &str) -> Result<Vec<ScholarlyReference>> {
    let parsed = biblatex::Bibliography::parse(bib_src)
        .map_err(|e| CitationError::Biblatex(format!("{e:?}")))?;
    let raw = raw_bibtex_fields(bib_src);
    let mut out = Vec::new();
    for entry in parsed.iter() {
        // Text fields are read from their LaTeX source when it is one literal value, so
        // formatting commands, escapes and accents all become plain Unicode text.
        let raw_text = |keys: &[&str]| {
            let f = raw.get(&entry.key)?;
            keys.iter()
                .find_map(|k| f.get(*k))
                .map(|v| latex_to_plain(v))
        };
        let title = raw_text(&["title"]).unwrap_or_else(|| {
            entry
                .title()
                .ok()
                .map(|c| c.iter().map(|s| s.v.get()).collect::<String>())
                .unwrap_or_default()
        });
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
        let venue = raw_text(&["journal", "journaltitle", "booktitle"]).unwrap_or_else(|| {
            entry
                .journal()
                .or_else(|_| entry.book_title())
                .ok()
                .map(|c| c.iter().map(|s| s.v.get()).collect::<String>())
                .unwrap_or_default()
        });
        let doi = entry.doi().ok();
        let url = entry.url().ok();
        let abstract_text = raw_text(&["abstract"]).or_else(|| {
            entry
                .abstract_()
                .ok()
                .map(|c| c.iter().map(|s| s.v.get()).collect::<String>())
        });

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

#[cfg(test)]
mod tests {
    use super::*;

    fn reference() -> ScholarlyReference {
        ScholarlyReference {
            citekey: "k".into(),
            entry_type: "article".into(),
            title: "The Dynamics of Trust Repair".into(),
            authors: vec!["Kim, Peter H.".into(), "Kurt T. Dirks".into()],
            year: Some(2009),
            venue: "Academy of Management Review".into(),
            doi: Some("10.5465/amr.2009.36982628".into()),
            ..Default::default()
        }
    }

    #[test]
    fn citekeys_use_surname_year_and_first_content_word_then_suffixes() {
        let r = reference();
        let mut keys = HashSet::new();
        let k1 = generate_jabref_citekey(&r, &keys);
        assert_eq!(k1, "kim2009dynamics");
        keys.insert(k1);
        assert_eq!(generate_jabref_citekey(&r, &keys), "kim2009dynamicsb");

        let anon = ScholarlyReference {
            title: "On a".into(),
            ..Default::default()
        };
        assert_eq!(
            generate_jabref_citekey(&anon, &HashSet::new()),
            "anonndwork"
        );
    }

    #[test]
    fn integrity_check_flags_missing_fields_odd_years_and_bad_dois() {
        assert!(check_reference_integrity(&reference()).is_empty());
        let bad = ScholarlyReference {
            citekey: "x".into(),
            year: Some(1200),
            doi: Some("doi.org/10.1/x".into()),
            ..Default::default()
        };
        let fields: Vec<String> = check_reference_integrity(&bad)
            .into_iter()
            .map(|w| w.field)
            .collect();
        assert_eq!(fields, vec!["title", "author", "year", "doi"]);
        let no_year = ScholarlyReference {
            year: None,
            ..reference()
        };
        assert_eq!(
            check_reference_integrity(&no_year)[0].message,
            "Missing publication year"
        );
    }
}
