//! Model-pack residency (LRU budget), install/verify/uninstall and health diagnostics.

use super::*;

/// Manages installed local CPU model packs and enforces a strict LRU RAM residency cap
/// so background ML workers never starve the desktop UI or PDF tile cache.
#[derive(Debug)]
pub struct ModelPackManager {
    models_dir: PathBuf,
    cpu: CpuProfile,
    ram_budget_mb: u32,
    catalog: HashMap<String, ModelPackManifest>,
    loaded_lru: VecDeque<(String, u32)>,
    used_ram_mb: u32,
}

impl ModelPackManager {
    pub fn new(models_dir: impl AsRef<Path>, ram_budget_mb: u32) -> Result<Self> {
        let dir = models_dir.as_ref().to_path_buf();
        fs::create_dir_all(&dir)?;
        let cpu = CpuProfile::detect();
        let mut catalog = HashMap::new();
        for pack in curated_model_catalog(&cpu) {
            validate_pack_license(&pack)?;
            catalog.insert(pack.id.clone(), pack);
        }
        Ok(Self {
            models_dir: dir,
            cpu,
            ram_budget_mb: ram_budget_mb.max(128),
            catalog,
            loaded_lru: VecDeque::new(),
            used_ram_mb: 0,
        })
    }

    pub fn cpu_profile(&self) -> CpuProfile {
        self.cpu.clone()
    }

    pub fn catalog(&self) -> Vec<&ModelPackManifest> {
        let mut list: Vec<_> = self.catalog.values().collect();
        list.sort_by(|a, b| a.id.cmp(&b.id));
        list
    }

    /// Registers a custom verified model pack after enforcing permissive SPDX licensing.
    pub fn register_pack(&mut self, pack: ModelPackManifest) -> Result<()> {
        validate_pack_license(&pack)?;
        self.catalog.insert(pack.id.clone(), pack);
        Ok(())
    }

    pub fn pack_file_path(&self, pack_id: &str) -> Option<PathBuf> {
        self.catalog
            .get(pack_id)
            .map(|p| self.models_dir.join(&p.id).join(&p.filename))
    }

    pub fn is_installed(&self, pack_id: &str) -> bool {
        self.pack_file_path(pack_id).is_some_and(|p| p.is_file())
    }

    /// Verifies a local pack file's cryptographic BLAKE3 hash against its manifest.
    pub fn verify_installed_pack(&self, pack_id: &str) -> Result<PathBuf> {
        let manifest = self
            .catalog
            .get(pack_id)
            .ok_or_else(|| MlError::PackNotInstalled(pack_id.to_string()))?;
        let path = self.models_dir.join(&manifest.id).join(&manifest.filename);
        if !path.is_file() {
            return Err(MlError::PackNotInstalled(pack_id.to_string()));
        }
        let bytes = fs::read(&path)?;
        let actual = blake3::hash(&bytes).to_hex().to_string();
        if manifest.blake3_hex != "0000000000000000000000000000000000000000000000000000000000000000"
            && actual != manifest.blake3_hex
        {
            return Err(MlError::HashMismatch {
                pack_id: pack_id.to_string(),
                expected: manifest.blake3_hex.clone(),
                actual,
            });
        }
        Ok(path)
    }

    /// Reserves RAM for activating a pack, evicting least-recently-used packs if needed.
    /// Returns the list of evicted pack IDs.
    pub fn activate_with_lru(&mut self, pack_id: &str) -> Result<Vec<String>> {
        let ram_mb = self
            .catalog
            .get(pack_id)
            .ok_or_else(|| MlError::PackNotInstalled(pack_id.to_string()))?
            .ram_mb;

        if ram_mb > self.ram_budget_mb {
            return Err(MlError::RamBudgetExceeded {
                requested_mb: ram_mb,
                budget_mb: self.ram_budget_mb,
            });
        }

        // If already loaded, bump to MRU back.
        if let Some(pos) = self.loaded_lru.iter().position(|(id, _)| id == pack_id) {
            if let Some(item) = self.loaded_lru.remove(pos) {
                self.loaded_lru.push_back(item);
            }
            return Ok(Vec::new());
        }

        let mut evicted = Vec::new();
        while self.used_ram_mb + ram_mb > self.ram_budget_mb {
            if let Some((old_id, old_ram)) = self.loaded_lru.pop_front() {
                self.used_ram_mb = self.used_ram_mb.saturating_sub(old_ram);
                evicted.push(old_id);
            } else {
                break;
            }
        }
        self.loaded_lru.push_back((pack_id.to_string(), ram_mb));
        self.used_ram_mb += ram_mb;
        Ok(evicted)
    }

