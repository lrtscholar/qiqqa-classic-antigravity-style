//! Studio-suite payload persistence and LAN sync watermarks.

use super::*;

/// One persisted studio-suite payload (Obsidian vault, Notion DBs, Anki decks, Writer
/// manuscripts, Calc sheets, PRISMA protocols, appearance, keymaps, ...).
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct SuiteStateRecord {
    pub suite_key: String,
    pub payload_json: String,
    pub blake3_hex: String,
    pub hlc: String,
    pub updated_at_ms: i64,
}

/// Outcome of a batched suite-state upsert.
#[derive(Debug, Clone, Default, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct SuiteStateWriteSummary {
    pub written: usize,
    pub unchanged: usize,
    pub removed: usize,
}

/// Suite keys must be short, printable identifiers (`folio_knowledge_suites_v1`).
pub fn is_valid_suite_key(key: &str) -> bool {
    !key.is_empty()
        && key.len() <= 96
        && key
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-' || b == b'.' || b == b':')
}

impl StudioStore {
    pub fn get_sync_watermark(&self, device_id: &str) -> Result<(u64, String)> {
        let row = self
            .conn
            .query_row(
                "SELECT last_offset, last_hlc FROM sync_watermarks WHERE device_id = ?1",
                params![device_id],
                |r| Ok((r.get::<_, i64>(0)? as u64, r.get::<_, String>(1)?)),
            )
            .optional()?;
        Ok(row.unwrap_or((0, String::new())))
    }

    pub fn set_sync_watermark(&self, device_id: &str, offset: u64, last_hlc: &str) -> Result<()> {
        self.conn.execute(
            "INSERT INTO sync_watermarks (device_id, last_offset, last_hlc) VALUES (?1, ?2, ?3)
             ON CONFLICT(device_id) DO UPDATE SET last_offset = excluded.last_offset, last_hlc = excluded.last_hlc",
            params![device_id, offset as i64, last_hlc],
        )?;
        Ok(())
    }

    /// The hold on an op-log: (first held at ms, passes held, newest op HLC already applied).
    pub fn get_sync_hold(&self, log_key: &str) -> Result<Option<(i64, u32, String)>> {
        Ok(self
            .conn
            .query_row(
                "SELECT first_held_ms, passes, applied_upto FROM sync_holds WHERE log_key = ?1",
                params![log_key],
                |r| Ok((r.get(0)?, r.get::<_, i64>(1)? as u32, r.get(2)?)),
            )
            .optional()?)
    }

    pub fn set_sync_hold(
        &self,
        log_key: &str,
        first_held_ms: i64,
        passes: u32,
        applied_upto: &str,
    ) -> Result<()> {
        self.conn.execute(
            "INSERT INTO sync_holds (log_key, first_held_ms, passes, applied_upto) VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(log_key) DO UPDATE SET first_held_ms = excluded.first_held_ms,
                passes = excluded.passes, applied_upto = excluded.applied_upto",
            params![log_key, first_held_ms, i64::from(passes), applied_upto],
        )?;
        Ok(())
    }

    /// Every hold whose key starts with `prefix`: (key, first held at ms, passes, HLC), by key.
    pub fn list_sync_holds(&self, prefix: &str) -> Result<Vec<(String, i64, u32, String)>> {
        let mut stmt = self.conn.prepare(
            "SELECT log_key, first_held_ms, passes, applied_upto FROM sync_holds
             WHERE substr(log_key, 1, length(?1)) = ?1 ORDER BY log_key",
        )?;
        let rows = stmt.query_map(params![prefix], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get::<_, i64>(2)? as u32, r.get(3)?))
        })?;
        Ok(rows.collect::<std::result::Result<Vec<_>, _>>()?)
    }

    pub fn clear_sync_hold(&self, log_key: &str) -> Result<()> {
        self.conn.execute(
            "DELETE FROM sync_holds WHERE log_key = ?1",
            params![log_key],
        )?;
        Ok(())
    }

    /// Upserts suite payloads in one transaction. Payloads whose BLAKE3 digest is unchanged are
    /// skipped so frequent autosaves stay cheap. When `prune_missing` is true, keys absent from
    /// `entries` are removed (a full snapshot replaces the previous one).
    pub fn put_suite_states(
        &mut self,
        entries: &BTreeMap<String, String>,
        hlc: &str,
        prune_missing: bool,
    ) -> Result<SuiteStateWriteSummary> {
        let mut summary = SuiteStateWriteSummary::default();
        let now = now_ms();
        let tx = self.conn.transaction()?;
        {
            let mut existing_stmt =
                tx.prepare("SELECT blake3_hex FROM studio_suite_state WHERE suite_key = ?1")?;
            let mut upsert = tx.prepare(
                "INSERT INTO studio_suite_state (suite_key, payload_json, blake3_hex, hlc, updated_at_ms)
                 VALUES (?1, ?2, ?3, ?4, ?5)
                 ON CONFLICT(suite_key) DO UPDATE SET
                   payload_json = excluded.payload_json,
                   blake3_hex = excluded.blake3_hex,
                   hlc = excluded.hlc,
                   updated_at_ms = excluded.updated_at_ms",
            )?;
            for (key, payload) in entries {
                if !is_valid_suite_key(key) {
                    continue;
                }
                let digest = blake3::hash(payload.as_bytes()).to_hex().to_string();
                let prev: Option<String> = existing_stmt
                    .query_row(params![key], |r| r.get(0))
                    .optional()?;
                if prev.as_deref() == Some(digest.as_str()) {
                    summary.unchanged += 1;
                    continue;
                }
                upsert.execute(params![key, payload, digest, hlc, now])?;
                summary.written += 1;
            }
            if prune_missing {
                let mut keys_stmt = tx.prepare("SELECT suite_key FROM studio_suite_state")?;
                let keys: Vec<String> = keys_stmt
                    .query_map([], |r| r.get::<_, String>(0))?
                    .collect::<std::result::Result<_, _>>()?;
                for key in keys {
                    if !entries.contains_key(&key) {
                        tx.execute(
                            "DELETE FROM studio_suite_state WHERE suite_key = ?1",
                            params![key],
                        )?;
                        summary.removed += 1;
                    }
                }
            }
        }
        tx.commit()?;
        Ok(summary)
    }

    pub fn get_suite_state(&self, key: &str) -> Result<Option<SuiteStateRecord>> {
        Ok(self
            .conn
            .query_row(
                "SELECT suite_key, payload_json, blake3_hex, hlc, updated_at_ms
                 FROM studio_suite_state WHERE suite_key = ?1",
                params![key],
                |r| {
                    Ok(SuiteStateRecord {
                        suite_key: r.get(0)?,
                        payload_json: r.get(1)?,
                        blake3_hex: r.get(2)?,
                        hlc: r.get(3)?,
                        updated_at_ms: r.get(4)?,
                    })
                },
            )
            .optional()?)
    }

    pub fn list_suite_states(&self) -> Result<Vec<SuiteStateRecord>> {
        let mut stmt = self.conn.prepare(
            "SELECT suite_key, payload_json, blake3_hex, hlc, updated_at_ms
             FROM studio_suite_state ORDER BY suite_key ASC",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(SuiteStateRecord {
                suite_key: r.get(0)?,
                payload_json: r.get(1)?,
                blake3_hex: r.get(2)?,
                hlc: r.get(3)?,
                updated_at_ms: r.get(4)?,
            })
        })?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    }
}
