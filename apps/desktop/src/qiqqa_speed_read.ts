// Clean-sheet port of Classic Qiqqa SpeedRead (`SpeedReadControl.xaml` — #FFFFEE cream RSVP with WPM/CPM & 1..9 font sizes).

import { icon } from './icons';
import { escapeHtml } from './qiqqa_widgets';
import { html, setHtml } from './html_util';

// ============================================================================
// 5. QIQQA SPEEDREAD MODAL (`SpeedReadControl.xaml` — #FFFFEE Cream RSVP)
// ============================================================================

export function openSpeedReadModal(rawText: string, docTitle: string) {
  document.getElementById('qiqqa-speedread-modal')?.remove();
  const words = rawText
    .replace(/<[^>]+>/g, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter(Boolean);
  if (words.length === 0) return;

  let idx = 0;
  let playing = false;
  let mode: 'wpm' | 'cpm' = 'wpm';
  let wpm = 380;
  let cpm = 2100;
  let fontSizePt = 42;
  let showContext = true;
  let timer: number | null = null;

  const backdrop = document.createElement('div');
  backdrop.id = 'qiqqa-speedread-modal';
  backdrop.className = 'qiqqa-modal-backdrop';

  const clearTick = () => {
    if (timer !== null) {
      window.clearTimeout(timer);
      timer = null;
    }
  };

  const scheduleNext = () => {
    clearTick();
    if (!playing) return;
    const curWord = words[idx] ?? '';
    let delayMs =
      mode === 'wpm'
        ? Math.max(45, Math.round(60000 / Math.max(60, wpm)))
        : Math.max(45, Math.round((Math.max(3, curWord.length) * 60000) / Math.max(300, cpm)));
    if (/[.!?;:]$/.test(curWord)) delayMs = Math.round(delayMs * 1.45);
    timer = window.setTimeout(() => {
      if (idx < words.length - 1) {
        idx += 1;
        updateStageOnly();
        scheduleNext();
      } else {
        playing = false;
        renderModal();
      }
    }, delayMs);
  };

  const updateStageOnly = () => {
    const preEl = backdrop.querySelector<HTMLElement>('#sr-pre');
    const curEl = backdrop.querySelector<HTMLElement>('#sr-cur');
    const postEl = backdrop.querySelector<HTMLElement>('#sr-post');
    const slider = backdrop.querySelector<HTMLInputElement>('#sr-slider');
    const prog = backdrop.querySelector<HTMLElement>('#sr-prog');
    if (preEl) preEl.textContent = showContext ? words.slice(Math.max(0, idx - 3), idx).join(' ') : '';
    if (curEl) {
      const w = words[idx] ?? '';
      const orp = Math.min(w.length - 1, Math.floor(w.length * 0.35));
      curEl.innerHTML =
        w.length > 1
          ? `${escapeHtml(w.slice(0, orp))}<span style="color:#dc2626;">${escapeHtml(w[orp])}</span>${escapeHtml(w.slice(orp + 1))}`
          : escapeHtml(w);
      curEl.style.fontSize = `${fontSizePt}px`;
    }
    if (postEl) postEl.textContent = showContext ? words.slice(idx + 1, idx + 4).join(' ') : '';
    if (slider) slider.value = String(idx);
    if (prog) prog.textContent = `Word ${idx + 1} of ${words.length}`;
  };

  const closeAll = () => {
    playing = false;
    clearTick();
    window.removeEventListener('keydown', onKey);
    backdrop.remove();
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      closeAll();
    } else if (e.key === ' ') {
      e.preventDefault();
      playing = !playing;
      renderModal();
      if (playing) scheduleNext();
    } else if (e.key === 'Backspace') {
      e.preventDefault();
      idx = Math.max(0, idx - 100);
      updateStageOnly();
    } else if (/^[1-9]$/.test(e.key)) {
      fontSizePt = 22 + (Number(e.key) - 1) * 9;
      updateStageOnly();
    }
  };
  window.addEventListener('keydown', onKey);

  const renderModal = () => {
    setHtml(backdrop, html`
      <div class="qiqqa-modal-window" style="width:720px;">
        <div class="qiqqa-modal-titlebar">
          <span>${icon('play', 13)} Qiqqa SpeedRead — ${docTitle.slice(0, 62)}</span>
          <button class="dtl-tab-close" id="sr-close" aria-label="Close speed reader" title="Close speed reader">✕</button>
        </div>

        <!-- Top Word Position Slider -->
        <div style="padding:6px 12px;display:flex;align-items:center;gap:10px;background:var(--q-light);">
          <input id="sr-slider" type="range" min="0" max="${words.length - 1}" value="${idx}" style="flex:1;" />
          <span id="sr-prog" style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));font-weight:700;min-width:125px;text-align:right;">Word ${idx + 1} of ${words.length}</span>
        </div>

        <!-- Classic Qiqqa #FFFFEE Cream 3-Column RSVP Stage -->
        <div class="speedread-cream-stage">
          <div id="sr-pre" style="text-align:right;color:#9ca3af;font-size:16px;overflow:hidden;white-space:nowrap;"></div>
          <div id="sr-cur" style="font-weight:700;text-align:center;padding:0 10px;white-space:nowrap;"></div>
          <div id="sr-post" style="text-align:left;color:#9ca3af;font-size:16px;overflow:hidden;white-space:nowrap;"></div>
        </div>

        <!-- SpeedRead Controls -->
        <div style="padding:10px 12px;background:var(--q-base);display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;">
          <div style="display:flex;gap:5px;align-items:center;">
            <button class="aug-small-btn primary" id="sr-play" style="min-width:95px;">${playing ? '⏸ Stop (Space)' : '▶ Play (Space)'}</button>
            <button class="aug-small-btn" id="sr-rew100" title="Backspace">⏮ -100</button>
            <button class="aug-small-btn" id="sr-slower">-20</button>
            <button class="aug-small-btn" id="sr-faster">+20</button>
          </div>

          <div style="display:flex;gap:10px;align-items:center;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">
            <label><input type="radio" name="sr-mode" value="wpm" ${mode === 'wpm' ? 'checked' : ''} /> <strong>${wpm} WPM</strong></label>
            <label><input type="radio" name="sr-mode" value="cpm" ${mode === 'cpm' ? 'checked' : ''} /> <strong>${cpm} CPM</strong> (length-weighted)</label>
            <label><input type="checkbox" id="sr-ctx" ${showContext ? 'checked' : ''} /> Preamble/Postamble</label>
          </div>
        </div>
        <div style="padding:4px 12px;background:var(--q-light);font-size:max(11px, calc(10.5px * var(--q-fs, 1)));color:var(--q-muted);border-top:1px solid var(--q-verydark);">
          Shortcuts: <strong>Space</strong> Play/Pause · <strong>Backspace</strong> Rewind 100 words · Keys <strong>1–9</strong> Font Size (22pt–94pt) · <strong>Esc</strong> Close
        </div>
      </div>
    `);

    updateStageOnly();

    backdrop.querySelector('#sr-close')?.addEventListener('click', closeAll);
    backdrop.querySelector('#sr-play')?.addEventListener('click', () => {
      playing = !playing;
      renderModal();
      if (playing) scheduleNext();
    });
    backdrop.querySelector('#sr-rew100')?.addEventListener('click', () => {
      idx = Math.max(0, idx - 100);
      updateStageOnly();
    });
    backdrop.querySelector('#sr-slower')?.addEventListener('click', () => {
      if (mode === 'wpm') wpm = Math.max(80, wpm - 20);
      else cpm = Math.max(400, cpm - 120);
      renderModal();
      if (playing) scheduleNext();
    });
    backdrop.querySelector('#sr-faster')?.addEventListener('click', () => {
      if (mode === 'wpm') wpm = Math.min(1000, wpm + 20);
      else cpm = Math.min(7000, cpm + 120);
      renderModal();
      if (playing) scheduleNext();
    });
    backdrop.querySelector<HTMLInputElement>('#sr-slider')?.addEventListener('input', (e) => {
      idx = Number((e.target as HTMLInputElement).value);
      updateStageOnly();
    });
    backdrop.querySelectorAll<HTMLInputElement>('input[name="sr-mode"]').forEach((r) =>
      r.addEventListener('change', () => {
        mode = r.value as 'wpm' | 'cpm';
        renderModal();
        if (playing) scheduleNext();
      })
    );
    backdrop.querySelector<HTMLInputElement>('#sr-ctx')?.addEventListener('change', (e) => {
      showContext = (e.target as HTMLInputElement).checked;
      updateStageOnly();
    });
  };

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closeAll();
  });
  document.body.appendChild(backdrop);
  renderModal();
}