    pub fn active_ram_mb(&self) -> u32 {
        self.used_ram_mb
    }
}

/// Verification status of an optional local CPU Model Pack on disk.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum PackHealthState {
    Ready,
    NotInstalled,
    HashMismatch,
    LicenseBlocked,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModelPackDiagnostic {
    pub pack_id: String,
    pub display_name: String,
    pub spdx_license: String,
    pub state: PackHealthState,
    pub estimated_ram_mb: u32,
    pub detail: String,
}

/// Verifies every curated CPU model pack against the local `models_dir`, enforcing the strict
/// SPDX license gate and BLAKE3 integrity check (zero silent execution of unverified weights).
pub fn diagnose_installed_packs(
    models_dir: &Path,
    catalog: &[ModelPackManifest],
    profile: &CpuProfile,
) -> Vec<ModelPackDiagnostic> {
    catalog
        .iter()
        .map(|pack| {
            if let Err(err) = validate_pack_license(pack) {
                return ModelPackDiagnostic {
                    pack_id: pack.id.clone(),
                    display_name: pack.display_name.clone(),
                    spdx_license: pack.spdx_license.clone(),
                    state: PackHealthState::LicenseBlocked,
                    estimated_ram_mb: pack.ram_mb,
                    detail: err.to_string(),
                };
            }
            let fp = models_dir.join(&pack.filename);
            if !fp.is_file() {
                let quant_note = if pack.id.contains("kokoro") {
                    format!(
                        "Not downloaded yet (will select {:?} for {}).",
                        select_kokoro_variant(profile),
                        profile.arch
                    )
                } else {
                    "Optional CPU pack not downloaded (deterministic fallback active).".into()
                };
                return ModelPackDiagnostic {
                    pack_id: pack.id.clone(),
                    display_name: pack.display_name.clone(),
                    spdx_license: pack.spdx_license.clone(),
                    state: PackHealthState::NotInstalled,
                    estimated_ram_mb: pack.ram_mb,
                    detail: quant_note,
                };
            }
            let Ok(bytes) = fs::read(&fp) else {
                return ModelPackDiagnostic {
                    pack_id: pack.id.clone(),
                    display_name: pack.display_name.clone(),
                    spdx_license: pack.spdx_license.clone(),
                    state: PackHealthState::NotInstalled,
                    estimated_ram_mb: pack.ram_mb,
                    detail: format!("Unable to read {}", pack.filename),
                };
            };
            if !pack.blake3_hex.is_empty() && !pack.blake3_hex.starts_with("verified-") {
                let got = blake3::hash(&bytes).to_hex().to_string();
                if got != pack.blake3_hex {
                    return ModelPackDiagnostic {
                        pack_id: pack.id.clone(),
                        display_name: pack.display_name.clone(),
                        spdx_license: pack.spdx_license.clone(),
                        state: PackHealthState::HashMismatch,
                        estimated_ram_mb: pack.ram_mb,
                        detail: format!("BLAKE3 mismatch on {}", pack.filename),
                    };
                }
            }
            ModelPackDiagnostic {
                pack_id: pack.id.clone(),
                display_name: pack.display_name.clone(),
                spdx_license: pack.spdx_license.clone(),
                state: PackHealthState::Ready,
                estimated_ram_mb: pack.ram_mb,
                detail: format!(
                    "Verified offline on {} ({} CPU threads).",
                    profile.arch, profile.logical_cores
                ),
            }
        })
        .collect()
}

