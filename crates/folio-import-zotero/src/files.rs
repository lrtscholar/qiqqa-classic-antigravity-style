//! Reading Zotero's database from a private copy, and copying attachment files into Folio's
//! store one at a time (streamed, so a large library never sits in memory).

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use folio_model::DocKind;
use folio_store::BlobCas;
use rusqlite::{Connection, ErrorCode};

use crate::annotations::PdfPages;
use crate::snapshot::{ZSnapshot, read_snapshot};
use crate::{Result, ZoteroImportError};

/// Shown when Zotero holds its database (or was writing to it while it was copied).
pub const CLOSE_ZOTERO: &str = "Zotero's database is in use. Close Zotero and try again.";

/// Shown when two copies in a row were not whole: Zotero was writing to its database while it
/// was copied, or the database is damaged.
pub const COPY_CHANGED: &str = "Folio could not get a whole copy of Zotero's database: Zotero was writing to it, or it is damaged. Close Zotero and try again; if this keeps happening, run Zotero's database integrity check.";

/// Name prefix of the private folders that hold a copy of Zotero's database.
const COPY_PREFIX: &str = "folio-zotero-import-";

/// Where the private copies go: the temporary folder on Linux and macOS (each copy in a folder
/// only this user can open), the user's local app data on Windows (private to the user).
fn copies_root() -> PathBuf {
    #[cfg(windows)]
    if let Some(d) = std::env::var_os("LOCALAPPDATA") {
        return PathBuf::from(d).join("Folio").join("zotero-import");
    }
    std::env::temp_dir()
}

/// A private folder holding one copy, locked while the import reads it and removed however
/// the read ends. A folder left behind by a killed app is removed by the next import
/// ([`remove_stale_copies`]): its lock is free then.
struct PrivateDir {
    path: PathBuf,
    lock: Option<fs::File>,
}

impl PrivateDir {
    fn create(root: &Path) -> std::io::Result<Self> {
        fs::create_dir_all(root)?;
        let path = root.join(format!("{COPY_PREFIX}{}", folio_model::new_id()));
        #[cfg(unix)]
        {
            use std::os::unix::fs::DirBuilderExt;
            fs::DirBuilder::new().mode(0o700).create(&path)?;
        }
        #[cfg(not(unix))]
        fs::create_dir(&path)?;
        let mut dir = Self { path, lock: None };
        // `dir` removes the folder if taking the lock fails.
        let lock = private_file(&dir.path.join("lock"))?;
        lock.lock()?;
        dir.lock = Some(lock);
        Ok(dir)
    }
}

impl Drop for PrivateDir {
    fn drop(&mut self) {
        // Unlocked and closed first: Windows cannot remove an open file.
        drop(self.lock.take());
        let _ = fs::remove_dir_all(&self.path);
    }
}

/// Creates a new file readable by this user only (on Unix; Windows gives files in the user's
/// local app data to that user).
fn private_file(path: &Path) -> std::io::Result<fs::File> {
    let mut o = fs::OpenOptions::new();
    o.read(true).write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        o.mode(0o600);
    }
    o.open(path)
}

/// Removes copies left behind by an import that never finished (the app was killed): folders
/// whose lock nobody holds. Allow one minute for an import to initialize its copy: a new
/// folder or lock file can already be visible while the importer is taking its lock.
fn remove_stale_copies(root: &Path, now: SystemTime) {
    let Ok(entries) = fs::read_dir(root) else {
        return;
    };
    for e in entries.flatten() {
        let name = e.file_name();
        if !name.to_string_lossy().starts_with(COPY_PREFIX)
            || !e.file_type().is_ok_and(|t| t.is_dir())
            || !e
                .metadata()
                .and_then(|m| m.modified())
                .ok()
                .and_then(|t| now.duration_since(t).ok())
                .is_some_and(|age| age >= Duration::from_secs(60))
        {
            continue;
        }
        let dir = e.path();
        let stale = match fs::OpenOptions::new()
            .read(true)
            .write(true)
            .open(dir.join("lock"))
        {
            // A lock held by another import keeps the copy.
            Ok(f) => f.try_lock().is_ok(),
            Err(e) => e.kind() == std::io::ErrorKind::NotFound,
        };
        if stale {
            // Another user's folder (shared temp) cannot be removed: nothing to do about it.
            let _ = fs::remove_dir_all(&dir);
        }
    }
}

