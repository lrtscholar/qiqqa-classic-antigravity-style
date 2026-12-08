// Read Aloud with follow-along: reads the current PDF page (or EPUB chapter) from its text layer,
// highlights each spoken word on the page, keeps it in view and continues page by page.
// Uses local Kokoro TTS (word cues) in the desktop app when available, else the OS voices
// (Web Speech API). A control bar offers pause/resume, previous/next page, speed and stop.
import { base64ToBytes, invokeDesktop, isTauriRuntime, type SynthesizedAudioResult } from './bridge';
import { html, setHtml } from './html_util';
import { buildSpeechMap, cueIndexAt, partIndexAt, wordRangeAt, type SpeechMap } from './reader_view_core';
import type { ReaderSession } from './qiqqa_reader_types';

interface TtsSession {
  docId: string;
  page: number;
  rate: number;
  engine: 'kokoro' | 'system';
  paused: boolean;
  stopped: boolean;
  /** Increments on every page start so stale callbacks from a previous page are ignored. */
  run: number;
  rv: ReaderSession;
  audio: HTMLAudioElement | null;
  audioUrl: string;
  status: string;
}

let session: TtsSession | null = null;

export function isReadAloudActive(docId?: string): boolean {
  return Boolean(session && !session.stopped && (!docId || session.docId === docId));
}

interface PageParts {
  host: HTMLElement;
  nodes: Text[];
  map: SpeechMap;
}

function collectParts(rv: ReaderSession, page: number): PageParts | null {
  const { container, isEpub } = rv;
  const host = isEpub
    ? container.querySelector<HTMLElement>('#pr-epub-host')
    : container.querySelector<HTMLElement>(`#pr-stage [data-page-sheet="${page}"]`);
  if (!host) return null;
  const nodes: Text[] = [];
  const root = isEpub ? host : host.querySelector<HTMLElement>('[data-pdf-text-layer]');
  if (!root) return null;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const t = n as Text;
    if (t.data.trim().length > 0 && !t.parentElement?.closest('button, script, style')) nodes.push(t);
  }
  if (nodes.length === 0) return null;
  return { host, nodes, map: buildSpeechMap(nodes.map((n) => n.data)) };
}

function totalUnits(rv: ReaderSession): number {
  return rv.isEpub ? Math.max(1, rv.epubChapters.length) : rv.totalPages;
}

function clearWordMark(rv: ReaderSession) {
  rv.container.querySelectorAll('.reader-tts-word').forEach((m) => m.remove());
}

function markWord(rv: ReaderSession, parts: PageParts, charIndex: number) {
  let p = parts;
  if (!p.nodes[0]?.isConnected) {
    const fresh = collectParts(rv, session?.page ?? 1);
    if (!fresh) return;
    Object.assign(p, fresh);
    p = fresh;
  }
  const i = partIndexAt(p.map, charIndex);
  const node = p.nodes[i];
  if (!node) return;
  const local = Math.max(0, Math.min(node.data.length - 1, charIndex - p.map.starts[i]));
  const [a, b] = wordRangeAt(node.data, local);
  if (b <= a) return;
  const range = document.createRange();
  range.setStart(node, a);
  range.setEnd(node, b);
  const r = range.getClientRects()[0];
  if (!r) return;
  const hostRect = p.host.getBoundingClientRect();
  let mark = p.host.querySelector<HTMLElement>(':scope > .reader-tts-word');
  if (!mark) {
    clearWordMark(rv);
    mark = document.createElement('div');
    mark.className = 'reader-tts-word';
    p.host.appendChild(mark);
  }
  mark.style.left = `${r.left - hostRect.left + p.host.scrollLeft - 1}px`;
  mark.style.top = `${r.top - hostRect.top - 1}px`;
  mark.style.width = `${r.width + 2}px`;
  mark.style.height = `${r.height + 2}px`;
  const stage = rv.container.querySelector<HTMLElement>('#pr-stage');
  if (stage) {
    const sr = stage.getBoundingClientRect();
    if (r.top < sr.top + sr.height * 0.12 || r.bottom > sr.bottom - sr.height * 0.18) {
      stage.scrollBy({ top: r.top - (sr.top + sr.height * 0.35), behavior: 'smooth' });
    }
  }
  const now = rv.container.querySelector<HTMLElement>('#pr-tts-now');
  if (now) now.textContent = p.map.text.slice(Math.max(0, charIndex - 40), charIndex + 60).trim();
}

/** Splits text into sentence chunks of at most ~240 characters (long utterances stall some engines). */
function sentenceChunks(text: string): { start: number; text: string }[] {
  const out: { start: number; text: string }[] = [];
  const re = /[^.!?;:]+[.!?;:]*\s*/g;
  let cur = '';
  let curStart = 0;
  for (const m of text.matchAll(re)) {
    if (cur && cur.length + m[0].length > 240) {
      out.push({ start: curStart, text: cur });
      cur = '';
    }
    if (!cur) curStart = m.index!;
    cur += m[0];
  }
  if (cur.trim()) out.push({ start: curStart, text: cur });
  return out;
}