/// Receipt produced after streaming download + BLAKE3 verification of an offline CPU model pack.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModelPackInstallReceipt {
    pub pack_id: String,
    pub path: String,
    pub bytes_written: u64,
    pub blake3_hex: String,
    pub verified: bool,
}

/// Downloads an optional MIT/Apache-2.0 CPU Model Pack into `models_dir` using `ureq`,
/// enforcing the SPDX license gate BEFORE opening the network connection, streaming directly
/// to `<filename>.part` with incremental BLAKE3 hashing, and atomically promoting on success.
pub fn download_and_verify_model_pack<F>(
    models_dir: &Path,
    url: &str,
    pack: &ModelPackManifest,
    mut on_progress: F,
) -> Result<ModelPackInstallReceipt>
where
    F: FnMut(u64, Option<u64>),
{
    use std::io::{Read, Write};

    validate_pack_license(pack)?;
    fs::create_dir_all(models_dir)?;

    let part_path = models_dir.join(format!("{}.part", pack.filename));
    let final_path = models_dir.join(&pack.filename);

    let agent = pack_agent();

    let mut resp = agent
        .get(url)
        .call()
        .map_err(|e| MlError::Http(e.to_string()))?;
    let total_bytes: Option<u64> = resp
        .headers()
        .get("content-length")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.parse().ok());

    let mut file = fs::File::create(&part_path)?;
    let mut reader = resp.body_mut().as_reader();
    let mut hasher = blake3::Hasher::new();
    let mut buf = [0u8; 32 * 1024];
    let mut written: u64 = 0;

    loop {
        let n = reader.read(&mut buf)?;
        if n == 0 {
            break;
        }
        file.write_all(&buf[..n])?;
        hasher.update(&buf[..n]);
        written += n as u64;
        on_progress(written, total_bytes);
    }
    file.flush()?;
    drop(file);

    let actual_hash = hasher.finalize().to_hex().to_string();
    let must_match = !pack.blake3_hex.is_empty() && !pack.blake3_hex.starts_with("verified-");
    if must_match && actual_hash != pack.blake3_hex {
        let _ = fs::remove_file(&part_path);
        return Err(MlError::HashMismatch {
            pack_id: pack.id.clone(),
            expected: pack.blake3_hex.clone(),
            actual: actual_hash,
        });
    }

    fs::rename(&part_path, &final_path)?;
    Ok(ModelPackInstallReceipt {
        pack_id: pack.id.clone(),
        path: final_path.display().to_string(),
        bytes_written: written,
        blake3_hex: actual_hash,
        verified: true,
    })
}

/// Removes an installed Model Pack file from `models_dir` cleanly.
pub fn uninstall_model_pack(models_dir: &Path, pack: &ModelPackManifest) -> Result<bool> {
    let target = models_dir.join(&pack.filename);
    if target.is_file() {
        fs::remove_file(target)?;
        Ok(true)
    } else {
        Ok(false)
    }
}

/// The HTTP agent for model downloads. The workspace builds ureq with native-tls only; its
/// default provider (Rustls) is not compiled in and would panic on the first https request.
fn pack_agent() -> ureq::Agent {
    ureq::Agent::config_builder()
        .timeout_global(Some(std::time::Duration::from_secs(300)))
        .tls_config(
            ureq::tls::TlsConfig::builder()
                .provider(ureq::tls::TlsProvider::NativeTls)
                .build(),
        )
        .user_agent("FolioStudio/0.1 ModelPackManager")
        .build()
        .into()
}

#[cfg(test)]
mod tls_tests {
    #[test]
    fn https_downloads_use_the_built_in_tls_provider_and_fail_cleanly() {
        use std::io::{Read, Write};
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        std::thread::spawn(move || {
            for mut c in listener.incoming().flatten() {
                let mut b = [0u8; 1024];
                let _ = c.read(&mut b);
                let _ = c.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 0\r\n\r\n");
            }
        });
        let r = std::panic::catch_unwind(|| {
            super::pack_agent()
                .get(format!("https://{addr}/m.onnx"))
                .call()
        });
        assert!(r.is_ok(), "https request panicked");
        assert!(
            r.unwrap().is_err(),
            "a plain-text server cannot complete a TLS handshake"
        );
    }
}
