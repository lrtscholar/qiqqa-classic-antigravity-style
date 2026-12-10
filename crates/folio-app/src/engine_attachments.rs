//! Desktop commands for an item's extra attachments: stored and linked files, web snapshots,
//! the linked-attachment base directory, converting between stored and linked, renaming,
//! making an attachment the primary file, trash, deleting files no record uses any more, and
//! the integrity scan (missing files, orphaned content-store files, sizes).

use super::*;
use folio_model::{Attachment, AttachmentKind, SnapshotHighlight};
use folio_store::primary_blob_ext;

/// Largest file added as a stored attachment (read into memory once).
pub const MAX_ATTACHMENT_BYTES: u64 = 512 * 1024 * 1024;
/// Largest web snapshot accepted (the extension inlines images up to its own, smaller cap).
pub const MAX_SNAPSHOT_BYTES: usize = 24 * 1024 * 1024;
/// Most highlights kept on one snapshot.
const MAX_SNAPSHOT_HIGHLIGHTS: usize = 2000;

/// Extensions that are never opened from Folio (programs and scripts).
const EXECUTABLE_EXTS: &[&str] = &[
    "exe", "msi", "bat", "cmd", "com", "scr", "ps1", "vbs", "vbe", "js", "jse", "wsf", "wsh",
    "jar", "sh", "bash", "zsh", "command", "app", "dmg", "pkg", "desktop", "appimage", "run",
    "bin", "lnk", "reg", "hta", "cpl", "msc", "py", "pl", "rb",
];

/// An attachment with where its file is on this computer (linked files) and whether it is there.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AttachmentView {
    pub attachment: Attachment,
    /// Absolute path: the linked file, or the content-store file of a stored one.
    pub path: Option<String>,
    pub exists: bool,
}

/// What the integrity scan found.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct IntegrityReport {
    /// Linked attachments whose file is not where the record says.
    pub missing_linked: Vec<IntegrityItem>,
    /// Primary files and stored attachments whose content-store file is missing (for example
    /// not yet copied from another device).
    pub missing_stored: Vec<IntegrityItem>,
    /// Content-store files no record uses.
    pub orphan_blobs: Vec<OrphanBlob>,
    pub orphan_bytes: u64,
    /// Bytes in the content store used by this library's records.
    pub library_bytes: u64,
    /// Per item: number of files (primary included) and their total size.
    pub per_doc: Vec<DocFileStats>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IntegrityItem {
    pub doc_id: String,
    /// `None` for the item's primary file.
    pub attachment_id: Option<String>,
    pub title: String,
    pub path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OrphanBlob {
    pub hash: String,
    pub ext: String,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DocFileStats {
    pub doc_id: String,
    pub files: u32,
    pub bytes: u64,
}

/// Every attachment of a library, plus primary file sizes, for the item list's columns.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AttachmentIndex {
    pub attachments: Vec<Attachment>,
    pub primary_bytes: BTreeMap<String, u64>,
}

/// Lower-case extension of a file name ("bin" when it has none), as a content-store suffix.
pub fn ext_of(name: &str) -> String {
    let e: String = Path::new(name)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase()
        .chars()
        .filter(char::is_ascii_alphanumeric)
        .take(8)
        .collect();
    if e.is_empty() { "bin".into() } else { e }
}

/// A best-effort media type from the extension.
pub fn mime_of(ext: &str) -> &'static str {
    match ext {
        "pdf" => "application/pdf",
        "epub" => "application/epub+zip",
        "html" | "htm" => "text/html",
        "txt" | "md" => "text/plain",
        "csv" => "text/csv",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "svg" => "image/svg+xml",
        "docx" => "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "xlsx" => "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "pptx" => "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        "zip" => "application/zip",
        "mp3" => "audio/mpeg",
        "mp4" => "video/mp4",
        _ => "application/octet-stream",
    }
}

/// True for programs and scripts, which Folio never opens.
pub fn is_executable_ext(ext: &str) -> bool {
    EXECUTABLE_EXTS.contains(&ext.to_ascii_lowercase().as_str())
}

/// A file name safe on every desktop system: no path separators, control or reserved
/// characters, no leading dots, at most 180 characters before the extension, never empty.
pub fn safe_file_name(name: &str, ext: &str) -> String {
    let ext = ext.trim_start_matches('.').to_lowercase();
    let mut stem = name.trim().to_string();
    let dotted = format!(".{ext}");
    if !ext.is_empty() && stem.to_lowercase().ends_with(&dotted) {
        stem.truncate(stem.len() - dotted.len());
    }
    let cleaned: String = stem
        .chars()
        .map(|c| {
            if c.is_control() || matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') {
                ' '
            } else {
                c
            }
        })
        .collect();
    let mut stem: String = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
    stem = stem
        .trim_start_matches('.')
        .trim_end_matches(['.', ' '])
        .to_string();
    if stem.chars().count() > 180 {
        stem = stem
            .chars()
            .take(180)
            .collect::<String>()
            .trim_end()
            .to_string();
    }
    if stem.is_empty() {
        stem = "attachment".into();
    }
    if ext.is_empty() {
        stem
    } else {
        format!("{stem}.{ext}")
    }
}

