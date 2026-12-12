//! Regression tests for the cases of the official-style probe (judge round J3r4): given-name
//! and year-suffix disambiguation, cite grouping and collapsing, `n.d.` items, editor
//! substitutes inside `<choose>`, name particles, French spacing and doubled spaces.
//!
//! The official CSL styles are CC BY-SA and are not bundled, so the styles here are written
//! for these tests. Each copies the structure of an official style that matters for the case
//! (the attributes on `<citation>`, how the date and the year suffix are written, where the
//! `<substitute>` sits). `docs/zotero/csl_probe.md` explains how to run the same items
//! against the official styles.

use super::*;

fn style(citation_attrs: &str, macros: &str, citation: &str, bibliography: &str) -> String {
    format!(
        r#"<?xml version="1.0" encoding="utf-8"?>
<style xmlns="http://purl.org/net/xbiblio/csl" class="in-text" version="1.0" demote-non-dropping-particle="never" default-locale="en-US">
  <info><title>Probe</title><id>http://folio-studio.local/styles/probe</id><updated>2026-01-01T00:00:00+00:00</updated></info>
  {macros}
  <citation {citation_attrs}>
    <sort><key macro="author-sort"/><key macro="year-sort"/></sort>
    <layout prefix="(" suffix=")" delimiter="; ">{citation}</layout>
  </citation>
  <bibliography hanging-indent="true">
    <sort><key macro="author-sort"/><key macro="year-sort"/><key variable="title"/></sort>
    <layout>{bibliography}</layout>
  </bibliography>
</style>"#
    )
}

const SORT_MACROS: &str = r#"
  <macro name="author-sort"><names variable="author"><name name-as-sort-order="all"/><substitute><names variable="editor"/><text variable="title"/></substitute></names></macro>
  <macro name="year-sort"><date variable="issued"><date-part name="year"/></date></macro>"#;

/// Like APA 7: year collapse, given names with initials for the first name, year suffixes
/// written explicitly (`n.d.-a`), particles never demoted.
fn apa_like() -> String {
    let macros = format!(
        r#"{SORT_MACROS}
  <macro name="date">
    <choose>
      <if variable="issued"><group><date variable="issued"><date-part name="year"/></date><text variable="year-suffix"/></group></if>
      <else><group delimiter="-"><text term="no date" form="short"/><text variable="year-suffix"/></group></else>
    </choose>
  </macro>"#
    );
    style(
        r#"collapse="year" disambiguate-add-givenname="true" disambiguate-add-names="true" disambiguate-add-year-suffix="true" et-al-min="4" et-al-use-first="1" givenname-disambiguation-rule="primary-name-with-initials""#,
        &macros,
        r#"<group delimiter=", ">
          <names variable="author"><name form="short" and="symbol" delimiter=", " initialize-with=". "/><substitute><names variable="editor"/></substitute></names>
          <text macro="date"/>
        </group>"#,
        r#"<group delimiter=" ">
          <names variable="author" suffix="."><name name-as-sort-order="all" and="symbol" delimiter=", " delimiter-precedes-last="always" initialize-with=". "/></names>
          <text macro="date" prefix="(" suffix=")."/>
          <text variable="title" suffix="."/>
        </group>"#,
    )
}

/// Like the Academy of Management Review: year collapse, year suffixes only, the suffix left
/// implicit (on the issued year, or after `n.d.`), an accessed date in the bibliography.
fn amr_like() -> String {
    let macros = format!(
        r#"{SORT_MACROS}
  <macro name="date">
    <choose>
      <if variable="issued"><date variable="issued"><date-part name="year"/></date></if>
      <else><text term="no date" form="short"/></else>
    </choose>
  </macro>"#
    );
    style(
        r#"collapse="year" disambiguate-add-year-suffix="true" et-al-min="6" et-al-use-first="1""#,
        &macros,
        r#"<group delimiter=", ">
          <names variable="author"><name form="short" and="symbol" delimiter=", "/></names>
          <text macro="date"/>
        </group>"#,
        r#"<group delimiter=" ">
          <names variable="author" suffix="."><name name-as-sort-order="all" and="symbol" delimiter=", " initialize-with=". "/></names>
          <text macro="date" suffix="."/>
          <text variable="title" suffix="."/>
          <group delimiter=", "><text variable="URL"/><date variable="accessed"><date-part name="month"/><date-part name="day" prefix=" " suffix=","/><date-part name="year" prefix=" "/></date></group>
        </group>"#,
    )
}

