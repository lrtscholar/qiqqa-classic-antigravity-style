//! Save sessions, PDF attachments, duplicate checks and learned library proxies for the
//! browser connector (`connector.rs` does the HTTP side).
//!
//! A batch save from the extension is one session. Each item carries a key chosen by the
//! extension, so a step that is sent twice (the extension's service worker can be stopped and
//! resumed at any time) finds the item it already saved instead of saving it again.
//!
//! Items arrive in two shapes:
//! - structured (Zotero-style fields): saved here at once, as the connector always did;
//! - raw RIS, BibTeX, CSL-JSON or PubMed text: handed to the app (event
//!   `folio://connector-items`), which parses it with the same code as file import and then
//!   calls [`ConnectorHub::bind`] with the record it made. A PDF that arrives before that is
//!   kept in a waiting file and attached on bind.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::connector::{ConnectorBackend, Reply, capture_browser_items};
use crate::{Result, StudioEngine};
use folio_store::IdentityRow;

/// A session not used for this long is forgotten (and its waiting PDFs deleted).
pub const SESSION_IDLE_MS: i64 = 6 * 3600 * 1000;
/// Most sessions kept at once; the least recently used goes first.
pub const MAX_SESSIONS: usize = 64;
/// Most items one session may hold.
pub const MAX_ITEMS_PER_SESSION: usize = 1000;
/// Largest raw record text (RIS, BibTeX, CSL-JSON, PubMed) accepted for one item.
pub const MAX_RAW_RECORD: usize = 512 * 1024;
/// Most items one duplicate check may ask about.
pub const MAX_CHECK_ITEMS: usize = 500;
/// File in the app data folder holding learned proxy rules.
pub const PROXIES_FILE: &str = "connector_proxies.json";
/// Most proxy rules kept.
pub const MAX_PROXY_RULES: usize = 20;
const PENDING_DIR: &str = "connector_pending";
const RAW_FORMATS: [&str; 4] = ["ris", "bibtex", "csl-json", "nbib"];

/// Where the items of a session go: tags, reading stage, a note, and a collection the app
/// files the saved records into.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionTarget {
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reading_stage: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub collection_id: Option<String>,
}

fn clean_text(v: &Value, max: usize) -> Option<String> {
    let s = v.as_str()?.trim();
    if s.is_empty() {
        return None;
    }
    Some(s.chars().take(max).collect())
}

impl SessionTarget {
    /// Reads a target from `{tags, readingStage, note, collectionId}`. `tags` may be an array
    /// or a comma-separated string (the Zotero Connector sends either). Values are trimmed
    /// and capped; unknown fields are ignored.
    pub fn from_json(v: &Value) -> SessionTarget {
        let mut tags: Vec<String> = Vec::new();
        let raw_tags: Vec<String> = match &v["tags"] {
            Value::Array(a) => a
                .iter()
                .filter_map(|t| t.as_str().map(str::to_string))
                .collect(),
            Value::String(s) => s.split(',').map(str::to_string).collect(),
            _ => Vec::new(),
        };
        for t in raw_tags {
            let t: String = t.split_whitespace().collect::<Vec<_>>().join(" ");
            let t: String = t.chars().take(80).collect();
            if !t.is_empty() && !tags.iter().any(|x| x.eq_ignore_ascii_case(&t)) && tags.len() < 40
            {
                tags.push(t);
            }
        }
        SessionTarget {
            tags,
            reading_stage: clean_text(&v["readingStage"], 40),
            note: clean_text(&v["note"], 10_000),
            collection_id: clean_text(&v["collectionId"], 200),
        }
    }
}

/// What happened to one item of a session.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ItemStatus {
    /// Raw record handed to the app; not yet bound to a library record.
    Pending,
    Saved,
    /// Already in the library; nothing new was saved.
    Duplicate,
    Failed,
}

/// What happened to an item's PDF.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum PdfStatus {
    None,
    /// Received before the record was saved; attached when it is.
    Waiting,
    Attached,
    Refused,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionItem {
    pub key: String,
    pub title: String,
    pub status: ItemStatus,
    pub doc_id: Option<String>,
    pub message: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub filing_error: Option<String>,
    pub pdf: PdfStatus,
    /// Duplicates only: whether the record already in the library has a file. When it has
    /// none, the extension still sends the PDF and it is attached to that record.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub has_file: Option<bool>,
    #[serde(skip)]
    waiting_pdf: Option<PathBuf>,
}

