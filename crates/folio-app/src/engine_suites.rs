//! Studio-suite snapshots: the SQLite store and the portable `studio-suites.json` mirror.

use super::*;

/// Outcome of a suite snapshot save, including any backups written before it.
#[derive(Debug, Clone, Default, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct SuiteSnapshotSaveReport {
    pub written: usize,
    pub unchanged: usize,
    pub removed: usize,
    /// Absolute paths of backup files written by this save (removed or overwritten suites).
    pub backups: Vec<String>,
}

/// One file in `suite-backups/`.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct SuiteBackupInfo {
    pub file_name: String,
    pub path: String,
    /// "removed", "overwritten" or "before-restore".
    pub kind: String,
    pub saved_at_ms: i64,
    pub keys: Vec<String>,
    /// Set when the file could not be read.
    pub error: Option<String>,
}

#[derive(Debug, Clone, Copy)]
enum SuiteBackupKind {
    Removed,
    Overwritten,
    BeforeRestore,
}

impl SuiteBackupKind {
    fn prefix(self) -> &'static str {
        match self {
            Self::Removed => "removed-",
            Self::Overwritten => "overwritten-",
            Self::BeforeRestore => "before-restore-",
        }
    }
    fn label(self) -> &'static str {
        match self {
            Self::Removed => "removed",
            Self::Overwritten => "overwritten",
            Self::BeforeRestore => "before-restore",
        }
    }
    fn from_file_name(name: &str) -> Option<Self> {
        if !name.ends_with(".json") {
            return None;
        }
        [Self::Removed, Self::Overwritten, Self::BeforeRestore]
            .into_iter()
            .find(|k| name.starts_with(k.prefix()))
    }
}

impl StudioEngine {
    /// Persists studio-suite payloads into SQLite (BLAKE3-deduplicated) and refreshes the portable
    /// `studio-suites.json` mirror atomically. `prune_missing` makes the snapshot authoritative:
    /// suites absent from `entries` are deleted, but only after their payloads were copied into
    /// `suite-backups/removed-<ms>.json`. If that copy fails, nothing is saved or deleted.
    pub fn save_studio_suite_snapshot(
        &mut self,
        entries: std::collections::BTreeMap<String, String>,
        prune_missing: bool,
    ) -> Result<SuiteSnapshotSaveReport> {
        self.save_studio_suite_snapshot_guarded(entries, prune_missing, false)
    }

    /// `save_studio_suite_snapshot`, plus `back_up_overwritten`: stored payloads that `entries`
    /// would replace with different text are first copied to `suite-backups/overwritten-<ms>.json`.
    /// A window that could not load the vault saves this way, so a newer vault value it never saw
    /// is kept in a backup instead of being lost.
    pub fn save_studio_suite_snapshot_guarded(
        &mut self,
        entries: std::collections::BTreeMap<String, String>,
        prune_missing: bool,
        back_up_overwritten: bool,
    ) -> Result<SuiteSnapshotSaveReport> {
        let hlc = self.clock.tick().to_sortable_string();
        let stored: std::collections::BTreeMap<String, String> = self
            .store
            .list_suite_states()?
            .into_iter()
            .map(|r| (r.suite_key, r.payload_json))
            .collect();
        let mut backups = Vec::new();
        if prune_missing {
            let removed: std::collections::BTreeMap<String, String> = stored
                .iter()
                .filter(|(k, _)| !entries.contains_key(*k))
                .map(|(k, v)| (k.clone(), v.clone()))
                .collect();
            if let Some(p) = self.write_suite_backup(SuiteBackupKind::Removed, removed, &hlc)? {
                backups.push(p);
            }
        }
        if back_up_overwritten {
            let overwritten: std::collections::BTreeMap<String, String> = stored
                .iter()
                .filter(|(k, v)| entries.get(*k).is_some_and(|new| new != *v))
                .map(|(k, v)| (k.clone(), v.clone()))
                .collect();
            if let Some(p) =
                self.write_suite_backup(SuiteBackupKind::Overwritten, overwritten, &hlc)?
            {
                backups.push(p);
            }
        }
        let summary = self.store.put_suite_states(&entries, &hlc, prune_missing)?;
        if summary.written > 0 || summary.removed > 0 || !self.studio_suites_bundle_path().is_file()
        {
            self.write_studio_suites_mirror(&hlc)?;
        }
        Ok(SuiteSnapshotSaveReport {
            written: summary.written,
            unchanged: summary.unchanged,
            removed: summary.removed,
            backups: backups
                .into_iter()
                .map(|p| p.to_string_lossy().into_owned())
                .collect(),
        })
    }

