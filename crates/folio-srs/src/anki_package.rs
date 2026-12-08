//! Anki `.apkg` package codec for the knowledge suites.
//!
//! Writing produces a schema-11 `collection.anki2` (the layout every Anki release since 2.1 and
//! AnkiMobile/AnkiDroid import) with a complete collection config, one deck per Folio deck
//! (parents included for `::` hierarchies), a Basic and a Cloze note type, tags, and one card per
//! cloze number. Cards arrive in Anki as new cards; Folio keeps its own review history.
//!
//! Reading accepts both schema 11 (`collection.anki2` / `collection.anki21`, note types and decks
//! in the `col` row) and the schema-18 package that recent Anki versions write
//! (`collection.anki21b`, zstd-compressed, with `notetypes`, `fields` and `decks` tables).
//! Field values are returned as Anki stores them (HTML); the caller converts them.

use std::collections::{BTreeMap, HashMap};
use std::io::{Cursor, Read, Write};

use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use sha1::{Digest, Sha1};

use crate::{Result, SrsError};

/// One note going into, or coming out of, a package.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PackageNote {
    /// Stable note GUID; Anki uses it to update a note that was imported before.
    pub guid: String,
    /// Deck name, `::`-separated for sub-decks.
    pub deck: String,
    /// Cloze note (`{{c1::...}}` in `front`) rather than Front/Back.
    pub cloze: bool,
    /// Front field (Text field for cloze notes), HTML.
    pub front: String,
    /// Back field (Back Extra for cloze notes), HTML.
    pub back: String,
    #[serde(default)]
    pub tags: Vec<String>,
    /// Further fields of an imported note type, in field order, as (name, value).
    #[serde(default)]
    pub extra_fields: Vec<(String, String)>,
    /// Anki note id (filled when reading).
    #[serde(default)]
    pub anki_note_id: Option<i64>,
    /// Note modification time in seconds (filled when reading).
    #[serde(default)]
    pub modified_s: Option<i64>,
    /// Note type name (filled when reading).
    #[serde(default)]
    pub note_type: Option<String>,
}

/// What a package held.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PackageContents {
    pub notes: Vec<PackageNote>,
    pub decks: Vec<String>,
    /// Notes whose fields reference images or sounds, which are not imported.
    pub notes_with_media: usize,
}

const BASIC_MODEL_ID: i64 = 1_733_000_000_001;
const CLOZE_MODEL_ID: i64 = 1_733_000_000_002;
const MODEL_CSS: &str = ".card {\n  font-family: arial;\n  font-size: 20px;\n  text-align: center;\n  color: black;\n  background-color: white;\n}\n.cloze {\n  font-weight: bold;\n  color: blue;\n}\n";
const LATEX_PRE: &str = "\\documentclass[12pt]{article}\n\\special{papersize=3in,5in}\n\\usepackage[utf8]{inputenc}\n\\usepackage{amssymb,amsmath}\n\\pagestyle{empty}\n\\setlength{\\parindent}{0in}\n\\begin{document}\n";
const LATEX_POST: &str = "\\end{document}";

const SCHEMA_11: &str = "
CREATE TABLE col (id integer primary key, crt integer not null, mod integer not null, scm integer not null, ver integer not null, dty integer not null, usn integer not null, ls integer not null, conf text not null, models text not null, decks text not null, dconf text not null, tags text not null);
CREATE TABLE notes (id integer primary key, guid text not null, mid integer not null, mod integer not null, usn integer not null, tags text not null, flds text not null, sfld integer not null, csum integer not null, flags integer not null, data text not null);
CREATE TABLE cards (id integer primary key, nid integer not null, did integer not null, ord integer not null, mod integer not null, usn integer not null, type integer not null, queue integer not null, due integer not null, ivl integer not null, factor integer not null, reps integer not null, lapses integer not null, left integer not null, odue integer not null, odid integer not null, flags integer not null, data text not null);
CREATE TABLE revlog (id integer primary key, cid integer not null, usn integer not null, ease integer not null, ivl integer not null, lastIvl integer not null, factor integer not null, time integer not null, type integer not null);
CREATE TABLE graves (usn integer not null, oid integer not null, type integer not null);
CREATE INDEX ix_notes_usn on notes (usn);
CREATE INDEX ix_cards_usn on cards (usn);
CREATE INDEX ix_revlog_usn on revlog (usn);
CREATE INDEX ix_cards_nid on cards (nid);
CREATE INDEX ix_cards_sched on cards (did, queue, due);
CREATE INDEX ix_revlog_cid on revlog (cid);
CREATE INDEX ix_notes_csum on notes (csum);
";