/// True when the record exists and already has its own file (PDF or EPUB).
fn doc_has_file(engine: &StudioEngine, doc_id: &str) -> Result<bool> {
    Ok(engine
        .store()
        .get_document(doc_id)?
        .is_some_and(|d| d.content_blake3.is_some()))
}

/// Attaches a captured PDF to `doc` when the record may take it: one saved by this session, or
/// a duplicate that has no file yet (only the missing file is added; an existing one is never
/// replaced). `None` when the record already has a file.
fn attach_captured_pdf(
    engine: &mut StudioEngine,
    status: ItemStatus,
    doc: &str,
    title: &str,
    bytes: &[u8],
) -> Option<Result<()>> {
    let allowed = match status {
        ItemStatus::Saved => true,
        ItemStatus::Duplicate => !doc_has_file(engine, doc).unwrap_or(true),
        _ => false,
    };
    if !allowed {
        return None;
    }
    let name = format!("{}.pdf", safe_file_part(title));
    Some(
        engine
            .attach_bytes_to_vanilla_doc(doc, &name, bytes)
            .map(|_| ()),
    )
}

#[derive(Debug, Clone)]
pub struct Session {
    pub id: String,
    pub target: SessionTarget,
    pub library_id: String,
    items: BTreeMap<String, SessionItem>,
    order: Vec<String>,
    touched_ms: i64,
}

impl Session {
    fn new(id: &str, library_id: &str, now: i64) -> Self {
        Session {
            id: id.to_string(),
            target: SessionTarget::default(),
            library_id: library_id.to_owned(),
            items: BTreeMap::new(),
            order: Vec::new(),
            touched_ms: now,
        }
    }

    /// Items in the order they arrived.
    pub fn items(&self) -> Vec<&SessionItem> {
        self.order
            .iter()
            .filter_map(|k| self.items.get(k))
            .collect()
    }

    /// Library records this session created (not duplicates, which belong to the user).
    pub fn saved_doc_ids(&self) -> Vec<String> {
        self.items()
            .into_iter()
            .filter(|i| i.status == ItemStatus::Saved)
            .filter_map(|i| i.doc_id.clone())
            .collect()
    }

    fn progress_json(&self) -> Value {
        json!({
            "sessionID": self.id,
            "target": self.target,
            "items": self.items(),
        })
    }

    fn put(&mut self, item: SessionItem) {
        if !self.items.contains_key(&item.key) {
            self.order.push(item.key.clone());
        }
        self.items.insert(item.key.clone(), item);
    }
}

/// One record the app made (or found) for a raw item; sent back through [`ConnectorHub::bind`].
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Binding {
    pub key: String,
    #[serde(default)]
    pub doc_id: Option<String>,
    /// `saved`, `duplicate` or `failed`.
    pub status: String,
    #[serde(default)]
    pub message: Option<String>,
}

/// An app event the connector thread should emit after a request.
#[derive(Debug, Clone)]
pub struct ConnectorEvent {
    pub name: &'static str,
    pub payload: Value,
}

/// Lower-case DOI without a resolver prefix.
pub fn normalize_doi(raw: &str) -> String {
    let t = raw.trim().to_ascii_lowercase();
    let t = t
        .trim_start_matches("https://")
        .trim_start_matches("http://")
        .trim_start_matches("dx.")
        .trim_start_matches("doi.org/")
        .trim_start_matches("doi:")
        .trim();
    if t.starts_with("10.") {
        t.trim_end_matches(['.', ',', ';']).to_string()
    } else {
        String::new()
    }
}

/// Lower-case title with punctuation and runs of spaces collapsed to one space.
pub fn normalize_title(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut space = false;
    for c in raw.chars().flat_map(char::to_lowercase) {
        if c.is_alphanumeric() {
            if space && !out.is_empty() {
                out.push(' ');
            }
            space = false;
            out.push(c);
        } else {
            space = true;
        }
    }
    out
}

