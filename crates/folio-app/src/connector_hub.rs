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
    pub pdf: PdfStatus,
    #[serde(skip)]
    waiting_pdf: Option<PathBuf>,
}

#[derive(Debug, Clone)]
pub struct Session {
    pub id: String,
    pub target: SessionTarget,
    items: BTreeMap<String, SessionItem>,
    order: Vec<String>,
    touched_ms: i64,
}

impl Session {
    fn new(id: &str, now: i64) -> Self {
        Session {
            id: id.to_string(),
            target: SessionTarget::default(),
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

/// A library proxy (EZproxy or OpenAthens) learned by the extension from pages the user
/// visited, used to open DOI links and full text through the user's library.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProxyRule {
    /// `ezproxy` or `openathens`.
    pub kind: String,
    /// The proxy server, e.g. `ezproxy.univ.edu` or `go.openathens.net`.
    pub proxy_host: String,
    /// EZproxy rewrites hosts with dashes (`www-jstor-org.ezproxy.univ.edu`).
    #[serde(default)]
    pub hyphens: bool,
    /// Prefix that starts a visit through the proxy: the target URL is appended, encoded or
    /// not as the proxy expects (`https://ezproxy.univ.edu/login?url=`).
    #[serde(default)]
    pub login_prefix: String,
    /// Publisher hosts seen through this proxy.
    #[serde(default)]
    pub hosts: Vec<String>,
    #[serde(default)]
    pub learned_at_ms: i64,
    /// The user asked the extension to offer reopening these sites through the proxy.
    #[serde(default)]
    pub auto_redirect: bool,
}

fn valid_host(h: &str) -> bool {
    !h.is_empty()
        && h.len() <= 253
        && h.contains('.')
        && h.bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'.' || b == b'-')
        && !h.starts_with('.')
        && !h.starts_with('-')
}

fn url_host(url: &str) -> Option<&str> {
    let rest = url
        .strip_prefix("https://")
        .or_else(|| url.strip_prefix("http://"))?;
    let end = rest.find(['/', '?', '#', ':']).unwrap_or(rest.len());
    Some(&rest[..end])
}

impl ProxyRule {
    /// Checks and normalises a rule sent by the extension; `None` when it is not usable.
    pub fn validated(v: &Value) -> Option<ProxyRule> {
        let mut r: ProxyRule = serde_json::from_value(v.clone()).ok()?;
        r.kind = r.kind.to_ascii_lowercase();
        r.proxy_host = r.proxy_host.trim().to_ascii_lowercase();
        if !matches!(r.kind.as_str(), "ezproxy" | "openathens") || !valid_host(&r.proxy_host) {
            return None;
        }
        r.login_prefix = r.login_prefix.trim().to_string();
        if !r.login_prefix.is_empty() {
            let host = url_host(&r.login_prefix)?.to_ascii_lowercase();
            let same = host == r.proxy_host || host.ends_with(&format!(".{}", r.proxy_host));
            if r.login_prefix.len() > 500 || !same || r.login_prefix.contains(char::is_whitespace) {
                return None;
            }
        }
        let mut hosts: Vec<String> = Vec::new();
        for h in r.hosts.iter().map(|h| h.trim().to_ascii_lowercase()) {
            if valid_host(&h) && !hosts.contains(&h) && hosts.len() < 500 {
                hosts.push(h);
            }
        }
        r.hosts = hosts;
        Some(r)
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

    fn touch(&mut self, id: &str, now: i64) -> &mut Session {
        let s = self
            .sessions
            .entry(id.to_string())
            .or_insert_with(|| Session::new(id, now));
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
        let now = now_ms();
        let Some(session) = self.sessions.get_mut(session_id) else {
            return Ok(json!({ "error": "SESSION_NOT_FOUND" }));
        };
        session.touched_ms = now;
        for b in bindings {
            let Some(item) = session.items.get_mut(&b.key) else {
                continue;
            };
            item.message = b.message.clone().map(|m| m.chars().take(300).collect());
            match (b.status.as_str(), &b.doc_id) {
                ("saved", Some(doc)) => {
                    item.status = ItemStatus::Saved;
                    item.doc_id = Some(doc.clone());
                }
                ("duplicate", Some(doc)) => {
                    item.status = ItemStatus::Duplicate;
                    item.doc_id = Some(doc.clone());
                }
                _ => item.status = ItemStatus::Failed,
            }
            if let Some(path) = item.waiting_pdf.take() {
                let bytes = std::fs::read(&path).ok();
                let _ = std::fs::remove_file(&path);
                item.pdf = match (item.status, &item.doc_id, bytes) {
                    (ItemStatus::Saved, Some(doc), Some(bytes)) => {
                        let name = format!("{}.pdf", safe_file_part(&item.title));
                        match engine.attach_bytes_to_vanilla_doc(doc, &name, &bytes) {
                            Ok(_) => PdfStatus::Attached,
                            Err(_) => PdfStatus::Refused,
                        }
                    }
                    _ => PdfStatus::Refused,
                };
            }
        }
        Ok(session.progress_json())
    }

    pub fn proxies(&self) -> &[ProxyRule] {
        &self.proxies
    }

    /// Replaces the proxy rules with the valid ones in `list` and saves them.
    pub fn set_proxies(&mut self, list: &[Value]) -> Result<&[ProxyRule]> {
        let mut rules: Vec<ProxyRule> = Vec::new();
        for r in list.iter().filter_map(ProxyRule::validated) {
            if rules.len() < MAX_PROXY_RULES
                && !rules
                    .iter()
                    .any(|x| x.proxy_host == r.proxy_host && x.kind == r.kind)
            {
                rules.push(r);
            }
        }
        std::fs::create_dir_all(&self.data_dir)?;
        let json = serde_json::to_string_pretty(&rules)
            .map_err(|e| crate::AppError::Io(std::io::Error::other(e.to_string())))?;
        std::fs::write(self.data_dir.join(PROXIES_FILE), json)?;
        self.proxies = rules;
        Ok(&self.proxies)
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
    let doi = normalize_doi(doi);
    if !doi.is_empty()
        && let Some(r) = rows
            .iter()
            .find(|r| r.1.as_deref().map(normalize_doi).as_deref() == Some(doi.as_str()))
    {
        return Some((r.0.clone(), "doi"));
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
        let Some(sid) = Self::session_id_of(payload) else {
            // No session: the original one-shot save (single page, Zotero Connector).
            let res = {
                let mut engine = self.engine.lock().map_err(|_| poisoned())?;
                capture_browser_items(&mut engine, self.library_id, payload)?
            };
            if res.saved > 0 {
                self.emit(
                    "folio://capture-received",
                    serde_json::to_value(&res).unwrap_or_default(),
                );
            }
            return Ok(Reply::new(
                "201 Created",
                serde_json::to_value(&res).unwrap_or_default(),
            ));
        };
        let now = now_ms();
        let mut hub = self.hub.lock().map_err(|_| poisoned())?;
        hub.expire(now);
        let selected = hub.selected_collection.clone();
        let not_dups = hub.not_duplicate_ids.clone();
        let is_new = !hub.sessions.contains_key(&sid);
        let session = hub.touch(&sid, now);
        if payload["target"].is_object() {
            session.target = SessionTarget::from_json(&payload["target"]);
        } else if is_new {
            // A save without a target (the Zotero Connector) goes where Zotero would put it:
            // the collection selected in the app.
            session.target.collection_id = selected;
        }
        let target = session.target.clone();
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
                pdf: PdfStatus::None,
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
                let mut engine = self.engine.lock().map_err(|_| poisoned())?;
                if rows.is_none() {
                    rows = Some(engine.store().list_identity_rows(self.library_id)?);
                }
                let Some(rows) = rows.as_mut() else {
                    continue;
                };
                let doi = item["DOI"].as_str().unwrap_or("");
                let year = year_of(&item["date"]);
                if let Some((doc, _)) = find_existing(rows, doi, &title, year, &not_dups) {
                    entry.status = ItemStatus::Duplicate;
                    entry.doc_id = Some(doc);
                } else {
                    let res = capture_browser_items(
                        &mut engine,
                        self.library_id,
                        &json!({ "items": [item] }),
                    )?;
                    if let Some(doc) = res.doc_ids.first() {
                        entry.status = ItemStatus::Saved;
                        entry.doc_id = Some(doc.clone());
                        saved_ids.push(doc.clone());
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
        drop(hub);

        if !raw_out.is_empty() {
            self.emit(
                "folio://connector-items",
                json!({ "sessionId": sid, "target": target, "items": raw_out }),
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
            (ItemStatus::Saved, Some(doc)) => {
                let name = format!("{}.pdf", safe_file_part(&item.title));
                let res = {
                    let mut engine = self.engine.lock().map_err(|_| poisoned())?;
                    engine.attach_bytes_to_vanilla_doc(&doc, &name, bytes)
                };
                match res {
                    Ok(_) => {
                        item.pdf = PdfStatus::Attached;
                        drop(hub);
                        self.emit(
                            "folio://connector-attachment",
                            json!({ "sessionId": sid, "key": key, "docId": doc }),
                        );
                        Ok(Reply::new("201 Created", json!({ "pdf": "attached" })))
                    }
                    Err(e) => {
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
            (ItemStatus::Duplicate, _) => Ok(Reply::ok(
                json!({ "pdf": "skipped", "reason": "The item was already in the library." }),
            )),
            _ => Ok(Reply::error("409 Conflict", "ITEM_NOT_SAVED")),
        }
    }

    fn update_session(&mut self, body: &Value) -> Result<Reply> {
        let Some(sid) = Self::session_id_of(body) else {
            return Ok(Reply::error("400 Bad Request", "SESSION_NOT_FOUND"));
        };
        let mut hub = self.hub.lock().map_err(|_| poisoned())?;
        let Some(session) = hub.sessions.get_mut(&sid) else {
            return Ok(Reply::error("400 Bad Request", "SESSION_NOT_FOUND"));
        };
        session.touched_ms = now_ms();
        // Folio sends {target:{tags, readingStage, note, collectionId}}; the Zotero Connector
        // sends tags and note at the top level, with target naming one of its own collections.
        let target = if body["target"].is_object() {
            SessionTarget::from_json(&body["target"])
        } else {
            let mut t = SessionTarget::from_json(body);
            // Zotero names a target "L1" (the library) or "C<collection id>".
            t.collection_id = match body["target"].as_str() {
                Some(z) if z.starts_with('C') && z.len() > 1 => {
                    Some(z[1..].chars().take(200).collect())
                }
                Some(z) if z.starts_with('L') => None,
                _ => session.target.collection_id.clone(),
            };
            t.reading_stage = session.target.reading_stage.clone();
            t
        };
        let previous = std::mem::replace(&mut session.target, target.clone());
        let doc_ids = session.saved_doc_ids();
        drop(hub);
        self.emit(
            "folio://connector-session-updated",
            json!({ "sessionId": sid, "previous": previous, "target": target, "docIds": doc_ids }),
        );
        Ok(Reply::ok(json!({ "sessionID": sid, "target": target })))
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
        let not_dups = self
            .hub
            .lock()
            .map_err(|_| poisoned())?
            .not_duplicate_ids
            .clone();
        let rows = {
            let engine = self.engine.lock().map_err(|_| poisoned())?;
            engine.store().list_identity_rows(self.library_id)?
        };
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
        let hint = match (Self::session_id_of(body), body["itemKey"].as_str()) {
            (Some(sid), Some(key)) => {
                let hub = self.hub.lock().map_err(|_| poisoned())?;
                hub.session(&sid)
                    .and_then(|s| s.items().into_iter().find(|i| i.key == key))
                    .and_then(|i| i.doc_id.clone())
            }
            _ => None,
        };
        let (reply, event) = {
            let mut engine = self.engine.lock().map_err(|_| poisoned())?;
            crate::connector_snapshot::save_snapshot_request(
                &mut engine,
                self.library_id,
                body,
                hint,
            )?
        };
        if let Some(ev) = event {
            self.emit("folio://snapshot-saved", ev);
        }
        Ok(reply)
    }

    fn selected_collection(&mut self) -> Result<Reply> {
        // The Zotero Connector asks where it is saving before it uploads anything: the
        // collection selected in the app, else the library.
        let selected = self
            .hub
            .lock()
            .map_err(|_| poisoned())?
            .selected_collection
            .clone();
        let list = self.live_collections()?;
        let current = selected.and_then(|id| list.iter().find(|c| c.0 == id).cloned());
        let mut targets = vec![
            json!({ "id": "L1", "name": "Folio Studio library", "level": 0, "filesEditable": true }),
        ];
        for (id, name, _, level) in &list {
            targets.push(json!({ "id": format!("C{id}"), "name": name, "level": level + 1, "filesEditable": true }));
        }
        Ok(Reply::ok(json!({
            "libraryID": 1,
            "libraryName": "Folio Studio",
            "libraryEditable": true,
            "filesEditable": true,
            "editable": true,
            "id": current.as_ref().map(|c| c.0.clone()),
            "name": current.as_ref().map(|c| c.1.clone()).unwrap_or_else(|| "Folio Studio library".into()),
            "targets": targets,
            "tags": {},
        })))
    }

    fn collections(&mut self) -> Result<Reply> {
        let selected = self
            .hub
            .lock()
            .map_err(|_| poisoned())?
            .selected_collection
            .clone();
        let list = self.live_collections()?;
        let selected = selected.filter(|id| list.iter().any(|c| &c.0 == id));
        let collections: Vec<Value> = list
            .into_iter()
            .map(|(id, name, parent, level)| json!({ "id": id, "name": name, "parentId": parent, "level": level }))
            .collect();
        Ok(Reply::ok(
            json!({ "collections": collections, "selectedId": selected }),
        ))
    }
}

impl HubBackend<'_> {
    /// Collections not in the trash, in tree order: (id, name, parent id, depth).
    fn live_collections(&self) -> Result<Vec<CollectionRow>> {
        let all = {
            let engine = self.engine.lock().map_err(|_| poisoned())?;
            engine.store().list_collections(self.library_id)?
        };
        Ok(collection_tree(&all))
    }
}

/// (id, name, parent id, depth) of a collection in the connector's list.
pub type CollectionRow = (String, String, Option<String>, usize);

/// Live collections in tree order (siblings by sort order, then name), each with its depth.
/// A collection under a trashed or missing parent is left out, as in the app's tree.
pub fn collection_tree(
    all: &[folio_model::Collection],
) -> Vec<(String, String, Option<String>, usize)> {
    let live: Vec<&folio_model::Collection> =
        all.iter().filter(|c| c.deleted_hlc.is_none()).collect();
    let mut out = Vec::new();
    fn walk(
        live: &[&folio_model::Collection],
        parent: Option<&str>,
        depth: usize,
        out: &mut Vec<CollectionRow>,
    ) {
        if depth > 32 {
            return;
        }
        let mut kids: Vec<&&folio_model::Collection> = live
            .iter()
            .filter(|c| c.parent_id.as_deref() == parent)
            .collect();
        kids.sort_by(|a, b| {
            a.sort_order
                .cmp(&b.sort_order)
                .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
        });
        for c in kids {
            out.push((c.id.clone(), c.name.clone(), c.parent_id.clone(), depth));
            walk(live, Some(&c.id), depth + 1, out);
        }
    }
    walk(&live, None, 0, &mut out);
    out
}

#[cfg(test)]
#[path = "connector_hub_tests.rs"]
mod tests;
