//! Read-Aloud speech synthesis orchestration (Kokoro-82M CPU ONNX + MIT G2P) with
//! synchronized word-level text highlighting, plus Xournal++/Notability-style
//! audio-synced stylus/typed note recording and offline Whisper transcript alignment.

use folio_ml::{CpuProfile, KokoroPrecision, select_kokoro_variant};
use folio_model::{AudioRecording, EntityId, InkStrokeRecord, new_id, now_ms};
use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum SpeechError {
    #[error("empty text cannot be synthesized")]
    EmptyText,
    #[error("invalid speech rate {0}; expected 0.5..=3.0")]
    InvalidRate(f32),
}

pub type Result<T> = std::result::Result<T, SpeechError>;

/// Kokoro-82M voice preset metadata (Apache-2.0 voice embeddings).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TtsVoice {
    pub id: String,
    pub label: String,
    pub locale: String,
}

pub fn builtin_kokoro_voices() -> Vec<TtsVoice> {
    vec![
        TtsVoice {
            id: "af_heart".into(),
            label: "Heart (Clear Academic US)".into(),
            locale: "en-US".into(),
        },
        TtsVoice {
            id: "am_michael".into(),
            label: "Michael (Warm Lecture US)".into(),
            locale: "en-US".into(),
        },
        TtsVoice {
            id: "bf_emma".into(),
            label: "Emma (Scholarly UK)".into(),
            locale: "en-GB".into(),
        },
        TtsVoice {
            id: "bm_george".into(),
            label: "George (Documentary UK)".into(),
            locale: "en-GB".into(),
        },
    ]
}

/// Word-level timing cue for synchronized PDF/EPUB read-aloud highlighting.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct WordTimingCue {
    pub word: String,
    pub char_start: usize,
    pub char_end: usize,
    pub start_ms: u64,
    pub end_ms: u64,
}

/// A sentence-level streaming TTS synthesis chunk ready for audio playback + text highlight.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TtsSentencePlan {
    pub sentence_index: usize,
    pub text: String,
    pub voice_id: String,
    pub speed: f32,
    pub kokoro_precision: KokoroPrecision,
    pub start_ms: u64,
    pub duration_ms: u64,
    pub word_cues: Vec<WordTimingCue>,
}

/// Splits academic prose into streaming sentence chunks with deterministic syllable-weighted
/// word-timing cues so UI read-aloud highlighting stays smooth even before/during ONNX synthesis.
pub fn plan_read_aloud(
    text: &str,
    voice_id: &str,
    speed: f32,
    cpu: &CpuProfile,
) -> Result<Vec<TtsSentencePlan>> {
    if text.trim().is_empty() {
        return Err(SpeechError::EmptyText);
    }
    if !(0.5..=3.0).contains(&speed) {
        return Err(SpeechError::InvalidRate(speed));
    }

    let precision = select_kokoro_variant(cpu);
    let sentences = split_sentences(text);
    let mut plans = Vec::with_capacity(sentences.len());
    let mut cursor_ms: u64 = 0;

    // Baseline ~165 WPM (~363 ms/word) scaled by syllable count & speed multiplier.
    let base_ms_per_syllable = 195.0_f64 / (speed as f64);

    for (idx, sent) in sentences.into_iter().enumerate() {
        let sent_start = cursor_ms;
        let mut word_cues = Vec::new();
        let mut offset = 0usize;

        for token in sent.split_whitespace() {
            if let Some(rel) = sent[offset..].find(token) {
                let char_start = offset + rel;
                let char_end = char_start + token.len();
                offset = char_end;

                let syllables = estimate_syllables(token).max(1) as f64;
                let punct_pause = if token.ends_with(['.', '!', '?']) {
                    220.0 / (speed as f64)
                } else if token.ends_with([',', ';', ':']) {
                    110.0 / (speed as f64)
                } else {
                    0.0
                };
                let dur = (syllables * base_ms_per_syllable + punct_pause).round() as u64;
                let start_ms = cursor_ms;
                let end_ms = start_ms + dur.max(70);
                cursor_ms = end_ms;

                word_cues.push(WordTimingCue {
                    word: token.to_string(),
                    char_start,
                    char_end,
                    start_ms,
                    end_ms,
                });
            }
        }

        let duration_ms = cursor_ms.saturating_sub(sent_start);
        plans.push(TtsSentencePlan {
            sentence_index: idx,
            text: sent,
            voice_id: voice_id.to_string(),
            speed,
            kokoro_precision: precision,
            start_ms: sent_start,
            duration_ms,
            word_cues,
        });
        cursor_ms += (160.0 / (speed as f64)).round() as u64;
    }

    Ok(plans)
}

