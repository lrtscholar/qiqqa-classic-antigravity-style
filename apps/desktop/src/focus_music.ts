// Two original, offline instrumental loops. Render once per play, so background tabs need
// neither a score scheduler nor a continuous stream of OscillatorNodes.
export type FocusMusic = 'quiet_keys' | 'low_tide';

const KEYS = [
  [38, 57, 61, 64, 66], [33, 52, 59, 61, 64], [35, 54, 57, 61, 66], [31, 50, 54, 59, 62],
  [30, 52, 57, 61, 64], [35, 54, 57, 62, 66], [31, 50, 57, 59, 64], [33, 52, 55, 59, 62],
];
const TIDE = [
  [33, 52, 55, 59, 60], [29, 48, 52, 55, 57], [36, 55, 59, 62, 64], [31, 50, 55, 57, 62],
  [38, 53, 57, 60, 64], [29, 48, 52, 57, 60], [36, 52, 55, 59, 62], [28, 50, 55, 57, 59],
];

export const MUSIC_SAMPLE_RATE = 24_000;

/** Sine fundamental with a decaying pair of upper partials and a soft attack. */
function addNote(
  pcm: Float32Array,
  offset: number,
  midi: number,
  length: number,
  level: number,
  pad = false,
): void {
  const frequency = 440 * 2 ** ((midi - 69) / 12);
  const step = (2 * Math.PI * frequency) / MUSIC_SAMPLE_RATE;
  const factor = 2 * Math.cos(step);
  const frames = Math.round(length * MUSIC_SAMPLE_RATE);
  const attack = Math.round(MUSIC_SAMPLE_RATE * (pad ? 0.85 : 0.015));
  const release = Math.round(MUSIC_SAMPLE_RATE * (pad ? 1.5 : 0.32));
  const decay = Math.exp(-(pad ? 0.9 : 3.2) / frames);
  let amplitude = level;
  let prev = -Math.sin(step);
  let wave = 0;
  let cursor = Math.round(offset * MUSIC_SAMPLE_RATE) % pcm.length;
  for (let i = 0; i < frames; i++) {
    const envelope = Math.min(1, i / attack, (frames - i) / release);
    const overtone = (2 * wave * wave - 1) * 0.22 + wave * (3 - 4 * wave * wave) * 0.075;
    pcm[cursor] += envelope * amplitude * (wave + (amplitude / level) * overtone);
    amplitude *= decay;
    const next = factor * wave - prev;
    prev = wave;
    wave = next;
    if (++cursor === pcm.length) cursor = 0; // Carry the tail across the loop boundary.
  }
}

export function renderFocusMusic(track: FocusMusic): Float32Array {
  const tide = track === 'low_tide';
  const chords = tide ? TIDE : KEYS;
  const beat = 60 / (tide ? 64 : 76);
  const bars = chords.length * 2;
  const pcm = new Float32Array(Math.round(bars * 4 * beat * MUSIC_SAMPLE_RATE));
  for (let bar = 0; bar < bars; bar++) {
    const chord = chords[bar % chords.length];
    const start = bar * beat * 4;
    const reprise = bar >= chords.length;
    addNote(pcm, start, chord[0], beat * 4.8, 0.19, tide);
    if (tide) {
      for (let i = 1; i <= 3; i++) {
        addNote(pcm, start + i * 0.08, chord[i], beat * 5.5, 0.085, true);
      }
      if (bar % 4 !== 3) addNote(pcm, start + beat * (reprise ? 2 : 1), chord[4] + 12, beat * 3.6, 0.085);
    } else {
      const pattern = reprise ? [2, 3, 1, 4, 2] : [1, 3, 2, 4, 3];
      const rhythm = bar % 2 ? [0, 0.75, 1.5, 2, 3.5] : [0, 0.5, 1.5, 2.5, 3];
      for (let i = 0; i < pattern.length; i++) {
        if (i > 2 && bar % 4 === 3) break;
        const pitch = chord[pattern[i]];
        const offset = start + beat * rhythm[i];
        addNote(pcm, offset, pitch, beat * 3, i === 3 ? 0.23 : 0.17);
        addNote(pcm, offset + beat * 0.75, pitch, beat * 2, 0.035);
      }
    }
  }
  return pcm;
}