fn field_json(name: &str, ord: usize) -> serde_json::Value {
    serde_json::json!({
        "name": name, "ord": ord, "sticky": false, "rtl": false,
        "font": "Arial", "size": 20, "media": []
    })
}

fn models_json(now_s: i64) -> serde_json::Value {
    serde_json::json!({
        BASIC_MODEL_ID.to_string(): {
            "id": BASIC_MODEL_ID, "name": "Folio Basic", "type": 0, "mod": now_s, "usn": -1,
            "sortf": 0, "did": 1, "tags": [], "vers": [],
            "flds": [field_json("Front", 0), field_json("Back", 1)],
            "tmpls": [{
                "name": "Card 1", "ord": 0, "did": null, "bqfmt": "", "bafmt": "",
                "qfmt": "{{Front}}", "afmt": "{{FrontSide}}\n\n<hr id=answer>\n\n{{Back}}"
            }],
            "css": MODEL_CSS, "latexPre": LATEX_PRE, "latexPost": LATEX_POST, "latexsvg": false,
            "req": [[0, "any", [0]]]
        },
        CLOZE_MODEL_ID.to_string(): {
            "id": CLOZE_MODEL_ID, "name": "Folio Cloze", "type": 1, "mod": now_s, "usn": -1,
            "sortf": 0, "did": 1, "tags": [], "vers": [],
            "flds": [field_json("Text", 0), field_json("Back Extra", 1)],
            "tmpls": [{
                "name": "Cloze", "ord": 0, "did": null, "bqfmt": "", "bafmt": "",
                "qfmt": "{{cloze:Text}}", "afmt": "{{cloze:Text}}<br>\n{{Back Extra}}"
            }],
            "css": MODEL_CSS, "latexPre": LATEX_PRE, "latexPost": LATEX_POST, "latexsvg": false,
            "req": [[0, "any", [0]]]
        }
    })
}

fn deck_json(id: i64, name: &str, now_s: i64) -> serde_json::Value {
    serde_json::json!({
        "id": id, "name": name, "mod": now_s, "usn": -1, "desc": "", "dyn": 0, "conf": 1,
        "collapsed": false, "browserCollapsed": false, "extendNew": 0, "extendRev": 0,
        "newToday": [0, 0], "revToday": [0, 0], "lrnToday": [0, 0], "timeToday": [0, 0]
    })
}

fn dconf_json() -> serde_json::Value {
    serde_json::json!({
        "1": {
            "id": 1, "name": "Default", "mod": 0, "usn": 0, "maxTaken": 60, "autoplay": true,
            "timer": 0, "replayq": true, "dyn": false,
            "new": {"delays": [1.0, 10.0], "ints": [1, 4, 0], "initialFactor": 2500,
                    "order": 1, "perDay": 20, "bury": false},
            "lapse": {"delays": [10.0], "mult": 0.0, "minInt": 1, "leechFails": 8, "leechAction": 1},
            "rev": {"perDay": 200, "ease4": 1.3, "ivlFct": 1.0, "maxIvl": 36500, "bury": false,
                    "hardFactor": 1.2}
        }
    })
}