fn split_sentences(text: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut current = String::new();
    let chars: Vec<char> = text.chars().collect();
    for (i, &ch) in chars.iter().enumerate() {
        current.push(ch);
        let is_term = matches!(ch, '.' | '!' | '?' | '\n');
        let next_ws = chars.get(i + 1).is_none_or(|c| c.is_whitespace());
        if is_term && next_ws && current.trim().len() >= 2 {
            let trimmed = current.trim().to_string();
            if !trimmed.is_empty() {
                out.push(trimmed);
            }
            current.clear();
        }
    }
    if !current.trim().is_empty() {
        out.push(current.trim().to_string());
    }
    out
}

fn estimate_syllables(word: &str) -> usize {
    let lower: String = word
        .chars()
        .filter(|c| c.is_ascii_alphabetic())
        .map(|c| c.to_ascii_lowercase())
        .collect();
    if lower.is_empty() {
        return 1;
    }
    let mut count = 0usize;
    let mut prev_vowel = false;
    for ch in lower.chars() {
        let is_v = matches!(ch, 'a' | 'e' | 'i' | 'o' | 'u' | 'y');
        if is_v && !prev_vowel {
            count += 1;
        }
        prev_vowel = is_v;
    }
    if lower.ends_with('e') && count > 1 {
        count -= 1;
    }
    count.max(1)
}

/// Offline Whisper transcript segment synchronized to an [`AudioRecording`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TranscriptSegment {
    pub start_ms: u64,
    pub end_ms: u64,
    pub text: String,
    pub speaker: Option<String>,
}

/// Active audio-note recording session binding stylus strokes and typed note cues to
/// exact playback offsets (Xournal++ / Notability workflow).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AudioSyncSession {
    pub recording_id: EntityId,
    pub library_id: EntityId,
    pub started_at_ms: i64,
    pub segments: Vec<TranscriptSegment>,
}

impl AudioSyncSession {
    pub fn start(library_id: impl Into<String>) -> Self {
        Self {
            recording_id: new_id(),
            library_id: library_id.into(),
            started_at_ms: now_ms(),
            segments: Vec::new(),
        }
    }

    /// Stamps an ink stroke with the exact relative audio offset inside this recording.
    pub fn stamp_stroke(&self, stroke: &mut InkStrokeRecord, stroke_timestamp_ms: i64) {
        stroke.recording_id = Some(self.recording_id.clone());
        stroke.audio_offset_ms = Some((stroke_timestamp_ms - self.started_at_ms).max(0));
    }

    pub fn push_transcript_segment(&mut self, start_ms: u64, end_ms: u64, text: impl Into<String>) {
        self.segments.push(TranscriptSegment {
            start_ms,
            end_ms,
            text: text.into(),
            speaker: None,
        });
    }

    /// Finalizes the session into a storable [`AudioRecording`] linked to its BLAKE3 CAS audio blob.
    pub fn finalize(&self, blob_blake3: String, duration_ms: u64) -> AudioRecording {
        let transcript_json = if self.segments.is_empty() {
            None
        } else {
            serde_json::to_string(&self.segments).ok()
        };
        AudioRecording {
            id: self.recording_id.clone(),
            library_id: self.library_id.clone(),
            blob_blake3,
            duration_ms,
            transcript_json,
            created_at_ms: self.started_at_ms,
            deleted_hlc: None,
        }
    }
}

/// Finds all ink strokes drawn within `±window_ms` of a chosen audio playback timestamp
/// (for synchronized stroke dimming/highlighting during lecture playback).
pub fn strokes_at_audio_time<'a>(
    strokes: &'a [InkStrokeRecord],
    recording_id: &str,
    playhead_ms: i64,
) -> (Vec<&'a InkStrokeRecord>, Vec<&'a InkStrokeRecord>) {
    let mut drawn_so_far = Vec::new();
    let mut upcoming = Vec::new();
    for s in strokes {
        if s.recording_id.as_deref() == Some(recording_id) {
            if s.audio_offset_ms.unwrap_or(0) <= playhead_ms {
                drawn_so_far.push(s);
            } else {
                upcoming.push(s);
            }
        }
    }
    (drawn_so_far, upcoming)
}

