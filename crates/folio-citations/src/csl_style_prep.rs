//! Rewrites a parsed CSL style before hayagriva renders it, to work around engine behaviour
//! that cannot be corrected after rendering.
//!
//! - **Text case.** hayagriva cases text piece by piece as it is pushed, so it cannot see a
//!   field as a whole (`Smith versus the NHS` comes out as `Smith Versus the Nhs`), and it
//!   reads rich-text marks as letters. Every `<text>` with a `text-case` is turned into a call
//!   of a generated macro whose single `<text>` carries no case and is wrapped in a pair of
//!   invisible markers (see `csl_case::marker_pair`). The outer call keeps the affixes,
//!   quotes, formatting and display, so prefixes, suffixes and quotation marks stay outside
//!   the markers and are never cased. Terms and fixed values keep the engine's case: they are
//!   short plain strings, and a macro call in their place would change when a `<group>` is
//!   left out. After rendering, `csl_case::apply_marked` cases each
//!   marked span as a whole, following CSL 1.0.2, and removes the markers. The markers are
//!   Unicode tag characters, which collation ignores, so sorting by a macro is unchanged.
//! - **Names without `<name>`.** hayagriva 0.10 drops every name of a `<names>` element that
//!   has no `<name>` child (the NLM and Vancouver styles' `author` macro). Such an element
//!   gets an empty `<name/>`, which inherits all name options, as the CSL specification says
//!   an absent one does. A `<names>` inside `<substitute>` is left alone: it inherits the
//!   options of the `<name>` it substitutes for.

use hayagriva::citationberg::taxonomy::{StandardVariable, Variable};
use hayagriva::citationberg::{
    Affixes, CslMacro, IndependentStyle, LayoutRenderingElement, Name, NamesChild, Text, TextTarget,
};

use crate::csl_case::{TextCase, marker_pair};

/// Prefix of the macros added for text case; no real style uses it.
const MACRO_PREFIX: &str = "__folio-case-";

fn case_of(c: hayagriva::citationberg::TextCase) -> TextCase {
    use hayagriva::citationberg::TextCase as C;
    match c {
        C::Lowercase => TextCase::Lower,
        C::Uppercase => TextCase::Upper,
        C::CapitalizeFirst => TextCase::CapitalizeFirst,
        C::CapitalizeAll => TextCase::CapitalizeAll,
        C::SentenceCase => TextCase::Sentence,
        C::TitleCase => TextCase::Title,
    }
}

/// Texts whose case stays with the engine: terms and fixed values (short plain strings; a
/// macro call in their place would count as a variable and keep a `<group>` that should be
/// left out), and the variables hayagriva turns into links.
fn engine_cased(t: &Text) -> bool {
    matches!(
        t.target,
        TextTarget::Term { .. }
            | TextTarget::Value { .. }
            | TextTarget::Variable {
                var: Variable::Standard(
                    StandardVariable::URL
                        | StandardVariable::DOI
                        | StandardVariable::PMID
                        | StandardVariable::PMCID
                ),
                ..
            }
    )
}

struct Prep {
    macros: Vec<CslMacro>,
}

impl Prep {
    fn text(&mut self, t: &mut Text) {
        let Some(case) = t.text_case.filter(|_| !engine_cased(t)) else {
            return;
        };
        let n = self.macros.len();
        let (open, close) = marker_pair(n, case_of(case));
        let inner = Text {
            target: t.target.clone(),
            formatting: Default::default(),
            affixes: Affixes {
                prefix: Some(open.to_string()),
                suffix: Some(close.to_string()),
            },
            display: None,
            quotes: false,
            strip_periods: t.strip_periods,
            text_case: None,
        };
        let name = format!("{MACRO_PREFIX}{n}");
        self.macros.push(CslMacro {
            name: name.clone(),
            children: vec![LayoutRenderingElement::Text(inner)],
        });
        t.target = TextTarget::Macro { name };
        t.strip_periods = false;
        t.text_case = None;
    }