fn conf_json() -> serde_json::Value {
    serde_json::json!({
        "activeDecks": [1], "curDeck": 1, "newSpread": 0, "collapseTime": 1200, "timeLim": 0,
        "estTimes": true, "dueCounts": true, "curModel": BASIC_MODEL_ID.to_string(),
        "nextPos": 1, "sortType": "noteFld", "sortBackwards": false, "addToCur": true
    })
}

/// Anki's sort-field checksum: first 8 hex digits of SHA-1 over the field with HTML stripped.
fn field_checksum(field: &str) -> i64 {
    let plain = strip_html_for_sort(field);
    let digest = Sha1::digest(plain.as_bytes());
    i64::from(u32::from_be_bytes([
        digest[0], digest[1], digest[2], digest[3],
    ]))
}

/// Anki strips HTML for the sort field but keeps image file names (`<img src="a.png">` → ` a.png `).
fn keep_media_names(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut rest = s;
    while let Some(start) = rest.find("<img") {
        out.push_str(&rest[..start]);
        let tag_end = rest[start..]
            .find('>')
            .map(|e| start + e + 1)
            .unwrap_or(rest.len());
        let tag = &rest[start..tag_end];
        if let Some(src_at) = tag.find("src=") {
            let v = &tag[src_at + 4..];
            let name: String = match v.chars().next() {
                Some(q @ ('"' | '\'')) => v[1..].split(q).next().unwrap_or_default().to_string(),
                _ => v
                    .split([' ', '>', '/'])
                    .next()
                    .unwrap_or_default()
                    .to_string(),
            };
            out.push(' ');
            out.push_str(&name);
            out.push(' ');
        }
        rest = &rest[tag_end..];
    }
    out.push_str(rest);
    out
}

fn strip_html_for_sort(s: &str) -> String {
    let s = keep_media_names(s);
    let mut out = String::with_capacity(s.len());
    let mut in_tag = false;
    for ch in s.chars() {
        match ch {
            '<' => in_tag = true,
            '>' if in_tag => in_tag = false,
            _ if !in_tag => out.push(ch),
            _ => {}
        }
    }
    out.replace("&nbsp;", " ")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&amp;", "&")
        .trim()
        .to_string()
}

/// Distinct cloze numbers (`{{c3::...}}` → 3) in a cloze text, ascending.
pub fn cloze_numbers(text: &str) -> Vec<u32> {
    let mut found = std::collections::BTreeSet::new();
    let bytes = text.as_bytes();
    let mut i = 0;
    while i + 3 < bytes.len() {
        if bytes[i] == b'{'
            && bytes[i + 1] == b'{'
            && (bytes[i + 2] == b'c' || bytes[i + 2] == b'C')
        {
            let mut j = i + 3;
            let mut n: u32 = 0;
            let mut digits = 0;
            while j < bytes.len() && bytes[j].is_ascii_digit() && digits < 4 {
                n = n * 10 + u32::from(bytes[j] - b'0');
                j += 1;
                digits += 1;
            }
            if digits > 0 && n > 0 && text[j..].starts_with("::") {
                found.insert(n);
            }
            i = j.max(i + 1);
        } else {
            i += 1;
        }
    }
    found.into_iter().collect()
}

fn clean_tag(tag: &str) -> Option<String> {
    let t: String = tag.chars().filter(|c| !c.is_whitespace()).collect();
    (!t.is_empty()).then_some(t)
}

fn clean_deck_name(name: &str) -> String {
    let parts: Vec<&str> = name
        .split("::")
        .map(str::trim)
        .filter(|p| !p.is_empty())
        .collect();
    if parts.is_empty() {
        "Default".to_string()
    } else {
        parts.join("::")
    }
}

