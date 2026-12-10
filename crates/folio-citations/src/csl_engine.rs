//! Installable CSL 1.0.2 styles: validation and metadata (`citationberg`), rendering of CSL-JSON
//! items through `hayagriva` with any installed style and locale, a clean-sheet en-US locale, and a
//! narrow fetcher for user-requested style and locale files.
//!
//! `hayagriva` is the patched copy in `vendor/hayagriva` (see its `VENDORED.md`): disambiguation,
//! year suffixes, cite grouping, collapsing and substitutes are fixed in the engine there.
//!
//! No third-party style or locale file is bundled: the official CSL repositories are CC BY-SA, so
//! users install what they need (from a file, pasted XML or a URL they give).

use hayagriva::citationberg::json::{Item as CslJsonItem, Value as CslJsonValue};
use hayagriva::citationberg::{
    IndependentStyle, InfoLinkRel, Locale, LocaleCode, LocaleFile, Style, StyleClass,
};
use hayagriva::{
    BibliographyDriver, BibliographyRequest, BufWriteFormat, CitationItem, CitationRequest,
    ElemChild, ElemChildren, ElemMeta, LocatorPayload, SpecificLocator,
};
use serde::{Deserialize, Serialize};

use crate::csl_case;
use crate::csl_locale_en_us::CLEAN_SHEET_EN_US_LOCALE;
use crate::csl_names;
use crate::csl_punct::{self, PunctOptions};
use crate::csl_rich_text::RichText;
use crate::csl_style_prep;
use crate::{CitationError, Result};

/// What the style manager needs to know about a CSL file.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CslStyleInfo {
    /// The style's `<id>` (usually a URL such as `http://www.zotero.org/styles/apa`).
    pub id: String,
    pub title: String,
    /// `in-text` or `note`; empty for dependent styles (the parent decides).
    pub class: String,
    pub is_dependent: bool,
    /// `independent-parent` link of a dependent style.
    pub parent_id: Option<String>,
    pub default_locale: Option<String>,
    pub has_bibliography: bool,
    /// The `version` attribute (`1.0` for CSL 1.0.x styles).
    pub csl_version: String,
    /// Plain-text warnings that do not stop the style from being used.
    pub warnings: Vec<String>,
}

/// Parses and checks a CSL style (independent or dependent) and returns its metadata.
pub fn inspect_csl_style(xml: &str) -> Result<CslStyleInfo> {
    let trimmed = xml.trim_start_matches('\u{feff}').trim();
    if trimmed.is_empty() {
        return Err(CitationError::CslStyle("the file is empty".into()));
    }
    if !trimmed.contains("http://purl.org/net/xbiblio/csl") {
        return Err(CitationError::CslStyle(
            "this is not a CSL style (the CSL namespace is missing)".into(),
        ));
    }
    let declared = declared_csl_version(trimmed);
    let style = Style::from_xml(trimmed)
        .map_err(|e| CitationError::CslStyle(friendly_style_error(&e, declared.as_deref())))?;
    let mut warnings = Vec::new();
    let info = match style {
        Style::Independent(s) => CslStyleInfo {
            id: s.info.id.trim().to_string(),
            title: s.info.title.value.trim().to_string(),
            class: match s.settings.class {
                StyleClass::InText => "in-text".into(),
                StyleClass::Note => "note".into(),
            },
            is_dependent: false,
            parent_id: None,
            default_locale: s.default_locale.map(|l| l.0),
            has_bibliography: s.bibliography.is_some(),
            csl_version: s.version.clone(),
            warnings: Vec::new(),
        },
        Style::Dependent(s) => {
            if s.parent_link.rel != InfoLinkRel::IndependentParent {
                return Err(CitationError::CslStyle(
                    "this dependent style has no independent-parent link".into(),
                ));
            }
            CslStyleInfo {
                id: s.info.id.trim().to_string(),
                title: s.info.title.value.trim().to_string(),
                class: String::new(),
                is_dependent: true,
                parent_id: Some(s.parent_link.href.trim().to_string()),
                default_locale: s.default_locale.map(|l| l.0),
                has_bibliography: false,
                csl_version: s.version.clone(),
                warnings: Vec::new(),
            }
        }
    };
    if info.id.is_empty() {
        return Err(CitationError::CslStyle("the style has no <id>".into()));
    }
    if let Some(w) = version_warning(&info.csl_version) {
        warnings.push(w);
    }
    if !info.is_dependent && !info.has_bibliography {
        warnings.push("The style has no bibliography layout; only citations can be made.".into());
    }
    Ok(CslStyleInfo { warnings, ..info })
}

