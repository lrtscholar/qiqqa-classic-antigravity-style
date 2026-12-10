//! Reading Zotero's database from a private copy, and copying attachment files into Folio's
//! store one at a time (streamed, so a large library never sits in memory).

use std::fs;
use std::path::{Path, PathBuf};

use folio_model::DocKind;
use folio_store::BlobCas;
use rusqlite::{Connection, ErrorCode};

use crate::annotations::PdfPages;
use crate::snapshot::{ZSnapshot, read_snapshot};
use crate::{Result, ZoteroImportError};

/// Shown when Zotero holds its database (or was writing to it while it was copied).
pub const CLOSE_ZOTERO: &str = "Zotero's database is in use. Close Zotero and try again.";

/// Removes the private copy however the read ends.
struct TempDir(PathBuf);

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

/// Plain words for an SQLite error met while reading the copy.
pub fn describe_sqlite(e: rusqlite::Error) -> ZoteroImportError {
    match &e {
        rusqlite::Error::SqliteFailure(f, _)
            if matches!(
                f.code,
                ErrorCode::DatabaseBusy | ErrorCode::DatabaseLocked
            ) =>
        {
            ZoteroImportError::Unavailable(CLOSE_ZOTERO.into())
        }
        rusqlite::Error::SqliteFailure(f, _)
            if matches!(f.code, ErrorCode::DatabaseCorrupt | ErrorCode::NotADatabase) =>
        {
            ZoteroImportError::Unavailable(
                "Zotero's database could not be read; it may have changed while it was copied. Close Zotero and try again."
                    .into(),
            )
        }
        _ => ZoteroImportError::Sqlite(e),
    }
}

fn copy_or_explain(from: &Path, to: &Path) -> Result<()> {
    match fs::copy(from, to) {
        Ok(_) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Err(ZoteroImportError::Unavailable(
            format!("There is no Zotero database at {}.", from.display()),
        )),
        // On Windows a running Zotero's lock can stop the copy.
        Err(e) if e.kind() == std::io::ErrorKind::PermissionDenied => {
            Err(ZoteroImportError::Unavailable(format!("{CLOSE_ZOTERO} ({e})")))
        }
        Err(e) => match e.raw_os_error() {
            // ERROR_SHARING_VIOLATION, ERROR_LOCK_VIOLATION
            Some(32) | Some(33) => Err(ZoteroImportError::Unavailable(CLOSE_ZOTERO.into())),
            _ => Err(e.into()),
        },
    }
}

/// Copies `zotero.sqlite` (with its `-wal` and `-journal` files when present) to a private
/// temporary folder, reads the snapshot from the copy and deletes the copy. Zotero's own files
/// are only ever read, never opened as a database, so a running Zotero is not disturbed.
pub fn read_snapshot_from_copy(db_path: &Path) -> Result<ZSnapshot> {
    if !db_path.is_file() {
        return Err(ZoteroImportError::Unavailable(format!(
            "There is no Zotero database at {}. Choose Zotero's data directory (the folder with zotero.sqlite).",
            db_path.display()
        )));
    }
    let tmp = std::env::temp_dir().join(format!("folio-zotero-import-{}", folio_model::new_id()));
    fs::create_dir_all(&tmp)?;
    let guard = TempDir(tmp);
    let copy = guard.0.join("zotero.sqlite");
    copy_or_explain(db_path, &copy)?;
    for suffix in ["-wal", "-journal"] {
        let side = PathBuf::from(format!("{}{suffix}", db_path.display()));
        if side.is_file() {
            copy_or_explain(&side, &guard.0.join(format!("zotero.sqlite{suffix}")))?;
        }
    }
    // Opened read-write: the copy is ours, and SQLite may need to apply the copied WAL or roll
    // back the copied journal to see a consistent database.
    let conn = Connection::open(&copy).map_err(describe_sqlite)?;
    let snap = read_snapshot(&conn).map_err(|e| match e {
        ZoteroImportError::Sqlite(s) => describe_sqlite(s),
        other => other,
    })?;
    drop(conn);
    Ok(snap)
}