/// Writes notes into an Anki `.apkg` package and returns the bytes.
pub fn write_anki_package(notes: &[PackageNote]) -> Result<Vec<u8>> {
    let now_ms = crate::now_ms();
    let now_s = now_ms / 1000;

    // Deck ids: Default is 1; every other deck (and each parent of a sub-deck) gets its own id.
    let mut deck_ids: BTreeMap<String, i64> = BTreeMap::new();
    deck_ids.insert("Default".to_string(), 1);
    let mut next_deck_id = now_ms;
    for n in notes {
        let name = clean_deck_name(&n.deck);
        let parts: Vec<&str> = name.split("::").collect();
        for depth in 1..=parts.len() {
            let prefix = parts[..depth].join("::");
            deck_ids.entry(prefix).or_insert_with(|| {
                next_deck_id += 1;
                next_deck_id
            });
        }
    }
    let mut decks = serde_json::Map::new();
    for (name, id) in &deck_ids {
        decks.insert(id.to_string(), deck_json(*id, name, now_s));
    }

    let tmp = tempfile::NamedTempFile::new()?;
    {
        let mut conn = Connection::open(tmp.path())?;
        conn.execute_batch(SCHEMA_11)?;
        conn.execute(
            "INSERT INTO col VALUES (1, ?1, ?2, ?2, 11, 0, 0, 0, ?3, ?4, ?5, ?6, '{}')",
            params![
                now_s - now_s % 86_400,
                now_ms,
                conf_json().to_string(),
                models_json(now_s).to_string(),
                serde_json::Value::Object(decks).to_string(),
                dconf_json().to_string()
            ],
        )?;

        let tx = conn.transaction()?;
        let mut note_id = now_ms;
        let mut card_id = now_ms;
        let mut position: i64 = 0;
        for n in notes {
            note_id += 1;
            let did = deck_ids[&clean_deck_name(&n.deck)];
            let nums = if n.cloze {
                cloze_numbers(&n.front)
            } else {
                Vec::new()
            };
            // A "cloze" note without any {{cN::...}} would give Anki a note with no cards: send it as Basic.
            let (mid, ords): (i64, Vec<i64>) = if !nums.is_empty() {
                (
                    CLOZE_MODEL_ID,
                    nums.iter().map(|k| i64::from(*k) - 1).collect(),
                )
            } else {
                (BASIC_MODEL_ID, vec![0])
            };
            let tags: Vec<String> = n.tags.iter().filter_map(|t| clean_tag(t)).collect();
            let tags_field = if tags.is_empty() {
                String::new()
            } else {
                format!(" {} ", tags.join(" "))
            };
            let flds = format!("{}\x1f{}", n.front, n.back);
            let guid = if n.guid.trim().is_empty() {
                crate::new_id()
            } else {
                n.guid.clone()
            };
            tx.execute(
                "INSERT INTO notes VALUES (?1, ?2, ?3, ?4, -1, ?5, ?6, ?7, ?8, 0, '')",
                params![
                    note_id,
                    guid,
                    mid,
                    now_s,
                    tags_field,
                    flds,
                    strip_html_for_sort(&n.front),
                    field_checksum(&n.front)
                ],
            )?;
            position += 1;
            for ord in ords {
                card_id += 1;
                tx.execute(
                    "INSERT INTO cards VALUES (?1, ?2, ?3, ?4, ?5, -1, 0, 0, ?6, 0, 0, 0, 0, 0, 0, 0, 0, '')",
                    params![card_id, note_id, did, ord, now_s, position],
                )?;
            }
        }
        tx.commit()?;
    }

    let db_bytes = std::fs::read(tmp.path())?;
    let mut zip_buf = Cursor::new(Vec::new());
    {
        let mut z = zip::ZipWriter::new(&mut zip_buf);
        let opts = zip::write::SimpleFileOptions::default();
        z.start_file("collection.anki2", opts)?;
        z.write_all(&db_bytes)?;
        z.start_file("media", opts)?;
        z.write_all(b"{}")?;
        z.finish()?;
    }
    Ok(zip_buf.into_inner())
}

struct NoteTypeInfo {
    name: String,
    cloze: bool,
    fields: Vec<String>,
}

fn has_table(conn: &Connection, name: &str) -> Result<bool> {
    Ok(conn
        .query_row(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?1",
            [name],
            |_| Ok(()),
        )
        .optional()?
        .is_some())
}