/// Parses a CSL locale file and returns its language code (for example `de-DE`).
pub fn inspect_csl_locale(xml: &str) -> Result<String> {
    let trimmed = xml.trim_start_matches('\u{feff}').trim();
    if !trimmed.contains("<locale") {
        return Err(CitationError::CslStyle(
            "this is not a CSL locale file (no <locale> element)".into(),
        ));
    }
    let lf = LocaleFile::from_xml(trimmed)
        .map_err(|e| CitationError::CslStyle(friendly_xml_error(&e)))?;
    Ok(lf.lang.0)
}

/// The `version` attribute of the root `<style>` element, read before parsing so an error can
/// say which CSL dialect the file is written in.
fn declared_csl_version(xml: &str) -> Option<String> {
    let start = xml.find("<style")?;
    let tag_end = xml[start..].find('>')? + start;
    let tag = &xml[start..tag_end];
    let at = tag.find(" version=")? + " version=".len();
    let rest = &tag[at..];
    let quote = rest.chars().next().filter(|c| *c == '"' || *c == '\'')?;
    let body = &rest[1..];
    Some(body[..body.find(quote)?].trim().to_string())
}

/// True for CSL-M (the legal-citation dialect used by Juris-M), which Folio does not render.
fn is_csl_m(version: &str) -> bool {
    version.contains("mlz")
}

/// A warning for any CSL version other than 1.0.x.
fn version_warning(version: &str) -> Option<String> {
    if is_csl_m(version) {
        return Some(format!(
            "This is a CSL-M style (version {version}), the legal-citation dialect used by Juris-M. Folio renders standard CSL 1.0.2, so CSL-M features (such as multilingual and court-specific layouts) are ignored and the output may differ."
        ));
    }
    let v = version.trim();
    if v == "1.0" || v.starts_with("1.0.") {
        return None;
    }
    Some(format!(
        "The style says it is CSL {v}; Folio renders CSL 1.0.2, so some parts may differ."
    ))
}

/// A plain-language reason a style could not be read, with the parser's detail after it.
fn friendly_style_error(e: &impl std::fmt::Display, declared: Option<&str>) -> String {
    let detail = friendly_xml_error(e);
    let lower = detail.to_ascii_lowercase();
    let lead = if declared.is_some_and(is_csl_m) {
        "This is a CSL-M style (for Juris-M); Folio reads standard CSL 1.0.2 styles only, and this one uses CSL-M elements."
    } else if lower.contains("deserializ")
        || lower.contains("unknown variant")
        || lower.contains("missing field")
        || lower.contains("unknown field")
    {
        "The style uses an element, attribute or value that CSL 1.0.2 does not define, or leaves out one it requires. It may be written for a newer or older CSL version, or have a typing mistake."
    } else if lower.contains("syntax")
        || lower.contains("unexpected")
        || lower.contains("eof")
        || lower.contains("mismatch")
        || lower.contains("closing tag")
    {
        "The file is not well-formed XML (a tag is not closed, or a character is out of place)."
    } else {
        "The style could not be read."
    };
    format!("{lead} Details: {detail}")
}

fn friendly_xml_error(e: &impl std::fmt::Display) -> String {
    let s = e.to_string();
    let s = s.trim();
    if s.len() > 300 {
        format!("{}…", &s[..s.floor_char_boundary(300)])
    } else {
        s.to_string()
    }
}

/// One cited item inside a citation cluster.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CslCiteRef {
    /// The CSL-JSON `id` of the item.
    pub id: String,
    /// Locator value, e.g. `12-14`.
    #[serde(default)]
    pub locator: Option<String>,
    /// Locator label, e.g. `page`, `chapter` (CSL locator terms). Defaults to `page`.
    #[serde(default)]
    pub label: Option<String>,
}