/// The base directory, refused when it is inside Folio's own data folder.
fn checked_base(root: &Path, base: Option<&Path>) -> Result<Option<PathBuf>> {
    let Some(b) = base.filter(|b| !b.as_os_str().is_empty()) else {
        return Ok(None);
    };
    if !b.is_absolute() {
        return Err(AppError::InvalidInput(
            "the linked attachment base directory must be an absolute path".into(),
        ));
    }
    if b.starts_with(root) {
        return Err(AppError::InvalidInput(
            "the linked attachment base directory cannot be inside Folio's data folder".into(),
        ));
    }
    Ok(Some(b.to_path_buf()))
}

/// How a linked file's path is recorded: relative (with `/`) when it is inside the base
/// directory, else absolute.
pub fn link_for(path: &Path, base: Option<&Path>) -> (String, bool) {
    if let Some(b) = base
        && let Ok(rel) = path.strip_prefix(b)
        && !rel.as_os_str().is_empty()
    {
        let parts: Vec<String> = rel
            .components()
            .map(|c| c.as_os_str().to_string_lossy().to_string())
            .collect();
        return (parts.join("/"), true);
    }
    (path.to_string_lossy().to_string(), false)
}

/// Where a linked attachment's file should be. A relative path needs the base directory and
/// may not climb out of it.
pub fn resolve_link(a: &Attachment, base: Option<&Path>) -> Option<PathBuf> {
    let p = a.link_path.as_deref()?;
    if a.link_relative {
        if p.split(['/', '\\']).any(|s| s == "..") {
            return None;
        }
        let mut out = base?.to_path_buf();
        for part in p.split('/').filter(|s| !s.is_empty()) {
            out.push(part);
        }
        Some(out)
    } else {
        Some(PathBuf::from(p))
    }
}

impl StudioEngine {
    fn live_doc(&self, doc_id: &str) -> Result<Document> {
        let doc = self
            .store
            .get_document(doc_id)?
            .ok_or_else(|| AppError::NotFound(format!("document {doc_id}")))?;
        if doc.deleted_hlc.is_some() {
            return Err(AppError::InvalidInput(
                "the item is in the trash; restore it first".into(),
            ));
        }
        Ok(doc)
    }

    fn attachment(&self, id: &str) -> Result<Attachment> {
        self.store
            .get_attachment(id)?
            .ok_or_else(|| AppError::NotFound(format!("attachment {id}")))
    }

    fn save_attachment(&mut self, mut a: Attachment) -> Result<Attachment> {
        a.modified_at_ms = now_ms();
        let lib = a.library_id.clone();
        self.append_op(&lib, OpPayload::UpsertAttachment(Box::new(a.clone())))?;
        Ok(a)
    }

    fn view_of(&self, a: Attachment, base: Option<&Path>) -> AttachmentView {
        let path = match a.kind {
            AttachmentKind::Linked => resolve_link(&a, base),
            _ => a
                .content_blake3
                .as_deref()
                .map(|h| self.cas.blob_path(h, &a.ext)),
        };
        let exists = path.as_ref().is_some_and(|p| p.is_file());
        AttachmentView {
            attachment: a,
            path: path.map(|p| p.to_string_lossy().to_string()),
            exists,
        }
    }

    /// An item's extra attachments (trashed ones too when asked), with their file locations.
    pub fn list_doc_attachments(
        &self,
        doc_id: &str,
        include_trashed: bool,
        base_dir: Option<&Path>,
    ) -> Result<Vec<AttachmentView>> {
        let base = checked_base(&self.root, base_dir).ok().flatten();
        Ok(self
            .store
            .list_attachments_for_doc(doc_id, include_trashed)?
            .into_iter()
            .map(|a| self.view_of(a, base.as_deref()))
            .collect())
    }

    /// Every live attachment of a library and every primary file's size (for list columns).
    pub fn attachment_index(&self, library_id: &str) -> Result<AttachmentIndex> {
        let attachments = self
            .store
            .list_library_attachments(library_id)?
            .into_iter()
            .filter(|a| a.deleted_hlc.is_none())
            .collect();
        let mut primary_bytes = BTreeMap::new();
        for (id, bytes) in self.store.list_primary_file_sizes(library_id)? {
            primary_bytes.insert(id, bytes);
        }
        Ok(AttachmentIndex {
            attachments,
            primary_bytes,
        })
    }