    /// Loads every persisted suite payload. When SQLite holds none (a vault restored from a
    /// folder copy or another device), the portable mirror is imported first.
    pub fn load_studio_suite_snapshot(&mut self) -> Result<StudioSuitesBundle> {
        let mut records = self.store.list_suite_states()?;
        if records.is_empty() {
            let mirror = self.studio_suites_bundle_path();
            if mirror.is_file() {
                let raw = fs::read_to_string(&mirror)?;
                let bundle: StudioSuitesBundle = serde_json::from_str(&raw).map_err(|e| {
                    AppError::Publish(format!("invalid {STUDIO_SUITES_BUNDLE_FILE}: {e}"))
                })?;
                if bundle.format != STUDIO_SUITES_BUNDLE_FORMAT {
                    return Err(AppError::Publish(format!(
                        "unexpected bundle format {}",
                        bundle.format
                    )));
                }
                self.store
                    .put_suite_states(&bundle.entries, &bundle.hlc, false)?;
                records = self.store.list_suite_states()?;
            }
        }
        let hlc = records
            .iter()
            .map(|r| r.hlc.clone())
            .max()
            .unwrap_or_default();
        Ok(StudioSuitesBundle {
            format: STUDIO_SUITES_BUNDLE_FORMAT.to_string(),
            version: STUDIO_SUITES_BUNDLE_VERSION,
            device_id: self.clock.device_id().to_string(),
            hlc,
            saved_at_ms: records.iter().map(|r| r.updated_at_ms).max().unwrap_or(0),
            entries: records
                .into_iter()
                .map(|r| (r.suite_key, r.payload_json))
                .collect(),
        })
    }

    /// The WebView may be ahead of SQLite during the autosave interval.
    /// Preserve the exact local values separately before replacing them.
    /// This does not publish a provisional snapshot or change the live vault.
    pub fn back_up_before_restore(
        &mut self,
        entries: std::collections::BTreeMap<String, String>,
    ) -> Result<()> {
        if entries.is_empty() {
            return Ok(());
        }
        let hlc = self.clock.tick().to_sortable_string();
        self.write_suite_backup(SuiteBackupKind::BeforeRestore, entries, &hlc)?;
        Ok(())
    }

    /// Writes `entries` as a backup bundle of `kind`. Returns the path, or `None` when empty.
    fn write_suite_backup(
        &self,
        kind: SuiteBackupKind,
        entries: std::collections::BTreeMap<String, String>,
        hlc: &str,
    ) -> Result<Option<PathBuf>> {
        if entries.is_empty() {
            return Ok(None);
        }
        let dir = self.suite_prune_backup_dir();
        fs::create_dir_all(&dir)?;
        let now = folio_model::now_ms();
        let bundle = StudioSuitesBundle {
            format: STUDIO_SUITES_BUNDLE_FORMAT.to_string(),
            version: STUDIO_SUITES_BUNDLE_VERSION,
            device_id: self.clock.device_id().to_string(),
            hlc: hlc.to_string(),
            saved_at_ms: now,
            entries,
        };
        let json = serde_json::to_vec_pretty(&bundle)
            .map_err(|e| AppError::Publish(format!("serialize suite backup: {e}")))?;
        let prefix = kind.prefix();
        let mut path = dir.join(format!("{prefix}{now}.json"));
        let mut n = 1;
        while path.exists() {
            path = dir.join(format!("{prefix}{now}-{n}.json"));
            n += 1;
        }
        write_file_durably(&path, &json)?;
        trim_suite_backups_at(&dir, prefix, now);
        Ok(Some(path))
    }

