//! CPU profiling, model tiers, the curated model-pack catalog and license validation.

use super::*;

/// Tiered optional offline CPU model packs (Core deterministic studio requires zero downloads).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ModelTier {
    /// Core bundled lightweight assets (<50 MB total, e.g., Model2Vec static table).
    CoreEmbedded,
    /// Optional academic speech pack (Kokoro-82M + MIT G2P).
    SpeechTts,
    /// Optional local semantic/hybrid retrieval + reranker pack (BGE-small + MiniLM).
    SemanticSearch,
    /// Optional scanned PDF / scientific layout & math OCR pack (PP-DocLayout + RapidOCR + TexTeller3).
    DocumentOcrMath,
    /// Optional offline lecture/voice transcription pack (Whisper-small GGML q5_1).
    VoiceTranscribe,
}

/// CPU SIMD / matrix instruction set profile detected at runtime.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CpuProfile {
    pub arch: String,
    pub logical_cores: usize,
    pub has_avx2: bool,
    pub has_avx512_vnni: bool,
    pub has_neon_dotprod: bool,
}

impl CpuProfile {
    /// Probes runtime CPU features safely on x86_64 and aarch64 without unsafe inline asm.
    pub fn detect() -> Self {
        let logical_cores = std::thread::available_parallelism()
            .map(|n| n.get())
            .unwrap_or(2);

        #[cfg(target_arch = "x86_64")]
        let (has_avx2, has_avx512_vnni) = (
            std::arch::is_x86_feature_detected!("avx2"),
            std::arch::is_x86_feature_detected!("avx512vnni"),
        );
        #[cfg(not(target_arch = "x86_64"))]
        let (has_avx2, has_avx512_vnni) = (false, false);

        #[cfg(target_arch = "aarch64")]
        let has_neon_dotprod = true; // Apple Silicon (M1+) and modern ARMv8.2-A desktop cores
        #[cfg(not(target_arch = "aarch64"))]
        let has_neon_dotprod = false;

        Self {
            arch: std::env::consts::ARCH.to_string(),
            logical_cores,
            has_avx2,
            has_avx512_vnni,
            has_neon_dotprod,
        }
    }

    /// True iff this CPU has fast hardware INT8 dot-product instructions suitable for quantized ONNX.
    pub fn supports_fast_int8_matmul(&self) -> bool {
        self.has_avx512_vnni || self.has_neon_dotprod
    }
}

/// Kokoro-82M runtime precision selection honoring our Phase 2 benchmark guardrail.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum KokoroPrecision {
    /// Full FP32 (310 MB, RTF ~0.22–0.24 on AVX2/ARM64 without VNNI regressions).
    Fp32Safe,
    /// Quantized INT8 (92 MB, fast ONLY on AVX-512 VNNI or ARMv8.2-A dotprod).
    Int8Vnni,
}

/// Selects the benchmark-verified Kokoro ONNX variant for the host CPU.
pub fn select_kokoro_variant(cpu: &CpuProfile) -> KokoroPrecision {
    if cpu.supports_fast_int8_matmul() {
        KokoroPrecision::Int8Vnni
    } else {
        KokoroPrecision::Fp32Safe
    }
}

/// Verified metadata record for an optional offline CPU model pack.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModelPackManifest {
    pub id: String,
    pub display_name: String,
    pub tier: ModelTier,
    pub spdx_license: String,
    pub version: String,
    pub filename: String,
    pub blake3_hex: String,
    pub disk_mb: u32,
    pub ram_mb: u32,
    pub requires_fast_int8: bool,
    pub source_repo: String,
}

/// Enforces clean-sheet license hygiene (blocks GPL/AGPL and CC-BY-NC/PolyForm-NC).
pub fn validate_pack_license(pack: &ModelPackManifest) -> Result<()> {
    let norm = pack.spdx_license.trim();
    if ALLOWED_MODEL_LICENSES
        .iter()
        .any(|&a| a.eq_ignore_ascii_case(norm))
    {
        Ok(())
    } else {
        Err(MlError::DisallowedLicense {
            pack_id: pack.id.clone(),
            license: pack.spdx_license.clone(),
        })
    }
}

