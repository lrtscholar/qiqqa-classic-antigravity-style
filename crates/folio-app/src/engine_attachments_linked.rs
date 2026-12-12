//! Linked-file operations on attachments: relink after a move, find moved files under the base
//! directory, convert between linked and stored, and rename a linked file on disk. A child of
//! `engine_attachments`, so it shares that module's private helpers.

use super::*;

impl StudioEngine {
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
}
