//! Tests for csl_engine (kept apart so the engine stays small).

use super::*;
use crate::csl_sources::*;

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
    assert!(out.bibliography[1].text.contains("5–9") || out.bibliography[1].text.contains("5-9"));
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

#[test]
fn warns_on_other_csl_versions_and_csl_m() {
    assert_eq!(version_warning("1.0"), None);
    assert_eq!(version_warning("1.0.2"), None);
    assert!(version_warning("1.1mlz1").unwrap().contains("CSL-M"));
    assert!(version_warning("1.1").unwrap().contains("CSL 1.1"));
    let mlz = TEST_STYLE.replace(r#"version="1.0""#, r#"version="1.1mlz1""#);
    assert_eq!(declared_csl_version(&mlz).as_deref(), Some("1.1mlz1"));
    // Parses (no CSL-M elements here) but carries the warning.
    let info = inspect_csl_style(&mlz).unwrap();
    assert!(
        info.warnings.iter().any(|w| w.contains("CSL-M")),
        "{info:?}"
    );
    let v11 = TEST_STYLE.replace(r#"version="1.0""#, r#"version="1.1""#);
    assert!(
        inspect_csl_style(&v11)
            .unwrap()
            .warnings
            .iter()
            .any(|w| w.contains("1.1"))
    );
}

#[test]
fn style_errors_lead_with_a_plain_reason() {
    // An element CSL 1.0.2 does not define.
    let bad = TEST_STYLE.replace(
        r#"<text variable="title"/>"#,
        r#"<textx variable="title"/>"#,
    );
    let err = inspect_csl_style(&bad).unwrap_err().to_string();
    assert!(err.contains("Details:"), "{err}");
    assert!(
        err.contains("does not define")
            || err.contains("could not be read")
            || err.contains("well-formed"),
        "{err}"
    );
    // Not well-formed.
    let err =
        inspect_csl_style(r#"<style xmlns="http://purl.org/net/xbiblio/csl" version="1.0"><info>"#)
            .unwrap_err()
            .to_string();
    assert!(err.contains("Details:"), "{err}");
    // CSL-M that fails to parse says so.
    let mlz_bad = bad.replace(r#"version="1.0""#, r#"version="1.1mlz1""#);
    let err = inspect_csl_style(&mlz_bad).unwrap_err().to_string();
    assert!(err.contains("CSL-M"), "{err}");
    let err = render_csl_items(&CslRenderRequest {
        style_xml: mlz_bad,
        items: items(),
        ..Default::default()
    })
    .unwrap_err()
    .to_string();
    assert!(err.contains("CSL-M"), "{err}");
}

#[test]
fn renders_rich_text_in_titles() {
    let out = render_csl_items(&CslRenderRequest {
        style_xml: TEST_STYLE.into(),
        items: vec![serde_json::json!({
            "id": "r", "type": "article-journal",
            "title": "First of <i>Two</i>: H<sub>2</sub>O, x<sup>2</sup>, <b>bold</b>, <span style=\"font-variant:small-caps;\">Caps</span> and <span class=\"nocase\">mRNA</span> <script>no</script>",
            "author": [{"family": "Ray"}], "issued": {"date-parts": [[2022]]}
        })],
        bibliography: true,
        ..Default::default()
    })
    .unwrap();
    let e = &out.bibliography[0];
    assert!(e.html.contains("First of <i>Two</i>"), "{}", e.html);
    assert!(e.html.contains("H<sub>2</sub>O"), "{}", e.html);
    assert!(e.html.contains("x<sup>2</sup>"), "{}", e.html);
    assert!(e.html.contains("<b>bold</b>"), "{}", e.html);
    assert!(
        e.html.contains("<span class=\"csl-sc\">Caps</span>"),
        "{}",
        e.html
    );
    assert!(e.html.contains("mRNA"), "{}", e.html);
    assert!(
        e.html.contains("&lt;script&gt;no&lt;/script&gt;"),
        "{}",
        e.html
    );
    assert!(!e.html.contains('\u{E000}') && !e.text.contains('\u{E000}'));
    assert!(
        e.text
            .contains("First of Two: H2O, x2, bold, Caps and mRNA"),
        "{}",
        e.text
    );
}

#[test]
fn nocase_survives_a_text_case_transform() {
    let style = TEST_STYLE.replace(
        r#"<text variable="title"/>"#,
        r#"<text variable="title" text-case="lowercase"/>"#,
    );
    let out = render_csl_items(&CslRenderRequest {
        style_xml: style,
        items: vec![serde_json::json!({
            "id": "n", "type": "article-journal",
            "title": "The <span class=\"nocase\">DNA</span> Story",
            "author": [{"family": "Ng"}], "issued": {"date-parts": [[2020]]}
        })],
        bibliography: true,
        ..Default::default()
    })
    .unwrap();
    let e = &out.bibliography[0];
    assert!(e.text.contains("the DNA story"), "{}", e.text);
    assert!(e.html.contains("the DNA story"), "{}", e.html);
}

#[test]
fn a_stray_less_than_keeps_the_next_tag_as_markup() {
    let out = render_csl_items(&CslRenderRequest {
        style_xml: TEST_STYLE.into(),
        items: vec![serde_json::json!({
            "id": "p", "type": "article-journal",
            "title": "p < 0.05 in <i>E. coli</i> and <i>a < b</i>, use the <b> tag",
            "author": [{"family": "Ray"}], "issued": {"date-parts": [[2022]]}
        })],
        bibliography: true,
        ..Default::default()
    })
    .unwrap();
    let e = &out.bibliography[0];
    assert!(e.html.contains("0.05 in <i>E. coli</i>"), "{}", e.html);
    assert!(e.html.contains("<i>a &lt; b</i>"), "{}", e.html);
    assert!(e.html.contains("use the &lt;b&gt; tag"), "{}", e.html);
    assert!(!e.html.contains("&lt;i&gt;") && !e.html.contains("&lt;/i&gt;"));
    assert!(
        e.text
            .contains("0.05 in E. coli and a < b, use the <b> tag"),
        "{}",
        e.text
    );
}
