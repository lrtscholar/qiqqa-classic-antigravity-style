//! Regression corpus for text case and punctuation, one case per problem seen with the
//! official Chicago (author-date and notes), MLA, APSA, Elsevier Harvard and NLM styles. The
//! styles are minimal ones written for these tests; each copies only the structure that
//! triggered the problem (a quoted title in title case followed by a period, a year-collapsing
//! citation, a `<names>` with no `<name>`, and so on).

use super::*;

fn style_with(
    locale: &str,
    macros: &str,
    cite_attrs: &str,
    citation: &str,
    bib_sort: &str,
    bibliography: &str,
) -> String {
    format!(
        r#"<?xml version="1.0" encoding="utf-8"?>
<style xmlns="http://purl.org/net/xbiblio/csl" class="in-text" version="1.0" default-locale="{locale}">
  <info><title>Title test</title><id>http://folio-studio.local/styles/title-test</id><updated>2026-01-01T00:00:00+00:00</updated></info>
  {macros}
  <citation {cite_attrs}><layout prefix="(" suffix=")" delimiter="; ">{citation}</layout></citation>
  <bibliography>{bib_sort}<layout>{bibliography}</layout></bibliography>
</style>"#
    )
}

/// Chicago and MLA: quoted title in title case with a closing period, italic container title
/// in title case.
const CHICAGO_LIKE: &str = r#"<group delimiter=" ">
  <text variable="title" text-case="title" quotes="true" suffix="."/>
  <text variable="container-title" text-case="title" font-style="italic"/>
</group>"#;

const AUTHOR_CITE: &str = r#"<names variable="author"><name form="short"/></names>"#;

fn run(style_xml: String, items: Vec<serde_json::Value>) -> CslRenderOutput {
    render_csl_items(&CslRenderRequest {
        style_xml,
        items,
        bibliography: true,
        ..Default::default()
    })
    .unwrap()
}

fn item(i: usize, title: &str) -> serde_json::Value {
    serde_json::json!({
        "id": format!("i{i}"), "type": "article-journal", "title": title,
        "container-title": "journal of tests",
        "author": [{"family": "Smith", "given": "Adam"}], "issued": {"date-parts": [[2020]]}
    })
}

/// Renders each title through the Chicago-like layout and returns (text, html) per title.
fn titles(list: &[&str]) -> Vec<(String, String)> {
    let items = list.iter().enumerate().map(|(i, t)| item(i, t)).collect();
    let out = run(
        style_with("en-US", "", "", AUTHOR_CITE, "", CHICAGO_LIKE),
        items,
    );
    out.bibliography
        .into_iter()
        .map(|e| (e.text, e.html))
        .collect()
}

#[track_caller]
fn check(cases: &[(&str, &str)]) {
    let inputs: Vec<&str> = cases.iter().map(|c| c.0).collect();
    let got = titles(&inputs);
    for ((input, want), (text, html)) in cases.iter().zip(&got) {
        assert_eq!(
            text,
            &format!("“{want}” Journal of Tests"),
            "input {input:?}; html {html}"
        );
    }
}

#[test]
fn acronyms_and_inner_capitals_survive_at_the_end_of_a_title() {
    check(&[
        (
            "Firms' strategies in the NHS",
            "Firms' Strategies in the NHS.",
        ),
        ("R&D spending at IBM", "R&D Spending at IBM."),
        ("Trade policy in the U.S.", "Trade Policy in the U.S."),
        (
            "eBay, McDonald's and the NHS",
            "eBay, McDonald's and the NHS.",
        ),
        (
            "Teaching OR in the U.S.: mRNA, iPhone, COVID-19 and AT&T in the NHS",
            "Teaching OR in the U.S.: mRNA, iPhone, COVID-19 and AT&T in the NHS.",
        ),
        ("Smith versus the NHS", "Smith versus the NHS."),
        ("Don't fear the NHS", "Don't Fear the NHS."),
        (
            "mRNA vaccines and the iPhone",
            "mRNA Vaccines and the iPhone.",
        ),
        // A lone acronym is not a title written in capitals.
        ("NHS", "NHS."),
        // A title written all in capitals is recased.
        ("THE ROLE OF THE FIRM", "The Role of the Firm."),
    ]);
}