    fn new_attachment(doc: &Document, kind: AttachmentKind, title: &str, ext: &str) -> Attachment {
        let now = now_ms();
        Attachment {
            id: new_id(),
            library_id: doc.library_id.clone(),
            doc_id: doc.id.clone(),
            kind,
            title: title.trim().chars().take(300).collect(),
            file_name: String::new(),
            content_blake3: None,
            ext: ext.to_string(),
            link_path: None,
            link_relative: false,
            mime: mime_of(ext).to_string(),
            size_bytes: 0,
            source_url: String::new(),
            highlights: Vec::new(),
            added_at_ms: now,
            modified_at_ms: now,
            deleted_hlc: None,
        }
    }

    /// Adds bytes as a stored attachment (copied into the content store, synced).
    pub fn add_attachment_bytes(
        &mut self,
        doc_id: &str,
        file_name: &str,
        bytes: &[u8],
        title: Option<&str>,
        source_url: Option<&str>,
    ) -> Result<Attachment> {
        let doc = self.live_doc(doc_id)?;
        if bytes.len() as u64 > MAX_ATTACHMENT_BYTES {
            return Err(AppError::InvalidInput(format!(
                "the file is larger than {} MB",
                MAX_ATTACHMENT_BYTES / (1024 * 1024)
            )));
        }
        let ext = ext_of(file_name);
        let base_name = Path::new(file_name)
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or(file_name);
        let stem = Path::new(base_name)
            .file_stem()
            .and_then(|n| n.to_str())
            .unwrap_or("attachment");
        let mut a = Self::new_attachment(&doc, AttachmentKind::Stored, title.unwrap_or(stem), &ext);
        if a.title.is_empty() {
            a.title = stem.to_string();
        }
        let (hash, _) = self.cas.put_bytes(bytes, &ext)?;
        a.content_blake3 = Some(hash);
        a.size_bytes = bytes.len() as u64;
        a.file_name = safe_file_name(base_name, &ext);
        a.source_url = source_url.unwrap_or("").chars().take(2000).collect();
        self.save_attachment(a)
    }

    /// Adds a file from disk: copied into the content store (`linked == false`) or linked where
    /// it is (path recorded relative to the base directory when it is inside it).
    pub fn add_attachment_file(
        &mut self,
        doc_id: &str,
        path: &Path,
        linked: bool,
        title: Option<&str>,
        base_dir: Option<&Path>,
    ) -> Result<Attachment> {
        let meta = fs::metadata(path)?;
        if !meta.is_file() {
            return Err(AppError::InvalidInput(format!(
                "{} is not a file",
                path.display()
            )));
        }
        let name = path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("attachment")
            .to_string();
        if !linked {
            if meta.len() > MAX_ATTACHMENT_BYTES {
                return Err(AppError::InvalidInput(format!(
                    "the file is larger than {} MB; link it instead",
                    MAX_ATTACHMENT_BYTES / (1024 * 1024)
                )));
            }
            let bytes = fs::read(path)?;
            return self.add_attachment_bytes(doc_id, &name, &bytes, title, None);
        }
        let doc = self.live_doc(doc_id)?;
        let base = checked_base(&self.root, base_dir)?;
        let abs = if path.is_absolute() {
            path.to_path_buf()
        } else {
            std::env::current_dir()?.join(path)
        };
        if abs.starts_with(&self.root) {
            return Err(AppError::InvalidInput(
                "files inside Folio's data folder cannot be linked; add them as stored files"
                    .into(),
            ));
        }
        let ext = ext_of(&name);
        let stem = Path::new(&name)
            .file_stem()
            .and_then(|n| n.to_str())
            .unwrap_or("attachment")
            .to_string();
        let mut a =
            Self::new_attachment(&doc, AttachmentKind::Linked, title.unwrap_or(&stem), &ext);
        let (link, rel) = link_for(&abs, base.as_deref());
        a.link_path = Some(link);
        a.link_relative = rel;
        a.size_bytes = meta.len();
        a.file_name = name;
        self.save_attachment(a)
    }

    /// Stores a self-contained web page as a snapshot attachment. Scripts, frames, plugins,
    /// event handlers and `javascript:` links are removed before it is stored.
    pub fn save_web_snapshot(
        &mut self,
        doc_id: &str,
        title: &str,
        url: &str,
        html: &str,
    ) -> Result<Attachment> {
        let doc = self.live_doc(doc_id)?;
        if html.len() > MAX_SNAPSHOT_BYTES {
            return Err(AppError::InvalidInput(format!(
                "the snapshot is larger than {} MB",
                MAX_SNAPSHOT_BYTES / (1024 * 1024)
            )));
        }
        if html.trim().is_empty() {
            return Err(AppError::InvalidInput("the snapshot is empty".into()));
        }
        let clean = crate::connector_snapshot::sanitize_snapshot_html(html);
        let title = if title.trim().is_empty() {
            "Snapshot"
        } else {
            title
        };
        let mut a = Self::new_attachment(&doc, AttachmentKind::Snapshot, title, "html");
        let (hash, _) = self.cas.put_bytes(clean.as_bytes(), "html")?;
        a.content_blake3 = Some(hash);
        a.size_bytes = clean.len() as u64;
        a.file_name = safe_file_name(title, "html");
        a.source_url = url.chars().take(2000).collect();
        self.save_attachment(a)
    }