fn safe_file_part(s: &str) -> String {
    let cleaned: String = s
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '_' })
        .take(60)
        .collect();
    if cleaned.is_empty() {
        "item".into()
    } else {
        cleaned
    }
}

fn valid_session_id(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 100
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

fn now_ms() -> i64 {
    folio_model::now_ms()
}

/// Sessions and proxy rules of the running connector.
#[derive(Debug)]
pub struct ConnectorHub {
    data_dir: PathBuf,
    sessions: HashMap<String, Session>,
    proxies: Vec<ProxyRule>,
    active_library: Option<String>,
    /// The collection selected in the app's library (Zotero's "selected collection"): the
    /// default target of the extension's picker and of Zotero Connector saves.
    selected_collection: Option<String>,
    /// Records the user marked as "not duplicates" of a record with the same title: a title
    /// match on one of them does not make a captured item a duplicate (a DOI match still does).
    not_duplicate_ids: HashSet<String>,
}

impl ConnectorHub {
    /// Opens the hub for `data_dir`, loading saved proxy rules and removing PDFs left
    /// waiting by an earlier run (their sessions are gone).
    pub fn new(data_dir: &Path) -> Self {
        let proxies = std::fs::read_to_string(data_dir.join(PROXIES_FILE))
            .ok()
            .and_then(|raw| serde_json::from_str::<Vec<Value>>(&raw).ok())
            .map(|list| list.iter().filter_map(ProxyRule::validated).collect())
            .unwrap_or_default();
        let _ = std::fs::remove_dir_all(data_dir.join(PENDING_DIR));
        ConnectorHub {
            data_dir: data_dir.to_path_buf(),
            sessions: HashMap::new(),
            proxies,
            active_library: None,
            selected_collection: None,
            not_duplicate_ids: HashSet::new(),
        }
    }

    /// What the app tells the connector about its library: the selected collection (`None`
    /// for My library or a special view) and the records marked "not duplicates".
    pub fn set_library_hints(
        &mut self,
        selected_collection: Option<String>,
        not_duplicate_ids: Vec<String>,
    ) {
        self.selected_collection = selected_collection
            .map(|s| s.trim().chars().take(200).collect::<String>())
            .filter(|s| !s.is_empty());
        self.not_duplicate_ids = not_duplicate_ids.into_iter().take(100_000).collect();
    }

    pub fn set_active_library(&mut self, library_id: String) {
        if self.active_library.as_deref() != Some(&library_id) {
            self.active_library = Some(library_id);
            self.set_library_hints(None, Vec::new());
        }
    }

    fn active_library<'a>(&'a self, fallback: &'a str) -> &'a str {
        self.active_library.as_deref().unwrap_or(fallback)
    }

    pub fn selected_collection_id(&self) -> Option<&str> {
        self.selected_collection.as_deref()
    }

    pub fn session(&self, id: &str) -> Option<&Session> {
        self.sessions.get(id)
    }

    /// Drops idle sessions, and the least recently used ones beyond [`MAX_SESSIONS`].
    pub fn expire(&mut self, now: i64) {
        let mut ids: Vec<(i64, String)> = self
            .sessions
            .values()
            .map(|s| (s.touched_ms, s.id.clone()))
            .collect();
        ids.sort();
        let excess = ids.len().saturating_sub(MAX_SESSIONS);
        for (i, (touched, id)) in ids.into_iter().enumerate() {
            if (i < excess || now - touched > SESSION_IDLE_MS)
                && let Some(s) = self.sessions.remove(&id)
            {
                for item in s.items.values() {
                    if let Some(p) = &item.waiting_pdf {
                        let _ = std::fs::remove_file(p);
                    }
                }
            }
        }
    }

    fn touch(&mut self, id: &str, library_id: &str, now: i64) -> &mut Session {
        let s = self
            .sessions
            .entry(id.to_string())
            .or_insert_with(|| Session::new(id, library_id, now));
        s.touched_ms = now;
        s
    }

    /// Records the library record the app made for raw item `key` and attaches a PDF that
    /// was waiting for it. Returns the session's progress.
    pub fn bind(
        &mut self,
        engine: &mut StudioEngine,
        session_id: &str,
        bindings: &[Binding],
    ) -> Result<Value> {
        self.bind_with_events(engine, session_id, bindings)
            .map(|(v, _)| v)
    }

    /// [`ConnectorHub::bind`], plus a `folio://connector-attachment` event for every waiting
    /// PDF it attached (the app names those files with the file-name template).
    pub fn bind_with_events(
        &mut self,
        engine: &mut StudioEngine,
        session_id: &str,
        bindings: &[Binding],
    ) -> Result<(Value, Vec<ConnectorEvent>)> {
        let now = now_ms();
        let mut events = Vec::new();
        let Some(session) = self.sessions.get_mut(session_id) else {
            return Ok((json!({ "error": "SESSION_NOT_FOUND" }), events));
        };
        session.touched_ms = now;
        for b in bindings {
            let Some(item) = session.items.get_mut(&b.key) else {
                continue;
            };
            if item.status != ItemStatus::Pending {
                continue;
            }
            item.message = b.message.clone().map(|m| m.chars().take(300).collect());
            let valid_doc = match &b.doc_id {
                Some(id)
                    if engine.store().get_document(id)?.is_some_and(|d| {
                        d.library_id == session.library_id && d.deleted_hlc.is_none()
                    }) =>
                {
                    Some(id)
                }
                _ => None,
            };
            if b.doc_id.is_some() && valid_doc.is_none() {
                item.message = Some("the saved item is not in the session's library".into());
            }
            match (b.status.as_str(), valid_doc) {
                ("saved", Some(doc)) => {
                    item.status = ItemStatus::Saved;
                    item.doc_id = Some(doc.clone());
                    if let Err(e) = engine.move_connector_collection(
                        &session.library_id,
                        std::slice::from_ref(doc),
                        None,
                        session.target.collection_id.as_deref(),
                    ) {
                        item.filing_error = Some(format!("Could not file the saved item: {e}"));
                    }
                }
                ("duplicate", Some(doc)) => {
                    item.status = ItemStatus::Duplicate;
                    item.doc_id = Some(doc.clone());
                    item.has_file = Some(doc_has_file(engine, doc)?);
                }
                _ => item.status = ItemStatus::Failed,
            }
            if let Some(path) = item.waiting_pdf.take() {
                let bytes = std::fs::read(&path).ok();
                let _ = std::fs::remove_file(&path);
                let attached = match (&item.doc_id, bytes) {
                    (Some(doc), Some(bytes)) => {
                        attach_captured_pdf(engine, item.status, doc, &item.title, &bytes)
                    }
                    _ => None,
                };
                item.pdf = match attached {
                    Some(Ok(())) => {
                        events.push(ConnectorEvent {
                            name: "folio://connector-attachment",
                            payload: json!({ "sessionId": session_id, "key": item.key, "docId": item.doc_id }),
                        });
                        PdfStatus::Attached
                    }
                    _ => PdfStatus::Refused,
                };
            }
        }
        Ok((session.progress_json(), events))
    }

    pub fn proxies(&self) -> &[ProxyRule] {
        &self.proxies
    }

    fn waiting_path(&self, session: &str, key: &str) -> PathBuf {
        self.data_dir.join(PENDING_DIR).join(format!(
            "{}_{}_{}.pdf",
            safe_file_part(session),
            safe_file_part(key),
            folio_model::new_id()
        ))
    }
}

/// The connector backend used by the desktop app: sessions in `hub`, records in `engine`.
/// Lock order is always hub, then engine.
pub struct HubBackend<'a> {
    pub hub: &'a Mutex<ConnectorHub>,
    pub engine: &'a Mutex<StudioEngine>,
    pub library_id: &'a str,
    events: Vec<ConnectorEvent>,
}