#[test]
fn stop_words_follow_csl_and_the_longer_preposition_list() {
    check(&[
        (
            "Strategy: an introduction to the field",
            "Strategy: An Introduction to the Field.",
        ),
        ("A study of IBM: the end", "A Study of IBM: The End."),
        (
            "a study:the second topic to",
            "A Study:The Second Topic To.",
        ),
        (
            "how THE iPhone AND IBM moved to",
            "How the iPhone and IBM Moved To.",
        ),
        ("What it is for", "What It Is For."),
        (
            "Firms vs. markets in the U.S.",
            "Firms vs. Markets in the U.S.",
        ),
        ("Smith v. Jones and the law", "Smith v. Jones and the Law."),
        (
            "A question about IBM between firms",
            "A Question about IBM between Firms.",
        ),
        ("Firms through time", "Firms through Time."),
        (
            "Vitamin A and type V collagen",
            "Vitamin A and Type V Collagen.",
        ),
        ("Past, Present, And Future", "Past, Present, and Future."),
    ]);
}

#[test]
fn hyphenated_compounds_abbreviations_and_addresses() {
    check(&[
        (
            "self-organizing teams in the twenty-first century",
            "Self-Organizing Teams in the Twenty-First Century.",
        ),
        ("out-of-pocket costs", "Out-of-Pocket Costs."),
        ("costs of a run-in", "Costs of a Run-In."),
        ("Replication of Smith et al.", "Replication of Smith et al."),
        ("Stocks, bonds, etc.", "Stocks, Bonds, etc."),
        ("Cash flow, i.e., money", "Cash Flow, i.e., Money."),
        ("Notes on www.example.com", "Notes on www.example.com."),
        ("See doi:10.1000/xyz.", "See doi:10.1000/xyz."),
    ]);
}

#[test]
fn titles_ending_in_punctuation_meet_the_style_period_once() {
    check(&[
        ("Is strategy dead?", "Is Strategy Dead?"),
        (
            "Ends with a question about IBM?",
            "Ends with a Question about IBM?",
        ),
        ("Why now?!", "Why Now?!"),
        ("Mergers at Acme Inc.", "Mergers at Acme Inc."),
        ("Ellipsis at end...", "Ellipsis at End..."),
        ("Colon at end:", "Colon at End."),
    ]);
}

#[test]
fn rich_text_anywhere_in_a_title() {
    let cases = [
        (
            "<i>Escherichia coli</i> growth in the NHS",
            "<i>Escherichia Coli</i> Growth in the NHS.",
        ),
        (
            "growth of <i>E. coli</i> in water",
            "Growth of <i>E. Coli</i> in Water.",
        ),
        ("a study of <i>the firm</i>", "A Study of <i>the Firm</i>."),
        (
            "<b>bold</b> start and <b>end</b>",
            "<b>Bold</b> Start and <b>End</b>.",
        ),
        ("H<sub>2</sub>O in the NHS", "H<sub>2</sub>O in the NHS."),
        ("the x<sup>2</sup> test", "The X<sup>2</sup> Test."),
        (
            "missions of <sc>nasa</sc>",
            "Missions of <span class=\"csl-sc\">nasa</span>.",
        ),
        (
            r#"the <span class="nocase">iPhone and eBay</span> effect"#,
            "The iPhone and eBay Effect.",
        ),
    ];
    let inputs: Vec<&str> = cases.iter().map(|c| c.0).collect();
    let got = titles(&inputs);
    for ((input, want), (_, html)) in cases.iter().zip(&got) {
        assert!(
            html.contains(&format!("“{want}”")),
            "input {input:?}: {html}"
        );
    }
}