    /// Renames an attachment (its title, and optionally its file name; a linked file is NOT
    /// renamed on disk here, see [`Self::rename_linked_attachment_file`]).
    pub fn update_attachment_names(
        &mut self,
        id: &str,
        title: Option<&str>,
        file_name: Option<&str>,
    ) -> Result<Attachment> {
        let mut a = self.attachment(id)?;
        if let Some(t) = title {
            let t: String = t.trim().chars().take(300).collect();
            if t.is_empty() {
                return Err(AppError::InvalidInput("the title cannot be empty".into()));
            }
            a.title = t;
        }
        if let Some(f) = file_name {
            if a.kind == AttachmentKind::Linked {
                return Err(AppError::InvalidInput(
                    "a linked file's name is its name on disk; rename the file instead".into(),
                ));
            }
            a.file_name = safe_file_name(f, &a.ext);
        }
        self.save_attachment(a)
    }

    /// Replaces a snapshot's highlights.
    pub fn set_snapshot_highlights(
        &mut self,
        id: &str,
        highlights: Vec<SnapshotHighlight>,
    ) -> Result<Attachment> {
        let mut a = self.attachment(id)?;
        if a.kind != AttachmentKind::Snapshot {
            return Err(AppError::InvalidInput(
                "only web snapshots keep highlights here".into(),
            ));
        }
        if highlights.len() > MAX_SNAPSHOT_HIGHLIGHTS {
            return Err(AppError::InvalidInput(format!(
                "a snapshot keeps at most {MAX_SNAPSHOT_HIGHLIGHTS} highlights"
            )));
        }
        a.highlights = highlights
            .into_iter()
            .filter(|h| !h.exact.trim().is_empty())
            .map(|mut h| {
                h.exact = h.exact.chars().take(4000).collect();
                h.prefix = h.prefix.chars().take(200).collect();
                h.suffix = h.suffix.chars().take(200).collect();
                h.comment = h.comment.chars().take(4000).collect();
                h.color = h.color.chars().take(24).collect();
                h
            })
            .collect();
        self.save_attachment(a)
    }

    /// Moves an attachment to the trash (restorable; its file is kept).
    pub fn trash_attachment(&mut self, id: &str) -> Result<Attachment> {
        let mut a = self.attachment(id)?;
        if a.deleted_hlc.is_none() {
            a.deleted_hlc = Some(self.clock.tick().to_sortable_string());
        }
        self.save_attachment(a)
    }

    pub fn restore_attachment(&mut self, id: &str) -> Result<Attachment> {
        let mut a = self.attachment(id)?;
        a.deleted_hlc = None;
        self.save_attachment(a)
    }

    /// Deletes a trashed attachment for good, and its stored file when nothing else uses it.
    /// Linked files on disk are never deleted.
    pub fn purge_attachment(&mut self, id: &str) -> Result<bool> {
        let Some(a) = self.store.get_attachment(id)? else {
            return Ok(false);
        };
        if a.deleted_hlc.is_none() {
            return Err(AppError::InvalidInput(
                "move the attachment to the trash before deleting it permanently".into(),
            ));
        }
        self.append_op(
            &a.library_id,
            OpPayload::PurgeAttachment {
                attachment_id: a.id.clone(),
            },
        )?;
        if let (Some(h), AttachmentKind::Stored | AttachmentKind::Snapshot) =
            (a.content_blake3.as_deref(), a.kind)
        {
            self.remove_unused_blobs(&[(h.to_string(), a.ext.clone())])?;
        }
        Ok(true)
    }

    /// Deletes each content-store file that no record uses any more. Returns how many went.
    pub(crate) fn remove_unused_blobs(&self, keys: &[(String, String)]) -> Result<usize> {
        let mut n = 0;
        for (hash, ext) in keys {
            if self.store.blob_reference_count(hash)? == 0 && self.cas.remove(hash, ext)? {
                n += 1;
            }
        }
        Ok(n)
    }

    /// Content-store keys of a document's primary file and stored attachments.
    pub(crate) fn document_blob_keys(&self, doc_id: &str) -> Result<Vec<(String, String)>> {
        let mut keys = Vec::new();
        if let Some(doc) = self.store.get_document(doc_id)?
            && let (Some(h), Some(ext)) = (doc.content_blake3, primary_blob_ext(doc.doc_kind))
        {
            keys.push((h, ext.to_string()));
        }
        for a in self.store.list_attachments_for_doc(doc_id, true)? {
            if a.kind != AttachmentKind::Linked
                && let Some(h) = a.content_blake3
            {
                keys.push((h, a.ext));
            }
        }
        Ok(keys)
    }

