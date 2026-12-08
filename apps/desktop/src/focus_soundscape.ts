// Offline procedural WebAudio focus soundscapes (brown noise, library rain, 40 Hz gamma).

// ============================================================================
// 1. Offline Procedural WebAudio Focus Soundscapes (100% Local CPU, 0 Assets)
// ============================================================================

export type FocusSoundscapeId = 'off' | 'brown_noise' | 'library_rain' | 'gamma_40hz';

interface ActiveAudioNodes {
  ctx: AudioContext;
  gain: GainNode;
  stopFn: () => void;
}

let activeSoundscape: FocusSoundscapeId = 'off';
let soundscapeVolume = 0.28;
let audioNodes: ActiveAudioNodes | null = null;

export function getFocusSoundscapeState(): { mode: FocusSoundscapeId; volume: number } {
  return { mode: activeSoundscape, volume: soundscapeVolume };
}

export function stopFocusSoundscape() {
  activeSoundscape = 'off';
  if (audioNodes) {
    try {
      audioNodes.stopFn();
      void audioNodes.ctx.close();
    } catch {
      // ignore
    }
    audioNodes = null;
  }
}

export function setFocusSoundscapeVolume(vol: number) {
  soundscapeVolume = Math.max(0.02, Math.min(1, vol));
  if (audioNodes) {
    audioNodes.gain.gain.value = soundscapeVolume * 0.35;
  }
}

export function setFocusSoundscape(mode: FocusSoundscapeId) {
  if (mode === activeSoundscape && (mode === 'off' || audioNodes)) return;
  stopFocusSoundscape();
  activeSoundscape = mode;
  if (mode === 'off') return;

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;

  try {
    const ctx = new AudioCtx();
    const gain = ctx.createGain();
    gain.gain.value = soundscapeVolume * 0.35;
    gain.connect(ctx.destination);

    if (mode === 'brown_noise' || mode === 'library_rain') {
      const bufSize = ctx.sampleRate * 3;
      const buffer = ctx.createBuffer(1, bufSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      let lastOut = 0;
      for (let i = 0; i < bufSize; i++) {
        const white = Math.random() * 2 - 1;
        if (mode === 'brown_noise') {
          data[i] = (lastOut + 0.02 * white) / 1.02;
          lastOut = data[i];
          data[i] *= 3.2;
        } else {
          // Soft pink-filtered rain texture with subtle droplet envelope
          lastOut = 0.96 * lastOut + 0.04 * white;
          const droplet = Math.sin(i * 0.0013) * 0.15 + 0.85;
          data[i] = (lastOut * 2.1 + white * 0.14) * droplet;
        }
      }
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = mode === 'brown_noise' ? 420 : 1250;
      src.connect(filter);
      filter.connect(gain);
      src.start();
      audioNodes = {
        ctx,
        gain,
        stopFn: () => {
          try {
            src.stop();
          } catch {
            // ignore
          }
        },
      };
    } else if (mode === 'gamma_40hz') {
      // Two-tone hum: 200 Hz left ear, 240 Hz right ear (a background sound; no cognitive benefit is claimed)
      const merger = ctx.createChannelMerger(2);
      const oscL = ctx.createOscillator();
      const oscR = ctx.createOscillator();
      oscL.type = 'sine';
      oscR.type = 'sine';
      oscL.frequency.value = 200;
      oscR.frequency.value = 240;
      oscL.connect(merger, 0, 0);
      oscR.connect(merger, 0, 1);
      merger.connect(gain);
      oscL.start();
      oscR.start();
      audioNodes = {
        ctx,
        gain,
        stopFn: () => {
          try {
            oscL.stop();
            oscR.stop();
          } catch {
            // ignore
          }
        },
      };
    }
  } catch {
    activeSoundscape = 'off';
  }
}