#[test]
fn inner_quotes_become_single_curly_quotes() {
    check(&[(r#"The "real" NHS and IBM"#, "The ‘Real’ NHS and IBM.")]);
}

#[test]
fn title_case_skips_items_in_other_languages_even_in_a_shared_cluster() {
    let cite = r#"<text variable="title" text-case="title"/>"#;
    let s = style_with("en-US", "", "", cite, "", CHICAGO_LIKE);
    let mut de = item(0, "die theorie der unternehmung");
    de["language"] = "de-DE".into();
    let en = item(1, "the theory of the firm");
    let out = render_csl_items(&CslRenderRequest {
        style_xml: s,
        items: vec![de, en],
        clusters: vec![vec![
            CslCiteRef {
                id: "i0".into(),
                ..Default::default()
            },
            CslCiteRef {
                id: "i1".into(),
                ..Default::default()
            },
        ]],
        bibliography: true,
        ..Default::default()
    })
    .unwrap();
    assert_eq!(
        out.citations[0].text,
        "(die theorie der unternehmung; The Theory of the Firm)"
    );
    assert!(
        out.bibliography[0]
            .text
            .starts_with("“die theorie der unternehmung.”")
    );
    // A style in another language leaves items without a language alone.
    let s = style_with("de-DE", "", "", AUTHOR_CITE, "", CHICAGO_LIKE);
    let out = run(s, vec![item(0, "the theory of the firm")]);
    assert!(
        out.bibliography[0].text.contains("the theory of the firm"),
        "{}",
        out.bibliography[0].text
    );
}

#[test]
fn equal_titles_keep_their_languages_when_cites_are_sorted() {
    let style_xml = r#"
<style xmlns="http://purl.org/net/xbiblio/csl" class="in-text" version="1.0">
  <info><title>Mixed title languages</title><id>http://folio-studio.local/styles/mixed-titles</id><updated>2026-01-01T00:00:00Z</updated></info>
  <citation>
    <sort><key variable="issued"/></sort>
    <layout prefix="(" suffix=")" delimiter="; ">
      <group delimiter=", ">
        <text variable="title" text-case="title"/>
        <date variable="issued"><date-part name="year"/></date>
      </group>
    </layout>
  </citation>
</style>"#.into();
    let title = "a common phrase and";
    let mut french = item(0, title);
    french["issued"] = serde_json::json!({"date-parts": [[2021]]});
    french["language"] = "fr-FR".into();
    let mut english = item(1, title);
    english["language"] = "en-US".into();
    let out = render_csl_items(&CslRenderRequest {
        style_xml,
        items: vec![french, english],
        clusters: vec![
            ["missing", "i0", "i1"]
                .map(|id| CslCiteRef {
                    id: id.into(),
                    ..Default::default()
                })
                .into(),
        ],
        bibliography: true,
        ..Default::default()
    })
    .unwrap();
    assert_eq!(out.missing_ids, ["missing"]);
    assert_eq!(
        out.citations[0].text,
        "(A Common Phrase And, 2020; a common phrase and, 2021)"
    );
}

fn render_title_year_pair(items: [serde_json::Value; 2]) -> CslRenderOutput {
    let names_and_date = r#"<group delimiter=" ">
      <names variable="author"><name form="short"/>
        <substitute><text variable="title" text-case="title"/></substitute>
      </names>
      <date variable="issued"><date-part name="year"/></date>
    </group>"#;
    let style_xml = style_with(
        "en-US",
        "",
        r#"collapse="year" disambiguate-add-year-suffix="true""#,
        names_and_date,
        "",
        names_and_date,
    );
    let cluster = items
        .iter()
        .map(|item| CslCiteRef {
            id: item["id"].as_str().unwrap().into(),
            ..Default::default()
        })
        .collect();
    render_csl_items(&CslRenderRequest {
        style_xml,
        items: items.into(),
        clusters: vec![cluster],
        bibliography: true,
        ..Default::default()
    })
    .unwrap()
}

fn title_only(id: &str, title: &str, language: &str, year: i32) -> serde_json::Value {
    serde_json::json!({
        "id": id, "type": "book", "title": title,
        "language": language, "issued": {"date-parts": [[year]]}
    })
}

#[test]
fn year_collapse_compares_the_cased_substituted_titles() {
    let english = title_only("en", "a common phrase and", "en-US", 2021);
    let french = title_only("fr", "a common phrase and", "fr-FR", 2020);
    let out = render_title_year_pair([english.clone(), french]);
    assert_eq!(
        out.citations[0].text,
        "(A Common Phrase And 2021; a common phrase and 2020)"
    );

    let french = title_only("fr", "A <i>Common</i> Phrase And", "fr-FR", 2020);
    let out = render_title_year_pair([english, french]);
    assert_eq!(out.citations[0].text, "(A Common Phrase And 2021, 2020)");
}

#[test]
fn ambiguous_substituted_titles_are_compared_after_casing() {
    let out = render_title_year_pair([
        title_only("a", "a common phrase and", "en-US", 2021),
        title_only("b", "A Common Phrase And", "en-US", 2021),
    ]);
    assert_eq!(out.citations[0].text, "(A Common Phrase And 2021a, 2021b)");
    assert_eq!(out.bibliography[0].text, "A Common Phrase And 2021a");
    assert_eq!(out.bibliography[1].text, "A Common Phrase And 2021b");

    let distinct = render_title_year_pair([
        title_only("a", "a common phrase and", "en-US", 2021),
        title_only("b", "a common phrase and", "fr-FR", 2021),
    ]);
    assert_eq!(
        distinct.citations[0].text,
        "(A Common Phrase And 2021; a common phrase and 2021)"
    );
}

#[test]
fn nocase_has_no_appearance_in_citation_ambiguity() {
    let out = render_title_year_pair([
        title_only(
            "a",
            r#"a common <span class="nocase">Phrase</span> and"#,
            "en-US",
            2021,
        ),
        title_only("b", "A Common Phrase And", "en-US", 2021),
    ]);
    assert_eq!(out.citations[0].text, "(A Common Phrase And 2021a, 2021b)");
    assert_eq!(out.bibliography[0].text, "A Common Phrase And 2021a");
    assert_eq!(out.bibliography[1].text, "A Common Phrase And 2021b");
}

#[test]
fn citation_ambiguity_compares_visible_rich_text_styles() {
    let italics = title_only(
        "a",
        r#"a common <span class="nocase"><i>Phrase</i></span> and"#,
        "en-US",
        2021,
    );
    let same = render_title_year_pair([
        italics.clone(),
        title_only("b", "A Common <i>Phrase</i> And", "en-US", 2021),
    ]);
    assert_eq!(same.citations[0].text, "(A Common Phrase And 2021a, 2021b)");
    assert_eq!(
        same.bibliography[0].html,
        "A Common <i>Phrase</i> And 2021a"
    );
    assert_eq!(
        same.bibliography[1].html,
        "A Common <i>Phrase</i> And 2021b"
    );

    let distinct = render_title_year_pair([
        italics,
        title_only("b", "A Common Phrase And", "en-US", 2021),
    ]);
    assert_eq!(
        distinct.bibliography[0].html,
        "A Common <i>Phrase</i> And 2021"
    );
    assert_eq!(distinct.bibliography[1].html, "A Common Phrase And 2021");
}

#[test]
fn engine_cased_terms_and_groups_still_behave() {
    // NLM: a group whose only variable is empty is left out even though it holds a cased
    // value; the "In" term keeps its capital.
    let bib = r#"<group delimiter=". ">
      <text variable="title" text-case="capitalize-first"/>
      <group delimiter=": ">
        <text value="located at" text-case="capitalize-first"/>
        <text variable="archive"/>
      </group>
      <group delimiter=" ">
        <text term="in" text-case="capitalize-first"/>
        <text variable="container-title" text-case="title"/>
      </group>
    </group>"#;
    let out = run(
        style_with("en-US", "", "", AUTHOR_CITE, "", bib),
        vec![item(0, "one of <i>two</i>")],
    );
    assert_eq!(out.bibliography[0].text, "One of two. In Journal of Tests");
}

#[test]
fn sorting_by_a_cased_macro_is_not_moved_by_markers() {
    // Chicago: works without authors sort by their title, which the author macro substitutes
    // in title case.
    let macros = r#"<macro name="author">
      <names variable="author"><name/><substitute><text variable="title" text-case="title"/></substitute></names>
    </macro>"#;
    let s = style_with(
        "en-US",
        macros,
        "",
        AUTHOR_CITE,
        r#"<sort><key macro="author"/></sort>"#,
        r#"<text macro="author"/>"#,
    );
    let mut b = item(0, "bananas of the world");
    b.as_object_mut().unwrap().remove("author");
    let mut z = item(1, "zebras");
    z.as_object_mut().unwrap().remove("author");
    let mut m = item(2, "x");
    m["author"] = serde_json::json!([{"family": "Miller", "given": "Ann"}]);
    let out = run(s, vec![z, m, b]);
    let order: Vec<&str> = out.bibliography.iter().map(|e| e.text.as_str()).collect();
    assert_eq!(order, ["Bananas of the World", "Ann Miller", "Zebras"]);
}

#[test]
fn spaces_before_colons_and_period_inside_closing_quotes() {
    // Chicago author-date with no issue: "9 : 5–6"; Chicago notes short form: "“Title”.".
    let bib = r#"<group delimiter=" ">
      <text variable="volume"/>
      <text variable="issue" prefix="(" suffix=")"/>
      <text variable="page" prefix=": "/>
    </group>"#;
    let cite = r#"<group delimiter=", " suffix=".">
      <names variable="author"><name form="short"/></names>
      <text variable="title" text-case="title" quotes="true"/>
    </group>"#;
    let mut it = item(0, "second of two");
    it["volume"] = "9".into();
    it["page"] = "5-6".into();
    let out = run(style_with("en-US", "", "", cite, "", bib), vec![it.clone()]);
    assert_eq!(out.bibliography[0].text, "9: 5–6");
    assert_eq!(out.citations[0].text, "(Smith, “Second of Two.”)");
    // A style whose locale keeps punctuation outside quotation marks.
    let outside = r#"<locale><style-options punctuation-in-quote="false"/></locale>"#;
    let out = run(style_with("en-US", outside, "", cite, "", bib), vec![it]);
    assert_eq!(out.citations[0].text, "(Smith, “Second of Two”.)");
}

#[test]
fn year_collapse_uses_the_layout_delimiter_between_authors() {
    // Elsevier Harvard: collapse="year" with cite-group-delimiter=", ".
    let cite = r#"<group delimiter=", ">
      <names variable="author"><name form="short"/></names>
      <date variable="issued"><date-part name="year"/></date>
    </group>"#;
    let s = style_with(
        "en-US",
        "",
        r#"collapse="year" cite-group-delimiter=", ""#,
        cite,
        "",
        r#"<text variable="title"/>"#,
    );
    let person = |id: &str, family: &str, year: i64| {
        serde_json::json!({"id": id, "type": "book", "title": id,
            "author": [{"family": family, "given": "A."}], "issued": {"date-parts": [[year]]}})
    };
    let items = vec![
        person("a", "Ames", 2013),
        person("r", "Roe", 2001),
        person("s1", "Shaw", 2001),
        person("s2", "Shaw", 2002),
    ];
    let refs = |ids: &[&str]| -> Vec<CslCiteRef> {
        ids.iter()
            .map(|id| CslCiteRef {
                id: (*id).into(),
                ..Default::default()
            })
            .collect()
    };
    let out = render_csl_items(&CslRenderRequest {
        style_xml: s,
        items,
        clusters: vec![
            refs(&["a", "r"]),
            refs(&["r", "s1", "s2"]),
            refs(&["s1", "s2", "a"]),
        ],
        bibliography: false,
        ..Default::default()
    })
    .unwrap();
    let texts: Vec<&str> = out.citations.iter().map(|c| c.text.as_str()).collect();
    assert_eq!(
        texts,
        [
            "(Ames, 2013; Roe, 2001)",
            "(Roe, 2001; Shaw, 2001, 2002)",
            "(Shaw, 2001, 2002; Ames, 2013)"
        ]
    );
}

#[test]
fn names_without_a_name_child_still_list_the_authors() {
    // NLM / Vancouver: `<names variable="author">` with only a label and a substitute.
    let macros = r#"<macro name="author">
      <names variable="author">
        <label prefix=", "/>
        <substitute><names variable="editor"/></substitute>
      </names>
    </macro>"#;
    let s = style_with(
        "en-US",
        macros,
        "",
        AUTHOR_CITE,
        "",
        r#"<group delimiter=". "><text macro="author"/><text variable="title"/></group>"#,
    );
    let mut edited = item(1, "Two");
    edited.as_object_mut().unwrap().remove("author");
    edited["editor"] = serde_json::json!([{"family": "Ed", "given": "Anna"}]);
    let out = run(s, vec![item(0, "One"), edited]);
    assert!(
        out.bibliography[0].text.starts_with("Adam Smith. One")
            || out.bibliography[0].text.starts_with("Smith"),
        "{}",
        out.bibliography[0].text
    );
    assert!(
        out.bibliography[1].text.contains("Ed"),
        "{}",
        out.bibliography[1].text
    );
}
