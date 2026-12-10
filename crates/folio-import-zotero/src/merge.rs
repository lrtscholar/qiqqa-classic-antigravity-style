//! Re-import without losing Folio-side edits: each imported value's hash is kept in the
//! document's `custom.zoteroHash`, one per field (every CSL variable has its own). On the next
//! import, for each field:
//! - Folio's copy still has the hash (nobody changed it in Folio): it takes Zotero's value;
//! - Zotero's value still has the hash (only Folio changed it): Folio's copy stays, quietly;
//! - both changed: Folio's copy stays and the field is reported as a conflict, until the user
//!   picks "Use Zotero's version" or "Keep Folio's" (a [`crate::ZoteroFieldChoice`]).
//!
//! A field with no hash (imported before Folio kept import fingerprints) follows the same rule
//! when the values are equal; when they differ there is no way to tell who changed it, so it is
//! reported as a conflict with that reason.

use std::collections::HashMap;

use folio_model::Document;
use serde::Serialize;
use serde_json::{Map, Value};

use crate::ConflictField;
use crate::csl_map::MappedItem;

/// Why a field was kept as it is in Folio.
pub const REASON_EDITED: &str = "edited";
/// The field was imported before Folio kept import fingerprints.
pub const REASON_NO_FINGERPRINT: &str = "no_fingerprint";

/// Stable 64-bit FNV-1a hash of a value's canonical JSON (object keys sorted), as hex.
pub fn value_hash<T: Serialize>(v: &T) -> String {
    let json = serde_json::to_value(v).unwrap_or(Value::Null);
    let text = canonical(&json).to_string();
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for b in text.as_bytes() {
        h ^= u64::from(*b);
        h = h.wrapping_mul(0x0100_0000_01b3);
    }
    format!("{h:016x}")
}

/// The value with every object's keys in sorted order (whatever map type serde_json uses).
fn canonical(v: &Value) -> Value {
    match v {
        Value::Object(m) => {
            let mut keys: Vec<&String> = m.keys().collect();
            keys.sort();
            let mut out = Map::new();
            for k in keys {
                out.insert(k.clone(), canonical(&m[k]));
            }
            Value::Object(out)
        }
        Value::Array(a) => Value::Array(a.iter().map(canonical).collect()),
        other => other.clone(),
    }
}

/// What happened to one field.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FieldOutcome {
    /// Folio already holds Zotero's value.
    Same,
    /// Folio's copy was untouched since the last import (or the user chose Zotero's version)
    /// and now holds Zotero's value.
    Updated,
    /// Only Folio changed it since the last import (or the user chose to keep Folio's): kept.
    Kept,
    /// Both changed, or there is no fingerprint to tell: Folio's copy is kept and reported.
    Conflict,
}

/// Field-by-field merge state for one document.
pub struct FieldMerger<'a> {
    /// Hashes stored by the last import (empty for a new document or an older import).
    last: Map<String, Value>,
    /// The user's choices for this item: field → true for Zotero's version, false for Folio's.
    choices: Option<&'a HashMap<String, bool>>,
    /// Hashes to store now.
    pub hashes: Map<String, Value>,
    /// Fields kept as they are in Folio and reported, one entry per label.
    pub conflicts: Vec<ConflictField>,
    /// True for a document this import creates.
    fresh: bool,
}

impl<'a> FieldMerger<'a> {
    pub fn new(last: Map<String, Value>, fresh: bool) -> Self {
        Self {
            last,
            choices: None,
            hashes: Map::new(),
            conflicts: Vec::new(),
            fresh,
        }
    }

    /// The user's choices for this item's conflicting fields.
    pub fn with_choices(mut self, choices: Option<&'a HashMap<String, bool>>) -> Self {
        self.choices = choices;
        self
    }

    fn keep_hash(&mut self, name: &str, h: String) {
        self.hashes.insert(name.into(), Value::String(h));
    }

