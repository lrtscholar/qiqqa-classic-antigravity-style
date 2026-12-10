//! Re-import without losing Folio-side edits: each imported value's hash is kept in the
//! document's `custom.zoteroHash`. On the next import a value is replaced only when Folio's copy
//! still has that hash (nobody changed it in Folio); otherwise Folio's copy is kept and the
//! field is reported as a conflict.

use serde::Serialize;
use serde_json::{Map, Value};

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
    /// Folio's copy was untouched since the last import and now holds Zotero's new value.
    Updated,
    /// Both changed: Folio's copy is kept.
    Conflict,
}

/// Field-by-field merge state for one document.
pub struct FieldMerger<'a> {
    /// Hashes stored by the last import (empty for a new document or an older import).
    last: &'a Map<String, Value>,
    /// Hashes to store now.
    pub hashes: Map<String, Value>,
    /// Fields kept as they are in Folio.
    pub conflicts: Vec<String>,
    /// True for a document this import creates.
    fresh: bool,
}

impl<'a> FieldMerger<'a> {
    pub fn new(last: &'a Map<String, Value>, fresh: bool) -> Self {
        Self {
            last,
            hashes: Map::new(),
            conflicts: Vec::new(),
            fresh,
        }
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
            self.hashes.insert(name.into(), Value::String(hz));
            return FieldOutcome::Updated;
        }
        let hc = value_hash(folio);
        if hc == hz {
            self.hashes.insert(name.into(), Value::String(hz));
            return FieldOutcome::Same;
        }
        let last = self.last.get(name).and_then(Value::as_str);
        if last == Some(hc.as_str()) {
            *folio = zotero.clone();
            self.hashes.insert(name.into(), Value::String(hz));
            return FieldOutcome::Updated;
        }
        // Changed in Folio (or imported before hashes were kept, so there is no way to tell):
        // keep Folio's value and the old hash, so the next import still sees the edit.
        if let Some(l) = last {
            self.hashes
                .insert(name.into(), Value::String(l.to_string()));
        }
        self.conflicts.push(label.into());
        FieldOutcome::Conflict
    }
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

    #[test]
    fn fields_follow_zotero_only_while_folio_left_them_alone() {
        let empty = Map::new();
        let mut first = FieldMerger::new(&empty, true);
        let mut title = String::new();
        assert_eq!(
            first.field("title", "title", &mut title, &"Old".to_string()),
            FieldOutcome::Updated
        );
        let stored = first.hashes.clone();

        // Zotero changed it; Folio did not: take Zotero's.
        let mut m = FieldMerger::new(&stored, false);
        let mut t = "Old".to_string();
        assert_eq!(
            m.field("title", "title", &mut t, &"New".to_string()),
            FieldOutcome::Updated
        );
        assert_eq!(t, "New");
        assert_eq!(m.hashes["title"], json!(value_hash(&"New")));

        // Both changed: Folio's copy and the old hash stay.
        let mut m = FieldMerger::new(&stored, false);
        let mut t = "Mine".to_string();
        assert_eq!(
            m.field("title", "title", &mut t, &"New".to_string()),
            FieldOutcome::Conflict
        );
        assert_eq!(t, "Mine");
        assert_eq!(m.conflicts, ["title"]);
        assert_eq!(m.hashes["title"], stored["title"]);

        // Both arrived at the same value.
        let mut m = FieldMerger::new(&stored, false);
        let mut t = "New".to_string();
        assert_eq!(
            m.field("title", "title", &mut t, &"New".to_string()),
            FieldOutcome::Same
        );

        // An import from before hashes were kept: a difference is a conflict.
        let mut m = FieldMerger::new(&empty, false);
        let mut t = "Old".to_string();
        assert_eq!(
            m.field("title", "title", &mut t, &"New".to_string()),
            FieldOutcome::Conflict
        );
        assert!(!m.hashes.contains_key("title"));
    }
}