function renderBar(rv: ReaderSession) {
  const { container } = rv;
  const slot = container.querySelector<HTMLElement>('#pr-ocr-banner-slot');
  if (!slot) return;
  let bar = container.querySelector<HTMLElement>('#pr-tts-bar');
  if (!session || session.stopped || session.docId !== rv.doc.id) {
    bar?.remove();
    return;
  }
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'pr-tts-bar';
    bar.className = 'reader-tts-bar';
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', 'Read aloud controls');
    slot.before(bar);
  }
  const s = session;
  const unit = rv.isEpub ? 'Chapter' : 'Page';
  setHtml(
    bar,
    html`<strong>🔊 Read Aloud</strong>
      <span class="rp-muted" id="pr-tts-engine">${s.engine === 'kokoro' ? 'Kokoro (local)' : 'System voice'}</span>
      <button class="aug-small-btn" id="pr-tts-prev" title="Previous ${unit.toLowerCase()}" aria-label="Previous ${unit.toLowerCase()}">⏮</button>
      <button class="aug-small-btn primary" id="pr-tts-toggle" aria-label="${s.paused ? 'Resume' : 'Pause'}">${s.paused ? '▶ Resume' : '⏸ Pause'}</button>
      <button class="aug-small-btn" id="pr-tts-next" title="Next ${unit.toLowerCase()}" aria-label="Next ${unit.toLowerCase()}">⏭</button>
      <label>Speed <select id="pr-tts-rate" aria-label="Reading speed">
        ${[0.8, 1, 1.25, 1.5, 1.75, 2].map((r) => html`<option value="${r}" ${r === s.rate ? 'selected' : ''}>${r}×</option>`)}
      </select></label>
      <span>${unit} <strong id="pr-tts-page">${s.page}</strong> / ${totalUnits(rv)}</span>
      <span class="reader-tts-now" id="pr-tts-now">${s.status}</span>
      <button class="aug-small-btn" id="pr-tts-stop" aria-label="Stop reading">⏹ Stop</button>`
  );
  bar.querySelector('#pr-tts-stop')?.addEventListener('click', () => stopReadAloud());
  bar.querySelector('#pr-tts-toggle')?.addEventListener('click', () => togglePause(rv));
  bar.querySelector('#pr-tts-prev')?.addEventListener('click', () => void readUnit(Math.max(1, s.page - 1)));
  bar.querySelector('#pr-tts-next')?.addEventListener('click', () => void readUnit(Math.min(totalUnits(rv), s.page + 1)));
  bar.querySelector<HTMLSelectElement>('#pr-tts-rate')?.addEventListener('change', (e) => {
    s.rate = Number((e.target as HTMLSelectElement).value) || 1;
    if (s.audio) s.audio.playbackRate = s.rate;
    else void readUnit(s.page);
  });
}

function stopEngines() {
  if (session?.audio) {
    session.audio.pause();
    session.audio = null;
  }
  if (session?.audioUrl) {
    URL.revokeObjectURL(session.audioUrl);
    session.audioUrl = '';
  }
  if ('speechSynthesis' in window) window.speechSynthesis.cancel();
}

export function stopReadAloud() {
  if (!session) return;
  const rv = session.rv;
  session.stopped = true;
  session.run++;
  stopEngines();
  clearWordMark(rv);
  renderBar(rv);
  session = null;
}

function togglePause(rv: ReaderSession) {
  if (!session) return;
  session.paused = !session.paused;
  if (session.audio) {
    if (session.paused) session.audio.pause();
    else
      void session.audio.play().catch(() => {
        rv.ctx.onToast('Read Aloud could not resume playback; press Read Aloud again to restart.');
      });
  } else if ('speechSynthesis' in window) {
    if (session.paused) window.speechSynthesis.pause();
    else if (window.speechSynthesis.speaking) window.speechSynthesis.resume();
    else {
      // Nothing left to resume (the utterance failed or was cancelled): read the page again.
      void readUnit(session.page);
      return;
    }
  }
  renderBar(rv);
}

async function ensurePageReady(rv: ReaderSession, page: number): Promise<void> {
  if (rv.isEpub) {
    if (rv.rs.epubChapterIdx !== page - 1) {
      rv.rs.epubChapterIdx = page - 1;
      rv.ctx.onRerender();
    }
    return;
  }
  const stage = rv.container.querySelector<HTMLElement>('#pr-stage');
  const sheet = stage?.querySelector<HTMLElement>(`[data-page-sheet="${page}"]`);
  if (stage && sheet) {
    const top = sheet.offsetTop - 8;
    if (Math.abs(stage.scrollTop - top) > stage.clientHeight) stage.scrollTo({ top, behavior: 'auto' });
  }
  if (!sheet?.querySelector('[data-pdf-text-layer] span')) await rv.primaryViewportCtrl?.forceHydratePage(page);
}

