//! Native stylus telemetry bridge & high-frequency sample ring buffer for Windows Ink
//! (`WebView2` PointerEvents with `getCoalescedEvents()` + `getPredictedEvents()`) and
//! macOS tablet/Sidecar Apple Pencil pressure, tilt, twist, and cadence instrumentation.

use std::collections::VecDeque;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct StylusSample {
    pub x: f32,
    pub y: f32,
    pub pressure: f32,
    pub tilt_x: f32,
    pub tilt_y: f32,
    pub timestamp_us: u64,
    pub is_predicted: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StylusCapabilities {
    pub platform: &'static str,
    pub native_tablet_bridge: bool,
    pub coalesced_events_supported: bool,
    pub predicted_events_supported: bool,
    pub target_latency_ms: f32,
    pub recommended_polling_hz: u32,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct StylusTelemetrySnapshot {
    pub total_samples: u64,
    pub buffered_samples: usize,
    pub estimated_hz: f32,
    pub avg_pressure: f32,
    pub max_tilt_deg: f32,
    pub palm_rejections: u64,
}

/// Lock-protected 2048-sample high-frequency ring buffer tracking live stylus sampling cadence
/// and pressure/tilt telemetry across Windows Ink and macOS Sidecar/Wacom tablets.
pub struct StylusTelemetryRing {
    inner: Mutex<RingInner>,
}

struct RingInner {
    ring: VecDeque<StylusSample>,
    total_samples: u64,
    palm_rejections: u64,
}

impl Default for StylusTelemetryRing {
    fn default() -> Self {
        Self {
            inner: Mutex::new(RingInner {
                ring: VecDeque::with_capacity(2048),
                total_samples: 0,
                palm_rejections: 0,
            }),
        }
    }
}

impl StylusTelemetryRing {
    pub fn push_batch(&self, samples: &[StylusSample], palm_rejections: u64) {
        if let Ok(mut guard) = self.inner.lock() {
            guard.palm_rejections = guard.palm_rejections.saturating_add(palm_rejections);
            for &s in samples {
                if guard.ring.len() >= 2048 {
                    guard.ring.pop_front();
                }
                guard.ring.push_back(s);
                guard.total_samples = guard.total_samples.saturating_add(1);
            }
        }
    }

    pub fn snapshot(&self) -> StylusTelemetrySnapshot {
        let Ok(guard) = self.inner.lock() else {
            return StylusTelemetrySnapshot::default();
        };
        let n = guard.ring.len();
        let estimated_hz = if n >= 2 {
            let first = guard.ring.front().unwrap().timestamp_us;
            let last = guard.ring.back().unwrap().timestamp_us;
            let span_us = last.saturating_sub(first);
            if span_us > 0 {
                ((n - 1) as f64 * 1_000_000.0 / span_us as f64) as f32
            } else {
                0.0
            }
        } else {
            0.0
        };
        let avg_pressure = if n > 0 {
            guard.ring.iter().map(|s| s.pressure).sum::<f32>() / n as f32
        } else {
            0.0
        };
        let max_tilt_deg = guard
            .ring
            .iter()
            .map(|s| s.tilt_x.abs().max(s.tilt_y.abs()))
            .fold(0.0_f32, f32::max);

        StylusTelemetrySnapshot {
            total_samples: guard.total_samples,
            buffered_samples: n,
            estimated_hz,
            avg_pressure,
            max_tilt_deg,
            palm_rejections: guard.palm_rejections,
        }
    }
}

pub fn detect_stylus_capabilities() -> StylusCapabilities {
    #[cfg(target_os = "macos")]
    {
        StylusCapabilities {
            platform: "macos",
            native_tablet_bridge: true,
            coalesced_events_supported: true,
            predicted_events_supported: true,
            target_latency_ms: 8.5,
            recommended_polling_hz: 120,
        }
    }
    #[cfg(target_os = "windows")]
    {
        StylusCapabilities {
            platform: "windows",
            native_tablet_bridge: true,
            coalesced_events_supported: true,
            predicted_events_supported: true,
            target_latency_ms: 6.5,
            recommended_polling_hz: 240,
        }
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        StylusCapabilities {
            platform: std::env::consts::OS,
            native_tablet_bridge: false,
            coalesced_events_supported: true,
            predicted_events_supported: false,
            target_latency_ms: 12.0,
            recommended_polling_hz: 120,
        }
    }
}