/// A primary file copied into Folio's store.
#[derive(Debug, Clone)]
pub struct FileInfo {
    pub hash: String,
    pub size: u64,
    pub kind: DocKind,
    /// Page geometry, read only for PDFs that carry Zotero annotations.
    pub pages: Option<PdfPages>,
    pub page_count: Option<u32>,
}

/// Copies one attachment file into the store. `annotated` asks for its page geometry too.
/// `Err` is the reason for the import report (the file is skipped, the import goes on).
pub fn ingest_file(
    cas: &BlobCas,
    path: &Path,
    kind: DocKind,
    ext: &str,
    annotated: bool,
) -> std::result::Result<FileInfo, String> {
    let f = fs::File::open(path).map_err(|e| format!("the file could not be read ({e})"))?;
    let (hash, stored, size) = cas
        .put_reader(std::io::BufReader::new(f), ext)
        .map_err(|e| format!("the file could not be read or copied into Folio ({e})"))?;
    let (pages, page_count) = if kind != DocKind::Pdf {
        (None, None)
    } else if annotated {
        // Held only while the geometry is read; the geometry is all that is kept.
        let pages = fs::read(&stored)
            .ok()
            .and_then(|bytes| PdfPages::from_pdf_bytes(&bytes));
        let n = pages.as_ref().map(|p| p.pages.len() as u32);
        (pages, n)
    } else {
        (
            None,
            lopdf::Document::load_metadata(&stored)
                .ok()
                .map(|m| m.page_count),
        )
    };
    Ok(FileInfo {
        hash,
        size,
        kind,
        pages,
        page_count,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_missing_database_and_a_busy_one_get_plain_words() {
        let dir = tempfile::tempdir().unwrap();
        let err = read_snapshot_from_copy(&dir.path().join("zotero.sqlite"))
            .unwrap_err()
            .to_string();
        assert!(err.contains("There is no Zotero database"), "{err}");
        let busy = rusqlite::Error::SqliteFailure(
            rusqlite::ffi::Error::new(rusqlite::ffi::SQLITE_BUSY),
            None,
        );
        assert_eq!(describe_sqlite(busy).to_string(), CLOSE_ZOTERO);
        let locked = rusqlite::Error::SqliteFailure(
            rusqlite::ffi::Error::new(rusqlite::ffi::SQLITE_LOCKED),
            None,
        );
        assert_eq!(describe_sqlite(locked).to_string(), CLOSE_ZOTERO);
    }

    #[test]
    fn reads_a_database_another_connection_holds_exclusively() {
        let dir = tempfile::tempdir().unwrap();
        let db = dir.path().join("zotero.sqlite");
        let holder = Connection::open(&db).unwrap();
        holder
            .execute_batch(
                "PRAGMA journal_mode=WAL;
                 CREATE TABLE itemTypes (itemTypeID INTEGER PRIMARY KEY, typeName TEXT);
                 CREATE TABLE items (itemID INTEGER PRIMARY KEY, itemTypeID INTEGER, key TEXT);
                 CREATE TABLE fields (fieldID INTEGER PRIMARY KEY, fieldName TEXT);
                 CREATE TABLE itemDataValues (valueID INTEGER PRIMARY KEY, value TEXT);
                 CREATE TABLE itemData (itemID INTEGER, fieldID INTEGER, valueID INTEGER);
                 INSERT INTO itemTypes VALUES (1,'book');
                 INSERT INTO items VALUES (1,1,'HELDKEY1');
                 PRAGMA locking_mode=EXCLUSIVE;
                 BEGIN EXCLUSIVE;
                 INSERT INTO items VALUES (2,1,'HELDKEY2');",
            )
            .unwrap();
        // Zotero is "running": it holds an exclusive lock with a write in progress. Opening the
        // file itself would fail; the copy reads what was committed.
        let snap = read_snapshot_from_copy(&db).unwrap();
        assert_eq!(snap.items.len(), 1);
        assert_eq!(snap.items[0].key, "HELDKEY1");
        holder.execute_batch("COMMIT").unwrap();
    }
}
