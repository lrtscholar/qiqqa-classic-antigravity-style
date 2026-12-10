//! Library organisation: collections, record marks and the library list query.

use super::*;

/// A manual collection (folder) in a library. Collections nest through `parent_id`; an item can
/// sit in many collections (see [`OpPayload::SetCollectionMembership`]). Deleting a collection
/// moves it to the trash (`deleted_hlc` set) and keeps its items in the library.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Collection {
    pub id: EntityId,
    pub library_id: EntityId,
    pub parent_id: Option<EntityId>,
    pub name: String,
    /// Position among siblings (ascending); ties sort by name.
    pub sort_order: i32,
    pub created_at_ms: i64,
    pub modified_at_ms: i64,
    pub deleted_hlc: Option<String>,
    /// The fields this change sets, for per-field last-writer-wins: any of
    /// [`Collection::FIELD_NAME`], [`Collection::FIELD_PARENT`] (parent and position) and
    /// [`Collection::FIELD_TRASH`]. Empty means every field (a new collection, or an op written
    /// before fields were merged one by one). Never stored; only carried by the op.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub changed: Vec<String>,
}

impl Collection {
    pub const FIELD_NAME: &'static str = "name";
    pub const FIELD_PARENT: &'static str = "parent";
    pub const FIELD_TRASH: &'static str = "trash";
    pub const FIELDS: [&'static str; 3] = [Self::FIELD_NAME, Self::FIELD_PARENT, Self::FIELD_TRASH];

    /// Whether this change sets `field` (see [`Collection::changed`]).
    pub fn sets(&self, field: &str) -> bool {
        self.changed.is_empty() || self.changed.iter().any(|f| f == field)
    }

    /// This record as a change of `fields` only.
    pub fn changing(mut self, fields: &[&str]) -> Self {
        self.changed = fields.iter().map(|f| f.to_string()).collect();
        self
    }

    pub fn new(
        library_id: impl Into<String>,
        parent_id: Option<EntityId>,
        name: impl Into<String>,
    ) -> Self {
        let now = now_ms();
        Self {
            id: new_id(),
            library_id: library_id.into(),
            parent_id,
            name: name.into(),
            sort_order: 0,
            created_at_ms: now,
            modified_at_ms: now,
            deleted_hlc: None,
            changed: Vec::new(),
        }
    }
}

/// "My publications": records the user authored (key: the document id).
pub const LIBRARY_MARK_MY_PUBLICATION: &str = "my-publication";
/// "Not duplicates": two records the user says are different works (key: `a|b`, a < b).
pub const LIBRARY_MARK_NOT_DUPLICATE: &str = "not-duplicate";

/// Keyset cursor pagination query for 100k+ virtualized desktop tables.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SortField {
    AddedAt,
    Title,
    Year,
    Rating,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SortDir {
    Asc,
    Desc,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct LibraryQuery {
    pub library_id: EntityId,
    pub doc_kind: Option<DocKind>,
    pub reading_stage: Option<String>,
    pub min_rating: Option<u8>,
    pub tag_name: Option<String>,
    pub sort_field: Option<SortField>,
    pub sort_dir: Option<SortDir>,
    pub after_sort_value: Option<String>,
    pub after_id: Option<EntityId>,
    pub limit: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DocumentRowSummary {
    pub id: EntityId,
    pub doc_kind: DocKind,
    pub title: String,
    pub authors_display: String,
    pub year: Option<i32>,
    pub venue: String,
    pub reading_stage: String,
    pub rating: u8,
    pub is_favourite: bool,
    pub page_or_spine_cnt: u32,
    pub added_at_ms: i64,
    pub citekey: Option<String>,
    pub doi: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KeysetPage {
    pub rows: Vec<DocumentRowSummary>,
    pub total_matching: u64,
    pub next_sort_value: Option<String>,
    pub next_id: Option<EntityId>,
}
