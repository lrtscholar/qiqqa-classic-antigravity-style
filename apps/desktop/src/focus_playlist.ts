// Window-only. Neither picked files nor their names, URLs or playheads enter a
// preference, Studio Vault, clipboard, history entry or cross-window message.
export const AUDIO_TYPES = '.mp3,.wav,.ogg,.oga,.opus,.m4a,.aac,.flac,.webm';
const supported = new Set(AUDIO_TYPES.split(','));

export function isAudioCandidate(file: Pick<File, 'name' | 'size' | 'type'>): boolean {
  const suffix = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
  // Native pickers on some systems return a blank or generic media type.
  return file.size > 0 && supported.has(suffix) &&
    (!file.type || file.type === 'application/octet-stream' ||
      /^audio\/(?:mpeg|mp3|mp4|aac|x-m4a|x-aac|wav|wave|x-wav|vnd.wave|ogg|opus|flac|x-flac|webm)$/i.test(file.type));
}

export function musicTime(seconds: number): string {
  const s = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  const minute = Math.floor(s / 60);
  return `${minute}:${String(s % 60).padStart(2, '0')}`;
}

/** A new audio element per play makes events from a replaced track harmless.
 * The owner stops the active graph before changing the queue or selected file. */
export class FocusPlaylist {
  private queue: File[] = [];
  private cursor = -1;
  private offset = 0;
  private length = 0;
  private player: HTMLAudioElement | undefined;
  selected = false;
  repeat = false;

  get index(): number { return this.cursor; }
  get tracks(): readonly File[] { return this.queue; }
  get current(): File | undefined { return this.queue[this.cursor]; }
  get duration(): number {
    const end = this.player?.duration;
    return end && Number.isFinite(end) && end > 0 ? end : this.length;
  }
  get position(): number {
    const time = this.player?.currentTime;
    // Before metadata, a newly attached player reports zero even when we
    // intend to resume. After that, a genuine seek back to zero must win.
    return time !== undefined && this.player?.readyState && Number.isFinite(time) && time >= 0 ? time : this.offset;
  }

  add(files: readonly File[]): number {
    const incoming = files.filter(isAudioCandidate);
    this.queue = this.queue.concat(incoming);
    if (this.cursor < 0 && incoming.length) this.select(0);
    return incoming.length;
  }

  select(i: number): boolean {
    if (this.player || !Number.isSafeInteger(i) || !this.queue[i]) return false;
    if (this.cursor !== i) this.offset = this.length = 0;
    this.cursor = i;
    this.selected = true;
    return true;
  }

  move(step: -1 | 1): boolean {
    const count = this.queue.length;
    if (count < 1 || this.player) return false;
    const index = this.cursor + step;
    const next = this.repeat ? (index + count) % count : index;
    if (next === this.cursor) this.offset = 0;
    return this.select(next);
  }

  remove(all: boolean): void {
    if (this.player) return;
    const i = this.cursor;
    this.queue = all ? [] : this.queue.filter((_, row) => i !== row);
    this.cursor = Math.min(i, this.queue.length - 1);
    this.offset = this.length = 0;
    if (!this.queue.length) {
      this.selected = false;
      this.repeat = false;
    }
  }

  seek(value: number): boolean {
    if (!Number.isFinite(value) || !this.duration) return false;
    const target = Math.max(0, Math.min(this.duration, value));
    try {
      if (this.player) this.player.currentTime = target;
      this.offset = target;
      return true;
    } catch {
      return false;
    }
  }

  /** Called only from explicit playback or its next-track continuation. */
  connect(ctx: AudioContext, gain: GainNode, ended: () => void, failed: () => void): {
    start: () => Promise<void>;
    release: () => void;
  } {
    const file = this.current;
    if (this.player || !file) throw new Error('Select a local track first.');
    const element = new Audio();
    const url = URL.createObjectURL(file);
    this.player = element;
    const release = () => {
      if (this.player !== element) return;
      const duration = this.duration;
      const time = this.position;
      this.length = duration;
      this.offset = element.ended || (duration > 0 && time >= duration) ? 0 : time;
      this.player = undefined;
      element.onloadedmetadata = element.onended = element.onerror = null;
      try {
        element.pause();
        element.removeAttribute('src');
        element.load();
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    try {
      ctx.createMediaElementSource(element).connect(gain);
      element.onloadedmetadata = () => {
        if (this.player === element && this.offset && !this.seek(this.offset)) failed();
      };
      element.onended = () => { if (this.player === element) ended(); };
      element.onerror = () => { if (this.player === element) failed(); };
      element.src = url;
      return { start: () => element.play(), release };
    } catch (error) {
      release();
      throw error;
    }
  }
}

export const focusPlaylist = new FocusPlaylist();