/// A render job: CSL-JSON items, the clusters to cite and the style/locales to use.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CslRenderRequest {
    /// An independent style (for a dependent style pass its parent here).
    pub style_xml: String,
    /// Installed locale files (the clean-sheet en-US locale is always added as the last fallback).
    #[serde(default)]
    pub locale_xmls: Vec<String>,
    /// Locale to render in (`en-US`, `de-DE`…); falls back to the style's default locale.
    #[serde(default)]
    pub locale: Option<String>,
    /// CSL-JSON items.
    pub items: Vec<serde_json::Value>,
    /// Citation clusters. When empty, every item is cited on its own in item order.
    #[serde(default)]
    pub clusters: Vec<Vec<CslCiteRef>>,
    /// Also render the bibliography.
    #[serde(default = "yes")]
    pub bibliography: bool,
}

fn yes() -> bool {
    true
}

/// A rendered piece of text in both HTML and plain text.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CslRenderedText {
    pub html: String,
    pub text: String,
}

/// A rendered bibliography entry.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CslRenderedEntry {
    pub id: String,
    pub html: String,
    pub text: String,
}

/// The rendered clusters and bibliography.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CslRenderOutput {
    pub citations: Vec<CslRenderedText>,
    pub bibliography: Vec<CslRenderedEntry>,
    pub hanging_indent: bool,
    /// `in-text` or `note`.
    pub style_class: String,
    /// Cited ids that matched no item.
    pub missing_ids: Vec<String>,
}

/// What post-processing needs to know about a render job.
struct Post<'a> {
    rich: &'a RichText,
    punct: PunctOptions,
    locale_english: bool,
}

impl Post<'_> {
    fn is_english(&self, item: &CslJsonItem) -> bool {
        match item.0.get("language") {
            Some(CslJsonValue::String(tag)) if !tag.trim().is_empty() => is_english_tag(Some(tag)),
            _ => self.locale_english,
        }
    }

    fn compare_cite_text(
        &self,
        item: &CslJsonItem,
        rendered: &ElemChildren,
        format: BufWriteFormat,
    ) -> String {
        let plain = format == BufWriteFormat::Plain;
        let write = |content: &ElemChildren, out: &mut String| {
            if plain {
                let _ = content.write_buf(out, BufWriteFormat::Plain);
            } else {
                // Compare the visible link label independently of its destination.
                write_safe_html(content, out, false);
            }
        };
        let mut text = String::new();
        write(rendered, &mut text);
        if text.chars().any(csl_case::is_marker) {
            let mut rendered = rendered.clone();
            csl_case::apply_marked(&mut rendered, self.is_english(item));
            text.clear();
            write(&rendered, &mut text);
        }
        if plain {
            self.rich.decode_text(&text)
        } else {
            // Decode internal marks using the same formatting rules as the output.
            // Case protection has no appearance of its own, but italics and the
            // other visible styles must remain in the comparison.
            self.rich.decode_html(&text, escape_html_into)
        }
    }

    fn citation(&self, mut citation: ElemChildren, items: &[&CslJsonItem]) -> CslRenderedText {
        // The engine tags each cite with its index in the original request, even after
        // reordering and collapsing it. Equal text can belong to different languages.
        for child in &mut citation.0 {
            if let ElemChild::Elem(entry) = child
                && let Some(ElemMeta::Entry(idx)) = entry.meta
            {
                csl_case::apply_marked(&mut entry.children, self.is_english(items[idx]));
            }
        }
        self.render(citation)
    }

    /// Writes cased output as HTML and plain text, nesting quotation marks and collapsing
    /// doubled punctuation across cite boundaries.
    fn render(&self, mut c: ElemChildren) -> CslRenderedText {
        csl_case::edit_runs(&mut c, csl_punct::nest_quotes);
        let mut html = String::new();
        write_safe_html(&c, &mut html, true);
        let mut text = String::new();
        let _ = c.write_buf(&mut text, BufWriteFormat::Plain);
        CslRenderedText {
            html: csl_punct::collapse(
                &self.rich.decode_html(&html, escape_html_into),
                true,
                self.punct,
            ),
            text: csl_punct::collapse(&self.rich.decode_text(&text), false, self.punct),
        }
    }
}