    /// Lists suite backups, including local pre-restore copies, newest first.
    pub fn list_suite_backups(&self) -> Result<Vec<SuiteBackupInfo>> {
        let dir = self.suite_prune_backup_dir();
        let Ok(read) = fs::read_dir(&dir) else {
            return Ok(Vec::new());
        };
        let mut out = Vec::new();
        for entry in read.filter_map(|e| e.ok()) {
            let path = entry.path();
            let Some(name) = path
                .file_name()
                .and_then(|n| n.to_str())
                .map(str::to_string)
            else {
                continue;
            };
            let Some(kind) = SuiteBackupKind::from_file_name(&name) else {
                continue;
            };
            let bundle = match self.read_suite_backup(&name) {
                Ok(b) => b,
                Err(e) => {
                    out.push(SuiteBackupInfo {
                        file_name: name,
                        path: path.to_string_lossy().into_owned(),
                        kind: kind.label().to_string(),
                        saved_at_ms: 0,
                        keys: Vec::new(),
                        error: Some(e.to_string()),
                    });
                    continue;
                }
            };
            out.push(SuiteBackupInfo {
                file_name: name,
                path: path.to_string_lossy().into_owned(),
                kind: kind.label().to_string(),
                saved_at_ms: bundle.saved_at_ms,
                keys: bundle.entries.into_keys().collect(),
                error: None,
            });
        }
        out.sort_by(|a, b| {
            b.saved_at_ms
                .cmp(&a.saved_at_ms)
                .then_with(|| b.file_name.cmp(&a.file_name))
        });
        Ok(out)
    }

    /// Reads one backup by file name (no paths: only names listed by `list_suite_backups`).
    pub fn read_suite_backup(&self, file_name: &str) -> Result<StudioSuitesBundle> {
        if SuiteBackupKind::from_file_name(file_name).is_none()
            || file_name.contains(['/', '\\'])
            || file_name.contains("..")
        {
            return Err(AppError::NotFound(format!("suite backup {file_name}")));
        }
        let raw = fs::read_to_string(self.suite_prune_backup_dir().join(file_name))?;
        let bundle: StudioSuitesBundle = serde_json::from_str(&raw)
            .map_err(|e| AppError::Publish(format!("invalid suite backup {file_name}: {e}")))?;
        if bundle.format != STUDIO_SUITES_BUNDLE_FORMAT {
            return Err(AppError::Publish(format!(
                "unexpected backup format {}",
                bundle.format
            )));
        }
        Ok(bundle)
    }

    pub fn suite_prune_backup_dir(&self) -> PathBuf {
        self.root.join(SUITE_PRUNE_BACKUP_DIR)
    }

    pub fn studio_suites_bundle_path(&self) -> PathBuf {
        self.root.join(STUDIO_SUITES_BUNDLE_FILE)
    }

    pub(crate) fn write_studio_suites_mirror(&self, hlc: &str) -> Result<()> {
        let records = self.store.list_suite_states()?;
        let bundle = StudioSuitesBundle {
            format: STUDIO_SUITES_BUNDLE_FORMAT.to_string(),
            version: STUDIO_SUITES_BUNDLE_VERSION,
            device_id: self.clock.device_id().to_string(),
            hlc: hlc.to_string(),
            saved_at_ms: folio_model::now_ms(),
            entries: records
                .into_iter()
                .map(|r| (r.suite_key, r.payload_json))
                .collect(),
        };
        let json = serde_json::to_vec_pretty(&bundle)
            .map_err(|e| AppError::Publish(format!("serialize suites bundle: {e}")))?;
        let path = self.studio_suites_bundle_path();
        write_file_durably(&path, &json)?;
        Ok(())
    }
}