    /// Merges `zotero` into `folio` under `name` (the hash key) and `label` (for the report).
    pub fn field<T: Serialize + Clone>(
        &mut self,
        name: &str,
        label: &str,
        folio: &mut T,
        zotero: &T,
    ) -> FieldOutcome {
        let hz = value_hash(zotero);
        if self.fresh {
            *folio = zotero.clone();
            self.keep_hash(name, hz);
            return FieldOutcome::Updated;
        }
        let hc = value_hash(folio);
        if hc == hz {
            self.keep_hash(name, hz);
            return FieldOutcome::Same;
        }
        match self.choices.and_then(|c| c.get(name)) {
            Some(true) => {
                *folio = zotero.clone();
                self.keep_hash(name, hz);
                return FieldOutcome::Updated;
            }
            Some(false) => {
                // Zotero's current value counts as seen: only a later change in Zotero is new.
                self.keep_hash(name, hz);
                return FieldOutcome::Kept;
            }
            None => {}
        }
        let last = self
            .last
            .get(name)
            .and_then(Value::as_str)
            .map(str::to_string);
        match last {
            Some(l) if l == hc => {
                *folio = zotero.clone();
                self.keep_hash(name, hz);
                FieldOutcome::Updated
            }
            Some(l) if l == hz => {
                self.keep_hash(name, l);
                FieldOutcome::Kept
            }
            Some(l) => {
                // Changed on both sides: Folio's value and the old hash stay, so the next
                // import still sees the edit.
                self.keep_hash(name, l);
                self.conflict(name, label, REASON_EDITED);
                FieldOutcome::Conflict
            }
            None => {
                self.conflict(name, label, REASON_NO_FINGERPRINT);
                FieldOutcome::Conflict
            }
        }
    }

    fn conflict(&mut self, name: &str, label: &str, reason: &str) {
        if let Some(c) = self.conflicts.iter_mut().find(|c| c.label == label) {
            c.fields.push(name.into());
            if reason == REASON_EDITED {
                c.reason = REASON_EDITED.into();
            }
            return;
        }
        self.conflicts.push(ConflictField {
            fields: vec![name.into()],
            label: label.into(),
            reason: reason.into(),
        });
    }

    /// Whether the last import stored a hash under `name`.
    fn has_last(&self, name: &str) -> bool {
        self.last.contains_key(name)
    }

    /// Treats `name` as imported with `value` last time (Folio never set it).
    fn assume_last<T: Serialize>(&mut self, name: &str, value: &T) {
        self.last
            .insert(name.into(), Value::String(value_hash(value)));
    }
}

/// The hash key of one CSL variable.
pub fn csl_hash_key(var: &str) -> String {
    format!("csl.{var}")
}

/// The report label of one CSL variable (the ones Folio also shows as its own fields get those
/// fields' names, so one edit is listed once).
fn csl_label(var: &str) -> String {
    match var {
        "title" => "title".into(),
        "author" => "creators".into(),
        "container-title" => "publication".into(),
        "DOI" | "ISBN" => var.into(),
        "abstract" => "abstract".into(),
        "citation-key" => "citation key".into(),
        "issued" => "date".into(),
        "id" => "CSL id".into(),
        other => other.replace(['-', '_'], " "),
    }
}

/// The document as JSON without its modification time, to tell whether anything changed.
pub fn comparable(doc: &Document) -> Value {
    let mut v = serde_json::to_value(doc).unwrap_or(Value::Null);
    if let Some(m) = v.as_object_mut() {
        m.remove("modified_at_ms");
    }
    v
}

/// The stored hashes, with the single "other fields" hash of an import made before each CSL
/// variable had its own turned into per-variable ones when Folio's CSL is still exactly what
/// that import wrote (so an untouched document follows Zotero again).
fn upgraded_hashes(last: Map<String, Value>, folio_csl: &Map<String, Value>) -> Map<String, Value> {
    let mut last = last;
    let Some(old) = last.remove("csl") else {
        return last;
    };
    if old.as_str() == Some(value_hash(&Value::Object(folio_csl.clone())).as_str()) {
        for (k, v) in folio_csl {
            last.entry(csl_hash_key(k))
                .or_insert_with(|| Value::String(value_hash(v)));
        }
    }
    last
}