    /// Points a linked attachment at a file (the "Locate…" flow after a file moved).
    pub fn relink_attachment(
        &mut self,
        id: &str,
        new_path: &Path,
        base_dir: Option<&Path>,
    ) -> Result<Attachment> {
        let mut a = self.attachment(id)?;
        if a.kind != AttachmentKind::Linked {
            return Err(AppError::InvalidInput(
                "only linked files can be relinked".into(),
            ));
        }
        let meta = fs::metadata(new_path)?;
        if !meta.is_file() {
            return Err(AppError::InvalidInput(format!(
                "{} is not a file",
                new_path.display()
            )));
        }
        let base = checked_base(&self.root, base_dir)?;
        let (link, rel) = link_for(new_path, base.as_deref());
        a.link_path = Some(link);
        a.link_relative = rel;
        a.size_bytes = meta.len();
        a.file_name = new_path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("")
            .to_string();
        a.ext = ext_of(&a.file_name);
        a.mime = mime_of(&a.ext).to_string();
        self.save_attachment(a)
    }

    /// Looks for missing linked files by name under the base directory (a moved file keeps its
    /// name). Returns (attachment id, found path) pairs; nothing is changed.
    pub fn find_moved_linked_files(
        &self,
        library_id: &str,
        base_dir: &Path,
    ) -> Result<Vec<(String, String)>> {
        let base = checked_base(&self.root, Some(base_dir))?.unwrap_or_default();
        let missing: Vec<Attachment> = self
            .store
            .list_library_attachments(library_id)?
            .into_iter()
            .filter(|a| a.kind == AttachmentKind::Linked && a.deleted_hlc.is_none())
            .filter(|a| !resolve_link(a, Some(&base)).is_some_and(|p| p.is_file()))
            .collect();
        if missing.is_empty() {
            return Ok(Vec::new());
        }
        let mut by_name: HashMap<String, Vec<PathBuf>> = HashMap::new();
        let mut stack = vec![(base.clone(), 0usize)];
        let mut seen = 0usize;
        while let Some((dir, depth)) = stack.pop() {
            let Ok(rd) = fs::read_dir(&dir) else { continue };
            for e in rd.flatten() {
                seen += 1;
                if seen > 200_000 {
                    break;
                }
                let Ok(ft) = e.file_type() else { continue };
                if ft.is_dir() && depth < 12 {
                    stack.push((e.path(), depth + 1));
                } else if ft.is_file() {
                    by_name
                        .entry(e.file_name().to_string_lossy().to_string())
                        .or_default()
                        .push(e.path());
                }
            }
        }
        let mut out = Vec::new();
        for a in missing {
            // Only an unambiguous match is offered.
            if let Some(paths) = by_name.get(&a.file_name)
                && paths.len() == 1
            {
                out.push((a.id.clone(), paths[0].to_string_lossy().to_string()));
            }
        }
        Ok(out)
    }

    /// Copies a linked file into the content store; the attachment becomes a stored file. The
    /// file on disk is left where it is.
    pub fn convert_linked_to_stored(
        &mut self,
        id: &str,
        base_dir: Option<&Path>,
    ) -> Result<Attachment> {
        let mut a = self.attachment(id)?;
        if a.kind != AttachmentKind::Linked {
            return Err(AppError::InvalidInput(
                "the attachment is not a linked file".into(),
            ));
        }
        let base = checked_base(&self.root, base_dir)?;
        let path = resolve_link(&a, base.as_deref()).ok_or_else(|| {
            AppError::InvalidInput(
                "the file's location is relative to a base directory that is not set".into(),
            )
        })?;
        let meta = fs::metadata(&path).map_err(|_| {
            AppError::NotFound(format!("the linked file {} (use Locate…)", path.display()))
        })?;
        if meta.len() > MAX_ATTACHMENT_BYTES {
            return Err(AppError::InvalidInput(format!(
                "the file is larger than {} MB and stays linked",
                MAX_ATTACHMENT_BYTES / (1024 * 1024)
            )));
        }
        let bytes = fs::read(&path)?;
        let (hash, _) = self.cas.put_bytes(&bytes, &a.ext)?;
        a.kind = AttachmentKind::Stored;
        a.content_blake3 = Some(hash);
        a.size_bytes = bytes.len() as u64;
        a.link_path = None;
        a.link_relative = false;
        self.save_attachment(a)
    }