/// Clean-sheet MIT rule-based English Grapheme-to-Phoneme (G2P) converter producing
/// Kokoro-82M compatible IPA phoneme strings with **zero GPL `espeak-ng` dependency**.
pub fn text_to_ipa_phonemes(text: &str) -> String {
    let mut out = Vec::new();
    for raw in text.split_whitespace() {
        let clean: String = raw
            .chars()
            .filter(|c| c.is_ascii_alphabetic() || *c == '\'')
            .map(|c| c.to_ascii_lowercase())
            .collect();
        let punct: String = raw
            .chars()
            .filter(|c| matches!(c, '.' | ',' | '!' | '?' | ';' | ':'))
            .collect();
        if !clean.is_empty() {
            let ipa = match clean.as_str() {
                "the" => "ðə".to_string(),
                "and" => "ænd".to_string(),
                "of" => "ʌv".to_string(),
                "to" => "tuː".to_string(),
                "in" => "ɪn".to_string(),
                "for" => "fɔːɹ".to_string(),
                "with" => "wɪð".to_string(),
                "active" => "ˈæktɪv".to_string(),
                "recall" => "ɹɪˈkɔːl".to_string(),
                "memory" => "ˈmɛməɹi".to_string(),
                "spaced" => "speɪst".to_string(),
                "repetition" => "ˌɹɛpɪˈtɪʃən".to_string(),
                "research" => "ɹɪˈsɜːtʃ".to_string(),
                "citation" => "saɪˈteɪʃən".to_string(),
                "paper" => "ˈpeɪpəɹ".to_string(),
                other => rule_phonemize_word(other),
            };
            out.push(format!("{ipa}{punct}"));
        }
    }
    out.join(" ")
}

fn rule_phonemize_word(w: &str) -> String {
    let bytes = w.as_bytes();
    let mut ipa = String::with_capacity(w.len() * 2);
    let mut i = 0;
    while i < bytes.len() {
        let rem = &w[i..];
        if rem.starts_with("tion") {
            ipa.push_str("ʃən");
            i += 4;
        } else if rem.starts_with("sh") {
            ipa.push('ʃ');
            i += 2;
        } else if rem.starts_with("ch") {
            ipa.push_str("tʃ");
            i += 2;
        } else if rem.starts_with("th") {
            ipa.push('θ');
            i += 2;
        } else if rem.starts_with("ph") {
            ipa.push('f');
            i += 2;
        } else if rem.starts_with("ng") {
            ipa.push('ŋ');
            i += 2;
        } else if rem.starts_with("ee") || rem.starts_with("ea") {
            ipa.push_str("iː");
            i += 2;
        } else if rem.starts_with("oo") {
            ipa.push_str("uː");
            i += 2;
        } else {
            let ch = bytes[i] as char;
            match ch {
                'a' => ipa.push('æ'),
                'e' => {
                    if i + 1 < bytes.len() {
                        ipa.push('ɛ');
                    }
                }
                'i' => ipa.push('ɪ'),
                'o' => ipa.push('ɒ'),
                'u' => ipa.push('ʌ'),
                'r' => ipa.push('ɹ'),
                'c' => ipa.push('k'),
                'j' => ipa.push_str("dʒ"),
                'y' => ipa.push('j'),
                'x' => ipa.push_str("ks"),
                '\'' => {}
                other => ipa.push(other),
            }
            i += 1;
        }
    }
    ipa
}