/// Writes `bytes` to `path` through a temporary file that is flushed to disk (`sync_all`) before
/// the rename, then syncs the folder where the platform allows it, so a crash or power loss leaves
/// either the old file or the complete new one.
pub(crate) fn write_file_durably(path: &Path, bytes: &[u8]) -> Result<()> {
    use std::io::Write;
    let tmp = path.with_extension("json.tmp");
    {
        let mut f = fs::File::create(&tmp)?;
        f.write_all(bytes)?;
        f.sync_all()?;
    }
    fs::rename(&tmp, path)?;
    #[cfg(unix)]
    if let Some(parent) = path.parent()
        && let Ok(dir) = fs::File::open(parent)
    {
        let _ = dir.sync_all();
    }
    Ok(())
}

/// Removes only temporary suite backups left behind between writing and renaming
/// (see `write_file_durably`). Only files untouched for an hour are removed, so a write in
/// progress is never disturbed.
pub(crate) fn remove_stale_tmp_files(dir: &Path) {
    let Ok(read) = fs::read_dir(dir) else { return };
    let hour = std::time::Duration::from_secs(60 * 60);
    for entry in read.filter_map(|e| e.ok()) {
        let path = entry.path();
        let is_tmp = path
            .file_name()
            .and_then(|n| n.to_str())
            .and_then(|name| name.strip_suffix(".tmp"))
            .is_some_and(|name| {
                SuiteBackupKind::from_file_name(name)
                    .and_then(|kind| backup_ms_from_name(name, kind.prefix()))
                    .is_some()
            });
        if !is_tmp || !entry.file_type().is_ok_and(|kind| kind.is_file()) {
            continue;
        }
        let stale = entry
            .metadata()
            .and_then(|m| m.modified())
            .ok()
            .and_then(|t| t.elapsed().ok())
            .is_some_and(|age| age >= hour);
        if stale {
            let _ = fs::remove_file(path);
        }
    }
}

/// The save time encoded in a backup file name (`removed-<ms>.json`, `overwritten-<ms>-2.json`).
pub(crate) fn backup_ms_from_name(name: &str, prefix: &str) -> Option<i64> {
    let rest = name.strip_prefix(prefix)?.strip_suffix(".json")?;
    // Accept only the exact names generated by write_suite_backup. A foreign
    // file can have the same extension and begin with a timestamp.
    let mut parts = rest.split('-');
    let digits = parts.next()?;
    let ms = digits.parse::<i64>().ok()?;
    if ms < 0 || ms.to_string() != digits {
        return None;
    }
    if let Some(suffix) = parts.next() {
        let n = suffix.parse::<i32>().ok()?;
        if n < 1 || n.to_string() != suffix || parts.next().is_some() {
            return None;
        }
    }
    Some(ms)
}

/// Trims backups of one kind. A file is kept when it is among the newest
/// `SUITE_PRUNE_BACKUP_KEEP`, or younger than `SUITE_BACKUP_MIN_AGE_DAYS` (so a long session that
/// writes many backups never deletes the first, real one), or its name carries no time. A failure
/// here only leaves extra files.
pub(crate) fn trim_suite_backups_at(dir: &Path, prefix: &str, now_ms: i64) {
    remove_stale_tmp_files(dir);
    let Ok(read) = fs::read_dir(dir) else { return };
    let mut files: Vec<(i64, PathBuf)> = read
        .filter_map(|e| e.ok())
        .filter(|e| e.file_type().is_ok_and(|kind| kind.is_file()))
        .map(|e| e.path())
        .filter_map(|p| {
            let name = p.file_name()?.to_str()?.to_string();
            let ms = backup_ms_from_name(&name, prefix)?;
            Some((ms, p))
        })
        .collect();
    if files.len() <= SUITE_PRUNE_BACKUP_KEEP {
        return;
    }
    let min_age_ms = SUITE_BACKUP_MIN_AGE_DAYS * 24 * 60 * 60 * 1000;
    files.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| b.1.cmp(&a.1)));
    for (ms, p) in files.into_iter().skip(SUITE_PRUNE_BACKUP_KEEP) {
        if now_ms.saturating_sub(ms) < min_age_ms {
            continue;
        }
        let _ = fs::remove_file(p);
    }
}