/// Whether a language tag is French.
fn is_french_tag(tag: &str) -> bool {
    let t = tag.trim().to_ascii_lowercase();
    t == "fr" || t.starts_with("fr-") || t.starts_with("fr_")
}

/// Marks the spaces a French item's own text puts before `:`, `;`, `!` and `?`
/// (`La distinction : critique`), so the clean-up for an English locale keeps them. The
/// marker is turned back into a space after the clean-up (`csl_punct::KEPT_SPACE`).
fn keep_french_spacing(v: &mut serde_json::Value) {
    match v {
        serde_json::Value::String(s)
            if s.contains(" :") || s.contains(" ;") || s.contains(" !") || s.contains(" ?") =>
        {
            let mut out = String::with_capacity(s.len());
            let mut chars = s.chars().peekable();
            while let Some(c) = chars.next() {
                if c == ' '
                    && chars
                        .peek()
                        .is_some_and(|n| matches!(n, ':' | ';' | '!' | '?'))
                {
                    out.push(csl_punct::KEPT_SPACE);
                } else {
                    out.push(c);
                }
            }
            *s = out;
        }
        serde_json::Value::Array(a) => a.iter_mut().for_each(keep_french_spacing),
        serde_json::Value::Object(o) => o
            .iter_mut()
            .filter(|(k, _)| !matches!(k.as_str(), "URL" | "DOI" | "id"))
            .for_each(|(_, x)| keep_french_spacing(x)),
        _ => {}
    }
}

/// Whether a language tag is English (no tag counts as English).
fn is_english_tag(tag: Option<&str>) -> bool {
    tag.map(|l| l.trim().to_ascii_lowercase())
        .is_none_or(|l| l.is_empty() || l.starts_with("en"))
}

/// The locale-dependent punctuation repairs for a render job.
fn punct_options(style: &IndependentStyle, lang: &str) -> PunctOptions {
    let lang_lower = lang.to_ascii_lowercase();
    let from_style = style
        .locale
        .iter()
        .filter(|l| {
            l.lang
                .as_ref()
                .is_none_or(|c| lang_lower.starts_with(&c.0.to_ascii_lowercase()))
        })
        .find_map(|l| l.style_options.as_ref()?.punctuation_in_quote);
    PunctOptions {
        punctuation_in_quote: from_style.unwrap_or(lang_lower == "en-us" || lang_lower == "en"),
        space_before_colon: lang_lower.starts_with("fr"),
    }
}

/// Removes the characters used as case and spacing markers from every string of a CSL-JSON
/// value.
fn strip_markers(v: &mut serde_json::Value) {
    let is_marker = |c: char| csl_case::is_marker(c) || c == csl_punct::KEPT_SPACE;
    match v {
        serde_json::Value::String(s) if s.chars().any(is_marker) => {
            s.retain(|c| !is_marker(c));
        }
        serde_json::Value::Array(a) => a.iter_mut().for_each(strip_markers),
        serde_json::Value::Object(o) => o.values_mut().for_each(strip_markers),
        _ => {}
    }
}

fn escape_html_into(s: &str, out: &mut String) {
    for ch in s.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            c => out.push(c),
        }
    }
}

/// Tags for a run's formatting, outermost first. Only plain tags (no style attributes) so the
/// result is safe to paste into word processors and to show in the app.
fn formatting_tags(f: &hayagriva::Formatting) -> Vec<&'static str> {
    use hayagriva::citationberg::{
        FontStyle, FontVariant, FontWeight, TextDecoration, VerticalAlign,
    };
    let mut tags = Vec::new();
    if f.font_style == FontStyle::Italic {
        tags.push("i");
    }
    if f.font_weight == FontWeight::Bold {
        tags.push("b");
    }
    if f.text_decoration == TextDecoration::Underline {
        tags.push("u");
    }
    if f.font_variant == FontVariant::SmallCaps {
        tags.push("small-caps");
    }
    match f.vertical_align {
        VerticalAlign::Sup => tags.push("sup"),
        VerticalAlign::Sub => tags.push("sub"),
        _ => {}
    }
    tags
}