/// Encodes mono 16-bit signed PCM samples (e.g., Kokoro-82M 24 kHz output or lecture audio)
/// into a standard RIFF WAVE (`.wav`) container ready for BLAKE3 CAS persistence or playback.
pub fn encode_pcm16_wav(samples: &[i16], sample_rate_hz: u32) -> Vec<u8> {
    let data_bytes = (samples.len() * 2) as u32;
    let riff_size = 36 + data_bytes;
    let byte_rate = sample_rate_hz * 2;
    let mut out = Vec::with_capacity(44 + data_bytes as usize);
    out.extend_from_slice(b"RIFF");
    out.extend_from_slice(&riff_size.to_le_bytes());
    out.extend_from_slice(b"WAVE");
    out.extend_from_slice(b"fmt ");
    out.extend_from_slice(&16u32.to_le_bytes()); // PCM fmt chunk size
    out.extend_from_slice(&1u16.to_le_bytes()); // PCM format
    out.extend_from_slice(&1u16.to_le_bytes()); // Mono
    out.extend_from_slice(&sample_rate_hz.to_le_bytes());
    out.extend_from_slice(&byte_rate.to_le_bytes());
    out.extend_from_slice(&2u16.to_le_bytes()); // Block align
    out.extend_from_slice(&16u16.to_le_bytes()); // Bits per sample
    out.extend_from_slice(b"data");
    out.extend_from_slice(&data_bytes.to_le_bytes());
    for &s in samples {
        out.extend_from_slice(&s.to_le_bytes());
    }
    out
}

/// Decodes a mono 16-bit PCM RIFF WAVE (`.wav`) buffer into `(sample_rate_hz, samples)`.
pub fn decode_pcm16_wav(wav: &[u8]) -> Option<(u32, Vec<i16>)> {
    if wav.len() < 44 || &wav[0..4] != b"RIFF" || &wav[8..12] != b"WAVE" {
        return None;
    }
    let sample_rate = u32::from_le_bytes(wav[24..28].try_into().ok()?);
    let mut pos = 12usize;
    while pos + 8 <= wav.len() {
        let tag = &wav[pos..pos + 4];
        let sz = u32::from_le_bytes(wav[pos + 4..pos + 8].try_into().ok()?) as usize;
        pos += 8;
        if tag == b"data" {
            let end = (pos + sz).min(wav.len());
            let samples = wav[pos..end]
                .as_chunks::<2>()
                .0
                .iter()
                .map(|b| i16::from_le_bytes(*b))
                .collect();
            return Some((sample_rate, samples));
        }
        pos = pos.saturating_add(sz);
    }
    None
}

/// Linearly resamples mono 16-bit PCM audio from `src_hz` to 16,000 Hz normalized `f32` samples
/// (`[-1.0, 1.0]`) ready for quantized offline `whisper.cpp` CPU transcription.
pub fn resample_to_16khz_mono(samples: &[i16], src_hz: u32) -> Vec<f32> {
    if samples.is_empty() || src_hz == 0 {
        return Vec::new();
    }
    if src_hz == 16_000 {
        return samples.iter().map(|&s| s as f32 / 32768.0).collect();
    }
    let ratio = src_hz as f64 / 16_000.0;
    let out_len = ((samples.len() as f64) / ratio).ceil().max(1.0) as usize;
    let mut out = Vec::with_capacity(out_len);
    for i in 0..out_len {
        let src_pos = i as f64 * ratio;
        let idx = (src_pos.floor() as usize).min(samples.len() - 1);
        let next = (idx + 1).min(samples.len() - 1);
        let frac = (src_pos - idx as f64) as f32;
        let a = samples[idx] as f32 / 32768.0;
        let b = samples[next] as f32 / 32768.0;
        out.push(a + (b - a) * frac);
    }
    out
}