    fn elements(&mut self, els: &mut [LayoutRenderingElement], in_substitute: bool) {
        for el in els {
            match el {
                LayoutRenderingElement::Text(t) => self.text(t),
                LayoutRenderingElement::Group(g) => self.elements(&mut g.children, in_substitute),
                LayoutRenderingElement::Choose(c) => {
                    self.elements(&mut c.if_.children, in_substitute);
                    for b in &mut c.else_if {
                        self.elements(&mut b.children, in_substitute);
                    }
                    if let Some(e) = &mut c.otherwise {
                        self.elements(&mut e.children, in_substitute);
                    }
                }
                LayoutRenderingElement::Names(n) => {
                    let has_name = n.children.iter().any(|c| matches!(c, NamesChild::Name(_)));
                    if !has_name && !in_substitute {
                        n.children.insert(0, NamesChild::Name(Name::default()));
                    }
                    for c in &mut n.children {
                        if let NamesChild::Substitute(s) = c {
                            self.elements(&mut s.children, true);
                        }
                    }
                }
                LayoutRenderingElement::Date(_)
                | LayoutRenderingElement::Number(_)
                | LayoutRenderingElement::Label(_) => {}
            }
        }
    }
}

/// Applies both rewrites to a parsed independent style.
pub(crate) fn prepare(style: &mut IndependentStyle) {
    let mut prep = Prep { macros: Vec::new() };
    for m in &mut style.macros {
        prep.elements(&mut m.children, false);
    }
    prep.elements(&mut style.citation.layout.elements, false);
    if let Some(b) = &mut style.bibliography {
        prep.elements(&mut b.layout.elements, false);
    }
    style.macros.append(&mut prep.macros);
}

#[cfg(test)]
mod tests {
    use super::*;

    const STYLE: &str = r#"<?xml version="1.0" encoding="utf-8"?>
<style xmlns="http://purl.org/net/xbiblio/csl" class="in-text" version="1.0">
  <info><title>Prep test</title><id>prep-test</id><updated>2026-01-01T00:00:00+00:00</updated></info>
  <macro name="author">
    <names variable="author">
      <substitute><names variable="editor"/><text variable="title" text-case="title"/></substitute>
    </names>
  </macro>
  <citation><layout><text macro="author"/></layout></citation>
  <bibliography><layout>
    <text variable="title" text-case="title" quotes="true" prefix="In " suffix="." font-style="italic" strip-periods="true"/>
    <text variable="DOI" text-case="lowercase"/>
    <text term="in" text-case="capitalize-first"/>
  </layout></bibliography>
</style>"#;

    #[test]
    fn text_case_moves_into_marked_macros() {
        let mut style = IndependentStyle::from_xml(STYLE).unwrap();
        prepare(&mut style);
        let bib = &style.bibliography.as_ref().unwrap().layout.elements;
        let LayoutRenderingElement::Text(outer) = &bib[0] else {
            panic!("text expected")
        };
        assert_eq!(outer.text_case, None);
        assert!(outer.quotes);
        assert!(!outer.strip_periods);
        assert_eq!(outer.affixes.prefix.as_deref(), Some("In "));
        let TextTarget::Macro { name } = &outer.target else {
            panic!("macro call expected")
        };
        let m = style.macros.iter().find(|m| &m.name == name).unwrap();
        let LayoutRenderingElement::Text(inner) = &m.children[0] else {
            panic!("text expected")
        };
        assert!(inner.strip_periods);
        assert_eq!(inner.text_case, None);
        assert!(!inner.quotes);
        // The DOI and the term keep the engine's case handling.
        let LayoutRenderingElement::Text(doi) = &bib[1] else {
            panic!("text expected")
        };
        assert!(doi.text_case.is_some());
        let LayoutRenderingElement::Text(term) = &bib[2] else {
            panic!("text expected")
        };
        assert!(term.text_case.is_some());
        // Two cased texts (the title in the bibliography and the one in the substitute).
        assert_eq!(
            style
                .macros
                .iter()
                .filter(|m| m.name.starts_with(MACRO_PREFIX))
                .count(),
            2
        );
    }

    #[test]
    fn names_without_name_get_one_outside_substitute() {
        let mut style = IndependentStyle::from_xml(STYLE).unwrap();
        prepare(&mut style);
        let LayoutRenderingElement::Names(n) = &style.macros[0].children[0] else {
            panic!("names expected")
        };
        assert!(matches!(n.children[0], NamesChild::Name(_)));
        let Some(NamesChild::Substitute(s)) = n.children.last() else {
            panic!("substitute expected")
        };
        let LayoutRenderingElement::Names(inner) = &s.children[0] else {
            panic!("names expected")
        };
        assert!(inner.children.is_empty());
    }
}
