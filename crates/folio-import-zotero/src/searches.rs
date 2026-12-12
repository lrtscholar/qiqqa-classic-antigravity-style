//! Zotero saved searches → Folio smart collections (a search query in Folio's fielded syntax plus
//! Filter Explorer facets). Conditions Folio cannot express are reported, never guessed.

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

/// One row of `savedSearchConditions`.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ZCondition {
    pub condition: String,
    pub operator: String,
    pub value: String,
}

/// A saved search that could not be translated, and why.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct SkippedSearch {
    pub name: String,
    pub reason: String,
}

/// Conditions that only change how results are shown in Zotero (child items, subcollections).
/// Folio's views always list top-level items, so these are safe to drop.
fn display_only(cond: &str) -> bool {
    matches!(
        cond,
        "noChildren" | "includeParentsAndChildren" | "recursive" | "joinMode"
    )
}

fn quote(v: &str) -> String {
    let clean = v.replace('"', " ");
    let clean = clean.trim();
    if clean.chars().any(char::is_whitespace) || clean.contains(':') {
        format!("\"{clean}\"")
    } else {
        clean.to_string()
    }
}

/// Folio query field for a text condition.
fn query_field(cond: &str) -> Option<&'static str> {
    Some(match cond {
        "title" => "title",
        "creator" | "lastName" | "firstName" => "author",
        "publicationTitle" | "bookTitle" | "proceedingsTitle" => "venue",
        "anyField"
        | "quicksearch-titleCreatorYear"
        | "quicksearch-fields"
        | "quicksearch-everything"
        | "fulltextContent"
        | "note"
        | "annotationText" => "",
        _ => return None,
    })
}

/// Translates one saved search. Returns the smart collection JSON (the shape of Folio's
/// `SmartLibraryCollection`) or the reason it cannot be expressed.
pub fn translate_search(id: &str, name: &str, conds: &[ZCondition]) -> Result<Value, String> {
    let any = conds
        .iter()
        .any(|c| c.condition == "joinMode" && c.operator == "any");
    let mut clauses: Vec<String> = Vec::new();
    let mut tags_is: Vec<String> = Vec::new();
    let mut tags_not: Vec<String> = Vec::new();
    let mut year_ranges: Vec<String> = Vec::new();
    for c in conds {
        if display_only(&c.condition) {
            continue;
        }
        let v = c.value.trim();
        match (c.condition.as_str(), c.operator.as_str()) {
            ("tag", "is") => tags_is.push(v.to_string()),
            ("tag", "isNot") => tags_not.push(v.to_string()),
            ("date" | "year", op @ ("is" | "isBefore" | "isAfter")) => {
                let Some(y) = v.get(..4).and_then(|s| s.parse::<i32>().ok()) else {
                    return Err(format!("the date \"{v}\" has no year"));
                };
                year_ranges.push(match op {
                    "is" => format!("year:[{y} TO {y}]"),
                    "isBefore" => format!("year:[0 TO {}]", y - 1),
                    _ => format!("year:[{} TO 9999]", y + 1),
                });
            }
            (cond, op @ ("contains" | "doesNotContain" | "is" | "isNot")) => {
                let Some(field) = query_field(cond) else {
                    return Err(format!("Folio cannot search the \"{cond}\" condition"));
                };
                if v.is_empty() {
                    continue;
                }
                let term = if field.is_empty() {
                    quote(v)
                } else {
                    format!("{field}:{}", quote(v))
                };
                let negate = op == "doesNotContain" || op == "isNot";
                if negate && any {
                    return Err("\"does not contain\" inside a \"match any\" search".into());
                }
                clauses.push(if negate {
                    format!("-{term}")
                } else if any {
                    term
                } else {
                    format!("+{term}")
                });
            }
            (cond, op) => {
                return Err(format!(
                    "the condition \"{cond} {op}\" has no Folio equivalent"
                ));
            }
        }
    }
    for r in year_ranges {
        clauses.push(if any { r } else { format!("+{r}") });
    }
    let mut facets = serde_json::Map::new();
    if !tags_is.is_empty() && !tags_not.is_empty() {
        return Err("it both requires and excludes tags".into());
    }
    if any && !tags_is.is_empty() && !clauses.is_empty() {
        return Err("\"match any\" mixes tags with other conditions".into());
    }
    if !tags_is.is_empty() {
        facets.insert(
            "tags".into(),
            json!({ "selected": tags_is, "op": if any { "OR" } else { "AND" }, "negate": false }),
        );
    }
    if !tags_not.is_empty() {
        if any {
            return Err("\"match any\" with excluded tags".into());
        }
        facets.insert(
            "tags".into(),
            json!({ "selected": tags_not, "op": "OR", "negate": true }),
        );
    }
    if clauses.is_empty() && facets.is_empty() {
        return Err("it has no conditions Folio can use".into());
    }
    Ok(json!({
        "id": id,
        "name": name,
        "query": clauses.join(" "),
        "facets": Value::Object(facets),
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn c(cond: &str, op: &str, v: &str) -> ZCondition {
        ZCondition {
            condition: cond.into(),
            operator: op.into(),
            value: v.into(),
        }
    }

    #[test]
    fn all_mode_text_tags_and_years() {
        let v = translate_search(
            "s1",
            "Recent ML",
            &[
                c("joinMode", "all", ""),
                c("title", "contains", "deep learning"),
                c("creator", "contains", "Hinton"),
                c("tag", "is", "ml"),
                c("tag", "is", "read"),
                c("date", "isAfter", "2015-00-00"),
                c("noChildren", "true", ""),
            ],
        )
        .unwrap();
        assert_eq!(
            v["query"],
            "+title:\"deep learning\" +author:Hinton +year:[2016 TO 9999]"
        );
        assert_eq!(v["facets"]["tags"]["selected"], json!(["ml", "read"]));
        assert_eq!(v["facets"]["tags"]["op"], "AND");
    }

    #[test]
    fn any_mode_and_exclusions() {
        let v = translate_search(
            "s2",
            "Either",
            &[
                c("joinMode", "any", ""),
                c("anyField", "contains", "x"),
                c("publicationTitle", "is", "Nature"),
            ],
        )
        .unwrap();
        assert_eq!(v["query"], "x venue:Nature");
        let v = translate_search("s3", "Not drafts", &[c("tag", "isNot", "draft")]).unwrap();
        assert_eq!(v["facets"]["tags"]["negate"], true);
        assert_eq!(v["query"], "");
    }

    #[test]
    fn untranslatable_conditions_are_reported() {
        assert!(
            translate_search("s", "n", &[c("collection", "is", "ABCD")])
                .unwrap_err()
                .contains("collection")
        );
        assert!(translate_search("s", "n", &[c("itemType", "is", "book")]).is_err());
        assert!(translate_search("s", "n", &[c("dateAdded", "isInTheLast", "7 days")]).is_err());
        assert!(
            translate_search("s", "n", &[c("tag", "is", "a"), c("tag", "isNot", "b")]).is_err()
        );
        assert!(translate_search("s", "n", &[c("noChildren", "true", "")]).is_err());
    }
}