/// Like Chicago 18: the editor stands in for a missing author through a `<names>` inside a
/// `<choose>` inside `<substitute>`, and inherits the name form and the `eds.` label.
fn chicago_like() -> String {
    let macros = format!(
        r#"{SORT_MACROS}
  <macro name="author-bib">
    <names variable="author">
      <name and="text" delimiter-precedes-last="always" name-as-sort-order="first"/>
      <label form="short" prefix=", "/>
      <substitute>
        <choose><if type="book chapter" match="any"><names variable="editor"/></if></choose>
        <text variable="title"/>
      </substitute>
    </names>
  </macro>"#
    );
    style(
        r#"collapse="year" disambiguate-add-givenname="true" disambiguate-add-names="true" disambiguate-add-year-suffix="true" et-al-min="3" et-al-use-first="1" givenname-disambiguation-rule="primary-name""#,
        &macros,
        r#"<group delimiter=" ">
          <names variable="author"><name form="short" and="text" delimiter=", " initialize-with=". "/><substitute><names variable="editor"/></substitute></names>
          <date variable="issued"><date-part name="year"/></date>
        </group>"#,
        r#"<group delimiter=". " suffix=".">
          <text macro="author-bib"/>
          <date variable="issued"><date-part name="year"/></date>
          <text variable="title" font-style="italic"/>
        </group>"#,
    )
}

fn person(family: &str, given: &str) -> serde_json::Value {
    serde_json::json!({"family": family, "given": given})
}

fn article(id: &str, title: &str, author: serde_json::Value, year: i32) -> serde_json::Value {
    serde_json::json!({
        "id": id, "type": "article-journal", "title": title, "author": [author],
        "issued": {"date-parts": [[year]]}, "container-title": "AMJ"
    })
}

/// The probe items: two Smiths with the same surname and year, one author with three papers
/// in a year, a corporate author with two reports, two undated web pages, particles and a
/// French title.
fn probe_items() -> Vec<serde_json::Value> {
    let who = |id: &str, title: &str| {
        serde_json::json!({
            "id": id, "type": "report", "title": title,
            "author": [{"literal": "World Health Organization"}],
            "issued": {"date-parts": [[2015]]}, "publisher": "WHO"
        })
    };
    let web = |id: &str, title: &str| {
        serde_json::json!({
            "id": id, "type": "webpage", "title": title, "author": [person("Brown", "Tom")],
            "URL": format!("https://example.com/{id}"), "accessed": {"date-parts": [[2024, 5, 1]]}
        })
    };
    vec![
        who("who1", "World report on ageing and health"),
        who("who2", "Global tuberculosis report 2015"),
        web("nd1", "About us"),
        web("nd2", "Contact"),
        article("s1", "Alpha paper", person("Smith", "Jane"), 2020),
        article("s2", "Beta paper", person("Smith", "Jane"), 2020),
        article("s3", "Gamma paper", person("Smith", "Jane"), 2020),
        article("s4", "Earlier paper", person("Smith", "Jane"), 2018),
        article("as", "Different Smith", person("Smith", "Adam"), 2020),
        serde_json::json!({
            "id": "three", "type": "article-journal", "title": "Three authors and a hyphen",
            "author": [person("Sartre", "Jean-Paul"), person("van der Berg", "Anna"),
                       {"family": "Gaulle", "given": "Charles", "non-dropping-particle": "de"}],
            "issued": {"date-parts": [[2005]]}
        }),
        serde_json::json!({
            "id": "edbook", "type": "book", "title": "Handbook of organization studies",
            "editor": [person("Clegg", "Stewart R."), person("Hardy", "Cynthia"), person("Nord", "Walter R.")],
            "issued": {"date-parts": [[1996]]}
        }),
        serde_json::json!({
            "id": "fr", "type": "book", "title": "La distinction : critique sociale du jugement",
            "language": "fr", "author": [person("Bourdieu", "Pierre")], "issued": {"date-parts": [[1979]]}
        }),
    ]
}

fn cites(ids: &[&str]) -> Vec<CslCiteRef> {
    ids.iter()
        .map(|id| CslCiteRef {
            id: (*id).into(),
            ..Default::default()
        })
        .collect()
}

struct Out {
    cites: Vec<String>,
    bib: Vec<(String, String)>,
}

