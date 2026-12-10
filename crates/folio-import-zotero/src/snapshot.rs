//! Reads everything the importer needs from `zotero.sqlite`, opened read-only. Tables and columns
//! that older or newer databases lack are tolerated (the matching data is simply absent).

use std::collections::{HashMap, HashSet};

use rusqlite::{Connection, params};

use crate::Result;
use crate::annotations::ZAnnotation;
use crate::csl_map::ZCreator;
use crate::searches::ZCondition;

#[derive(Debug, Clone, Default)]
pub struct ZItem {
    pub item_id: i64,
    pub key: String,
    pub library_id: i64,
    pub type_name: String,
    pub date_added: String,
    pub fields: Vec<(String, String)>,
    pub creators: Vec<ZCreator>,
    /// (name, Zotero tag type: 0 manual, 1 automatic)
    pub tags: Vec<(String, i64)>,
    pub deleted: bool,
}

impl ZItem {
    pub fn field(&self, name: &str) -> Option<&str> {
        self.fields
            .iter()
            .find(|(n, _)| n == name)
            .map(|(_, v)| v.as_str())
    }
}

/// Attachment link modes.
pub const LINK_IMPORTED_FILE: i64 = 0;
pub const LINK_IMPORTED_URL: i64 = 1;
pub const LINK_LINKED_FILE: i64 = 2;
pub const LINK_LINKED_URL: i64 = 3;

pub fn link_mode_name(m: i64) -> &'static str {
    match m {
        LINK_IMPORTED_FILE => "imported_file",
        LINK_IMPORTED_URL => "imported_url",
        LINK_LINKED_FILE => "linked_file",
        LINK_LINKED_URL => "linked_url",
        4 => "embedded_image",
        _ => "unknown",
    }
}

#[derive(Debug, Clone, Default)]
pub struct ZAttachment {
    pub item_id: i64,
    pub key: String,
    pub library_id: i64,
    pub parent_id: Option<i64>,
    pub link_mode: i64,
    pub content_type: String,
    pub path: String,
    pub title: String,
    pub url: String,
    pub date_added: String,
    pub deleted: bool,
}

#[derive(Debug, Clone, Default)]
pub struct ZNote {
    pub item_id: i64,
    pub key: String,
    pub library_id: i64,
    pub parent_id: Option<i64>,
    pub html: String,
    pub title: String,
    pub date_added: String,
    pub date_modified: String,
    pub tags: Vec<String>,
    pub deleted: bool,
}

#[derive(Debug, Clone, Default)]
pub struct ZCollection {
    pub id: i64,
    pub key: String,
    pub library_id: i64,
    pub name: String,
    pub parent_id: Option<i64>,
    pub deleted: bool,
}

#[derive(Debug, Clone, Default)]
pub struct ZSearch {
    pub key: String,
    pub library_id: i64,
    pub name: String,
    pub conditions: Vec<ZCondition>,
    pub deleted: bool,
}

#[derive(Debug, Clone, Default)]
pub struct ZLibrary {
    /// "user", "group", "feed" or "publications".
    pub kind: String,
    pub name: String,
}

#[derive(Debug, Clone, Default)]
pub struct ZSnapshot {
    pub items: Vec<ZItem>,
    pub attachments: Vec<ZAttachment>,
    pub notes: Vec<ZNote>,
    pub annotations: Vec<ZAnnotation>,
    pub collections: Vec<ZCollection>,
    /// (collectionID, itemID)
    pub collection_items: Vec<(i64, i64)>,
    pub searches: Vec<ZSearch>,
    /// (itemID, predicate, object URI)
    pub relations: Vec<(i64, String, String)>,
    /// (libraryID, tag name, #rrggbb)
    pub tag_colors: Vec<(i64, String, String)>,
    pub libraries: HashMap<i64, ZLibrary>,
}

fn table_exists(conn: &Connection, name: &str) -> bool {
    conn.query_row(
        "SELECT 1 FROM sqlite_master WHERE type IN ('table','view') AND name = ?1",
        params![name],
        |_| Ok(()),
    )
    .is_ok()
}

fn has_column(conn: &Connection, table: &str, col: &str) -> bool {
    let Ok(mut stmt) = conn.prepare(&format!("PRAGMA table_info({table})")) else {
        return false;
    };
    let Ok(rows) = stmt.query_map([], |r| r.get::<_, String>(1)) else {
        return false;
    };
    rows.flatten().any(|c| c == col)
}