/// Removes private copies of Zotero's database that an import killed half-way left behind.
/// Run by every import before it copies; an app may also call it at start-up.
pub fn remove_stale_import_copies() {
    remove_stale_copies(&copies_root(), SystemTime::now());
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

/// Plain words for a failure to read one of Zotero's files.
fn explain_io(from: &Path, e: std::io::Error) -> ZoteroImportError {
    match e.kind() {
        std::io::ErrorKind::NotFound => ZoteroImportError::Unavailable(format!(
            "There is no Zotero database at {}.",
            from.display()
        )),
        // On Windows a running Zotero's lock can stop the copy.
        std::io::ErrorKind::PermissionDenied => {
            ZoteroImportError::Unavailable(format!("{CLOSE_ZOTERO} ({e})"))
        }
        _ => match e.raw_os_error() {
            // ERROR_SHARING_VIOLATION, ERROR_LOCK_VIOLATION
            Some(32) | Some(33) => ZoteroImportError::Unavailable(CLOSE_ZOTERO.into()),
            _ => e.into(),
        },
    }
}

/// Copies `from` into a new private file `to` (readable by this user only, whatever the mode
/// of Zotero's file).
fn copy_private(from: &Path, to: &Path) -> Result<()> {
    let mut src = fs::File::open(from).map_err(|e| explain_io(from, e))?;
    let mut dst = private_file(to)?;
    std::io::copy(&mut src, &mut dst).map_err(|e| explain_io(from, e))?;
    Ok(())
}

/// Size and modification time of Zotero's database and its `-wal`/`-journal` files, to tell
/// whether they changed while they were copied.
type Fingerprint = Vec<(String, Option<(u64, Option<std::time::SystemTime>)>)>;

fn side_path(db_path: &Path, suffix: &str) -> PathBuf {
    PathBuf::from(format!("{}{suffix}", db_path.display()))
}

fn fingerprint(db_path: &Path) -> Fingerprint {
    ["", "-wal", "-journal"]
        .iter()
        .map(|suffix| {
            let meta = fs::metadata(side_path(db_path, suffix)).ok();
            (
                (*suffix).to_string(),
                meta.map(|m| (m.len(), m.modified().ok())),
            )
        })
        .collect()
}

fn is_damage(e: &ZoteroImportError) -> bool {
    matches!(e, ZoteroImportError::Sqlite(s) if is_damaged_db(s))
}

fn is_damaged_db(e: &rusqlite::Error) -> bool {
    matches!(e, rusqlite::Error::SqliteFailure(f, _)
        if matches!(f.code, ErrorCode::DatabaseCorrupt | ErrorCode::NotADatabase))
}

/// Copies the database (and its `-wal`/`-journal`) into a private folder under `root`, checks
/// the copy and reads it. `after_copy` runs between the copy and the check (tests use it to
/// change Zotero's files as if Zotero were writing). `None`: the copy mixes states (Zotero wrote
/// while it was copied, or SQLite finds it damaged).
fn read_once(db_path: &Path, root: &Path, after_copy: &dyn Fn(&Path)) -> Result<Option<ZSnapshot>> {
    let before = fingerprint(db_path);
    let dir = PrivateDir::create(root)?;
    let copy = dir.path.join("zotero.sqlite");
    copy_private(db_path, &copy)?;
    for suffix in ["-wal", "-journal"] {
        let side = side_path(db_path, suffix);
        if side.is_file() {
            copy_private(&side, &dir.path.join(format!("zotero.sqlite{suffix}")))?;
        }
    }
    after_copy(&dir.path);
    if fingerprint(db_path) != before {
        return Ok(None);
    }
    // Opened read-write: the copy is ours, and SQLite may need to apply the copied WAL or roll
    // back the copied journal to see a consistent database.
    let conn = match Connection::open(&copy) {
        Ok(c) => c,
        Err(e) if is_damaged_db(&e) => return Ok(None),
        Err(e) => return Err(describe_sqlite(e)),
    };
    let check: std::result::Result<String, rusqlite::Error> =
        conn.query_row("PRAGMA quick_check", [], |r| r.get(0));
    match check {
        Ok(ok) if ok == "ok" => {}
        Ok(_) => return Ok(None),
        Err(e) if is_damaged_db(&e) => return Ok(None),
        Err(e) => return Err(describe_sqlite(e)),
    }
    match read_snapshot(&conn) {
        Ok(snap) => Ok(Some(snap)),
        Err(e) if is_damage(&e) => Ok(None),
        Err(ZoteroImportError::Sqlite(s)) => Err(describe_sqlite(s)),
        Err(e) => Err(e),
    }
}

/// Copies `zotero.sqlite` (with its `-wal` and `-journal` files when present) to a private
/// folder, checks that the copy is whole (Zotero's files did not change while they were copied,
/// and `PRAGMA quick_check` passes; one retry otherwise), reads the snapshot from the copy and
/// deletes the copy. Zotero's own files are only ever read, never opened as a database, so a
/// running Zotero is not disturbed.
pub fn read_snapshot_from_copy(db_path: &Path) -> Result<ZSnapshot> {
    read_snapshot_from_copy_in(db_path, &copies_root(), &|_| {})
}

fn read_snapshot_from_copy_in(
    db_path: &Path,
    root: &Path,
    after_copy: &dyn Fn(&Path),
) -> Result<ZSnapshot> {
    if !db_path.is_file() {
        return Err(ZoteroImportError::Unavailable(format!(
            "There is no Zotero database at {}. Choose Zotero's data directory (the folder with zotero.sqlite).",
            db_path.display()
        )));
    }
    remove_stale_copies(root, SystemTime::now());
    for _ in 0..2 {
        if let Some(snap) = read_once(db_path, root, after_copy)? {
            return Ok(snap);
        }
    }
    Err(ZoteroImportError::Unavailable(COPY_CHANGED.into()))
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

    fn small_db(dir: &Path) -> PathBuf {
        let db = dir.join("zotero.sqlite");
        let c = Connection::open(&db).unwrap();
        c.execute_batch(
            "CREATE TABLE itemTypes (itemTypeID INTEGER PRIMARY KEY, typeName TEXT);
             CREATE TABLE items (itemID INTEGER PRIMARY KEY, itemTypeID INTEGER, key TEXT);
             CREATE TABLE fields (fieldID INTEGER PRIMARY KEY, fieldName TEXT);
             CREATE TABLE itemDataValues (valueID INTEGER PRIMARY KEY, value TEXT);
             CREATE TABLE itemData (itemID INTEGER, fieldID INTEGER, valueID INTEGER);
             INSERT INTO itemTypes VALUES (1,'book');
             INSERT INTO items VALUES (1,1,'ONEKEY01');",
        )
        .unwrap();
        db
    }

    #[test]
    fn the_copy_is_private_and_removed_after_the_read() {
        let zdir = tempfile::tempdir().unwrap();
        let root = tempfile::tempdir().unwrap();
        let db = small_db(zdir.path());
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&db, fs::Permissions::from_mode(0o644)).unwrap();
        }
        let seen = std::cell::RefCell::new(None::<PathBuf>);
        let snap = read_snapshot_from_copy_in(&db, root.path(), &|dir| {
            *seen.borrow_mut() = Some(dir.to_path_buf());
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                let mode = |p: &Path| fs::metadata(p).unwrap().permissions().mode() & 0o777;
                assert_eq!(mode(dir), 0o700, "only this user can open the folder");
                assert_eq!(mode(&dir.join("zotero.sqlite")), 0o600, "nor read the copy");
            }
        })
        .unwrap();
        assert_eq!(snap.items.len(), 1);
        let dir = seen.into_inner().expect("the copy was made");
        assert!(!dir.exists(), "the copy is removed after the read");
    }

    #[test]
    fn copies_left_by_a_killed_import_are_removed_but_not_one_in_use() {
        let root = tempfile::tempdir().unwrap();
        // Left behind: its lock file is there but nobody holds it.
        let stale = root.path().join(format!("{COPY_PREFIX}old"));
        fs::create_dir(&stale).unwrap();
        fs::write(stale.join("lock"), b"").unwrap();
        fs::write(stale.join("zotero.sqlite"), b"library").unwrap();
        // In use by another import: its lock is held.
        let busy = PrivateDir::create(root.path()).unwrap();
        // Not ours.
        let other = root.path().join("something-else");
        fs::create_dir(&other).unwrap();
        let now = SystemTime::now();
        remove_stale_copies(root.path(), now);
        assert!(stale.exists(), "the lock might still be initializing");
        remove_stale_copies(root.path(), now + Duration::from_secs(61));
        assert!(!stale.exists());
        assert!(busy.path.exists());
        assert!(other.exists());
        let path = busy.path.clone();
        drop(busy);
        assert!(!path.exists());
    }

    #[test]
    fn a_copy_taken_while_zotero_writes_is_taken_again() {
        let zdir = tempfile::tempdir().unwrap();
        let root = tempfile::tempdir().unwrap();
        let db = small_db(zdir.path());
        let calls = std::cell::Cell::new(0);
        // Zotero writes while the first copy is taken: the copy is thrown away and taken again.
        let snap = read_snapshot_from_copy_in(&db, root.path(), &|_| {
            calls.set(calls.get() + 1);
            if calls.get() == 1 {
                let c = Connection::open(&db).unwrap();
                c.execute_batch("INSERT INTO items VALUES (2,1,'TWOKEY02');")
                    .unwrap();
                let f = fs::File::options().write(true).open(&db).unwrap();
                f.set_modified(std::time::SystemTime::now() + std::time::Duration::from_secs(5))
                    .unwrap();
            }
        })
        .unwrap();
        assert_eq!(calls.get(), 2);
        assert_eq!(snap.items.len(), 2, "the second copy has Zotero's write");

        // Zotero keeps writing: the import stops with plain words instead of reading a mix.
        let n = std::cell::Cell::new(0u64);
        let err = read_snapshot_from_copy_in(&db, root.path(), &|_| {
            n.set(n.get() + 1);
            let f = fs::File::options().write(true).open(&db).unwrap();
            f.set_modified(
                std::time::SystemTime::now() + std::time::Duration::from_secs(10 * n.get()),
            )
            .unwrap();
        })
        .unwrap_err();
        assert_eq!(err.to_string(), COPY_CHANGED);
        assert_eq!(
            fs::read_dir(root.path()).unwrap().count(),
            0,
            "no copy left"
        );
    }

    #[test]
    fn a_damaged_copy_is_not_read() {
        let zdir = tempfile::tempdir().unwrap();
        let root = tempfile::tempdir().unwrap();
        let db = small_db(zdir.path());
        {
            let c = Connection::open(&db).unwrap();
            c.execute_batch(
                "CREATE TABLE pad (x TEXT);
                 WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 400)
                 INSERT INTO pad SELECT hex(randomblob(200)) FROM n;",
            )
            .unwrap();
        }
        // Scribble over the middle of the file (the header stays valid).
        let mut bytes = fs::read(&db).unwrap();
        let mid = bytes.len() / 2;
        for b in &mut bytes[mid..mid + 4096] {
            *b = 0xA5;
        }
        fs::write(&db, bytes).unwrap();
        let err = read_snapshot_from_copy_in(&db, root.path(), &|_| {}).unwrap_err();
        assert_eq!(err.to_string(), COPY_CHANGED);
    }
}
