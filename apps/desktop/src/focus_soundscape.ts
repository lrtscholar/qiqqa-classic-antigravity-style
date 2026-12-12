// Sound is always started by the listener. The selected track and gain may be remembered,
// but opening a window or restoring a timer never creates an AudioContext.
import { MUSIC_SAMPLE_RATE, renderFocusMusic } from './focus_music';

export const FOCUS_SOUNDS = [
  { id: 'quiet_keys', label: 'Quiet keys' },
  { id: 'low_tide', label: 'Low tide' },
  { id: 'library_rain', label: 'Library rain' },
  { id: 'brown_noise', label: 'Brown noise' },
  { id: 'gamma_40hz', label: 'Two-tone hum' },
] as const;

export type FocusTrack = typeof FOCUS_SOUNDS[number]['id'];
export type FocusSoundscapeId = 'off' | FocusTrack;

interface ActiveAudioNodes {
  ctx: AudioContext;
  gain: GainNode;
  mode: FocusTrack;
  sources: AudioScheduledSourceNode[];
}

let soundscapeVolume = 0.28;
let audioNodes: ActiveAudioNodes | null = null;

export function getFocusSoundscapeState(): { mode: FocusSoundscapeId; volume: number } {
  return { mode: audioNodes?.mode ?? 'off', volume: soundscapeVolume };
}

export function stopFocusSoundscape(): void {
  const active = audioNodes;
  audioNodes = null;
  if (!active) return;
  active.gain.disconnect();
  for (const source of active.sources) {
    try {
      source.stop();
    } catch {
      // Starting this source may have failed. The disconnected graph is closed below.
    }
  }
  if (active.ctx.state !== 'closed') {
    // The sound graph is already disconnected, even if the browser has closed its context.
    void active.ctx.close().catch(() => undefined);
  }
}

export function setFocusSoundscapeVolume(vol: number): void {
  if (!Number.isFinite(vol)) return;
  soundscapeVolume = Math.max(0, Math.min(1, vol));
  if (audioNodes) audioNodes.gain.gain.value = soundscapeVolume * 0.35;
}

function noise(ctx: AudioContext, brown: boolean): AudioBuffer {
  const buffer = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let lastOut = 0;
  for (let i = 0; i < data.length; i++) {
    const white = Math.random() * 2 - 1;
    if (brown) {
      lastOut = (lastOut + 0.02 * white) / 1.02;
      data[i] = lastOut * 3.2;
    } else {
      lastOut = 0.96 * lastOut + 0.04 * white;
      const droplet = Math.sin(i * 0.0013) * 0.15 + 0.85;
      data[i] = (lastOut * 2.1 + white * 0.14) * droplet;
    }
  }
  return buffer;
}

function play({ ctx, gain, sources, mode }: ActiveAudioNodes): void {
  if (mode === 'gamma_40hz') {
    const merger = ctx.createChannelMerger(2);
    merger.connect(gain);
    for (const [channel, frequency] of [200, 240].entries()) {
      const oscillator = ctx.createOscillator();
      sources.push(oscillator);
      oscillator.frequency.value = frequency;
      oscillator.connect(merger, 0, channel);
      oscillator.start();
    }
    return;
  }
  const source = ctx.createBufferSource();
  sources.push(source);
  if (mode === 'brown_noise' || mode === 'library_rain') {
    source.buffer = noise(ctx, mode === 'brown_noise');
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = mode === 'brown_noise' ? 420 : 1250;
    source.connect(filter);
    filter.connect(gain);
  } else {
    const pcm = renderFocusMusic(mode);
    source.buffer = ctx.createBuffer(1, pcm.length, MUSIC_SAMPLE_RATE);
    source.buffer.getChannelData(0).set(pcm);
    source.connect(gain);
  }
  source.loop = true;
  source.start();
}

export async function setFocusSoundscape(mode: FocusSoundscapeId): Promise<boolean> {
  if (audioNodes?.mode === mode) return true;
  stopFocusSoundscape();
  if (mode === 'off') return true;
  const AudioCtx = window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return false;

  let ctx: AudioContext | undefined;
  try {
    ctx = new AudioCtx();
    const gain = ctx.createGain();
    audioNodes = { ctx, gain, mode, sources: [] };
    gain.gain.value = soundscapeVolume * 0.35;
    gain.connect(ctx.destination);
    play(audioNodes);
    if (ctx.state === 'suspended') await ctx.resume();
    if (audioNodes?.ctx !== ctx) return false; // A newer explicit choice wins.
    if (ctx.state === 'running') return true;
    stopFocusSoundscape();
    return false;
  } catch {
    // A fast stop or track change can close an earlier context while resume() is pending.
    if (ctx && audioNodes?.ctx === ctx) stopFocusSoundscape();
    else if (ctx && ctx.state !== 'closed') {
      // If gain creation failed, no source is connected and closing the empty context is best effort.
      void ctx.close().catch(() => undefined);
    }
    return false;
  }
}