    /// Writes a stored file to `dest` (never over an existing file) and makes the attachment a
    /// link to it. The stored copy is deleted when no other record uses it.
    pub fn convert_stored_to_linked(
        &mut self,
        id: &str,
        dest: &Path,
        base_dir: Option<&Path>,
    ) -> Result<Attachment> {
        let mut a = self.attachment(id)?;
        if a.kind != AttachmentKind::Stored {
            return Err(AppError::InvalidInput(
                "only stored files can be converted to linked files".into(),
            ));
        }
        let hash = a
            .content_blake3
            .clone()
            .ok_or_else(|| AppError::InvalidInput("the attachment has no stored file".into()))?;
        let base = checked_base(&self.root, base_dir)?;
        if dest.starts_with(&self.root) {
            return Err(AppError::InvalidInput(
                "choose a folder outside Folio's data folder".into(),
            ));
        }
        if dest.exists() {
            return Err(AppError::InvalidInput(format!(
                "{} already exists; choose another name",
                dest.display()
            )));
        }
        let bytes = self.cas.get_verified(&hash, &a.ext)?;
        if let Some(parent) = dest.parent() {
            fs::create_dir_all(parent)?;
        }
        let tmp = dest.with_extension(format!("{}.folio-part", a.ext));
        fs::write(&tmp, &bytes)?;
        fs::rename(&tmp, dest)?;
        let (link, rel) = link_for(dest, base.as_deref());
        let ext = a.ext.clone();
        a.kind = AttachmentKind::Linked;
        a.content_blake3 = None;
        a.link_path = Some(link);
        a.link_relative = rel;
        a.file_name = dest
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("")
            .to_string();
        let a = self.save_attachment(a)?;
        self.remove_unused_blobs(&[(hash, ext)])?;
        Ok(a)
    }

    /// Renames a linked file on disk (same folder) and records the new name. Refuses to replace
    /// an existing file. Returns the attachment with its new path.
    pub fn rename_linked_attachment_file(
        &mut self,
        id: &str,
        new_name: &str,
        base_dir: Option<&Path>,
    ) -> Result<Attachment> {
        let mut a = self.attachment(id)?;
        if a.kind != AttachmentKind::Linked {
            return Err(AppError::InvalidInput(
                "the attachment is not a linked file".into(),
            ));
        }
        let base = checked_base(&self.root, base_dir)?;
        let from = resolve_link(&a, base.as_deref())
            .filter(|p| p.is_file())
            .ok_or_else(|| AppError::NotFound("the linked file (use Locate…)".into()))?;
        let name = safe_file_name(new_name, &a.ext);
        let to = from.with_file_name(&name);
        if to == from {
            return Ok(a);
        }
        // A case-only change on a case-insensitive disk is the same file, so allow it.
        let same_file_case_change =
            to.to_string_lossy().to_lowercase() == from.to_string_lossy().to_lowercase();
        if to.exists() && !same_file_case_change {
            return Err(AppError::InvalidInput(format!(
                "{} already exists in that folder",
                name
            )));
        }
        fs::rename(&from, &to)?;
        let (link, rel) = link_for(&to, base.as_deref());
        a.link_path = Some(link);
        a.link_relative = rel;
        a.file_name = name;
        self.save_attachment(a)
    }

    /// Makes a stored PDF or EPUB attachment the item's primary file. The previous primary file
    /// (if any) becomes a stored attachment named `previous_name`, so nothing is lost.
    pub fn set_attachment_primary(
        &mut self,
        id: &str,
        previous_name: Option<&str>,
    ) -> Result<Document> {
        let a = self.attachment(id)?;
        if a.deleted_hlc.is_some() {
            return Err(AppError::InvalidInput(
                "restore the attachment first".into(),
            ));
        }
        if a.kind != AttachmentKind::Stored || !matches!(a.ext.as_str(), "pdf" | "epub") {
            return Err(AppError::InvalidInput(
                "only a stored PDF or EPUB can be the primary file (convert linked files to stored first)"
                    .into(),
            ));
        }
        let hash = a
            .content_blake3
            .clone()
            .ok_or_else(|| AppError::InvalidInput("the attachment has no stored file".into()))?;
        let doc = self.live_doc(&a.doc_id)?;
        if let Some(other) = self.store.find_by_blake3(&doc.library_id, &hash)?
            && other != doc.id
        {
            return Err(AppError::InvalidInput(
                "another item already has this exact file as its primary file".into(),
            ));
        }
        let bytes = self.cas.get_verified(&hash, &a.ext)?;
        let mut ops = Vec::new();
        if let (Some(old_hash), Some(old_ext)) =
            (doc.content_blake3.clone(), primary_blob_ext(doc.doc_kind))
        {
            let mut old = Self::new_attachment(
                &doc,
                AttachmentKind::Stored,
                previous_name
                    .filter(|n| !n.trim().is_empty())
                    .unwrap_or("Previous primary file"),
                old_ext,
            );
            old.content_blake3 = Some(old_hash);
            old.size_bytes = doc.file_size_bytes;
            old.file_name = safe_file_name(previous_name.unwrap_or("previous"), old_ext);
            ops.push(OpPayload::UpsertAttachment(Box::new(old)));
        }
        let mut cleared = doc.clone();
        cleared.doc_kind = DocKind::Vanilla;
        cleared.content_blake3 = None;
        self.store.upsert_document(&cleared)?;
        let attached = self.attach_bytes_in_store(&doc.id, &format!("primary.{}", a.ext), &bytes);
        let (new_doc, text) = match attached {
            Ok(v) => v,
            Err(e) => {
                // Put the record back as it was.
                self.store.upsert_document(&doc)?;
                return Err(e);
            }
        };
        let _ = self.index_document_for_search(&new_doc, &text);
        ops.push(OpPayload::UpsertDocument(Box::new(new_doc.clone())));
        ops.push(OpPayload::PurgeAttachment {
            attachment_id: a.id.clone(),
        });
        self.append_ops(&doc.library_id, ops)?;
        Ok(new_doc)
    }

