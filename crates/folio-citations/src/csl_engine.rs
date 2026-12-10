//! Installable CSL 1.0.2 styles: validation and metadata (`citationberg`), rendering of CSL-JSON
//! items through `hayagriva` with any installed style and locale, a clean-sheet en-US locale, and a
//! narrow fetcher for user-requested style and locale files.
//!
//! No third-party style or locale file is bundled: the official CSL repositories are CC BY-SA, so
//! users install what they need (from a file, pasted XML or a URL they give).

use hayagriva::citationberg::json::Item as CslJsonItem;
use hayagriva::citationberg::{
    IndependentStyle, InfoLinkRel, Locale, LocaleCode, LocaleFile, Style, StyleClass,
};
use hayagriva::{
    BibliographyDriver, BibliographyRequest, BufWriteFormat, CitationItem, CitationRequest,
    ElemChildren, LocatorPayload, SpecificLocator,
};
use serde::{Deserialize, Serialize};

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
    let style =
        Style::from_xml(trimmed).map_err(|e| CitationError::CslStyle(friendly_xml_error(&e)))?;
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
    if !info.csl_version.starts_with("1.") {
        warnings.push(format!(
            "The style says it is CSL {}; Folio renders CSL 1.0.2, so some parts may differ.",
            info.csl_version
        ));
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

fn render_children(c: &ElemChildren) -> CslRenderedText {
    let mut html = String::new();
    write_safe_html(c, &mut html);
    let mut text = String::new();
    let _ = c.write_buf(&mut text, BufWriteFormat::Plain);
    CslRenderedText { html, text }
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
fn write_safe_html(c: &ElemChildren, out: &mut String) {
    for child in &c.0 {
        match child {
            hayagriva::ElemChild::Text(t) => write_formatted(t, out),
            hayagriva::ElemChild::Elem(e) => {
                let block = e.display.is_some();
                if block {
                    out.push_str("<div class=\"csl-block\">");
                }
                write_safe_html(&e.children, out);
                if block {
                    out.push_str("</div>");
                }
            }
            hayagriva::ElemChild::Markup(m) => escape_html_into(m, out),
            hayagriva::ElemChild::Link { text, url } => {
                let safe = url.starts_with("https://") || url.starts_with("http://");
                if safe {
                    out.push_str("<a href=\"");
                    escape_html_into(url, out);
                    out.push_str("\">");
                }
                write_formatted(text, out);
                if safe {
                    out.push_str("</a>");
                }
            }
            hayagriva::ElemChild::Transparent { .. } => {}
        }
    }
}

/// Renders CSL-JSON items with any independent CSL style through hayagriva.
pub fn render_csl_items(req: &CslRenderRequest) -> Result<CslRenderOutput> {
    let style = IndependentStyle::from_xml(req.style_xml.trim_start_matches('\u{feff}').trim())
        .map_err(|e| {
            CitationError::CslStyle(format!(
                "the style could not be read as an independent CSL style: {}",
                friendly_xml_error(&e)
            ))
        })?;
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

    let mut items: Vec<CslJsonItem> = Vec::with_capacity(req.items.len());
    for (i, v) in req.items.iter().enumerate() {
        let item: CslJsonItem = serde_json::from_value(v.clone()).map_err(|e| {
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
    for cluster in &clusters {
        let mut cites = Vec::new();
        for r in cluster {
            let Some(idx) = index_of(&r.id) else {
                missing.push(r.id.clone());
                continue;
            };
            let mut ci = CitationItem::with_entry(&items[idx]);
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
        let note = is_note.then_some(rendered_clusters);
        driver.citation(CitationRequest::new(
            cites,
            &style,
            locale.clone(),
            &locales,
            note,
        ));
    }
    let rendered = driver.finish(BibliographyRequest {
        style: &style,
        locale: locale.clone(),
        locale_files: &locales,
    });
    let citations = rendered
        .citations
        .iter()
        .map(|c| render_children(&c.citation))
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
                    let r = render_children(&content);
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

/// Hosts (and path prefixes) a user may install style or locale files from.
const CSL_SOURCES: &[(&str, &str)] = &[
    ("www.zotero.org", "/styles/"),
    (
        "raw.githubusercontent.com",
        "/citation-style-language/styles/",
    ),
    (
        "raw.githubusercontent.com",
        "/citation-style-language/locales/",
    ),
];

/// Turns what a user typed (a style id such as `apa`, a `http://www.zotero.org/styles/…` style id,
/// or a style repository URL) into the `https` URL to download, or `None` when it is not one of the
/// style or locale sources Folio downloads from.
pub fn normalize_csl_source_url(input: &str) -> Option<String> {
    let s = input.trim();
    if s.is_empty() {
        return None;
    }
    let is_bare_id = s
        .chars()
        .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-' || c == '.');
    if is_bare_id {
        return Some(format!(
            "https://www.zotero.org/styles/{}",
            s.trim_end_matches(".csl")
        ));
    }
    let rest = s
        .strip_prefix("https://")
        .or_else(|| s.strip_prefix("http://"))?;
    let url = format!("https://{rest}");
    let url = url
        .strip_prefix("https://zotero.org/")
        .map(|p| format!("https://www.zotero.org/{p}"))
        .unwrap_or(url);
    // GitHub "blob" pages hold HTML; the raw file has the same path without /blob/.
    let url = if let Some(p) = url.strip_prefix("https://github.com/citation-style-language/") {
        let p = p.replacen("/blob/", "/", 1);
        format!("https://raw.githubusercontent.com/citation-style-language/{p}")
    } else {
        url
    };
    let url = url.split(['?', '#']).next().unwrap_or("").to_string();
    is_allowed_csl_source_url(&url).then_some(url)
}

/// True for an `https` URL on one of the style or locale sources (no credentials, ports or `..`).
pub fn is_allowed_csl_source_url(url: &str) -> bool {
    let Some(rest) = url.strip_prefix("https://") else {
        return false;
    };
    let (authority, path) = match rest.find('/') {
        Some(i) => (&rest[..i], &rest[i..]),
        None => return false,
    };
    if authority.contains('@') || authority.contains(':') || path.contains("..") {
        return false;
    }
    if path.contains(['?', '#', '\\', '%']) {
        return false;
    }
    CSL_SOURCES.iter().any(|(host, prefix)| {
        authority.eq_ignore_ascii_case(host)
            && path.starts_with(prefix)
            && path.len() > prefix.len()
    })
}

const CSL_MAX_BYTES: u64 = 2 * 1024 * 1024;

/// Downloads a style or locale file the user asked for. Only the sources in
/// [`is_allowed_csl_source_url`] are reached, redirects are followed by hand and checked at
/// every hop, and answers over 2 MB are refused.
pub fn fetch_csl_source_text(url: &str) -> Result<String> {
    let Some(mut current) = normalize_csl_source_url(url) else {
        return Err(CitationError::Http(
            "Folio downloads styles only from www.zotero.org/styles and the citation-style-language repositories on GitHub".into(),
        ));
    };
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_global(Some(std::time::Duration::from_secs(20)))
        .tls_config(crate::native_tls())
        .user_agent(concat!("FolioStudio/", env!("CARGO_PKG_VERSION")))
        .max_redirects(0)
        .http_status_as_error(false)
        .build()
        .into();
    for _ in 0..4 {
        let mut resp = agent
            .get(&current)
            .header("Accept", "application/vnd.citationstyles.style+xml, application/xml, text/xml;q=0.9, */*;q=0.5")
            .call()
            .map_err(|e| CitationError::Http(e.to_string()))?;
        let status = resp.status().as_u16();
        if (300..400).contains(&status) {
            let loc = resp
                .headers()
                .get("location")
                .and_then(|v| v.to_str().ok())
                .unwrap_or("")
                .to_string();
            let next = if loc.starts_with('/') {
                let host_end = current["https://".len()..]
                    .find('/')
                    .map(|i| i + "https://".len())
                    .unwrap_or(current.len());
                format!("{}{loc}", &current[..host_end])
            } else {
                loc
            };
            if !is_allowed_csl_source_url(&next) {
                return Err(CitationError::Http(format!(
                    "refused a redirect to {next}, which is not a style source"
                )));
            }
            current = next;
            continue;
        }
        if status == 404 {
            return Err(CitationError::Http("not found (HTTP 404)".into()));
        }
        if !(200..300).contains(&status) {
            return Err(CitationError::Http(format!("HTTP {status}")));
        }
        return resp
            .body_mut()
            .with_config()
            .limit(CSL_MAX_BYTES)
            .read_to_string()
            .map_err(|e| CitationError::Http(e.to_string()));
    }
    Err(CitationError::Http("too many redirects".into()))
}

/// The style id a dependent style's parent link points to, as a URL to download.
pub fn parent_style_download_url(parent_id: &str) -> Option<String> {
    normalize_csl_source_url(parent_id)
}

/// Clean-sheet en-US terms and date formats written for Folio (MIT OR Apache-2.0). Used as the
/// last fallback so styles render in English even before the user installs any locale file.
pub const CLEAN_SHEET_EN_US_LOCALE: &str = r#"<?xml version="1.0" encoding="utf-8"?>
<locale xmlns="http://purl.org/net/xbiblio/csl" version="1.0" xml:lang="en-US">
  <style-options punctuation-in-quote="true"/>
  <date form="text">
    <date-part name="month" suffix=" "/>
    <date-part name="day" suffix=", "/>
    <date-part name="year"/>
  </date>
  <date form="numeric">
    <date-part name="month" form="numeric-leading-zeros" suffix="/"/>
    <date-part name="day" form="numeric-leading-zeros" suffix="/"/>
    <date-part name="year"/>
  </date>
  <terms>
    <term name="accessed">accessed</term>
    <term name="and">and</term>
    <term name="and others">and others</term>
    <term name="anonymous">anonymous</term>
    <term name="anonymous" form="short">anon.</term>
    <term name="at">at</term>
    <term name="available at">available at</term>
    <term name="by">by</term>
    <term name="circa">circa</term>
    <term name="circa" form="short">c.</term>
    <term name="cited">cited</term>
    <term name="edition"><single>edition</single><multiple>editions</multiple></term>
    <term name="edition" form="short">ed.</term>
    <term name="et-al">et al.</term>
    <term name="forthcoming">forthcoming</term>
    <term name="from">from</term>
    <term name="ibid">ibid.</term>
    <term name="in">in</term>
    <term name="in press">in press</term>
    <term name="internet">internet</term>
    <term name="letter">letter</term>
    <term name="no date">no date</term>
    <term name="no date" form="short">n.d.</term>
    <term name="online">online</term>
    <term name="presented at">presented at the</term>
    <term name="reference"><single>reference</single><multiple>references</multiple></term>
    <term name="reference" form="short"><single>ref.</single><multiple>refs.</multiple></term>
    <term name="retrieved">retrieved</term>
    <term name="scale">scale</term>
    <term name="version">version</term>
    <term name="ad">AD</term>
    <term name="bc">BC</term>
    <term name="open-quote">“</term>
    <term name="close-quote">”</term>
    <term name="open-inner-quote">‘</term>
    <term name="close-inner-quote">’</term>
    <term name="page-range-delimiter">–</term>
    <term name="ordinal">th</term>
    <term name="ordinal-01">st</term>
    <term name="ordinal-02">nd</term>
    <term name="ordinal-03">rd</term>
    <term name="ordinal-11">th</term>
    <term name="ordinal-12">th</term>
    <term name="ordinal-13">th</term>
    <term name="book"><single>book</single><multiple>books</multiple></term>
    <term name="chapter"><single>chapter</single><multiple>chapters</multiple></term>
    <term name="column"><single>column</single><multiple>columns</multiple></term>
    <term name="figure"><single>figure</single><multiple>figures</multiple></term>
    <term name="folio"><single>folio</single><multiple>folios</multiple></term>
    <term name="issue"><single>number</single><multiple>numbers</multiple></term>
    <term name="line"><single>line</single><multiple>lines</multiple></term>
    <term name="note"><single>note</single><multiple>notes</multiple></term>
    <term name="opus"><single>opus</single><multiple>opera</multiple></term>
    <term name="page"><single>page</single><multiple>pages</multiple></term>
    <term name="number-of-pages"><single>page</single><multiple>pages</multiple></term>
    <term name="paragraph"><single>paragraph</single><multiple>paragraphs</multiple></term>
    <term name="part"><single>part</single><multiple>parts</multiple></term>
    <term name="section"><single>section</single><multiple>sections</multiple></term>
    <term name="verse"><single>verse</single><multiple>verses</multiple></term>
    <term name="volume"><single>volume</single><multiple>volumes</multiple></term>
    <term name="book" form="short"><single>bk.</single><multiple>bks.</multiple></term>
    <term name="chapter" form="short"><single>chap.</single><multiple>chaps.</multiple></term>
    <term name="column" form="short"><single>col.</single><multiple>cols.</multiple></term>
    <term name="figure" form="short"><single>fig.</single><multiple>figs.</multiple></term>
    <term name="issue" form="short"><single>no.</single><multiple>nos.</multiple></term>
    <term name="line" form="short"><single>l.</single><multiple>ll.</multiple></term>
    <term name="note" form="short"><single>n.</single><multiple>nn.</multiple></term>
    <term name="page" form="short"><single>p.</single><multiple>pp.</multiple></term>
    <term name="number-of-pages" form="short"><single>p.</single><multiple>pp.</multiple></term>
    <term name="paragraph" form="short"><single>para.</single><multiple>paras.</multiple></term>
    <term name="part" form="short"><single>pt.</single><multiple>pts.</multiple></term>
    <term name="section" form="short"><single>sec.</single><multiple>secs.</multiple></term>
    <term name="verse" form="short"><single>v.</single><multiple>vv.</multiple></term>
    <term name="volume" form="short"><single>vol.</single><multiple>vols.</multiple></term>
    <term name="paragraph" form="symbol"><single>¶</single><multiple>¶¶</multiple></term>
    <term name="section" form="symbol"><single>§</single><multiple>§§</multiple></term>
    <term name="director"><single>director</single><multiple>directors</multiple></term>
    <term name="editor"><single>editor</single><multiple>editors</multiple></term>
    <term name="editorial-director"><single>editor</single><multiple>editors</multiple></term>
    <term name="illustrator"><single>illustrator</single><multiple>illustrators</multiple></term>
    <term name="translator"><single>translator</single><multiple>translators</multiple></term>
    <term name="editortranslator"><single>editor and translator</single><multiple>editors and translators</multiple></term>
    <term name="director" form="short"><single>dir.</single><multiple>dirs.</multiple></term>
    <term name="editor" form="short"><single>ed.</single><multiple>eds.</multiple></term>
    <term name="editorial-director" form="short"><single>ed.</single><multiple>eds.</multiple></term>
    <term name="illustrator" form="short"><single>ill.</single><multiple>ills.</multiple></term>
    <term name="translator" form="short"><single>tran.</single><multiple>trans.</multiple></term>
    <term name="editortranslator" form="short"><single>ed. and tran.</single><multiple>eds. and trans.</multiple></term>
    <term name="container-author" form="verb">by</term>
    <term name="director" form="verb">directed by</term>
    <term name="editor" form="verb">edited by</term>
    <term name="editorial-director" form="verb">edited by</term>
    <term name="illustrator" form="verb">illustrated by</term>
    <term name="interviewer" form="verb">interview by</term>
    <term name="recipient" form="verb">to</term>
    <term name="reviewed-author" form="verb">by</term>
    <term name="translator" form="verb">translated by</term>
    <term name="editortranslator" form="verb">edited and translated by</term>
    <term name="editor" form="verb-short">ed. by</term>
    <term name="translator" form="verb-short">trans. by</term>
    <term name="month-01">January</term>
    <term name="month-02">February</term>
    <term name="month-03">March</term>
    <term name="month-04">April</term>
    <term name="month-05">May</term>
    <term name="month-06">June</term>
    <term name="month-07">July</term>
    <term name="month-08">August</term>
    <term name="month-09">September</term>
    <term name="month-10">October</term>
    <term name="month-11">November</term>
    <term name="month-12">December</term>
    <term name="month-01" form="short">Jan.</term>
    <term name="month-02" form="short">Feb.</term>
    <term name="month-03" form="short">Mar.</term>
    <term name="month-04" form="short">Apr.</term>
    <term name="month-05" form="short">May</term>
    <term name="month-06" form="short">Jun.</term>
    <term name="month-07" form="short">Jul.</term>
    <term name="month-08" form="short">Aug.</term>
    <term name="month-09" form="short">Sep.</term>
    <term name="month-10" form="short">Oct.</term>
    <term name="month-11" form="short">Nov.</term>
    <term name="month-12" form="short">Dec.</term>
    <term name="season-01">Spring</term>
    <term name="season-02">Summer</term>
    <term name="season-03">Autumn</term>
    <term name="season-04">Winter</term>
  </terms>
</locale>"#;

#[cfg(test)]
mod tests {
    use super::*;

    /// A tiny author-date style written for these tests.
    const TEST_STYLE: &str = r#"<?xml version="1.0" encoding="utf-8"?>
<style xmlns="http://purl.org/net/xbiblio/csl" class="in-text" version="1.0" default-locale="en-US">
  <info>
    <title>Test Author Date</title>
    <id>http://folio-studio.local/styles/test-author-date</id>
    <updated>2026-01-01T00:00:00+00:00</updated>
  </info>
  <citation et-al-min="3" et-al-use-first="1">
    <layout prefix="(" suffix=")" delimiter="; ">
      <group delimiter=", ">
        <names variable="author"><name form="short" and="symbol"/></names>
        <date variable="issued"><date-part name="year"/></date>
        <group delimiter=" ">
          <label variable="locator" form="short"/>
          <text variable="locator"/>
        </group>
      </group>
    </layout>
  </citation>
  <bibliography hanging-indent="true">
    <sort><key variable="author"/></sort>
    <layout suffix=".">
      <group delimiter=". ">
        <names variable="author"><name name-as-sort-order="all" initialize-with=". " and="text" delimiter=", "/></names>
        <date variable="issued" prefix="(" suffix=")"><date-part name="year"/></date>
        <text variable="title"/>
        <group delimiter=", ">
          <text variable="container-title" font-style="italic"/>
          <text variable="page"/>
        </group>
      </group>
    </layout>
  </bibliography>
</style>"#;

    const TEST_DEPENDENT: &str = r#"<?xml version="1.0" encoding="utf-8"?>
<style xmlns="http://purl.org/net/xbiblio/csl" version="1.0" default-locale="de-DE">
  <info>
    <title>Test Journal</title>
    <id>http://www.zotero.org/styles/test-journal</id>
    <link href="http://www.zotero.org/styles/test-journal" rel="self"/>
    <link href="http://www.zotero.org/styles/test-author-date" rel="independent-parent"/>
    <updated>2026-01-01T00:00:00+00:00</updated>
  </info>
</style>"#;

    fn items() -> Vec<serde_json::Value> {
        vec![
            serde_json::json!({
                "id": "zed2020", "type": "article-journal", "title": "Later paper",
                "author": [{"family": "Zed", "given": "Ann"}],
                "issued": {"date-parts": [[2020]]}, "container-title": "Journal Z", "page": "5-9"
            }),
            serde_json::json!({
                "id": "abel2019", "type": "article-journal", "title": "Earlier paper",
                "author": [{"family": "Abel", "given": "Bo"}, {"family": "Cole", "given": "Di"}],
                "issued": {"date-parts": [[2019]]}, "container-title": "Journal A"
            }),
        ]
    }

    #[test]
    fn inspects_independent_and_dependent_styles() {
        let info = inspect_csl_style(TEST_STYLE).unwrap();
        assert_eq!(info.title, "Test Author Date");
        assert_eq!(info.class, "in-text");
        assert!(!info.is_dependent);
        assert!(info.has_bibliography);
        assert_eq!(info.default_locale.as_deref(), Some("en-US"));
        assert!(info.warnings.is_empty());

        let dep = inspect_csl_style(TEST_DEPENDENT).unwrap();
        assert!(dep.is_dependent);
        assert_eq!(
            dep.parent_id.as_deref(),
            Some("http://www.zotero.org/styles/test-author-date")
        );
        assert_eq!(dep.default_locale.as_deref(), Some("de-DE"));

        assert!(inspect_csl_style("").is_err());
        assert!(inspect_csl_style("<html><body>not a style</body></html>").is_err());
        assert!(
            inspect_csl_style(r#"<style xmlns="http://purl.org/net/xbiblio/csl"><broken"#).is_err()
        );
    }

    #[test]
    fn bundled_locale_parses() {
        assert_eq!(
            inspect_csl_locale(CLEAN_SHEET_EN_US_LOCALE).unwrap(),
            "en-US"
        );
        assert!(inspect_csl_locale(TEST_STYLE).is_err());
    }

    #[test]
    fn renders_citations_bibliography_and_locators() {
        let out = render_csl_items(&CslRenderRequest {
            style_xml: TEST_STYLE.into(),
            items: items(),
            clusters: vec![
                vec![CslCiteRef {
                    id: "zed2020".into(),
                    locator: Some("7".into()),
                    label: Some("page".into()),
                }],
                vec![
                    CslCiteRef {
                        id: "abel2019".into(),
                        ..Default::default()
                    },
                    CslCiteRef {
                        id: "nope".into(),
                        ..Default::default()
                    },
                ],
            ],
            bibliography: true,
            ..Default::default()
        })
        .unwrap();
        assert_eq!(out.citations.len(), 2);
        assert_eq!(out.citations[0].text, "(Zed, 2020, p. 7)");
        assert_eq!(out.citations[1].text, "(Abel & Cole, 2019)");
        assert_eq!(out.missing_ids, vec!["nope".to_string()]);
        assert!(out.hanging_indent);
        assert_eq!(out.style_class, "in-text");
        // Sorted by author: Abel before Zed.
        assert_eq!(out.bibliography.len(), 2);
        assert_eq!(out.bibliography[0].id, "abel2019");
        assert!(
            out.bibliography[0]
                .text
                .starts_with("Abel, B. and Cole, D. (2019). Earlier paper"),
            "{}",
            out.bibliography[0].text
        );
        assert!(
            out.bibliography[1].html.contains("<i>Journal Z</i>"),
            "{}",
            out.bibliography[1].html
        );
        assert!(!out.bibliography[1].html.contains("style="));
        assert!(
            out.bibliography[1].text.contains("5–9") || out.bibliography[1].text.contains("5-9")
        );
    }

    #[test]
    fn renders_every_item_when_no_clusters_and_rejects_bad_input() {
        let out = render_csl_items(&CslRenderRequest {
            style_xml: TEST_STYLE.into(),
            items: items(),
            bibliography: false,
            ..Default::default()
        })
        .unwrap();
        assert_eq!(out.citations.len(), 2);
        assert!(out.bibliography.is_empty());

        let err = render_csl_items(&CslRenderRequest {
            style_xml: TEST_DEPENDENT.into(),
            items: items(),
            ..Default::default()
        })
        .unwrap_err();
        assert!(err.to_string().contains("independent"));

        let err = render_csl_items(&CslRenderRequest {
            style_xml: TEST_STYLE.into(),
            items: vec![serde_json::json!("not an object")],
            ..Default::default()
        })
        .unwrap_err();
        assert!(err.to_string().contains("CSL-JSON"));
    }

    #[test]
    fn user_locale_overrides_bundled_terms() {
        let de = r#"<?xml version="1.0" encoding="utf-8"?>
<locale xmlns="http://purl.org/net/xbiblio/csl" version="1.0" xml:lang="de-DE">
  <terms><term name="and">und</term><term name="page" form="short"><single>S.</single><multiple>S.</multiple></term></terms>
</locale>"#;
        let style = TEST_STYLE.replace(r#"and="symbol""#, r#"and="text""#);
        let out = render_csl_items(&CslRenderRequest {
            style_xml: style,
            locale_xmls: vec![de.into()],
            locale: Some("de-DE".into()),
            items: items(),
            clusters: vec![vec![CslCiteRef {
                id: "abel2019".into(),
                locator: Some("3".into()),
                label: None,
            }]],
            bibliography: false,
        })
        .unwrap();
        assert_eq!(out.citations[0].text, "(Abel und Cole, 2019, S. 3)");
    }

    #[test]
    fn html_output_escapes_item_text() {
        let out = render_csl_items(&CslRenderRequest {
            style_xml: TEST_STYLE.into(),
            items: vec![serde_json::json!({
                "id": "x", "type": "article-journal", "title": "Fish <script>alert(1)</script> & chips",
                "author": [{"family": "O'Neil"}], "issued": {"date-parts": [[2021]]}
            })],
            bibliography: true,
            ..Default::default()
        })
        .unwrap();
        assert_eq!(out.bibliography.len(), 1, "{out:?}");
        let html = &out.bibliography[0].html;
        assert!(!html.contains("<script>"), "{html}");
        assert!(
            html.contains("&lt;script&gt;") && html.contains("&amp; chips"),
            "{html}"
        );
        assert!(out.bibliography[0].text.contains("<script>"));
    }

    #[test]
    fn style_sources_are_narrow() {
        assert_eq!(
            normalize_csl_source_url("apa").as_deref(),
            Some("https://www.zotero.org/styles/apa")
        );
        assert_eq!(
            normalize_csl_source_url("http://www.zotero.org/styles/nature").as_deref(),
            Some("https://www.zotero.org/styles/nature")
        );
        assert_eq!(
            normalize_csl_source_url(
                "https://github.com/citation-style-language/styles/blob/master/apa.csl"
            )
            .as_deref(),
            Some("https://raw.githubusercontent.com/citation-style-language/styles/master/apa.csl")
        );
        assert_eq!(
            normalize_csl_source_url(
                "https://raw.githubusercontent.com/citation-style-language/locales/master/locales-de-DE.xml"
            )
            .as_deref(),
            Some("https://raw.githubusercontent.com/citation-style-language/locales/master/locales-de-DE.xml")
        );
        for bad in [
            "https://evil.example/styles/apa",
            "https://www.zotero.org/settings",
            "https://www.zotero.org/styles/",
            "https://user@www.zotero.org/styles/apa",
            "https://www.zotero.org:8443/styles/apa",
            "https://raw.githubusercontent.com/someone/else/apa.csl",
            "https://www.zotero.org/styles/../settings",
            "file:///etc/passwd",
            "ftp://www.zotero.org/styles/apa",
            "",
        ] {
            assert!(normalize_csl_source_url(bad).is_none(), "{bad}");
        }
        assert!(fetch_csl_source_text("https://evil.example/x.csl").is_err());
        assert_eq!(
            parent_style_download_url("http://www.zotero.org/styles/apa").as_deref(),
            Some("https://www.zotero.org/styles/apa")
        );
    }
}