/// Largest collection a package may expand to, so a crafted file cannot exhaust memory.
const MAX_COLLECTION_BYTES: u64 = 2 * 1024 * 1024 * 1024;

fn too_large() -> SrsError {
    SrsError::Package("the package's collection is larger than 2 GB".into())
}

fn decode_bounded(compressed: &[u8]) -> Result<Vec<u8>> {
    let decoder = zstd::stream::read::Decoder::new(compressed)?;
    let mut out = Vec::new();
    decoder
        .take(MAX_COLLECTION_BYTES + 1)
        .read_to_end(&mut out)?;
    if out.len() as u64 > MAX_COLLECTION_BYTES {
        return Err(too_large());
    }
    Ok(out)
}

fn read_collection_bytes(apkg: &[u8]) -> Result<Vec<u8>> {
    let mut archive = zip::ZipArchive::new(Cursor::new(apkg))?;
    for name in [
        "collection.anki21b",
        "collection.anki21",
        "collection.anki2",
    ] {
        if let Ok(f) = archive.by_name(name) {
            let mut raw = Vec::new();
            f.take(MAX_COLLECTION_BYTES + 1).read_to_end(&mut raw)?;
            if raw.len() as u64 > MAX_COLLECTION_BYTES {
                return Err(too_large());
            }
            return if name.ends_with('b') {
                decode_bounded(&raw)
            } else {
                Ok(raw)
            };
        }
    }
    Err(SrsError::Package(
        "this file is not an Anki package: it holds no collection.anki2, .anki21 or .anki21b"
            .into(),
    ))
}