fn ids_in(conn: &Connection, table: &str, col: &str) -> Result<HashSet<i64>> {
    if !table_exists(conn, table) {
        return Ok(HashSet::new());
    }
    let mut stmt = conn.prepare(&format!("SELECT {col} FROM {table}"))?;
    let rows = stmt.query_map([], |r| r.get::<_, i64>(0))?;
    Ok(rows.collect::<std::result::Result<_, _>>()?)
}

/// The text of a column that may hold text, numbers or NULL.
fn text(r: &rusqlite::Row<'_>, i: usize) -> rusqlite::Result<String> {
    use rusqlite::types::ValueRef;
    Ok(match r.get_ref(i)? {
        ValueRef::Null => String::new(),
        ValueRef::Integer(n) => n.to_string(),
        ValueRef::Real(f) => f.to_string(),
        ValueRef::Text(t) | ValueRef::Blob(t) => String::from_utf8_lossy(t).into_owned(),
    })
}

pub fn read_snapshot(conn: &Connection) -> Result<ZSnapshot> {
    let mut snap = ZSnapshot::default();
    let deleted_items = ids_in(conn, "deletedItems", "itemID")?;
    let deleted_cols = ids_in(conn, "deletedCollections", "collectionID")?;
    let deleted_searches = ids_in(conn, "deletedSearches", "savedSearchID")?;
    let lib_col = has_column(conn, "items", "libraryID");
    let added_col = has_column(conn, "items", "dateAdded");
    let modified_col = has_column(conn, "items", "dateModified");

    // Libraries (user, groups, feeds).
    if table_exists(conn, "libraries") {
        let mut stmt = conn.prepare("SELECT libraryID, type FROM libraries")?;
        let rows = stmt.query_map([], |r| Ok((r.get::<_, i64>(0)?, text(r, 1)?)))?;
        for r in rows {
            let (id, kind) = r?;
            snap.libraries.insert(
                id,
                ZLibrary {
                    kind,
                    name: String::new(),
                },
            );
        }
        if table_exists(conn, "groups") {
            let mut stmt = conn.prepare("SELECT libraryID, name FROM groups")?;
            let rows = stmt.query_map([], |r| Ok((r.get::<_, i64>(0)?, text(r, 1)?)))?;
            for r in rows {
                let (id, name) = r?;
                snap.libraries.entry(id).or_default().name = name;
            }
        }
    }

    // Field values (custom fields live in fieldsCombined on newer databases).
    let fields_table = if table_exists(conn, "fieldsCombined") {
        "fieldsCombined"
    } else {
        "fields"
    };
    let mut fields_by_item: HashMap<i64, Vec<(String, String)>> = HashMap::new();
    {
        let mut stmt = conn.prepare(&format!(
            "SELECT id.itemID, f.fieldName, idv.value FROM itemData id
             JOIN {fields_table} f ON f.fieldID = id.fieldID
             JOIN itemDataValues idv ON idv.valueID = id.valueID"
        ))?;
        let rows = stmt.query_map([], |r| Ok((r.get::<_, i64>(0)?, text(r, 1)?, text(r, 2)?)))?;
        for r in rows {
            let (item, name, value) = r?;
            fields_by_item.entry(item).or_default().push((name, value));
        }
    }

    // Creators with their roles, in order.
    let mut creators_by_item: HashMap<i64, Vec<ZCreator>> = HashMap::new();
    if table_exists(conn, "itemCreators") {
        let mode = if has_column(conn, "creators", "fieldMode") {
            "c.fieldMode"
        } else {
            "0"
        };
        let (join, role) = if table_exists(conn, "creatorTypes")
            && has_column(conn, "itemCreators", "creatorTypeID")
        {
            (
                "LEFT JOIN creatorTypes ct ON ct.creatorTypeID = ic.creatorTypeID",
                "COALESCE(ct.creatorType, 'author')",
            )
        } else {
            ("", "'author'")
        };
        let mut stmt = conn.prepare(&format!(
            "SELECT ic.itemID, c.firstName, c.lastName, {mode}, {role} FROM itemCreators ic
             JOIN creators c ON c.creatorID = ic.creatorID {join}
             ORDER BY ic.itemID, ic.orderIndex"
        ))?;
        let rows = stmt.query_map([], |r| {
            Ok((
                r.get::<_, i64>(0)?,
                ZCreator {
                    first: text(r, 1)?,
                    last: text(r, 2)?,
                    single_field: r.get::<_, Option<i64>>(3)?.unwrap_or(0) == 1,
                    creator_type: text(r, 4)?,
                },
            ))
        })?;
        for r in rows {
            let (item, c) = r?;
            creators_by_item.entry(item).or_default().push(c);
        }
    }

    // Tags with their type (0 manual, 1 automatic).
    let mut tags_by_item: HashMap<i64, Vec<(String, i64)>> = HashMap::new();
    if table_exists(conn, "itemTags") {
        let ty = if has_column(conn, "itemTags", "type") {
            "it.type"
        } else {
            "0"
        };
        let mut stmt = conn.prepare(&format!(
            "SELECT it.itemID, t.name, {ty} FROM itemTags it JOIN tags t ON t.tagID = it.tagID ORDER BY t.name"
        ))?;
        let rows = stmt.query_map([], |r| {
            Ok((
                r.get::<_, i64>(0)?,
                text(r, 1)?,
                r.get::<_, Option<i64>>(2)?.unwrap_or(0),
            ))
        })?;
        for r in rows {
            let (item, name, t) = r?;
            if !name.trim().is_empty() {
                tags_by_item.entry(item).or_default().push((name, t));
            }
        }
    }

    // Items by type.
    let types_table = if table_exists(conn, "itemTypesCombined") {
        "itemTypesCombined"
    } else {
        "itemTypes"
    };
    let sql = format!(
        "SELECT i.itemID, i.key, {}, t.typeName, {} FROM items i
         JOIN {types_table} t ON t.itemTypeID = i.itemTypeID ORDER BY i.itemID",
        if lib_col { "i.libraryID" } else { "1" },
        if added_col { "i.dateAdded" } else { "''" },
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map([], |r| {
        Ok((
            r.get::<_, i64>(0)?,
            text(r, 1)?,
            r.get::<_, Option<i64>>(2)?.unwrap_or(1),
            text(r, 3)?,
            text(r, 4)?,
        ))
    })?;
    let mut all: Vec<(i64, String, i64, String, String)> = Vec::new();
    for r in rows {
        all.push(r?);
    }
    let modified: HashMap<i64, String> = if modified_col {
        let mut stmt = conn.prepare("SELECT itemID, dateModified FROM items")?;
        let rows = stmt.query_map([], |r| Ok((r.get::<_, i64>(0)?, text(r, 1)?)))?;
        rows.collect::<std::result::Result<_, _>>()?
    } else {
        HashMap::new()
    };

    // Child tables.
    let mut att_rows: HashMap<i64, (Option<i64>, i64, String, String)> = HashMap::new();
    if table_exists(conn, "itemAttachments") {
        let lm = if has_column(conn, "itemAttachments", "linkMode") {
            "linkMode"
        } else {
            "0"
        };
        let mut stmt = conn.prepare(&format!(
            "SELECT itemID, parentItemID, {lm}, contentType, path FROM itemAttachments"
        ))?;
        let rows = stmt.query_map([], |r| {
            Ok((
                r.get::<_, i64>(0)?,
                r.get::<_, Option<i64>>(1)?,
                r.get::<_, Option<i64>>(2)?.unwrap_or(0),
                text(r, 3)?,
                text(r, 4)?,
            ))
        })?;
        for r in rows {
            let (id, parent, mode, ct, path) = r?;
            att_rows.insert(id, (parent, mode, ct, path));
        }
    }
    let mut note_rows: HashMap<i64, (Option<i64>, String, String)> = HashMap::new();
    if table_exists(conn, "itemNotes") {
        let title = if has_column(conn, "itemNotes", "title") {
            "title"
        } else {
            "''"
        };
        let mut stmt = conn.prepare(&format!(
            "SELECT itemID, parentItemID, note, {title} FROM itemNotes"
        ))?;
        let rows = stmt.query_map([], |r| {
            Ok((
                r.get::<_, i64>(0)?,
                r.get::<_, Option<i64>>(1)?,
                text(r, 2)?,
                text(r, 3)?,
            ))
        })?;
        for r in rows {
            let (id, parent, html, title) = r?;
            note_rows.insert(id, (parent, html, title));
        }
    }
    let mut ann_rows: HashMap<i64, ZAnnotation> = HashMap::new();
    if table_exists(conn, "itemAnnotations") {
        let col = |c: &str| {
            if has_column(conn, "itemAnnotations", c) {
                c.to_string()
            } else {
                "''".to_string()
            }
        };
        let mut stmt = conn.prepare(&format!(
            "SELECT itemID, parentItemID, type, {}, {}, {}, {}, {}, {}, position FROM itemAnnotations",
            col("authorName"), col("text"), col("comment"), col("color"), col("pageLabel"), col("sortIndex")
        ))?;
        let rows = stmt.query_map([], |r| {
            Ok(ZAnnotation {
                item_id: r.get(0)?,
                parent_item_id: r.get::<_, Option<i64>>(1)?.unwrap_or(0),
                ann_type: r.get::<_, Option<i64>>(2)?.unwrap_or(0),
                author: text(r, 3)?,
                text: text(r, 4)?,
                comment: text(r, 5)?,
                color: text(r, 6)?,
                page_label: text(r, 7)?,
                sort_index: text(r, 8)?,
                position: text(r, 9)?,
                ..Default::default()
            })
        })?;
        for r in rows {
            let a = r?;
            ann_rows.insert(a.item_id, a);
        }
    }

    for (id, key, lib, type_name, added) in all {
        let deleted = deleted_items.contains(&id);
        let fields = fields_by_item.remove(&id).unwrap_or_default();
        let tags = tags_by_item.remove(&id).unwrap_or_default();
        if let Some(mut a) = ann_rows.remove(&id) {
            a.key = key;
            a.date_added = added;
            a.tags = tags.into_iter().map(|(n, _)| n).collect();
            a.deleted = deleted;
            snap.annotations.push(a);
            continue;
        }
        if let Some((parent, mode, ct, path)) = att_rows.remove(&id) {
            let f = |n: &str| {
                fields
                    .iter()
                    .find(|(k, _)| k == n)
                    .map(|(_, v)| v.clone())
                    .unwrap_or_default()
            };
            // An attachment's own note becomes a note on the attachment's parent item.
            if let Some((_, html, _)) = note_rows.remove(&id)
                && !html.trim().is_empty()
            {
                snap.notes.push(ZNote {
                    item_id: id,
                    key: format!("{key}-note"),
                    library_id: lib,
                    parent_id: parent,
                    html,
                    title: f("title"),
                    date_added: added.clone(),
                    date_modified: modified.get(&id).cloned().unwrap_or_default(),
                    tags: Vec::new(),
                    deleted,
                });
            }
            snap.attachments.push(ZAttachment {
                item_id: id,
                key,
                library_id: lib,
                parent_id: parent,
                link_mode: mode,
                content_type: ct,
                path,
                title: f("title"),
                url: f("url"),
                date_added: added,
                deleted,
            });
            continue;
        }
        if let Some((parent, html, title)) = note_rows.remove(&id) {
            snap.notes.push(ZNote {
                item_id: id,
                key,
                library_id: lib,
                parent_id: parent,
                html,
                title,
                date_added: added,
                date_modified: modified.get(&id).cloned().unwrap_or_default(),
                tags: tags.into_iter().map(|(n, _)| n).collect(),
                deleted,
            });
            continue;
        }
        if matches!(type_name.as_str(), "attachment" | "note" | "annotation") {
            continue;
        }
        snap.items.push(ZItem {
            item_id: id,
            key,
            library_id: lib,
            type_name,
            date_added: added,
            fields,
            creators: creators_by_item.remove(&id).unwrap_or_default(),
            tags,
            deleted,
        });
    }
    snap.annotations
        .sort_by(|a, b| (a.parent_item_id, &a.sort_index).cmp(&(b.parent_item_id, &b.sort_index)));

    // Collections (nested by parentCollectionID).
    if table_exists(conn, "collections") {
        let parent = if has_column(conn, "collections", "parentCollectionID") {
            "parentCollectionID"
        } else {
            "NULL"
        };
        let key = if has_column(conn, "collections", "key") {
            "key"
        } else {
            "CAST(collectionID AS TEXT)"
        };
        let lib = if has_column(conn, "collections", "libraryID") {
            "libraryID"
        } else {
            "1"
        };
        let mut stmt = conn.prepare(&format!(
            "SELECT collectionID, {key}, {lib}, collectionName, {parent} FROM collections ORDER BY collectionName"
        ))?;
        let rows = stmt.query_map([], |r| {
            Ok(ZCollection {
                id: r.get(0)?,
                key: text(r, 1)?,
                library_id: r.get::<_, Option<i64>>(2)?.unwrap_or(1),
                name: text(r, 3)?,
                parent_id: r.get::<_, Option<i64>>(4)?,
                deleted: false,
            })
        })?;
        for r in rows {
            let mut c = r?;
            c.deleted = deleted_cols.contains(&c.id);
            snap.collections.push(c);
        }
    }
    if table_exists(conn, "collectionItems") {
        let mut stmt = conn.prepare("SELECT collectionID, itemID FROM collectionItems")?;
        let rows = stmt.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?)))?;
        for r in rows {
            snap.collection_items.push(r?);
        }
    }

    // Saved searches and their conditions.
    if table_exists(conn, "savedSearches") {
        let key = if has_column(conn, "savedSearches", "key") {
            "key"
        } else {
            "CAST(savedSearchID AS TEXT)"
        };
        let lib = if has_column(conn, "savedSearches", "libraryID") {
            "libraryID"
        } else {
            "1"
        };
        let mut stmt = conn.prepare(&format!("SELECT savedSearchID, {key}, {lib}, savedSearchName FROM savedSearches ORDER BY savedSearchName"))?;
        let rows = stmt.query_map([], |r| {
            Ok((
                r.get::<_, i64>(0)?,
                text(r, 1)?,
                r.get::<_, Option<i64>>(2)?.unwrap_or(1),
                text(r, 3)?,
            ))
        })?;
        let mut list = Vec::new();
        for r in rows {
            list.push(r?);
        }
        let has_conds = table_exists(conn, "savedSearchConditions");
        for (id, key, lib, name) in list {
            let mut conditions = Vec::new();
            if has_conds {
                let mut stmt = conn.prepare(
                    "SELECT condition, operator, value FROM savedSearchConditions WHERE savedSearchID = ?1 ORDER BY searchConditionID",
                )?;
                let rows = stmt.query_map(params![id], |r| {
                    Ok(ZCondition {
                        condition: text(r, 0)?,
                        operator: text(r, 1)?,
                        value: text(r, 2)?,
                    })
                })?;
                for r in rows {
                    conditions.push(r?);
                }
            }
            snap.searches.push(ZSearch {
                key,
                library_id: lib,
                name,
                conditions,
                deleted: deleted_searches.contains(&id),
            });
        }
    }

    // Related items.
    if table_exists(conn, "itemRelations") && table_exists(conn, "relationPredicates") {
        let mut stmt = conn.prepare(
            "SELECT ir.itemID, rp.predicate, ir.object FROM itemRelations ir
             JOIN relationPredicates rp ON rp.predicateID = ir.predicateID",
        )?;
        let rows = stmt.query_map([], |r| Ok((r.get::<_, i64>(0)?, text(r, 1)?, text(r, 2)?)))?;
        for r in rows {
            snap.relations.push(r?);
        }
    }

    // Coloured tags: a JSON list of {name, color} per library, in `syncedSettings` (current
    // databases) or `settings` (older ones).
    for (table, lib_expr) in [("syncedSettings", "libraryID"), ("settings", "1")] {
        if !table_exists(conn, table) {
            continue;
        }
        let lib_expr = if table == "syncedSettings" && !has_column(conn, table, "libraryID") {
            "1"
        } else {
            lib_expr
        };
        let Ok(mut stmt) = conn.prepare(&format!(
            "SELECT {lib_expr}, value FROM {table} WHERE setting = 'tagColors'"
        )) else {
            continue;
        };
        let rows = stmt.query_map([], |r| {
            Ok((r.get::<_, Option<i64>>(0)?.unwrap_or(1), text(r, 1)?))
        })?;
        for r in rows {
            let (lib, value) = r?;
            if let Ok(serde_json::Value::Array(list)) =
                serde_json::from_str::<serde_json::Value>(&value)
            {
                for e in list {
                    let name = e
                        .get("name")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .trim()
                        .to_string();
                    let color = e
                        .get("color")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .trim()
                        .to_ascii_lowercase();
                    if !name.is_empty()
                        && !snap
                            .tag_colors
                            .iter()
                            .any(|(l, n, _)| *l == lib && *n == name)
                    {
                        snap.tag_colors.push((lib, name, color));
                    }
                }
            }
        }
    }
    Ok(snap)
}