fn poisoned() -> crate::AppError {
    crate::AppError::Io(std::io::Error::other("connector lock poisoned"))
}

fn item_key(item: &Value) -> Option<String> {
    match (&item["key"], &item["id"]) {
        (Value::String(s), _) | (Value::Null, Value::String(s)) if !s.is_empty() => {
            Some(s.chars().take(200).collect())
        }
        (Value::Null, Value::Number(n)) => Some(n.to_string()),
        _ => None,
    }
}

/// Finds an existing record with the same DOI, else the same title (and year when both
/// carry one). Returns the record id and how it matched.
fn find_existing(
    rows: &[IdentityRow],
    doi: &str,
    title: &str,
    year: Option<i32>,
    not_duplicates: &HashSet<String>,
) -> Option<(String, &'static str)> {
    if let Some(id) = find_existing_doi(rows, &normalize_doi(doi)) {
        return Some((id.to_owned(), "doi"));
    }
    let t = normalize_title(title);
    if t.len() < 8 {
        return None;
    }
    rows.iter()
        .find(|r| {
            !not_duplicates.contains(&r.0)
                && normalize_title(&r.2) == t
                && match (year, r.3) {
                    (Some(a), Some(b)) => a == b,
                    _ => true,
                }
        })
        .map(|r| (r.0.clone(), "title"))
}

