//! Studio-suite snapshots: the SQLite store and the portable `studio-suites.json` mirror.

use super::*;

impl StudioEngine {
    /// Persists studio-suite payloads into SQLite (BLAKE3-deduplicated) and refreshes the portable
    /// `studio-suites.json` mirror atomically. `prune_missing` makes the snapshot authoritative:
    /// suites absent from `entries` are deleted, but only after their payloads were copied into
    /// `suite-backups/removed-<ms>.json`. If that copy fails, nothing is saved or deleted.
    pub fn save_studio_suite_snapshot(
        &mut self,
        entries: std::collections::BTreeMap<String, String>,
        prune_missing: bool,
    ) -> Result<folio_store::SuiteStateWriteSummary> {
        let hlc = self.clock.tick().to_sortable_string();
        if prune_missing {
            self.back_up_suites_missing_from(&entries, &hlc)?;
        }
        let summary = self.store.put_suite_states(&entries, &hlc, prune_missing)?;
        if summary.written > 0 || summary.removed > 0 || !self.studio_suites_bundle_path().is_file()
        {
            self.write_studio_suites_mirror(&hlc)?;
        }
        Ok(summary)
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

    /// Copies every stored suite payload that `entries` lacks into a new prune backup file.
    /// Returns the backup path, or `None` when nothing would be removed.
    fn back_up_suites_missing_from(
        &self,
        entries: &std::collections::BTreeMap<String, String>,
        hlc: &str,
    ) -> Result<Option<PathBuf>> {
        let removed: std::collections::BTreeMap<String, String> = self
            .store
            .list_suite_states()?
            .into_iter()
            .filter(|r| !entries.contains_key(&r.suite_key))
            .map(|r| (r.suite_key, r.payload_json))
            .collect();
        if removed.is_empty() {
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
            entries: removed,
        };
        let json = serde_json::to_vec_pretty(&bundle)
            .map_err(|e| AppError::Publish(format!("serialize suite backup: {e}")))?;
        let mut path = dir.join(format!("removed-{now}.json"));
        let mut n = 1;
        while path.exists() {
            path = dir.join(format!("removed-{now}-{n}.json"));
            n += 1;
        }
        let tmp = path.with_extension("json.tmp");
        fs::write(&tmp, json)?;
        fs::rename(&tmp, &path)?;
        self.trim_suite_prune_backups(&dir);
        Ok(Some(path))
    }

    /// Keeps the newest `SUITE_PRUNE_BACKUP_KEEP` backups. A failure here only leaves extra files.
    fn trim_suite_prune_backups(&self, dir: &Path) {
        let Ok(read) = fs::read_dir(dir) else { return };
        let mut files: Vec<(std::time::SystemTime, PathBuf)> = read
            .filter_map(|e| e.ok())
            .map(|e| e.path())
            .filter(|p| {
                p.file_name()
                    .and_then(|n| n.to_str())
                    .is_some_and(|n| n.starts_with("removed-") && n.ends_with(".json"))
            })
            .map(|p| {
                let t = fs::metadata(&p)
                    .and_then(|m| m.modified())
                    .unwrap_or(std::time::UNIX_EPOCH);
                (t, p)
            })
            .collect();
        if files.len() <= SUITE_PRUNE_BACKUP_KEEP {
            return;
        }
        files.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| b.1.cmp(&a.1)));
        for (_, p) in files.into_iter().skip(SUITE_PRUNE_BACKUP_KEEP) {
            let _ = fs::remove_file(p);
        }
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
        let tmp = path.with_extension("json.tmp");
        fs::write(&tmp, json)?;
        fs::rename(&tmp, &path)?;
        Ok(())
    }
}