fn write_formatted(t: &hayagriva::Formatted, out: &mut String) {
    let tags = formatting_tags(&t.formatting);
    for tag in &tags {
        if *tag == "small-caps" {
            out.push_str("<span class=\"csl-sc\">");
        } else {
            out.push('<');
            out.push_str(tag);
            out.push('>');
        }
    }
    escape_html_into(&t.text, out);
    for tag in tags.iter().rev() {
        if *tag == "small-caps" {
            out.push_str("</span>");
        } else {
            out.push_str("</");
            out.push_str(tag);
            out.push('>');
        }
    }
}

/// Writes rendered CSL output as HTML with every text run escaped (hayagriva's own HTML writer
/// passes text through unescaped).
fn write_safe_html(c: &ElemChildren, out: &mut String, include_links: bool) {
    for child in &c.0 {
        match child {
            hayagriva::ElemChild::Text(t) => write_formatted(t, out),
            hayagriva::ElemChild::Elem(e) => {
                let block = e.display.is_some();
                if block {
                    out.push_str("<div class=\"csl-block\">");
                }
                write_safe_html(&e.children, out, include_links);
                if block {
                    out.push_str("</div>");
                }
            }
            hayagriva::ElemChild::Markup(m) => escape_html_into(m, out),
            hayagriva::ElemChild::Link { text, url } => {
                let linked =
                    include_links && (url.starts_with("https://") || url.starts_with("http://"));
                if linked {
                    out.push_str("<a href=\"");
                    escape_html_into(url, out);
                    out.push_str("\">");
                }
                write_formatted(text, out);
                if linked {
                    out.push_str("</a>");
                }
            }
            hayagriva::ElemChild::Transparent { .. } => {}
        }
    }
}