/// Merges Zotero's values into `doc` field by field; returns the fields kept as they are in
/// Folio and reported.
pub fn merge_fields(
    doc: &mut Document,
    fresh: bool,
    mapped: &MappedItem,
    title: &str,
    zotero_csl: &Map<String, Value>,
    zotero_custom: &Map<String, Value>,
    choices: Option<&HashMap<String, bool>>,
) -> Vec<ConflictField> {
    let mut prior_custom = doc
        .csl_json
        .get("custom")
        .and_then(Value::as_object)
        .cloned()
        .unwrap_or_default();
    let mut folio_csl = if fresh {
        Map::new()
    } else {
        doc.csl_json.as_object().cloned().unwrap_or_default()
    };
    folio_csl.remove("custom");
    let last = prior_custom
        .get("zoteroHash")
        .and_then(Value::as_object)
        .cloned()
        .unwrap_or_default();
    let last = upgraded_hashes(last, &folio_csl);
    let mut m = FieldMerger::new(last, fresh).with_choices(choices);
    m.field("title", "title", &mut doc.title, &title.to_string());
    m.field(
        "authors",
        "creators",
        &mut doc.authors_display,
        &mapped.authors_display,
    );
    m.field("year", "year", &mut doc.year, &mapped.year);
    m.field("venue", "publication", &mut doc.venue, &mapped.venue);
    m.field("doi", "DOI", &mut doc.doi, &mapped.doi);
    m.field("isbn", "ISBN", &mut doc.isbn, &mapped.isbn);
    if mapped.arxiv_id.is_some() {
        m.field("arxiv", "arXiv ID", &mut doc.arxiv_id, &mapped.arxiv_id);
    }
    m.field(
        "abstract",
        "abstract",
        &mut doc.abstract_text,
        &mapped.abstract_text,
    );
    if mapped.citekey.is_some() {
        m.field("citekey", "citation key", &mut doc.citekey, &mapped.citekey);
    }
    // Every CSL variable on its own (Folio's own `custom` block aside), so an edit in Folio
    // holds back only that variable.
    let mut vars: Vec<String> = zotero_csl.keys().chain(folio_csl.keys()).cloned().collect();
    vars.sort();
    vars.dedup();
    let mut csl = Map::new();
    for var in vars {
        let key = csl_hash_key(&var);
        let zotero = zotero_csl.get(&var).cloned().unwrap_or(Value::Null);
        let mut folio = folio_csl.get(&var).cloned().unwrap_or(Value::Null);
        if zotero.is_null() && !m.has_last(&key) {
            // Added in Folio, never in Zotero: Folio's own.
            if !folio.is_null() {
                csl.insert(var, folio);
            }
            continue;
        }
        if folio.is_null() && !m.has_last(&key) {
            // Never set in Folio: nothing of the user's to keep, so Zotero's value is taken.
            m.assume_last(&key, &Value::Null);
        }
        m.field(&key, &csl_label(&var), &mut folio, &zotero);
        if !folio.is_null() {
            csl.insert(var, folio);
        }
    }
    for (k, v) in zotero_custom {
        prior_custom.insert(k.clone(), v.clone());
    }
    prior_custom.insert("zoteroHash".into(), Value::Object(m.hashes));
    csl.insert("custom".into(), Value::Object(prior_custom));
    doc.csl_json = Value::Object(csl);
    m.conflicts
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn hashes_ignore_key_order_and_differ_by_value() {
        assert_eq!(
            value_hash(&json!({"a": 1, "b": [1, {"y": 2, "x": 1}]})),
            value_hash(&json!({"b": [1, {"x": 1, "y": 2}], "a": 1}))
        );
        assert_ne!(value_hash(&"a"), value_hash(&"b"));
        assert_eq!(value_hash(&Some(2005)), value_hash(&json!(2005)));
        assert_eq!(value_hash(&"x").len(), 16);
    }

    fn labels(m: &FieldMerger<'_>) -> Vec<(String, String)> {
        m.conflicts
            .iter()
            .map(|c| (c.label.clone(), c.reason.clone()))
            .collect()
    }

    #[test]
    fn fields_follow_zotero_only_while_folio_left_them_alone() {
        let mut first = FieldMerger::new(Map::new(), true);
        let mut title = String::new();
        assert_eq!(
            first.field("title", "title", &mut title, &"Old".to_string()),
            FieldOutcome::Updated
        );
        let stored = first.hashes.clone();

        // Zotero changed it; Folio did not: take Zotero's.
        let mut m = FieldMerger::new(stored.clone(), false);
        let mut t = "Old".to_string();
        assert_eq!(
            m.field("title", "title", &mut t, &"New".to_string()),
            FieldOutcome::Updated
        );
        assert_eq!(t, "New");
        assert_eq!(m.hashes["title"], json!(value_hash(&"New")));

        // Folio changed it; Zotero did not: Folio's stays, and nothing is reported.
        let mut m = FieldMerger::new(stored.clone(), false);
        let mut t = "Mine".to_string();
        assert_eq!(
            m.field("title", "title", &mut t, &"Old".to_string()),
            FieldOutcome::Kept
        );
        assert_eq!(t, "Mine");
        assert!(m.conflicts.is_empty());

        // Both changed: Folio's copy and the old hash stay.
        let mut m = FieldMerger::new(stored.clone(), false);
        let mut t = "Mine".to_string();
        assert_eq!(
            m.field("title", "title", &mut t, &"New".to_string()),
            FieldOutcome::Conflict
        );
        assert_eq!(t, "Mine");
        assert_eq!(labels(&m), [("title".into(), REASON_EDITED.into())]);
        assert_eq!(m.hashes["title"], stored["title"]);

        // Both arrived at the same value.
        let mut m = FieldMerger::new(stored.clone(), false);
        let mut t = "New".to_string();
        assert_eq!(
            m.field("title", "title", &mut t, &"New".to_string()),
            FieldOutcome::Same
        );

        // An import from before hashes were kept: equal is fine, a difference is reported with
        // its own reason.
        let mut m = FieldMerger::new(Map::new(), false);
        let mut t = "New".to_string();
        assert_eq!(
            m.field("title", "title", &mut t, &"New".to_string()),
            FieldOutcome::Same
        );
        assert_eq!(
            m.hashes["title"],
            json!(value_hash(&"New")),
            "fingerprinted now"
        );
        let mut m = FieldMerger::new(Map::new(), false);
        let mut t = "Old".to_string();
        assert_eq!(
            m.field("title", "title", &mut t, &"New".to_string()),
            FieldOutcome::Conflict
        );
        assert_eq!(labels(&m), [("title".into(), REASON_NO_FINGERPRINT.into())]);
        assert!(!m.hashes.contains_key("title"));
    }

    #[test]
    fn the_users_choice_settles_a_conflict() {
        let mut stored = Map::new();
        stored.insert("title".into(), json!(value_hash(&"Old")));
        let take: HashMap<String, bool> = [("title".to_string(), true)].into();
        let mut m = FieldMerger::new(stored.clone(), false).with_choices(Some(&take));
        let mut t = "Mine".to_string();
        assert_eq!(
            m.field("title", "title", &mut t, &"New".to_string()),
            FieldOutcome::Updated
        );
        assert_eq!(t, "New");

        // "Keep Folio's": kept, and quiet until Zotero changes the value again.
        let keep: HashMap<String, bool> = [("title".to_string(), false)].into();
        let mut m = FieldMerger::new(stored, false).with_choices(Some(&keep));
        let mut t = "Mine".to_string();
        assert_eq!(
            m.field("title", "title", &mut t, &"New".to_string()),
            FieldOutcome::Kept
        );
        let after = m.hashes.clone();
        let mut m = FieldMerger::new(after.clone(), false);
        assert_eq!(
            m.field("title", "title", &mut t, &"New".to_string()),
            FieldOutcome::Kept
        );
        let mut m = FieldMerger::new(after, false);
        assert_eq!(
            m.field("title", "title", &mut t, &"Newer".to_string()),
            FieldOutcome::Conflict
        );
        assert_eq!(t, "Mine");
    }

    #[test]
    fn an_old_single_hash_for_other_fields_becomes_one_per_variable() {
        let csl: Map<String, Value> = json!({"volume": "16", "page": "1-2"})
            .as_object()
            .unwrap()
            .clone();
        let mut last = Map::new();
        last.insert("csl".into(), json!(value_hash(&Value::Object(csl.clone()))));
        let up = upgraded_hashes(last, &csl);
        assert_eq!(up["csl.volume"], json!(value_hash(&json!("16"))));
        assert!(!up.contains_key("csl"));
        // Folio changed its CSL since: no way to tell which variable, so none is assumed.
        let mut last = Map::new();
        last.insert("csl".into(), json!("0000000000000000"));
        assert!(upgraded_hashes(last, &csl).is_empty());
    }
}
