//! Name particles in user-entered CSL-JSON names, read the way citeproc-js (and so Zotero)
//! reads them.
//!
//! Folio, like Zotero, keeps a creator as a family and a given name, so `van der Berg` is one
//! family name. Before rendering, leading lowercase particles of a family name become the
//! `non-dropping-particle` (`van der` + `Berg`), and trailing lowercase particles of a given
//! name become the `dropping-particle` (`Ludwig van` gives `Ludwig` + `van`). A style then
//! places them by its `demote-non-dropping-particle` setting: APA writes `van der Berg, A.`,
//! a style that demotes them writes `Berg, A. van der`.
//!
//! Names that are already structured (with either particle field, a `literal`, or
//! `"parse-names": false`) are left untouched. A family name made only of particles, or one
//! whose particle is joined by an apostrophe (`d'Alembert`), stays whole.

use serde_json::{Map, Value};

/// The CSL 1.0.2 name variables.
const NAME_VARIABLES: &[&str] = &[
    "author",
    "chair",
    "collection-editor",
    "compiler",
    "composer",
    "container-author",
    "contributor",
    "curator",
    "director",
    "editor",
    "editor-translator",
    "editorial-director",
    "executive-producer",
    "guest",
    "host",
    "illustrator",
    "interviewer",
    "narrator",
    "organizer",
    "original-author",
    "performer",
    "producer",
    "recipient",
    "reviewed-author",
    "script-writer",
    "series-creator",
    "translator",
];

/// Lowercase words that are name particles (Dutch, German, French, Italian, Spanish,
/// Portuguese and Arabic usage).
const PARTICLES: &[&str] = &[
    "al", "bin", "da", "dal", "das", "de", "degli", "dei", "del", "della", "delle", "den", "der",
    "des", "di", "do", "dos", "du", "el", "het", "ibn", "la", "las", "le", "les", "lo", "los",
    "op", "te", "ten", "ter", "van", "vom", "von", "y", "zu", "zum", "zur",
];

fn is_particle(word: &str) -> bool {
    word.chars().next().is_some_and(char::is_lowercase) && PARTICLES.contains(&word)
}

/// Splits leading particles off a family name: `van der Berg` gives `("van der", "Berg")`.
pub(crate) fn split_family(family: &str) -> Option<(String, String)> {
    let words: Vec<&str> = family.split_whitespace().collect();
    let n = words.iter().take_while(|w| is_particle(w)).count();
    if n == 0 || n == words.len() {
        return None;
    }
    let rest = words[n..].join(" ");
    if rest.chars().next().is_some_and(char::is_lowercase) {
        return None;
    }
    Some((words[..n].join(" "), rest))
}

/// Splits trailing particles off a given name: `Ludwig van` gives `("Ludwig", "van")`.
pub(crate) fn split_given(given: &str) -> Option<(String, String)> {
    let words: Vec<&str> = given.split_whitespace().collect();
    let n = words.iter().rev().take_while(|w| is_particle(w)).count();
    if n == 0 || n == words.len() {
        return None;
    }
    let keep = words.len() - n;
    Some((words[..keep].join(" "), words[keep..].join(" ")))
}

/// Splits the particles of one name object in place, unless it is already structured.
fn split_name(name: &mut Map<String, Value>) {
    let structured = name.contains_key("non-dropping-particle")
        || name.contains_key("dropping-particle")
        || name.contains_key("literal")
        || name
            .get("parse-names")
            .is_some_and(|v| v == &Value::Bool(false));
    if structured {
        return;
    }
    if let Some((particle, family)) = name
        .get("family")
        .and_then(Value::as_str)
        .and_then(split_family)
    {
        name.insert("non-dropping-particle".into(), Value::String(particle));
        name.insert("family".into(), Value::String(family));
    }
    if let Some((given, particle)) = name
        .get("given")
        .and_then(Value::as_str)
        .and_then(split_given)
    {
        name.insert("dropping-particle".into(), Value::String(particle));
        name.insert("given".into(), Value::String(given));
    }
}

/// Splits name particles in every name variable of a CSL-JSON item.
pub(crate) fn split_particles(item: &mut Value) {
    let Some(obj) = item.as_object_mut() else {
        return;
    };
    for var in NAME_VARIABLES {
        if let Some(Value::Array(names)) = obj.get_mut(*var) {
            for n in names.iter_mut() {
                if let Value::Object(name) = n {
                    split_name(name);
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn splits_family_and_given_particles() {
        assert_eq!(
            split_family("van der Berg"),
            Some(("van der".into(), "Berg".into()))
        );
        assert_eq!(
            split_family("de Gaulle"),
            Some(("de".into(), "Gaulle".into()))
        );
        assert_eq!(
            split_family("la Fontaine"),
            Some(("la".into(), "Fontaine".into()))
        );
        assert_eq!(
            split_family("ten Brink"),
            Some(("ten".into(), "Brink".into()))
        );
        assert_eq!(
            split_family("di Maggio"),
            Some(("di".into(), "Maggio".into()))
        );
        assert_eq!(split_family("du Bois"), Some(("du".into(), "Bois".into())));
        // Capitalised, joined by an apostrophe, only particles, or not a particle: whole.
        assert_eq!(split_family("Van Gogh"), None);
        assert_eq!(split_family("De Gaulle"), None);
        assert_eq!(split_family("d'Alembert"), None);
        assert_eq!(split_family("van"), None);
        assert_eq!(split_family("van der"), None);
        assert_eq!(split_family("Smith"), None);
        assert_eq!(split_family("bell hooks"), None);
        assert_eq!(
            split_given("Ludwig van"),
            Some(("Ludwig".into(), "van".into()))
        );
        assert_eq!(split_given("Anna"), None);
        assert_eq!(split_given("van"), None);
    }

    #[test]
    fn leaves_structured_names_alone() {
        let mut item = json!({
            "author": [
                {"family": "van der Berg", "given": "Anna"},
                {"family": "Gaulle", "given": "Charles", "non-dropping-particle": "de"},
                {"family": "van Dijk", "given": "Jan", "parse-names": false},
                {"literal": "van der Valk Group"},
                {"family": "Beethoven", "given": "Ludwig van"}
            ],
            "editor": [{"family": "von Neumann", "given": "John"}],
            "title": "van der Berg"
        });
        split_particles(&mut item);
        assert_eq!(
            item["author"][0],
            json!({"family": "Berg", "given": "Anna", "non-dropping-particle": "van der"})
        );
        assert_eq!(
            item["author"][1],
            json!({"family": "Gaulle", "given": "Charles", "non-dropping-particle": "de"})
        );
        assert_eq!(item["author"][2]["family"], "van Dijk");
        assert_eq!(item["author"][3], json!({"literal": "van der Valk Group"}));
        assert_eq!(
            item["author"][4],
            json!({"family": "Beethoven", "given": "Ludwig", "dropping-particle": "van"})
        );
        assert_eq!(item["editor"][0]["non-dropping-particle"], "von");
        assert_eq!(item["title"], "van der Berg");
    }
}