    /// The bytes and extension of an attachment's file (for the built-in viewer).
    pub fn read_attachment_bytes(
        &self,
        id: &str,
        base_dir: Option<&Path>,
    ) -> Result<(Vec<u8>, String)> {
        let a = self.attachment(id)?;
        match a.kind {
            AttachmentKind::Linked => {
                let base = checked_base(&self.root, base_dir)?;
                let p = resolve_link(&a, base.as_deref())
                    .filter(|p| p.is_file())
                    .ok_or_else(|| AppError::NotFound("the linked file (use Locate…)".into()))?;
                if fs::metadata(&p)?.len() > MAX_ATTACHMENT_BYTES {
                    return Err(AppError::InvalidInput(
                        "the file is too large to open here".into(),
                    ));
                }
                Ok((fs::read(p)?, a.ext))
            }
            _ => {
                let h = a.content_blake3.as_deref().ok_or_else(|| {
                    AppError::InvalidInput("the attachment has no stored file".into())
                })?;
                Ok((self.cas.get_verified(h, &a.ext)?, a.ext))
            }
        }
    }

    /// Chapters of an EPUB attachment, for the built-in viewer.
    pub fn attachment_epub_chapters(
        &self,
        id: &str,
        base_dir: Option<&Path>,
    ) -> Result<Vec<EpubChapterView>> {
        let (bytes, ext) = self.read_attachment_bytes(id, base_dir)?;
        if ext != "epub" {
            return Err(AppError::InvalidInput(
                "the attachment is not an EPUB".into(),
            ));
        }
        let parsed = parse_epub_bytes(&bytes)?;
        Ok(parsed
            .chapters
            .into_iter()
            .map(|ch| {
                let step = (ch.spine_index + 1) * 2;
                EpubChapterView {
                    spine_index: ch.spine_index,
                    href: ch.href,
                    title: ch
                        .title
                        .unwrap_or_else(|| format!("Chapter {}", ch.spine_index + 1)),
                    plain_text: ch.plain_text,
                    cfi_prefix: format!("/6/{step}!"),
                }
            })
            .collect())
    }

    /// A path another app can open: a linked file where it is, or a copy of a stored file under
    /// its file name in `<data>/open-copies/` (the content store names files by hash). Refuses
    /// programs and scripts.
    pub fn attachment_open_path(&self, id: &str, base_dir: Option<&Path>) -> Result<PathBuf> {
        let a = self.attachment(id)?;
        if is_executable_ext(&a.ext) {
            return Err(AppError::InvalidInput(
                "programs and scripts are not opened from Folio".into(),
            ));
        }
        if a.kind == AttachmentKind::Linked {
            let base = checked_base(&self.root, base_dir)?;
            return resolve_link(&a, base.as_deref())
                .filter(|p| p.is_file())
                .ok_or_else(|| AppError::NotFound("the linked file (use Locate…)".into()));
        }
        let (bytes, ext) = self.read_attachment_bytes(id, None)?;
        let name = if a.file_name.is_empty() {
            safe_file_name(&a.title, &ext)
        } else {
            safe_file_name(&a.file_name, &ext)
        };
        self.write_open_copy(&a.id, &name, &bytes)
    }

    /// Same as [`Self::attachment_open_path`] for an item's primary file.
    pub fn primary_file_open_path(&self, doc_id: &str, file_name: Option<&str>) -> Result<PathBuf> {
        let doc = self
            .store
            .get_document(doc_id)?
            .ok_or_else(|| AppError::NotFound(format!("document {doc_id}")))?;
        let (Some(h), Some(ext)) = (
            doc.content_blake3.as_deref(),
            primary_blob_ext(doc.doc_kind),
        ) else {
            return Err(AppError::InvalidInput("the item has no file".into()));
        };
        let bytes = self.cas.get_verified(h, ext)?;
        let name = safe_file_name(
            file_name
                .filter(|n| !n.trim().is_empty())
                .unwrap_or(&doc.title),
            ext,
        );
        self.write_open_copy(&doc.id, &name, &bytes)
    }