/// Returns a live match for an already normalized DOI from the library's identity rows.
fn find_existing_doi<'a>(rows: &'a [IdentityRow], doi: &str) -> Option<&'a str> {
    if doi.is_empty() {
        return None;
    }
    rows.iter()
        .find(|r| r.1.as_deref().map(normalize_doi).as_deref() == Some(doi))
        .map(|r| r.0.as_str())
}

fn year_of(v: &Value) -> Option<i32> {
    match v {
        Value::Number(n) => n.as_i64().map(|y| y as i32),
        Value::String(s) => {
            let digits: String = s
                .chars()
                .skip_while(|c| !c.is_ascii_digit())
                .take(4)
                .collect();
            digits
                .parse()
                .ok()
                .filter(|y: &i32| (1000..3000).contains(y))
        }
        _ => None,
    }
}

impl<'a> HubBackend<'a> {
    pub fn new(
        hub: &'a Mutex<ConnectorHub>,
        engine: &'a Mutex<StudioEngine>,
        library_id: &'a str,
    ) -> Self {
        HubBackend {
            hub,
            engine,
            library_id,
            events: Vec::new(),
        }
    }

    /// Events to emit to the app, in order.
    pub fn take_events(&mut self) -> Vec<ConnectorEvent> {
        std::mem::take(&mut self.events)
    }

    fn emit(&mut self, name: &'static str, payload: Value) {
        self.events.push(ConnectorEvent { name, payload });
    }

    fn session_id_of(body: &Value) -> Option<String> {
        body["sessionID"]
            .as_str()
            .filter(|s| valid_session_id(s))
            .map(str::to_string)
    }
}