/// Reads the notes of an Anki `.apkg` package.
pub fn read_anki_package(apkg: &[u8]) -> Result<PackageContents> {
    let db_bytes = read_collection_bytes(apkg)?;
    let tmp = tempfile::NamedTempFile::new()?;
    std::fs::write(tmp.path(), &db_bytes)?;
    let conn = Connection::open(tmp.path())?;

    let mut types: HashMap<i64, NoteTypeInfo> = HashMap::new();
    let mut deck_names: HashMap<i64, String> = HashMap::new();

    if has_table(&conn, "notetypes")? {
        // Schema 18: note types, fields and decks live in their own tables. The note-type kind is
        // inside a protobuf blob, so cloze types are recognised by their template using `cloze:`.
        let mut st = conn.prepare("SELECT id, name FROM notetypes")?;
        let rows = st.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)))?;
        for row in rows {
            let (id, name) = row?;
            types.insert(
                id,
                NoteTypeInfo {
                    name,
                    cloze: false,
                    fields: Vec::new(),
                },
            );
        }
        let mut st = conn.prepare("SELECT ntid, name FROM fields ORDER BY ntid, ord")?;
        let rows = st.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)))?;
        for row in rows {
            let (ntid, name) = row?;
            if let Some(t) = types.get_mut(&ntid) {
                t.fields.push(name);
            }
        }
        if has_table(&conn, "templates")? {
            let mut st = conn.prepare("SELECT ntid, config FROM templates")?;
            let rows = st.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, Vec<u8>>(1)?)))?;
            for row in rows {
                let (ntid, config) = row?;
                if String::from_utf8_lossy(&config).contains("{{cloze:")
                    && let Some(t) = types.get_mut(&ntid)
                {
                    t.cloze = true;
                }
            }
        }
        let mut st = conn.prepare("SELECT id, name FROM decks")?;
        let rows = st.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)))?;
        for row in rows {
            let (id, name) = row?;
            deck_names.insert(id, name.replace('\x1f', "::"));
        }
    } else {
        let (models, decks): (String, String) =
            conn.query_row("SELECT models, decks FROM col LIMIT 1", [], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })?;
        let models: serde_json::Value = serde_json::from_str(&models)?;
        if let Some(map) = models.as_object() {
            for m in map.values() {
                let id = m
                    .get("id")
                    .and_then(serde_json::Value::as_i64)
                    .unwrap_or_default();
                let mut fields: Vec<(i64, String)> = m
                    .get("flds")
                    .and_then(serde_json::Value::as_array)
                    .map(|a| {
                        a.iter()
                            .map(|f| {
                                (
                                    f.get("ord")
                                        .and_then(serde_json::Value::as_i64)
                                        .unwrap_or_default(),
                                    f.get("name")
                                        .and_then(serde_json::Value::as_str)
                                        .unwrap_or_default()
                                        .to_string(),
                                )
                            })
                            .collect()
                    })
                    .unwrap_or_default();
                fields.sort_by_key(|(o, _)| *o);
                types.insert(
                    id,
                    NoteTypeInfo {
                        name: m
                            .get("name")
                            .and_then(serde_json::Value::as_str)
                            .unwrap_or("Basic")
                            .to_string(),
                        cloze: m.get("type").and_then(serde_json::Value::as_i64) == Some(1),
                        fields: fields.into_iter().map(|(_, n)| n).collect(),
                    },
                );
            }
        }
        let decks: serde_json::Value = serde_json::from_str(&decks)?;
        if let Some(map) = decks.as_object() {
            for d in map.values() {
                if let (Some(id), Some(name)) = (
                    d.get("id").and_then(serde_json::Value::as_i64),
                    d.get("name").and_then(serde_json::Value::as_str),
                ) {
                    deck_names.insert(id, name.to_string());
                }
            }
        }
    }

    // Each note's deck is the deck of its first card.
    let mut note_deck: HashMap<i64, i64> = HashMap::new();
    {
        let mut st = conn.prepare("SELECT nid, did FROM cards ORDER BY nid, ord")?;
        let rows = st.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?)))?;
        for row in rows {
            let (nid, did) = row?;
            note_deck.entry(nid).or_insert(did);
        }
    }

    let mut notes = Vec::new();
    let mut used_decks: Vec<String> = Vec::new();
    let mut notes_with_media = 0;
    let mut st = conn.prepare("SELECT id, guid, mid, mod, tags, flds FROM notes ORDER BY id")?;
    let rows = st.query_map([], |r| {
        Ok((
            r.get::<_, i64>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, i64>(2)?,
            r.get::<_, i64>(3)?,
            r.get::<_, String>(4)?,
            r.get::<_, String>(5)?,
        ))
    })?;
    for row in rows {
        let (id, guid, mid, modified, tags, flds) = row?;
        let values: Vec<String> = flds.split('\x1f').map(str::to_string).collect();
        let info = types.get(&mid);
        let names: Vec<String> = info.map(|t| t.fields.clone()).unwrap_or_default();
        let name_at = |i: usize| {
            names
                .get(i)
                .cloned()
                .unwrap_or_else(|| format!("Field {}", i + 1))
        };
        let front = values.first().cloned().unwrap_or_default();
        let cloze = info.map(|t| t.cloze).unwrap_or(false)
            || !cloze_numbers(&front).is_empty() && values.len() <= 2;
        let back_idx = if cloze {
            names
                .iter()
                .position(|n| {
                    n.eq_ignore_ascii_case("Back Extra") || n.eq_ignore_ascii_case("Extra")
                })
                .unwrap_or(1)
        } else {
            1
        };
        let back = values.get(back_idx).cloned().unwrap_or_default();
        let extra_fields: Vec<(String, String)> = values
            .iter()
            .enumerate()
            .filter(|(i, v)| *i != 0 && *i != back_idx && !v.trim().is_empty())
            .map(|(i, v)| (name_at(i), v.clone()))
            .collect();
        if values
            .iter()
            .any(|v| v.contains("<img") || v.contains("[sound:"))
        {
            notes_with_media += 1;
        }
        let deck = note_deck
            .get(&id)
            .and_then(|did| deck_names.get(did))
            .cloned()
            .unwrap_or_else(|| "Default".to_string());
        if !used_decks.contains(&deck) {
            used_decks.push(deck.clone());
        }
        notes.push(PackageNote {
            guid,
            deck,
            cloze,
            front,
            back,
            tags: tags.split_whitespace().map(str::to_string).collect(),
            extra_fields,
            anki_note_id: Some(id),
            modified_s: Some(modified),
            note_type: info.map(|t| t.name.clone()),
        });
    }
    Ok(PackageContents {
        notes,
        decks: used_decks,
        notes_with_media,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn note(
        guid: &str,
        deck: &str,
        cloze: bool,
        front: &str,
        back: &str,
        tags: &[&str],
    ) -> PackageNote {
        PackageNote {
            guid: guid.into(),
            deck: deck.into(),
            cloze,
            front: front.into(),
            back: back.into(),
            tags: tags.iter().map(|t| t.to_string()).collect(),
            extra_fields: Vec::new(),
            anki_note_id: None,
            modified_s: None,
            note_type: None,
        }
    }

    #[test]
    fn cloze_numbers_are_found_once_each() {
        assert_eq!(
            cloze_numbers("{{c1::a}} and {{c2::b::hint}} and {{c1::c}}"),
            vec![1, 2]
        );
        assert_eq!(
            cloze_numbers("no cloze {{c::x}} {c1::y}"),
            Vec::<u32>::new()
        );
        assert_eq!(cloze_numbers("{{C12::x}}"), vec![12]);
    }

    #[test]
    fn package_round_trips_decks_cloze_and_tags() {
        let notes = vec![
            note(
                "g1",
                "Methods::Stats",
                false,
                "What is <b>alpha</b>?",
                "Type I error rate",
                &["stats", "exam"],
            ),
            note(
                "g2",
                "Methods",
                true,
                "{{c1::FSRS}} models {{c2::stability}}",
                "Ye 2024",
                &[],
            ),
            note("g3", "", false, "Plain", "Card", &[]),
        ];
        let bytes = write_anki_package(&notes).unwrap();
        let back = read_anki_package(&bytes).unwrap();
        assert_eq!(back.notes.len(), 3);
        assert_eq!(back.notes[0].deck, "Methods::Stats");
        assert_eq!(back.notes[0].tags, vec!["stats", "exam"]);
        assert!(!back.notes[0].cloze);
        assert_eq!(back.notes[0].front, "What is <b>alpha</b>?");
        assert!(back.notes[1].cloze);
        assert_eq!(back.notes[1].back, "Ye 2024");
        assert_eq!(back.notes[1].note_type.as_deref(), Some("Folio Cloze"));
        assert_eq!(back.notes[2].deck, "Default");
        assert_eq!(back.notes[1].guid, "g2");

        // One card per cloze number, every card in an existing deck, parents present.
        let db = read_collection_bytes(&bytes).unwrap();
        let tmp = tempfile::NamedTempFile::new().unwrap();
        std::fs::write(tmp.path(), &db).unwrap();
        let conn = Connection::open(tmp.path()).unwrap();
        let n_cards: i64 = conn
            .query_row("SELECT count(*) FROM cards", [], |r| r.get(0))
            .unwrap();
        assert_eq!(n_cards, 4);
        let decks: String = conn
            .query_row("SELECT decks FROM col", [], |r| r.get(0))
            .unwrap();
        let decks: serde_json::Value = serde_json::from_str(&decks).unwrap();
        let names: Vec<&str> = decks
            .as_object()
            .unwrap()
            .values()
            .filter_map(|d| d["name"].as_str())
            .collect();
        for want in ["Default", "Methods", "Methods::Stats"] {
            assert!(names.contains(&want), "missing deck {want}");
        }
        let orphan: i64 = conn
            .query_row(
                "SELECT count(*) FROM cards WHERE nid NOT IN (SELECT id FROM notes)",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(orphan, 0);
        let csum: i64 = conn
            .query_row("SELECT csum FROM notes WHERE guid='g1'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(csum, field_checksum("What is alpha?"));
    }

    #[test]
    fn reads_schema_18_tables() {
        let tmp = tempfile::NamedTempFile::new().unwrap();
        {
            let conn = Connection::open(tmp.path()).unwrap();
            conn.execute_batch(
                "CREATE TABLE notetypes (id integer primary key, name text, mtime_secs integer, usn integer, config blob);
                 CREATE TABLE fields (ntid integer, ord integer, name text, config blob);
                 CREATE TABLE templates (ntid integer, ord integer, name text, mtime_secs integer, usn integer, config blob);
                 CREATE TABLE decks (id integer primary key, name text, mtime_secs integer, usn integer, common blob, kind blob);
                 CREATE TABLE notes (id integer primary key, guid text, mid integer, mod integer, usn integer, tags text, flds text, sfld integer, csum integer, flags integer, data text);
                 CREATE TABLE cards (id integer primary key, nid integer, did integer, ord integer);
                 INSERT INTO notetypes VALUES (5, 'Cloze', 0, 0, x'');
                 INSERT INTO fields VALUES (5, 0, 'Text', x''), (5, 1, 'Back Extra', x'');
                 INSERT INTO templates VALUES (5, 0, 'Cloze', 0, 0, CAST('{{cloze:Text}}' AS BLOB));
                 INSERT INTO decks VALUES (9, 'Bio' || char(31) || 'Cells', 0, 0, x'', x'');
                 INSERT INTO notes VALUES (77, 'gx', 5, 1700000000, 0, ' bio ', '{{c1::Mitochondria}} make ATP' || char(31) || '<img src=\"a.png\">', '', 0, 0, '');
                 INSERT INTO cards VALUES (1, 77, 9, 0);",
            )
            .unwrap();
        }
        let db = std::fs::read(tmp.path()).unwrap();
        let mut buf = Cursor::new(Vec::new());
        {
            let mut z = zip::ZipWriter::new(&mut buf);
            let opts = zip::write::SimpleFileOptions::default();
            z.start_file("collection.anki21b", opts).unwrap();
            z.write_all(&zstd::encode_all(db.as_slice(), 3).unwrap())
                .unwrap();
            z.finish().unwrap();
        }
        let got = read_anki_package(&buf.into_inner()).unwrap();
        assert_eq!(got.notes.len(), 1);
        let n = &got.notes[0];
        assert!(n.cloze);
        assert_eq!(n.deck, "Bio::Cells");
        assert_eq!(n.tags, vec!["bio"]);
        assert_eq!(n.anki_note_id, Some(77));
        assert_eq!(got.notes_with_media, 1);
    }

    #[test]
    fn checksum_keeps_image_names_and_empty_cloze_is_basic() {
        assert_ne!(
            field_checksum("<img src=\"a.png\">"),
            field_checksum("<img src=\"b.png\">")
        );
        assert_eq!(
            strip_html_for_sort("x <img src='a b.png'> y")
                .split_whitespace()
                .collect::<Vec<_>>(),
            vec!["x", "a", "b.png", "y"]
        );
        let bytes =
            write_anki_package(&[note("g", "", true, "no deletions here", "", &[])]).unwrap();
        let got = read_anki_package(&bytes).unwrap();
        assert!(!got.notes[0].cloze);
        assert_eq!(got.notes[0].note_type.as_deref(), Some("Folio Basic"));
    }

    #[test]
    fn rejects_files_that_are_not_packages() {
        let mut buf = Cursor::new(Vec::new());
        {
            let mut z = zip::ZipWriter::new(&mut buf);
            z.start_file("readme.txt", zip::write::SimpleFileOptions::default())
                .unwrap();
            z.write_all(b"hi").unwrap();
            z.finish().unwrap();
        }
        assert!(read_anki_package(&buf.into_inner()).is_err());
        assert!(read_anki_package(b"not a zip").is_err());
    }
}