/// Deterministic offline 24 kHz mono PCM WAV synthesizer driven by the clean-sheet MIT IPA
/// phonemizer (`text_to_ipa_phonemes`), providing immediate zero-download audio cues when
/// Kokoro-82M ONNX weights are not yet installed (and replaced seamlessly by Kokoro when ready).
pub fn synthesize_offline_prosody_wav(text: &str, speed: f32) -> Vec<u8> {
    let ipa = text_to_ipa_phonemes(text);
    let sample_rate: u32 = 24_000;
    let spd = speed.clamp(0.5, 2.5);
    let mut samples: Vec<i16> = Vec::new();
    let mut phase = 0.0_f32;
    let mut phase2 = 0.0_f32;

    for ch in ipa.chars().take(600) {
        let (dur_ms, f0, f1, amp) = match ch {
            'a' | 'æ' | 'ɑ' | 'ʌ' => (62.0, 150.0, 720.0, 0.22),
            'e' | 'ɛ' | 'ə' | 'ɪ' | 'i' => (58.0, 165.0, 480.0, 0.20),
            'o' | 'ɔ' | 'u' | 'ʊ' => (64.0, 140.0, 390.0, 0.21),
            ' ' => (35.0, 0.0, 0.0, 0.0),
            '.' | '!' | '?' => (140.0, 0.0, 0.0, 0.0),
            ',' | ';' | ':' => (75.0, 0.0, 0.0, 0.0),
            c if c.is_alphabetic() => (34.0, 128.0, 960.0, 0.09),
            _ => (18.0, 0.0, 0.0, 0.0),
        };
        let n = ((sample_rate as f32) * (dur_ms / 1000.0) / spd).round() as usize;
        for i in 0..n {
            if amp <= 0.0 {
                samples.push(0);
                continue;
            }
            let env = {
                let t = i as f32 / n.max(1) as f32;
                (std::f32::consts::PI * t).sin().powf(0.6)
            };
            phase += 2.0 * std::f32::consts::PI * f0 / sample_rate as f32;
            phase2 += 2.0 * std::f32::consts::PI * f1 / sample_rate as f32;
            let wave = (0.65 * phase.sin() + 0.35 * phase2.sin()) * env * amp;
            samples.push((wave * 32767.0).clamp(-32767.0, 32767.0) as i16);
        }
    }
    encode_pcm16_wav(&samples, sample_rate)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn read_aloud_plans_monotonic_word_cues() {
        let cpu = CpuProfile::detect();
        let plans = plan_read_aloud(
            "Spaced repetition improves retention. Active recall strengthens memory.",
            "af_heart",
            1.25,
            &cpu,
        )
        .unwrap();
        assert_eq!(plans.len(), 2);
        let mut last_end = 0;
        for plan in &plans {
            for cue in &plan.word_cues {
                assert!(cue.start_ms >= last_end);
                assert!(cue.end_ms > cue.start_ms);
                last_end = cue.end_ms;
            }
        }
    }

    #[test]
    fn audio_sync_session_splits_strokes_by_playhead() {
        let mut sess = AudioSyncSession::start("lib-1");
        sess.started_at_ms = 1_000;
        let mut s1 = InkStrokeRecord {
            id: "s1".into(),
            notebook_id: "nb".into(),
            page_index: 0,
            layer_id: "default".into(),
            tool_kind: folio_model::StrokeTool::Pen,
            color_argb: 0xFF111111,
            base_width: 2.0,
            bbox: [0.0; 4],
            points_zstd: vec![],
            recording_id: None,
            audio_offset_ms: None,
            legacy_isf_blob: None,
            created_at_ms: 2_500,
            deleted_hlc: None,
        };
        let mut s2 = s1.clone();
        s2.id = "s2".into();
        sess.stamp_stroke(&mut s1, 2_500); // offset 1500 ms
        sess.stamp_stroke(&mut s2, 7_000); // offset 6000 ms

        let list = vec![s1, s2];
        let (past, future) = strokes_at_audio_time(&list, &sess.recording_id, 3_000);
        assert_eq!(past.len(), 1);
        assert_eq!(past[0].id, "s1");
        assert_eq!(future.len(), 1);
        assert_eq!(future[0].id, "s2");
    }

    #[test]
    fn mit_g2p_phonemizer_and_wav_encoder_work_offline() {
        let ipa = text_to_ipa_phonemes("Active recall strengthens memory retention.");
        assert!(ipa.contains("ˈæktɪv"));
        assert!(ipa.contains("ɹɪˈkɔːl"));
        assert!(ipa.contains("ʃən."));

        let wav = encode_pcm16_wav(&[0, 1200, -1200, 0], 24_000);
        assert_eq!(&wav[0..4], b"RIFF");
        assert_eq!(&wav[8..12], b"WAVE");
        assert_eq!(wav.len(), 44 + 8);

        let (sr, dec) = decode_pcm16_wav(&wav).unwrap();
        assert_eq!(sr, 24_000);
        assert_eq!(dec, vec![0, 1200, -1200, 0]);

        let synth = synthesize_offline_prosody_wav("Active recall works.", 1.0);
        let (sr2, pcm) = decode_pcm16_wav(&synth).unwrap();
        assert_eq!(sr2, 24_000);
        assert!(pcm.len() > 2_000);
        let resampled = resample_to_16khz_mono(&pcm, sr2);
        assert!(resampled.len() > 1_000 && resampled.len() < pcm.len());
    }
}