impl Out {
    fn bib(&self, id: &str) -> &str {
        &self.bib.iter().find(|(k, _)| k == id).unwrap().1
    }
}

fn run(style_xml: String, items: Vec<serde_json::Value>, clusters: &[&[&str]]) -> Out {
    let out = render_csl_items(&CslRenderRequest {
        style_xml,
        items,
        clusters: clusters.iter().map(|c| cites(c)).collect(),
        bibliography: true,
        ..Default::default()
    })
    .unwrap();
    Out {
        cites: out.citations.into_iter().map(|c| c.text).collect(),
        bib: out
            .bibliography
            .into_iter()
            .map(|e| (e.id, e.text))
            .collect(),
    }
}

fn subset(ids: &[&str]) -> Vec<serde_json::Value> {
    probe_items()
        .into_iter()
        .filter(|i| ids.contains(&i["id"].as_str().unwrap()))
        .collect()
}

#[test]
fn same_surname_and_year_get_initials_in_citations_only() {
    let out = run(apa_like(), subset(&["s1", "as"]), &[&["as", "s1"]]);
    assert_eq!(out.cites, ["(A. Smith, 2020; J. Smith, 2020)"]);
    // The bibliography keeps its own name form; nothing is added but year suffixes.
    assert_eq!(out.bib("as"), "Smith, A. (2020). Different Smith.");
    assert_eq!(out.bib("s1"), "Smith, J. (2020). Alpha paper.");

    // Chicago-like (primary-name, initials allowed): the same, never a year suffix.
    let out = run(chicago_like(), subset(&["s1", "as"]), &[&["as", "s1"]]);
    assert_eq!(out.cites, ["(A. Smith 2020; J. Smith 2020)"]);
}

#[test]
fn year_suffixes_go_to_one_person_and_follow_the_bibliography() {
    let out = run(
        apa_like(),
        probe_items(),
        &[
            &["s4", "s1", "s2", "s3"],
            &["as", "s1"],
            &["s4", "as", "s2"],
        ],
    );
    assert_eq!(
        out.cites,
        [
            "(J. Smith, 2018, 2020a, 2020b, 2020c)",
            "(A. Smith, 2020; J. Smith, 2020a)",
            "(A. Smith, 2020; J. Smith, 2018, 2020b)",
        ]
    );
    assert_eq!(out.bib("as"), "Smith, A. (2020). Different Smith.");
    assert_eq!(out.bib("s1"), "Smith, J. (2020a). Alpha paper.");
    assert_eq!(out.bib("s3"), "Smith, J. (2020c). Gamma paper.");

    // Suffixes follow the bibliography (sorted by title here), not the order of citation.
    let out = run(apa_like(), subset(&["who1", "who2"]), &[&["who1", "who2"]]);
    assert_eq!(out.cites, ["(World Health Organization, 2015a, 2015b)"]);
    assert_eq!(
        out.bib[0].1,
        "World Health Organization. (2015a). Global tuberculosis report 2015."
    );
    assert_eq!(
        out.bib[1].1,
        "World Health Organization. (2015b). World report on ageing and health."
    );

    // Without given-name disambiguation (AMR), the two Smiths share one series of suffixes.
    let out = run(amr_like(), subset(&["s1", "as"]), &[&["as", "s1"]]);
    assert_eq!(out.cites, ["(Smith, 2020a, 2020b)"]);
}

#[test]
fn undated_items_by_one_author_collapse_with_suffixes() {
    let out = run(apa_like(), subset(&["nd1", "nd2"]), &[&["nd1", "nd2"]]);
    assert_eq!(out.cites, ["(Brown, n.d.-a, n.d.-b)"]);
    assert_eq!(out.bib("nd1"), "Brown, T. (n.d.-a). About us.");

    // An implicit suffix goes after `n.d.`, never on the accessed date.
    let out = run(amr_like(), subset(&["nd1", "nd2"]), &[&["nd1", "nd2"]]);
    assert_eq!(out.cites, ["(Brown, n.d.a, n.d.b)"]);
    assert_eq!(
        out.bib("nd1"),
        "Brown, T. n.d.a. About us. https://example.com/nd1, May 1, 2024"
    );
}

