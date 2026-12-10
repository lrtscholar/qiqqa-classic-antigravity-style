//! Regression tests for text case with rich text, punctuation collisions and `disambiguate`
//! conditions. The styles here are minimal ones written for the tests; each reproduces one
//! behaviour seen with the official Chicago, APA, MLA and Elsevier Harvard styles.

use super::*;

fn style(citation: &str, bibliography: &str, cite_attrs: &str) -> String {
    format!(
        r#"<?xml version="1.0" encoding="utf-8"?>
<style xmlns="http://purl.org/net/xbiblio/csl" class="in-text" version="1.0" default-locale="en-US">
  <info><title>Case test</title><id>http://folio-studio.local/styles/case-test</id><updated>2026-01-01T00:00:00+00:00</updated></info>
  <citation {cite_attrs}><layout prefix="(" suffix=")" delimiter="; ">{citation}</layout></citation>
  <bibliography><sort><key variable="title"/></sort><layout>{bibliography}</layout></bibliography>
</style>"#
    )
}

const AUTHOR_CITE: &str = r#"<names variable="author"><name form="short"/></names>"#;

fn render(style_xml: String, items: Vec<serde_json::Value>) -> CslRenderOutput {
    render_csl_items(&CslRenderRequest {
        style_xml,
        items,
        bibliography: true,
        ..Default::default()
    })
    .unwrap()
}

fn article(id: &str, title: &str, container: &str) -> serde_json::Value {
    serde_json::json!({
        "id": id, "type": "article-journal", "title": title, "container-title": container,
        "author": [{"family": "Smith", "given": "Adam"}], "issued": {"date-parts": [[2020]]}
    })
}

#[test]
fn title_case_treats_rich_text_as_transparent() {
    // Like Chicago and MLA: quoted title and italic container title, both in title case.
    let bib = r#"<group delimiter=" ">
      <text variable="title" text-case="title" quotes="true" suffix="."/>
      <text variable="container-title" text-case="title" font-style="italic" suffix="."/>
    </group>"#;
    let out = render(
        style(AUTHOR_CITE, bib, ""),
        vec![
            article(
                "a",
                "First of <i>Two</i>",
                "Strategic <i>Management</i> Journal",
            ),
            article(
                "b",
                "why H<sub>2</sub>O matters to <sc>Nasa</sc>: a chapter <b>title</b>",
                "SMJ",
            ),
            article(
                "c",
                "Organizational ambidexterity: Past, present, and future",
                "AMP",
            ),
            article(
                "d",
                r#"the <span class="nocase">iPhone</span> and mRNA"#,
                "x",
            ),
        ],
    );
    let html: Vec<&str> = out.bibliography.iter().map(|e| e.html.as_str()).collect();
    let text: Vec<&str> = out.bibliography.iter().map(|e| e.text.as_str()).collect();
    // Sorted by title: First…, Organizational…, the iPhone…, why H2O…
    assert!(html[0].contains("First of <i>Two</i>"), "{}", html[0]);
    // Italics inside an italic container title turn roman.
    assert!(
        html[0].contains("<i>Strategic <span class=\"csl-roman\">Management</span> Journal.</i>")
            || html[0]
                .contains("<i>Strategic <span class=\"csl-roman\">Management</span> Journal</i>"),
        "{}",
        html[0]
    );
    assert!(
        text[1].contains("Organizational Ambidexterity: Past, Present, and Future"),
        "{}",
        text[1]
    );
    assert!(text[2].contains("The iPhone and mRNA"), "{}", text[2]);
    assert!(
        html[3].contains("Why H<sub>2</sub>O Matters to <span class=\"csl-sc\">Nasa</span>: A Chapter <b>Title</b>"),
        "{}",
        html[3]
    );
    assert!(
        text[3].contains("Why H2O Matters to Nasa: A Chapter Title"),
        "{}",
        text[3]
    );
}

#[test]
fn sentence_and_upper_case_keep_protected_text() {
    let bib = r#"<group delimiter=" ">
      <text variable="title" text-case="sentence" suffix="."/>
      <text variable="container-title" text-case="uppercase"/>
    </group>"#;
    let out = render(
        style(AUTHOR_CITE, bib, ""),
        vec![article(
            "a",
            "Effects of <i>Escherichia coli</i> in H<sub>2</sub>O",
            "the <sc>Nasa</sc> review",
        )],
    );
    let e = &out.bibliography[0];
    assert!(
        e.html
            .contains("Effects of <i>Escherichia coli</i> in H<sub>2</sub>O."),
        "{}",
        e.html
    );
    assert!(
        e.html
            .contains("THE <span class=\"csl-sc\">Nasa</span> REVIEW"),
        "{}",
        e.html
    );
}

#[test]
fn doubled_punctuation_collapses() {
    // Like Elsevier Harvard: pages with a "." suffix before a ". " delimiter; like Chicago: a
    // delimiter left before the closing period when the next part is empty.
    let bib = r#"<group delimiter=". " suffix=".">
      <text variable="title"/>
      <group delimiter=", ">
        <text variable="container-title"/>
        <text variable="note"/>
      </group>
      <text variable="page" suffix="."/>
      <text variable="DOI" prefix="https://doi.org/"/>
    </group>"#;
    let mut item = article("a", "Done", "SMJ,");
    item["page"] = "324-338".into();
    item["DOI"] = "10.1/x..y".into();
    let out = render(style(AUTHOR_CITE, bib, ""), vec![item]);
    let e = &out.bibliography[0];
    assert_eq!(
        e.text, "Done. SMJ. 324–338. https://doi.org/10.1/x..y.",
        "{}",
        e.html
    );
    assert!(e.html.contains("SMJ. 324–338. <a href"), "{}", e.html);
}

#[test]
fn disambiguate_condition_reaches_every_ambiguous_item() {
    // MLA-like: author-only cites that add the title when two works by one author collide.
    let cite = r#"<group delimiter=", ">
      <names variable="author"><name form="short"/></names>
      <choose><if disambiguate="true"><text variable="title" quotes="true"/></if></choose>
    </group>"#;
    let bib = r#"<text variable="title"/>"#;
    let s = style(
        cite,
        bib,
        r#"disambiguate-add-names="true" disambiguate-add-givenname="true""#,
    );
    let items = vec![
        article("f1", "First of two", "SMJ"),
        article("f2", "Second of two", "SMJ"),
        serde_json::json!({"id": "o", "type": "book", "title": "Other", "author": [{"family": "Other"}]}),
    ];
    let cite_of = |ids: &[&str]| {
        ids.iter()
            .map(|id| CslCiteRef {
                id: (*id).into(),
                ..Default::default()
            })
            .collect::<Vec<_>>()
    };
    let out = render_csl_items(&CslRenderRequest {
        style_xml: s,
        items,
        clusters: vec![cite_of(&["f1", "f2"]), cite_of(&["o"])],
        bibliography: true,
        ..Default::default()
    })
    .unwrap();
    let texts: Vec<&str> = out.citations.iter().map(|c| c.text.as_str()).collect();
    assert_eq!(texts.len(), 2, "the probe cluster is not shown: {texts:?}");
    assert_eq!(texts[0], "(Smith, “First of two”; Smith, “Second of two”)");
    assert_eq!(texts[1], "(Other)");
    assert!(out.missing_ids.is_empty());
}
