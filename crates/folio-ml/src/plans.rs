//! CPU dispatch plans for Whisper transcription and OCR fallback.

use super::*;

/// CPU dispatch plan for optional quantized `whisper.cpp` offline lecture/voice transcription.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WhisperTranscriptionPlan {
    pub model_pack_id: String,
    pub sample_rate_hz: u32,
    pub threads: usize,
    pub estimated_rtf: f32,
    pub estimated_wall_secs: f32,
}

pub fn plan_whisper_cpu_transcription(
    audio_duration_secs: f32,
    profile: &CpuProfile,
) -> WhisperTranscriptionPlan {
    let threads = (profile.logical_cores / 2).clamp(1, 8);
    let rtf = if profile.has_neon_dotprod || profile.has_avx2 {
        0.18
    } else {
        0.45
    };
    WhisperTranscriptionPlan {
        model_pack_id: "whisper-small-q5-cpu".into(),
        sample_rate_hz: 16_000,
        threads,
        estimated_rtf: rtf,
        estimated_wall_secs: (audio_duration_secs.max(0.0) * rtf).max(0.1),
    }
}

/// CPU dispatch plan for scanned-PDF OCR fallback paired with deterministic XY-Cut++ layout ordering.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OcrFallbackPlan {
    pub engine_name: String,
    pub spdx_license: String,
    pub worker_threads: usize,
    pub layout_orderer: String,
    pub estimated_secs: f32,
}

pub fn plan_ocr_cpu_dispatch(page_count: u32, profile: &CpuProfile) -> OcrFallbackPlan {
    let workers = (profile.logical_cores / 2).clamp(1, 6);
    let secs_per_page = if profile.has_neon_dotprod || profile.has_avx2 {
        0.55
    } else {
        1.25
    };
    OcrFallbackPlan {
        engine_name: "PP-OCRv4-ONNX (CPU) + Tesseract fallback".into(),
        spdx_license: "Apache-2.0".into(),
        worker_threads: workers,
        layout_orderer: "XY-Cut++ deterministic".into(),
        estimated_secs: (page_count as f32 * secs_per_page) / (workers as f32).sqrt(),
    }
}