    fn write_open_copy(&self, key: &str, name: &str, bytes: &[u8]) -> Result<PathBuf> {
        let key: String = key
            .chars()
            .filter(|c| c.is_ascii_alphanumeric() || *c == '-')
            .collect();
        let dir = self.root.join("open-copies").join(key);
        fs::create_dir_all(&dir)?;
        let path = dir.join(name);
        if !path.is_file() || fs::read(&path).map(|b| b != bytes).unwrap_or(true) {
            fs::write(&path, bytes)?;
        }
        Ok(path)
    }

    /// Content-store path of an item's primary file ("Show file").
    pub fn primary_file_store_path(&self, doc_id: &str) -> Result<PathBuf> {
        let doc = self
            .store
            .get_document(doc_id)?
            .ok_or_else(|| AppError::NotFound(format!("document {doc_id}")))?;
        match (
            doc.content_blake3.as_deref(),
            primary_blob_ext(doc.doc_kind),
        ) {
            (Some(h), Some(ext)) => Ok(self.cas.blob_path(h, ext)),
            _ => Err(AppError::InvalidInput("the item has no file".into())),
        }
    }

    /// Checks files: missing linked files, missing stored files, orphaned content-store files,
    /// and per-item counts and sizes.
    pub fn scan_attachment_integrity(
        &self,
        library_id: &str,
        base_dir: Option<&Path>,
    ) -> Result<IntegrityReport> {
        let base = checked_base(&self.root, base_dir).ok().flatten();
        let mut report = IntegrityReport::default();
        let mut stats: BTreeMap<String, (u32, u64)> = BTreeMap::new();
        for (doc_id, hash, ext, size, title) in self.store.list_primary_files(library_id)? {
            let e = stats.entry(doc_id.clone()).or_default();
            e.0 += 1;
            e.1 += size;
            report.library_bytes += size;
            let p = self.cas.blob_path(&hash, &ext);
            if !p.is_file() {
                report.missing_stored.push(IntegrityItem {
                    doc_id,
                    attachment_id: None,
                    title,
                    path: p.to_string_lossy().to_string(),
                });
            }
        }
        for a in self.store.list_library_attachments(library_id)? {
            if a.deleted_hlc.is_some() {
                continue;
            }
            let e = stats.entry(a.doc_id.clone()).or_default();
            e.0 += 1;
            e.1 += a.size_bytes;
            let view = self.view_of(a, base.as_deref());
            let a = &view.attachment;
            if a.kind != AttachmentKind::Linked {
                report.library_bytes += a.size_bytes;
            }
            if !view.exists {
                let item = IntegrityItem {
                    doc_id: a.doc_id.clone(),
                    attachment_id: Some(a.id.clone()),
                    title: a.title.clone(),
                    path: view
                        .path
                        .clone()
                        .unwrap_or_else(|| a.link_path.clone().unwrap_or_default()),
                };
                if a.kind == AttachmentKind::Linked {
                    report.missing_linked.push(item);
                } else {
                    report.missing_stored.push(item);
                }
            }
        }
        let used = self.store.referenced_blob_hashes()?;
        for (hash, ext, size) in self.cas.list_blobs()? {
            if !used.contains(&hash) {
                report.orphan_bytes += size;
                report.orphan_blobs.push(OrphanBlob {
                    hash,
                    ext,
                    size_bytes: size,
                });
            }
        }
        report.per_doc = stats
            .into_iter()
            .map(|(doc_id, (files, bytes))| DocFileStats {
                doc_id,
                files,
                bytes,
            })
            .collect();
        Ok(report)
    }

    /// Deletes orphaned content-store files, re-checking each one first. Returns
    /// (files removed, bytes freed).
    pub fn remove_orphan_blobs(&self, keys: &[(String, String)]) -> Result<(usize, u64)> {
        let mut n = 0;
        let mut bytes = 0;
        for (hash, ext) in keys {
            let hash_ok = hash.len() == 64 && hash.bytes().all(|b| b.is_ascii_hexdigit());
            let ext_ok = ext.len() <= 8 && ext.bytes().all(|b| b.is_ascii_alphanumeric());
            if !hash_ok || !ext_ok {
                continue;
            }
            let size = fs::metadata(self.cas.blob_path(hash, ext))
                .map(|m| m.len())
                .unwrap_or(0);
            if self.store.blob_reference_count(hash)? == 0 && self.cas.remove(hash, ext)? {
                n += 1;
                bytes += size;
            }
        }
        Ok((n, bytes))
    }
}