impl ConnectorBackend for HubBackend<'_> {
    fn save_items(&mut self, payload: &Value) -> Result<Reply> {
        let reserved = payload["reservedSession"].as_bool() == Some(true);
        let Some(sid) = Self::session_id_of(payload) else {
            if reserved {
                return Ok(Reply::error("409 Conflict", "SESSION_NOT_FOUND"));
            }
            // No session: the original one-shot save (single page, Zotero Connector).
            let hub = self.hub.lock().map_err(|_| poisoned())?;
            let library = hub.active_library(self.library_id);
            let mut engine = self.engine.lock().map_err(|_| poisoned())?;
            let target = hub.selected_collection.as_deref();
            if !validate_capture_collection(&engine, library, target)? {
                return Ok(no_capture_collection());
            }
            let res = capture_browser_items(&mut engine, library, payload)?;
            let mut result = serde_json::to_value(&res).unwrap_or_default();
            result["libraryId"] = json!(library);
            if let Err(e) = engine.move_connector_collection(library, &res.doc_ids, None, target) {
                result["filingError"] = json!(format!("Could not file the saved items: {e}"));
            }
            drop(engine);
            drop(hub);
            if res.saved > 0 {
                self.emit("folio://capture-received", result.clone());
            }
            return Ok(Reply::new("201 Created", result));
        };
        let now = now_ms();
        let mut hub = self.hub.lock().map_err(|_| poisoned())?;
        hub.expire(now);
        if reserved && hub.session(&sid).is_none() {
            return Ok(Reply::error("409 Conflict", "SESSION_NOT_FOUND"));
        }
        let active = hub.active_library(self.library_id).to_owned();
        let library = hub
            .session(&sid)
            .map_or_else(|| active.clone(), |s| s.library_id.clone());
        let mut not_dups = if active == library {
            hub.not_duplicate_ids.clone()
        } else {
            HashSet::new()
        };
        let mut engine = self.engine.lock().map_err(|_| poisoned())?;
        not_dups.extend(library_not_duplicates(&engine, &library)?);
        let is_new = !hub.sessions.contains_key(&sid);
        let target = if let Some(session) = hub.session(&sid) {
            session.target.clone()
        } else if payload["target"].is_object() {
            SessionTarget::from_json(&payload["target"])
        } else {
            SessionTarget {
                collection_id: hub.selected_collection.clone(),
                ..Default::default()
            }
        };
        if is_new
            && !validate_capture_collection(&engine, &library, target.collection_id.as_deref())?
        {
            return Ok(no_capture_collection());
        }
        let session = hub.touch(&sid, &library, now);
        session.target = target.clone();
        let page_url = payload["uri"].as_str().unwrap_or("").to_string();
        let items = payload["items"].as_array().cloned().unwrap_or_default();

        let mut replies: Vec<Value> = Vec::new();
        let mut raw_out: Vec<Value> = Vec::new();
        let mut saved_ids: Vec<String> = Vec::new();
        let (mut pdfs_attached, mut pdfs_refused) = (0usize, 0usize);
        let mut rows: Option<Vec<IdentityRow>> = None;
        for item in items {
            let key = item_key(&item).unwrap_or_else(folio_model::new_id);
            if let Some(existing) = session.items.get(&key)
                && existing.status != ItemStatus::Failed
            {
                replies.push(serde_json::to_value(existing).unwrap_or_default());
                continue;
            }
            if session.items.len() >= MAX_ITEMS_PER_SESSION {
                replies.push(json!({ "key": key, "status": "failed", "message": "This save session is full; start a new one." }));
                continue;
            }
            let title: String = item["title"]
                .as_str()
                .unwrap_or("")
                .chars()
                .take(500)
                .collect();
            let mut entry = SessionItem {
                key: key.clone(),
                title: title.clone(),
                status: ItemStatus::Failed,
                doc_id: None,
                message: None,
                filing_error: None,
                pdf: PdfStatus::None,
                has_file: None,
                waiting_pdf: None,
            };
            if item["raw"].is_object() {
                let format = item["raw"]["format"].as_str().unwrap_or("");
                let text = item["raw"]["text"].as_str().unwrap_or("");
                if !RAW_FORMATS.contains(&format) {
                    entry.message = Some(format!("unsupported record format \"{format}\""));
                } else if text.trim().is_empty() || text.len() > MAX_RAW_RECORD {
                    entry.message = Some("the record text is empty or too long".into());
                } else {
                    entry.status = ItemStatus::Pending;
                    let source = item["sourceUrl"]
                        .as_str()
                        .or_else(|| item["url"].as_str())
                        .unwrap_or(&page_url);
                    raw_out.push(json!({
                        "key": key,
                        "title": title,
                        "format": format,
                        "text": text,
                        "sourceUrl": source,
                    }));
                }
            } else {
                if rows.is_none() {
                    rows = Some(engine.store().list_identity_rows(&library)?);
                }
                let Some(rows) = rows.as_mut() else {
                    continue;
                };
                let doi = item["DOI"].as_str().unwrap_or("");
                let year = year_of(&item["date"]);
                if let Some((doc, _)) = find_existing(rows, doi, &title, year, &not_dups) {
                    entry.status = ItemStatus::Duplicate;
                    entry.has_file = Some(doc_has_file(&engine, &doc)?);
                    entry.doc_id = Some(doc);
                } else {
                    let res =
                        capture_browser_items(&mut engine, &library, &json!({ "items": [item] }))?;
                    if let Some(doc) = res.doc_ids.first() {
                        entry.status = ItemStatus::Saved;
                        entry.doc_id = Some(doc.clone());
                        saved_ids.push(doc.clone());
                        if let Err(e) = engine.move_connector_collection(
                            &library,
                            std::slice::from_ref(doc),
                            None,
                            target.collection_id.as_deref(),
                        ) {
                            entry.filing_error =
                                Some(format!("Could not file the saved item: {e}"));
                        }
                        rows.push((doc.clone(), Some(doi.to_string()), title.clone(), year));
                        if res.pdfs_attached > 0 {
                            entry.pdf = PdfStatus::Attached;
                        } else if res.pdfs_refused > 0 {
                            entry.pdf = PdfStatus::Refused;
                        }
                        pdfs_attached += res.pdfs_attached;
                        pdfs_refused += res.pdfs_refused;
                    } else {
                        entry.message = Some("the item has no title".into());
                    }
                }
            }
            replies.push(serde_json::to_value(&entry).unwrap_or_default());
            session.put(entry);
        }
        drop(engine);
        drop(hub);

        if !raw_out.is_empty() {
            self.emit(
                "folio://connector-items",
                json!({ "sessionId": sid, "libraryId": library, "target": target, "items": raw_out }),
            );
        }
        if !saved_ids.is_empty() {
            self.emit(
                "folio://capture-received",
                json!({
                    "saved": saved_ids.len(),
                    "doc_ids": saved_ids,
                    "pdfs_attached": pdfs_attached,
                    "pdfs_refused": pdfs_refused,
                    "sessionId": sid,
                    "libraryId": library,
                    "target": target,
                }),
            );
        }
        Ok(Reply::new(
            "201 Created",
            json!({
                "saved": saved_ids.len(),
                "doc_ids": saved_ids,
                "pdfs_attached": pdfs_attached,
                "pdfs_refused": pdfs_refused,
                "sessionID": sid,
                "items": replies,
            }),
        ))
    }

    fn save_attachment(
        &mut self,
        meta: &Value,
        session: Option<&str>,
        bytes: &[u8],
    ) -> Result<Reply> {
        let sid = meta["sessionID"]
            .as_str()
            .or(session)
            .filter(|s| valid_session_id(s))
            .map(str::to_string);
        let key = meta["itemKey"]
            .as_str()
            .or_else(|| meta["parentItemID"].as_str())
            .map(str::to_string);
        let (Some(sid), Some(key)) = (sid, key) else {
            return Ok(Reply::error("400 Bad Request", "METADATA_NOT_PROVIDED"));
        };
        let now = now_ms();
        let mut hub = self.hub.lock().map_err(|_| poisoned())?;
        hub.expire(now);
        let waiting = hub.waiting_path(&sid, &key);
        let Some(session) = hub.sessions.get_mut(&sid) else {
            return Ok(Reply::error("400 Bad Request", "SESSION_NOT_FOUND"));
        };
        session.touched_ms = now;
        let Some(item) = session.items.get_mut(&key) else {
            return Ok(Reply::error("400 Bad Request", "ITEM_NOT_FOUND"));
        };
        if item.pdf == PdfStatus::Attached {
            return Ok(Reply::ok(json!({ "pdf": "attached" })));
        }
        match (item.status, item.doc_id.clone()) {
            (status @ (ItemStatus::Saved | ItemStatus::Duplicate), Some(doc)) => {
                let res = {
                    let mut engine = self.engine.lock().map_err(|_| poisoned())?;
                    attach_captured_pdf(&mut engine, status, &doc, &item.title, bytes)
                };
                match res {
                    None => Ok(Reply::ok(json!({
                        "pdf": "skipped",
                        "reason": "The record already in the library has a file."
                    }))),
                    Some(Ok(())) => {
                        item.pdf = PdfStatus::Attached;
                        item.has_file = item.has_file.map(|_| true);
                        drop(hub);
                        self.emit(
                            "folio://connector-attachment",
                            json!({ "sessionId": sid, "key": key, "docId": doc }),
                        );
                        Ok(Reply::new("201 Created", json!({ "pdf": "attached" })))
                    }
                    Some(Err(e)) => {
                        item.pdf = PdfStatus::Refused;
                        Ok(Reply::new(
                            "500 Internal Server Error",
                            json!({ "error": "ATTACH_FAILED", "message": e.to_string() }),
                        ))
                    }
                }
            }
            (ItemStatus::Pending, _) => {
                if let Some(dir) = waiting.parent() {
                    std::fs::create_dir_all(dir)?;
                }
                std::fs::write(&waiting, bytes)?;
                if let Some(old) = item.waiting_pdf.replace(waiting) {
                    let _ = std::fs::remove_file(old);
                }
                item.pdf = PdfStatus::Waiting;
                Ok(Reply::new("202 Accepted", json!({ "pdf": "waiting" })))
            }
            _ => Ok(Reply::error("409 Conflict", "ITEM_NOT_SAVED")),
        }
    }

    fn reserve_session(&mut self, body: &Value) -> Result<Reply> {
        self.reserve_capture_session(body)
    }

    fn update_session(&mut self, body: &Value) -> Result<Reply> {
        self.update_session_target(body)
    }

    fn session_progress(&mut self, body: &Value) -> Result<Reply> {
        let hub = self.hub.lock().map_err(|_| poisoned())?;
        match Self::session_id_of(body).and_then(|sid| hub.sessions.get(&sid)) {
            Some(s) => Ok(Reply::ok(s.progress_json())),
            None => Ok(Reply::error("400 Bad Request", "SESSION_NOT_FOUND")),
        }
    }

    fn check_existing(&mut self, body: &Value) -> Result<Reply> {
        let items = body["items"].as_array().cloned().unwrap_or_default();
        let hub = self.hub.lock().map_err(|_| poisoned())?;
        let active = hub.active_library(self.library_id);
        let library = Self::session_id_of(body)
            .and_then(|id| hub.session(&id))
            .map_or(active, |s| s.library_id.as_str());
        let engine = self.engine.lock().map_err(|_| poisoned())?;
        let mut not_dups = library_not_duplicates(&engine, library)?;
        if library == active {
            not_dups.extend(hub.not_duplicate_ids.iter().cloned());
        }
        let rows = engine.store().list_identity_rows(library)?;
        let mut existing = Vec::new();
        for item in items.iter().take(MAX_CHECK_ITEMS) {
            let Some(key) = item_key(item) else { continue };
            let doi = item["doi"].as_str().unwrap_or("");
            let title = item["title"].as_str().unwrap_or("");
            if let Some((doc, how)) =
                find_existing(&rows, doi, title, year_of(&item["year"]), &not_dups)
            {
                existing.push(json!({ "key": key, "docId": doc, "match": how }));
            }
        }
        Ok(Reply::ok(json!({ "existing": existing })))
    }

    fn proxies(&mut self, set: Option<&Value>) -> Result<Reply> {
        let mut hub = self.hub.lock().map_err(|_| poisoned())?;
        let Some(body) = set else {
            return Ok(Reply::ok(json!({ "proxies": hub.proxies() })));
        };
        let list = body["proxies"].as_array().cloned().unwrap_or_default();
        let rules = hub.set_proxies(&list)?.to_vec();
        drop(hub);
        self.emit("folio://connector-proxies", json!({ "proxies": rules }));
        Ok(Reply::ok(json!({ "proxies": rules })))
    }

    fn save_snapshot(&mut self, body: &Value) -> Result<Reply> {
        // The record a save session made for this item, when the extension names one.
        let hub = self.hub.lock().map_err(|_| poisoned())?;
        let sid = Self::session_id_of(body);
        let session = sid.as_deref().and_then(|id| hub.session(id));
        let library = session.map_or(hub.active_library(self.library_id), |s| {
            s.library_id.as_str()
        });
        let hint = session.and_then(|s| {
            let key = body["itemKey"].as_str()?;
            s.items.get(key).and_then(|i| i.doc_id.clone())
        });
        let (reply, event) = {
            let mut engine = self.engine.lock().map_err(|_| poisoned())?;
            crate::connector_snapshot::save_snapshot_request(&mut engine, library, body, hint)?
        };
        drop(hub);
        if let Some(ev) = event {
            self.emit("folio://snapshot-saved", ev);
        }
        Ok(reply)
    }

    fn selected_collection(&mut self) -> Result<Reply> {
        self.selected_collection_reply()
    }

    fn collections(&mut self, session_id: Option<&str>) -> Result<Reply> {
        self.collections_reply(session_id)
    }
}

#[path = "connector_hub_proxies.rs"]
mod proxies;
pub use proxies::ProxyRule;

#[path = "connector_hub_collections.rs"]
mod collections;
pub use collections::{CollectionRow, collection_tree};
use collections::{library_not_duplicates, no_capture_collection, validate_capture_collection};

#[path = "connector_raw.rs"]
mod raw;
pub use raw::{RawCaptureOutcome, RawCaptureReference};

#[cfg(test)]
#[path = "connector_hub_tests.rs"]
mod tests;