async function readUnit(page: number): Promise<void> {
  if (!session) return;
  const s = session;
  stopEngines();
  s.run++;
  const run = s.run;
  s.page = page;
  s.paused = false;
  s.status = 'Preparing…';
  await ensurePageReady(s.rv, page);
  const rv = s.rv;
  if (run !== s.run || s.stopped) return;
  renderBar(s.rv);
  const parts = collectParts(s.rv, page);
  if (!parts) {
    if (page < totalUnits(rv)) {
      s.status = `No text on ${rv.isEpub ? 'chapter' : 'page'} ${page}; skipping (run OCR for scanned pages).`;
      renderBar(s.rv);
      window.setTimeout(() => run === s.run && void readUnit(page + 1), 900);
    } else {
      rv.ctx.onToast('Read Aloud finished: no text on the last page.');
      stopReadAloud();
    }
    return;
  }
  const next = () => {
    if (run !== s.run || s.stopped) return;
    if (s.page < totalUnits(s.rv)) void readUnit(s.page + 1);
    else {
      s.rv.ctx.onToast('Read Aloud reached the end of the document.');
      stopReadAloud();
    }
  };

  if (s.engine === 'kokoro') {
    const synth = await invokeDesktop<SynthesizedAudioResult>('synthesize_read_aloud_audio', { text: parts.map.text, voiceId: 'af_heart', speed: 1.0 });
    if (run !== s.run || s.stopped) return;
    if (synth?.wav_base64) {
      const bytes = base64ToBytes(synth.wav_base64);
      const copy = new Uint8Array(bytes.length);
      copy.set(bytes);
      s.audioUrl = URL.createObjectURL(new Blob([copy.buffer], { type: 'audio/wav' }));
      const audio = new Audio(s.audioUrl);
      audio.playbackRate = s.rate;
      s.audio = audio;
      const cues = [...synth.word_cues].sort((a, b) => a.start_ms - b.start_ms);
      let lastCue = -1;
      audio.addEventListener('timeupdate', () => {
        if (run !== s.run) return;
        const ci = cueIndexAt(cues, audio.currentTime * 1000);
        if (ci >= 0 && ci !== lastCue) {
          lastCue = ci;
          markWord(s.rv, parts, cues[ci].char_offset);
        }
      });
      audio.addEventListener('ended', next);
      s.status = '';
      renderBar(s.rv);
      void audio.play().catch(() => {
        s.status = 'Audio playback was blocked; press Resume.';
        s.paused = true;
        renderBar(s.rv);
      });
      return;
    }
    // Kokoro is not installed or failed: use the OS voice from here on and say so in the bar.
    s.engine = 'system';
  }

  if (!('speechSynthesis' in window)) {
    rv.ctx.onToast('Read Aloud needs a speech voice: install Kokoro TTS or enable your system voices.');
    stopReadAloud();
    return;
  }
  const chunks = sentenceChunks(parts.map.text);
  s.status = '';
  renderBar(s.rv);
  let ci = 0;
  const speakNext = () => {
    if (run !== s.run || s.stopped) return;
    if (ci >= chunks.length) return next();
    const ch = chunks[ci++];
    const utt = new SpeechSynthesisUtterance(ch.text);
    utt.rate = s.rate;
    utt.addEventListener('start', () => markWord(s.rv, parts, ch.start));
    utt.addEventListener('boundary', (ev) => {
      if (run === s.run && ev.name !== 'sentence') markWord(s.rv, parts, ch.start + ev.charIndex);
    });
    utt.addEventListener('end', speakNext);
    utt.addEventListener('error', (ev) => {
      if (run !== s.run) return;
      if (ev.error === 'interrupted' || ev.error === 'canceled') return;
      s.status =
        ev.error === 'synthesis-failed' || ev.error === 'voice-unavailable' || ev.error === 'synthesis-unavailable'
          ? `No working speech voice (${ev.error}). Install a system voice or Kokoro TTS, then press Resume.`
          : `Speech failed (${ev.error}). Press Resume to retry.`;
      s.paused = true;
      renderBar(s.rv);
    });
    window.speechSynthesis.speak(utt);
  };
  speakNext();
}

/** Starts reading at `page` (defaults to the current page or chapter). */
export function startReadAloud(rv: ReaderSession, page?: number) {
  stopReadAloud();
  const startPage = page ?? (rv.isEpub ? rv.rs.epubChapterIdx + 1 : rv.rs.page);
  session = {
    docId: rv.doc.id,
    page: startPage,
    rate: 1,
    engine: isTauriRuntime() ? 'kokoro' : 'system',
    paused: false,
    stopped: false,
    run: 0,
    rv,
    audio: null,
    audioUrl: '',
    status: 'Preparing…',
  };
  renderBar(rv);
  void readUnit(startPage);
}

/** Called on every reader render: re-binds the active session to the new DOM and re-mounts its bar. */
export function attachReadAloud(rv: ReaderSession) {
  if (!session || session.stopped) return;
  if (session.docId !== rv.doc.id) {
    if (!session.rv.container.isConnected) stopReadAloud();
    return;
  }
  session.rv = rv;
  renderBar(rv);
}
