//! Local CPU-only Model-Pack governance, ISA capability detection, LRU RAM residency budgeting,
//! and a fused zero-GPU pure-Rust static word-piece embedding runtime (Model2Vec-compatible).
//!
//! Engineering policy invariants enforced in code:
//! 1. **Zero cloud LLMs / zero mandatory GPU**: Every permitted pack runs locally on Windows x64
//!    and macOS Apple Silicon/Intel CPUs.
//! 2. **Strict SPDX License Hygiene**: Copyleft (GPL/AGPL) and Non-Commercial (CC-BY-NC / PolyForm-NC)
//!    model packs are rejected at manifest validation time (`validate_pack_license`).
//! 3. **Kokoro-82M Non-VNNI INT8 Guardrail**: Dynamic INT8 Kokoro regresses ~4.6x on CPUs lacking
//!    AVX-512 VNNI or ARMv8.2 dotprod; [`select_kokoro_variant`] automatically falls back to FP32
//!    on non-VNNI CPUs so TTS stays well below RTF 0.25.

use std::collections::{HashMap, VecDeque};
use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use thiserror::Error;
use unicode_normalization::UnicodeNormalization;

mod catalog;
pub use catalog::*;
mod packs;
pub use packs::*;
mod embedder;
pub use embedder::*;
mod plans;
pub use plans::*;

#[derive(Debug, Error)]
pub enum MlError {
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
    #[error("json error: {0}")]
    Json(#[from] serde_json::Error),
    #[error("disallowed model license '{license}' for pack '{pack_id}'")]
    DisallowedLicense { pack_id: String, license: String },
    #[error("integrity mismatch for '{pack_id}': expected {expected}, actual {actual}")]
    HashMismatch {
        pack_id: String,
        expected: String,
        actual: String,
    },
    #[error("model pack '{0}' is not installed locally")]
    PackNotInstalled(String),
    #[error("ram budget exceeded: requested {requested_mb} MB exceeds cap {budget_mb} MB")]
    RamBudgetExceeded { requested_mb: u32, budget_mb: u32 },
    #[error("http download error: {0}")]
    Http(String),
}

pub type Result<T> = std::result::Result<T, MlError>;

/// Permissive licenses allowed for bundled or downloadable CPU model packs.
pub const ALLOWED_MODEL_LICENSES: &[&str] = &[
    "MIT",
    "Apache-2.0",
    "BSD-2-Clause",
    "BSD-3-Clause",
    "ISC",
    "CC0-1.0",
    "Unlicense",
];

/// Opt-in ONNX Runtime (`ort` v2 `load-dynamic`, MIT OR Apache-2.0) session bridge for live
/// CPU execution of Kokoro-82M TTS, BGE-small embeddings, and PP-OCRv4 when enabled via
/// `--features folio-ml/onnx-runtime`.
#[cfg(feature = "onnx-runtime")]
pub mod onnx_bridge {
    use super::*;

    pub fn load_cpu_session(model_path: &Path, cpu: &CpuProfile) -> Result<ort::session::Session> {
        let threads = (cpu.logical_cores / 2).clamp(1, 8);
        let env = ort::init()
            .build()
            .map_err(|e| MlError::PackNotInstalled(e.to_string()))?;
        ort::session::Session::builder(&env)
            .map_err(|e| MlError::PackNotInstalled(e.to_string()))?
            .with_intra_threads(threads)
            .map_err(|e| MlError::PackNotInstalled(e.to_string()))?
            .commit_from_file(model_path)
            .map_err(|e| MlError::PackNotInstalled(e.to_string()))
    }
}

#[cfg(test)]
mod tests;