#[test]
fn editors_in_a_substitute_inside_choose_keep_their_form_and_label() {
    let out = run(chicago_like(), subset(&["edbook"]), &[&["edbook"]]);
    assert_eq!(out.cites, ["(Clegg et al. 1996)"]);
    assert_eq!(
        out.bib("edbook"),
        "Clegg, Stewart R., Cynthia Hardy, and Walter R. Nord, eds. 1996. Handbook of organization studies."
    );
}

#[test]
fn particles_typed_in_the_family_name_are_not_demoted() {
    let out = run(amr_like(), subset(&["three"]), &[&["three"]]);
    assert_eq!(out.cites, ["(Sartre, van der Berg, & de Gaulle, 2005)"]);
    assert_eq!(
        out.bib("three"),
        "Sartre, J.-P., van der Berg, A., & de Gaulle, C. 2005. Three authors and a hyphen."
    );
}

#[test]
fn year_suffix_ranges_require_consecutive_suffixes_and_break_on_locators() {
    let style_xml = style(
        r#"collapse="year-suffix-ranged" disambiguate-add-year-suffix="true" year-suffix-delimiter=",""#,
        SORT_MACROS,
        r#"<group delimiter=", ">
          <group delimiter=" ">
            <names variable="author"><name form="short"/></names>
            <date variable="issued"><date-part name="year"/></date>
          </group>
          <group delimiter=" "><label variable="locator" form="short"/><text variable="locator"/></group>
        </group>"#,
        r#"<text variable="title"/>"#,
    );
    let mut located = cites(&["s1", "s2", "s3"]);
    located[1].locator = Some("105".into());
    let out = render_csl_items(&CslRenderRequest {
        style_xml,
        items: probe_items(),
        clusters: vec![
            cites(&["s1", "s2", "s3"]),
            cites(&["s1", "s3"]),
            cites(&["s1", "s2"]),
            located,
        ],
        ..Default::default()
    })
    .unwrap();
    assert_eq!(
        out.citations
            .into_iter()
            .map(|cite| cite.text)
            .collect::<Vec<_>>(),
        [
            "(Smith 2020a–c)",
            "(Smith 2020a,c)",
            "(Smith 2020a,b)",
            "(Smith 2020a, 2020b, p. 105, 2020c)",
        ]
    );
}

#[test]
fn french_titles_keep_their_spacing_and_double_spaces_collapse() {
    let out = run(apa_like(), subset(&["fr"]), &[&["fr"]]);
    assert_eq!(
        out.bib("fr"),
        "Bourdieu, P. (1979). La distinction : critique sociale du jugement."
    );
    // An English item in the same render still loses a stray space before a colon.
    let mut en = article("en", "Firms : a review", person("Coase", "Ronald"), 1937);
    en["language"] = "en".into();
    let out = run(apa_like(), vec![en], &[&["en"]]);
    assert_eq!(out.bib("en"), "Coase, R. (1937). Firms: a review.");

    // Two spaced affixes around an empty part leave one space.
    let s = style(
        "",
        SORT_MACROS,
        r#"<text variable="title"/>"#,
        r#"<text variable="title" suffix=". "/><text variable="number"/><text value="Available" prefix=" "/>"#,
    );
    let out = run(s, subset(&["who1"]), &[&["who1"]]);
    assert_eq!(
        out.bib("who1"),
        "World report on ageing and health. Available"
    );
}

#[test]
fn by_cite_expands_both_names_in_an_ambiguous_cite() {
    // Like Elsevier Harvard: `disambiguate-add-givenname` with the default `by-cite` rule and
    // an explicit `cite-group-delimiter`.
    let s = style(
        r#"collapse="year" cite-group-delimiter=", " disambiguate-add-givenname="true" disambiguate-add-year-suffix="true""#,
        SORT_MACROS,
        r#"<group delimiter=", ">
          <names variable="author"><name form="short" and="text" initialize-with=". "/></names>
          <date variable="issued"><date-part name="year"/></date>
        </group>"#,
        r#"<text variable="title"/>"#,
    );
    let out = run(s.clone(), subset(&["s1", "as"]), &[&["as", "s1"]]);
    assert_eq!(out.cites, ["(A. Smith, 2020; J. Smith, 2020)"]);
    // An author group that follows a one-cite group is set off by the layout delimiter.
    let out = run(s, subset(&["s1", "s2", "three"]), &[&["three", "s1", "s2"]]);
    assert_eq!(
        out.cites,
        ["(Sartre, van der Berg, and de Gaulle, 2005; Smith, 2020a, 2020b)"]
    );
}