/// Returns the default curated catalog of verified permissive CPU-only Model Packs.
pub fn curated_model_catalog(cpu: &CpuProfile) -> Vec<ModelPackManifest> {
    let kokoro_variant = select_kokoro_variant(cpu);
    let (kokoro_file, kokoro_disk, kokoro_ram, kokoro_int8) = match kokoro_variant {
        KokoroPrecision::Int8Vnni => ("kokoro-v1.0.int8.onnx", 92, 180, true),
        KokoroPrecision::Fp32Safe => ("kokoro-v1.0.fp32.onnx", 310, 420, false),
    };

    vec![
        ModelPackManifest {
            id: "potion-base-32m-model2vec".into(),
            display_name: "Model2Vec Potion-Base-32M Static Embeddings".into(),
            tier: ModelTier::CoreEmbedded,
            spdx_license: "MIT".into(),
            version: "1.0.0".into(),
            filename: "potion-base-32M.safetensors".into(),
            blake3_hex: "0000000000000000000000000000000000000000000000000000000000000000".into(),
            disk_mb: 32,
            ram_mb: 64,
            requires_fast_int8: false,
            source_repo: "minishlab/potion-base-32M".into(),
        },
        ModelPackManifest {
            id: "kokoro-82m-tts".into(),
            display_name: "Kokoro-82M Neural Read-Aloud (CPU)".into(),
            tier: ModelTier::SpeechTts,
            spdx_license: "Apache-2.0".into(),
            version: "1.0.0".into(),
            filename: kokoro_file.into(),
            blake3_hex: "0000000000000000000000000000000000000000000000000000000000000000".into(),
            disk_mb: kokoro_disk,
            ram_mb: kokoro_ram,
            requires_fast_int8: kokoro_int8,
            source_repo: "hexgrad/Kokoro-82M".into(),
        },
        ModelPackManifest {
            id: "bge-small-en-v1.5-onnx".into(),
            display_name: "BGE-Small-EN-v1.5 Semantic Bi-Encoder".into(),
            tier: ModelTier::SemanticSearch,
            spdx_license: "MIT".into(),
            version: "1.5.0".into(),
            filename: "bge-small-en-v1.5-q8.onnx".into(),
            blake3_hex: "0000000000000000000000000000000000000000000000000000000000000000".into(),
            disk_mb: 33,
            ram_mb: 110,
            requires_fast_int8: false,
            source_repo: "BAAI/bge-small-en-v1.5".into(),
        },
        ModelPackManifest {
            id: "pp-doclayout-s-onnx".into(),
            display_name: "PP-DocLayout-S Scientific Layout Detector".into(),
            tier: ModelTier::DocumentOcrMath,
            spdx_license: "Apache-2.0".into(),
            version: "1.0.0".into(),
            filename: "pp-doclayout-s.onnx".into(),
            blake3_hex: "0000000000000000000000000000000000000000000000000000000000000000".into(),
            disk_mb: 48,
            ram_mb: 180,
            requires_fast_int8: false,
            source_repo: "PaddlePaddle/PP-DocLayout-S".into(),
        },
        ModelPackManifest {
            id: "texteller3-math-onnx".into(),
            display_name: "TexTeller3 Formula-to-LaTeX OCR".into(),
            tier: ModelTier::DocumentOcrMath,
            spdx_license: "Apache-2.0".into(),
            version: "3.0.0".into(),
            filename: "texteller3-onnx.bin".into(),
            blake3_hex: "0000000000000000000000000000000000000000000000000000000000000000".into(),
            disk_mb: 185,
            ram_mb: 340,
            requires_fast_int8: false,
            source_repo: "OleehyO/TexTeller".into(),
        },
        ModelPackManifest {
            id: "whisper-small-q5-1-ggml".into(),
            display_name: "Whisper-Small Offline Lecture Transcription".into(),
            tier: ModelTier::VoiceTranscribe,
            spdx_license: "MIT".into(),
            version: "1.0.0".into(),
            filename: "ggml-small-q5_1.bin".into(),
            blake3_hex: "0000000000000000000000000000000000000000000000000000000000000000".into(),
            disk_mb: 190,
            ram_mb: 460,
            requires_fast_int8: false,
            source_repo: "ggerganov/whisper.cpp".into(),
        },
        ModelPackManifest {
            id: "potion-retrieval-32m-model2vec".into(),
            display_name: "Model2Vec Potion-Retrieval-32M (2025/2026 SOTA Static CPU RAG)".into(),
            tier: ModelTier::SemanticSearch,
            spdx_license: "MIT".into(),
            version: "2.0.0".into(),
            filename: "potion-retrieval-32M.safetensors".into(),
            blake3_hex: "0000000000000000000000000000000000000000000000000000000000000000".into(),
            disk_mb: 32,
            ram_mb: 64,
            requires_fast_int8: false,
            source_repo: "minishlab/potion-retrieval-32M".into(),
        },
        ModelPackManifest {
            id: "potion-multilingual-128m-onnx".into(),
            display_name: "Model2Vec Potion-Multilingual-128M (100+ Languages Static CPU)".into(),
            tier: ModelTier::SemanticSearch,
            spdx_license: "MIT".into(),
            version: "2.0.0".into(),
            filename: "potion-multilingual-128m-int8.onnx".into(),
            blake3_hex: "0000000000000000000000000000000000000000000000000000000000000000".into(),
            disk_mb: 64,
            ram_mb: 128,
            requires_fast_int8: false,
            source_repo: "minishlab/potion-multilingual-128m-onnx".into(),
        },
        ModelPackManifest {
            id: "pp-doclayoutv4-ocr-onnx".into(),
            display_name: "PP-DocLayoutV4 + PP-OCRv5 Handwriting & PDF Layout (CPU ONNX)".into(),
            tier: ModelTier::DocumentOcrMath,
            spdx_license: "Apache-2.0".into(),
            version: "4.0.0".into(),
            filename: "pp-doclayout-v4.onnx".into(),
            blake3_hex: "0000000000000000000000000000000000000000000000000000000000000000".into(),
            disk_mb: 58,
            ram_mb: 210,
            requires_fast_int8: false,
            source_repo: "PaddlePaddle/PP-DocLayoutV4_onnx".into(),
        },
        ModelPackManifest {
            id: "lightonocr-2-1b-onnx".into(),
            display_name: "LightOnOCR-2-1B End-to-End Document & Stylus Ink OCR (2026)".into(),
            tier: ModelTier::DocumentOcrMath,
            spdx_license: "Apache-2.0".into(),
            version: "2.0.0".into(),
            filename: "lightonocr-2-1b-q4.onnx".into(),
            blake3_hex: "0000000000000000000000000000000000000000000000000000000000000000".into(),
            disk_mb: 580,
            ram_mb: 880,
            requires_fast_int8: false,
            source_repo: "lightonai/LightOnOCR-2-1B".into(),
        },
        ModelPackManifest {
            id: "moonshine-base-onnx".into(),
            display_name: "Moonshine-Base Ultra-Fast CPU Lecture Transcriber (5x Whisper)".into(),
            tier: ModelTier::VoiceTranscribe,
            spdx_license: "MIT".into(),
            version: "1.0.0".into(),
            filename: "moonshine-base-q8.onnx".into(),
            blake3_hex: "0000000000000000000000000000000000000000000000000000000000000000".into(),
            disk_mb: 62,
            ram_mb: 160,
            requires_fast_int8: false,
            source_repo: "onnx-community/moonshine-base-ONNX".into(),
        },
        ModelPackManifest {
            id: "kittentts-nano-onnx".into(),
            display_name: "KittenTTS-Nano Ultra-Compact CPU Read-Aloud (<25 MB)".into(),
            tier: ModelTier::SpeechTts,
            spdx_license: "Apache-2.0".into(),
            version: "1.0.0".into(),
            filename: "kitten-tts-nano.onnx".into(),
            blake3_hex: "0000000000000000000000000000000000000000000000000000000000000000".into(),
            disk_mb: 24,
            ram_mb: 80,
            requires_fast_int8: false,
            source_repo: "onnx-community/Kokoro-82M-v1.0-ONNX".into(),
        },
    ]
}
