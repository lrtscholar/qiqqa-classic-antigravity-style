//! BibTeX/BibLaTeX parsing, CSL bibliography rendering, JabRef-style citekeys and reference integrity checks.

use super::*;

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
