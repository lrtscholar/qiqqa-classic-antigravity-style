//! Immutable content-addressed BLAKE3 blob storage (`<root>/blobs/<ab>/<blake3>.<ext>`).

use super::*;

/// Immutable content-addressed blob storage (`<root>/blobs/<ab>/<blake3>.<ext>`).
#[derive(Debug, Clone)]
pub struct BlobCas {
    root: PathBuf,
}

impl BlobCas {
    pub fn open(library_root: impl AsRef<Path>) -> Result<Self> {
        let root = library_root.as_ref().join("blobs");
        fs::create_dir_all(&root)?;
        Ok(Self { root })
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    /// Computes BLAKE3 hash and atomically persists immutable bytes if not already present.
    pub fn put_bytes(&self, bytes: &[u8], ext: &str) -> Result<(String, PathBuf)> {
        let hash = blake3::hash(bytes).to_hex().to_string();
        let path = self.blob_path(&hash, ext);
        if path.exists() {
            return Ok((hash, path));
        }
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)?;
        }
        let tmp = path.with_extension(format!("{ext}.tmp.{}", folio_model::new_id()));
        fs::write(&tmp, bytes)?;
        fs::rename(&tmp, &path)?;
        Ok((hash, path))
    }

    /// Reads and cryptographically verifies a blob by its BLAKE3 hash.
    pub fn get_verified(&self, hash: &str, ext: &str) -> Result<Vec<u8>> {
        let path = self.blob_path(hash, ext);
        let bytes = fs::read(&path)?;
        let actual = blake3::hash(&bytes).to_hex().to_string();
        if actual != hash {
            return Err(StoreError::IntegrityMismatch {
                expected: hash.to_string(),
                actual,
            });
        }
        Ok(bytes)
    }

    pub fn blob_path(&self, hash: &str, ext: &str) -> PathBuf {
        // Hashes and extensions can arrive from synced records or LAN peers. Keeping only hex
        // digits and alphanumerics means a value such as `../x` can never leave the store.
        let hash: String = hash.chars().filter(char::is_ascii_hexdigit).collect();
        let shard = &hash[..hash.len().min(2)];
        let clean_ext: String = ext
            .to_lowercase()
            .chars()
            .filter(char::is_ascii_alphanumeric)
            .collect();
        let filename = if clean_ext.is_empty() {
            hash.to_string()
        } else {
            format!("{hash}.{clean_ext}")
        };
        self.root.join(shard).join(filename)
    }
}