/// Renders CSL-JSON items with any independent CSL style through hayagriva.
pub fn render_csl_items(req: &CslRenderRequest) -> Result<CslRenderOutput> {
    let style_xml = req.style_xml.trim_start_matches('\u{feff}').trim();
    if style_xml.contains("independent-parent") && !style_xml.contains("<citation") {
        return Err(CitationError::CslStyle(
            "This is a dependent style: it only points to its parent. Install and use the independent parent style.".into(),
        ));
    }
    let mut style = IndependentStyle::from_xml(style_xml).map_err(|e| {
        CitationError::CslStyle(friendly_style_error(
            &e,
            declared_csl_version(style_xml).as_deref(),
        ))
    })?;
    csl_style_prep::prepare(&mut style);
    let mut locales: Vec<Locale> = Vec::new();
    for xml in &req.locale_xmls {
        match LocaleFile::from_xml(xml.trim_start_matches('\u{feff}').trim()) {
            Ok(lf) => locales.push(lf.into()),
            Err(e) => {
                return Err(CitationError::CslStyle(format!(
                    "a locale file could not be read: {}",
                    friendly_xml_error(&e)
                )));
            }
        }
    }
    let fallback = LocaleFile::from_xml(CLEAN_SHEET_EN_US_LOCALE)
        .map_err(|e| CitationError::CslStyle(friendly_xml_error(&e)))?;
    locales.push(fallback.into());

    let lang = req
        .locale
        .clone()
        .filter(|l| !l.trim().is_empty())
        .or_else(|| style.default_locale.as_ref().map(|l| l.0.clone()))
        .unwrap_or_else(|| "en-US".into());
    let locale_english = is_english_tag(Some(&lang));
    let french_locale = is_french_tag(&lang);
    // Rich-text markup in field values (<i>, <sup>, nocase…) is carried through as marks.
    let mut rich = RichText::default();
    let mut items: Vec<CslJsonItem> = Vec::with_capacity(req.items.len());
    for (i, v) in req.items.iter().enumerate() {
        let mut v = v.clone();
        strip_markers(&mut v);
        csl_names::split_particles(&mut v);
        if !french_locale
            && v.get("language")
                .and_then(|l| l.as_str())
                .is_some_and(is_french_tag)
        {
            keep_french_spacing(&mut v);
        }
        rich.encode_value(&mut v);
        let item: CslJsonItem = serde_json::from_value(v).map_err(|e| {
            CitationError::CslStyle(format!("item {} is not valid CSL-JSON: {e}", i + 1))
        })?;
        items.push(item);
    }
    let index_of = |id: &str| {
        items
            .iter()
            .position(|it| it.id().is_some_and(|x| x.as_ref() == id))
    };
    let clusters: Vec<Vec<CslCiteRef>> = if req.clusters.is_empty() {
        items
            .iter()
            .filter_map(|it| it.id().map(|id| id.into_owned()))
            .map(|id| {
                vec![CslCiteRef {
                    id,
                    ..Default::default()
                }]
            })
            .collect()
    } else {
        req.clusters.clone()
    };
    let locale = req
        .locale
        .clone()
        .filter(|l| !l.trim().is_empty())
        .map(LocaleCode);
    let is_note = style.settings.class == StyleClass::Note;
    let mut missing = Vec::new();
    let mut driver: BibliographyDriver<CslJsonItem> = BibliographyDriver::new();
    let mut rendered_clusters = 0usize;
    let mut cluster_items: Vec<Vec<&CslJsonItem>> = Vec::new();
    for cluster in &clusters {
        let mut cites = Vec::new();
        let mut entries = Vec::new();
        for r in cluster {
            let Some(idx) = index_of(&r.id) else {
                missing.push(r.id.clone());
                continue;
            };
            let item = &items[idx];
            entries.push(item);
            let mut ci = CitationItem::with_entry(item);
            if let Some(loc) = r.locator.as_deref().filter(|l| !l.trim().is_empty()) {
                let label = r
                    .label
                    .as_deref()
                    .and_then(|l| l.parse().ok())
                    .unwrap_or(hayagriva::citationberg::taxonomy::Locator::Page);
                ci.locator = Some(SpecificLocator(label, LocatorPayload::Str(loc)));
            }
            cites.push(ci);
        }
        if cites.is_empty() {
            continue;
        }
        rendered_clusters += 1;
        cluster_items.push(entries);
        let note = is_note.then_some(rendered_clusters);
        driver.citation(CitationRequest::new(
            cites,
            &style,
            locale.clone(),
            &locales,
            note,
        ));
    }
    let post = Post {
        rich: &rich,
        punct: punct_options(&style, &lang),
        locale_english,
    };
    let rendered = driver.finish_with_cite_comparison(
        BibliographyRequest {
            style: &style,
            locale,
            locale_files: &locales,
        },
        |item, cite, format| post.compare_cite_text(item, cite, format),
    );
    let citations = rendered
        .citations
        .into_iter()
        .zip(&cluster_items)
        .map(|(c, entries)| post.citation(c.citation, entries))
        .collect();
    let (bibliography, hanging_indent) = match (&rendered.bibliography, req.bibliography) {
        (Some(b), true) => (
            b.items
                .iter()
                .map(|it| {
                    let mut content = it.content.clone();
                    if let Some(first) = &it.first_field {
                        let mut joined = ElemChildren(vec![first.clone()]);
                        joined
                            .0
                            .push(hayagriva::ElemChild::Text(hayagriva::Formatted {
                                text: " ".into(),
                                formatting: Default::default(),
                            }));
                        joined.0.extend(content.0);
                        content = joined;
                    }
                    let english =
                        index_of(&it.key).map_or(locale_english, |i| post.is_english(&items[i]));
                    csl_case::apply_marked(&mut content, english);
                    let r = post.render(content);
                    CslRenderedEntry {
                        id: it.key.clone(),
                        html: r.html,
                        text: r.text,
                    }
                })
                .collect(),
            b.hanging_indent,
        ),
        _ => (Vec::new(), false),
    };
    Ok(CslRenderOutput {
        citations,
        bibliography,
        hanging_indent,
        style_class: if is_note { "note" } else { "in-text" }.into(),
        missing_ids: missing,
    })
}

#[cfg(test)]
#[path = "csl_engine_tests.rs"]
mod tests;

#[cfg(test)]
#[path = "csl_engine_tests_case.rs"]
mod tests_case;

#[cfg(test)]
#[path = "csl_engine_tests_title.rs"]
mod tests_title;

#[cfg(test)]
#[path = "csl_engine_tests_probe.rs"]
mod tests_probe;
