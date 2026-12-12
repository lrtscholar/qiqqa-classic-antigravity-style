// Sound is always started by the listener. The selected track and gain may be remembered,
// but opening a window or restoring a timer never creates an AudioContext.
import { MUSIC_SAMPLE_RATE, renderFocusMusic } from './focus_music';
import { focusPlaylist } from './focus_playlist';

export const FOCUS_SOUNDS = [
  { id: 'quiet_keys', label: 'Quiet keys' },
  { id: 'low_tide', label: 'Low tide' },
  { id: 'library_rain', label: 'Library rain' },
  { id: 'brown_noise', label: 'Brown noise' },
  { id: 'gamma_40hz', label: 'Two-tone hum' },
] as const;

export type FocusTrack = typeof FOCUS_SOUNDS[number]['id'];
export type PlaybackChoice = FocusTrack | 'local_file';
export type FocusSoundscapeId = 'off' | PlaybackChoice;

interface ActiveAudioNodes {
  ctx: AudioContext;
  gain: GainNode;
  mode: PlaybackChoice;
  sources: AudioScheduledSourceNode[];
  media?: ReturnType<typeof focusPlaylist.connect>;
  meter?: { analyser: AnalyserNode; bins: Uint8Array<ArrayBuffer> };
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
  active.media?.release();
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
  if (mode === 'local_file') return;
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

/** The analyser taps the output after volume control. A hidden or reduced
 * motion view does not start a meter and an unsupported meter never mutes audio. */
export function focusSpectrum(): Uint8Array | undefined {
  const active = audioNodes;
  if (!active || !active.ctx.createAnalyser || active.ctx.state !== 'running') return;
  try {
    if (!active.meter) {
      const analyser = active.ctx.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.74;
      analyser.minDecibels = -98;
      analyser.maxDecibels = -30;
      active.gain.connect(analyser);
      active.meter = { analyser, bins: new Uint8Array(analyser.frequencyBinCount) };
    }
    const { analyser, bins } = active.meter;
    if (soundscapeVolume === 0) bins.fill(0);
    else analyser.getByteFrequencyData(bins);
    return bins;
  } catch {
    return;
  }
}

export function detachFocusSpectrum(): void {
  const active = audioNodes;
  if (!active?.meter) return;
  try {
    active.gain.disconnect(active.meter.analyser);
    active.meter = undefined;
  } catch {
    // Older WebViews may only support disconnecting the whole graph on stop.
  }
}

type PlaybackUpdate = (failure: boolean) => void;

/** An ended event can only continue its own still-active queue. A manual
 * pause or timer expiry disconnects the graph and invalidates those events. */
export async function setFocusSoundscape(mode: FocusSoundscapeId, onChange?: PlaybackUpdate): Promise<boolean> {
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
    const active: ActiveAudioNodes = { ctx, gain, mode, sources: [] };
    audioNodes = active;
    gain.gain.value = soundscapeVolume * 0.35;
    gain.connect(ctx.destination);
    if (mode === 'local_file') {
      const ended = () => {
        if (audioNodes !== active) return;
        stopFocusSoundscape();
        if (!focusPlaylist.move(1)) { onChange?.(false); return; }
        void setFocusSoundscape('local_file', onChange).then((ok) => {
          if (ok || !audioNodes) onChange?.(!ok && focusPlaylist.selected);
        });
        onChange?.(false);
      };
      const failed = () => {
        if (audioNodes !== active) return;
        stopFocusSoundscape();
        onChange?.(true);
      };
      active.media = focusPlaylist.connect(ctx, gain, ended, failed);
    } else play(active);
    // Call both gesture-gated APIs before the first await, including on WebKit.
    await Promise.all([active.media?.start(), ctx.state === 'suspended' ? ctx.resume() : undefined]);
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
