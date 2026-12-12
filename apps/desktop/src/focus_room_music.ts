import { AUDIO_TYPES, focusPlaylist as queue, musicTime } from './focus_playlist';
import { detachFocusSpectrum, focusSpectrum, getFocusSoundscapeState } from './focus_soundscape';
import { html, setHtml, type SafeHtml } from './html_util';
import { icon } from './icons';

export interface MusicActions {
  report: (message: string) => void;
  refresh: () => void;
  silence: () => void;
  playLocal: () => void;
}

const BANDS = 40;
let showLevels = true;

export function musicHtml(sound: SafeHtml): SafeHtml {
  return html`<section class="fr-audio" aria-label="Music and sound">
    <header class="fr-split">
      <h3>Sound</h3>
      <button data-fr-add type="button">${icon('plus', 15)} Add music</button>
      <input type="file" data-fr-files accept="${AUDIO_TYPES}" aria-label="Add local audio files" multiple hidden />
    </header>
    ${sound}
    <div class="fr-local" data-fr-local hidden>
      <div class="fr-transport">
        <button type="button" data-fr-prev aria-label="Previous track" title="Previous track">${icon('arrow_left', 16)}</button>
        <select data-fr-queue aria-label="Music queue"></select>
        <button type="button" data-fr-next aria-label="Next track" title="Next track">${icon('arrow_right', 16)}</button>
      </div>
      <button type="button" data-fr-use hidden>Use my music</button>
      <div data-fr-seek-line>
        <span data-fr-elapsed>0:00</span>
        <input type="range" aria-label="Seek in track" data-fr-seek value="0" min="0" step="0.1" max="0" disabled />
        <span data-fr-total>0:00</span>
      </div>
      <div class="fr-split">
        <label><input type="checkbox" data-fr-loop /> Repeat queue</label>
        <button type="button" data-fr-remove title="Remove this track from the queue">Remove</button>
        <button type="button" data-fr-clear title="Forget all files in this window">Clear queue</button>
      </div>
    </div>
    <div class="fr-split fr-meter-line">
      <label><input type="checkbox" data-fr-levels /> Show levels</label>
      <svg viewBox="0 0 240 42" aria-hidden="true" focusable="false" data-fr-meter hidden>
        ${Array.from({ length: BANDS }, (_, n) => html`<rect x="${n * 6}" y="21" width="4" height="0" rx="2"/>`)}
      </svg>
      <span class="fr-note" data-fr-audio-state></span>
    </div>
    <p class="fr-note">Choose audio from your device. The queue stays in this window until you clear it or reload.</p>
  </section>`;
}

export function bindMusic(dialog: HTMLDialogElement, actions: MusicActions) {
  const find = <T extends Element = HTMLElement>(key: string) => dialog.querySelector<T>(`[data-fr-${key}]`)!;
  const files = find<HTMLInputElement>('files');
  const list = find<HTMLSelectElement>('queue');
  const repeat = find<HTMLInputElement>('loop');
  const slider = find<HTMLInputElement>('seek');
  const meter = find<SVGSVGElement>('meter');
  const levels = find<HTMLInputElement>('levels');
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const bands = [...meter.querySelectorAll('rect')];
  const motion = () => {
    levels.checked = showLevels && !reduced.matches;
    levels.disabled = reduced.matches;
    levels.parentElement!.title = reduced.matches ? 'Motion is reduced in system settings.' : '';
  };
  motion();

  const progress = () => {
    const seconds = queue.duration;
    const current = Math.min(seconds, queue.position);
    const elapsed = musicTime(current), total = musicTime(seconds);
    if (find('elapsed').textContent !== elapsed) find('elapsed').textContent = elapsed;
    if (find('total').textContent !== total) find('total').textContent = total;
    if (seconds <= 0 && document.activeElement === slider && queue.current) list.focus({ preventScroll: true });
    slider.disabled = seconds <= 0;
    slider.max = String(seconds);
    if (!slider.matches(':active')) slider.value = String(current);
    slider.setAttribute('aria-valuetext', `${elapsed} of ${total}`);
  };
  let frame = 0, tick = 0, lastPaint = 0, active = true;
  const stopLevels = () => {
    window.cancelAnimationFrame(frame);
    frame = 0;
    detachFocusSpectrum();
    meter.setAttribute('hidden', '');
  };
  const stopFrame = () => {
    stopLevels();
    window.clearInterval(tick);
    tick = 0;
  };
  const draw = (time: number) => {
    if (!active || !dialog.open || document.hidden || !levels.checked || getFocusSoundscapeState().mode === 'off') {
      stopFrame();
      return;
    }
    if (time - lastPaint > 50) {
      lastPaint = time;
      const bins = focusSpectrum();
      if (!bins) {
        // A WebView without an analyser still supports seeking and playback.
        stopLevels();
        find('audio-state').hidden = false;
        find('audio-state').textContent = 'Levels unavailable';
        return;
      }
      meter.removeAttribute('hidden');
      find('audio-state').hidden = true;
      let from = 0;
      // Use wider frequency bands at the high end, with a post-gain reading.
      for (let i = 0; i < bands.length; i++) {
        const to = Math.min(bins.length, Math.max(from + 1, Math.round(bins.length ** ((i + 1) / BANDS))));
        let peak = 0;
        for (let j = from; j < to; j++) peak = Math.max(peak, bins[j]);
        from = to;
        const height = Math.round(40 * peak / 255);
        bands[i].setAttribute('y', String(21 - height / 2));
        bands[i].setAttribute('height', String(height));
      }
    }
    frame = window.requestAnimationFrame(draw);
  };
  const updateMeter = () => {
    stopFrame();
    if (!dialog.open || dialog.dataset.quiet === 'true' || document.hidden || !active) return;
    const { mode, volume } = getFocusSoundscapeState();
    const status = find('audio-state');
    status.hidden = false;
    status.textContent = mode === 'off' ? 'Sound off' : !volume ? 'Muted' : 'Sound on';
    if (mode === 'local_file') tick = window.setInterval(progress, 250);
    if (mode !== 'off' && volume > 0 && levels.checked) frame = window.requestAnimationFrame(draw);
  };
  let tracks: readonly File[] | undefined;
  let addedNotice = '';
  const paint = () => {
    const message = dialog.querySelector('[data-ff-message]');
    if (addedNotice && getFocusSoundscapeState().mode === 'local_file') {
      if (message?.textContent === addedNotice) message.textContent = '';
      addedNotice = '';
    }
    if (tracks !== queue.tracks) {
      tracks = queue.tracks;
      setHtml(list, html`${tracks.map((file, index) =>
        html`<option value="${index}">${index + 1} · ${file.name}</option>`)}`);
    }
    list.selectedIndex = queue.index;
    list.title = queue.current?.name ?? '';
    find('local').hidden = !queue.current;
    find('use').hidden = queue.selected;
    find('seek-line').hidden = !queue.selected;
    const prev = find<HTMLButtonElement>('prev'), next = find<HTMLButtonElement>('next');
    const disablePrev = queue.tracks.length < 2 || (!queue.repeat && queue.index === 0);
    const disableNext = queue.tracks.length < 2 || (!queue.repeat && queue.index === queue.tracks.length - 1);
    // Move focus before disabling its owner. WebViews can deliver blur
    // asynchronously and leave keyboard users at the top of the document.
    if (queue.current && ((prev === document.activeElement && disablePrev) ||
        (next === document.activeElement && disableNext))) list.focus();
    prev.disabled = disablePrev;
    next.disabled = disableNext;
    repeat.checked = queue.repeat;
    progress();
    updateMeter();
  };

  find('add').onclick = () => files.click();
  files.onchange = () => {
    const picked = Array.from(files.files ?? []);
    files.value = '';
    if (!picked.length || !dialog.open) return;
    const empty = !queue.current;
    const added = queue.add(picked);
    if (empty && added) actions.silence();
    if (added !== picked.length) {
      actions.report(`Added ${added} of ${picked.length} files. Choose nonempty MP3, WAV, Ogg, Opus, M4A, AAC, FLAC or WebM audio.`);
    } else {
      const message = `Added ${added} track${added === 1 ? '' : 's'}.${empty ? ' Press Play to listen.' : ''}`;
      addedNotice = empty ? message : '';
      actions.report(message);
    }
    actions.refresh();
    if (added && empty) dialog.querySelector<HTMLElement>('[data-ff-play]')?.focus();
  };
  const choose = (select: () => boolean) => {
    const resume = getFocusSoundscapeState().mode === 'local_file';
    actions.silence();
    if (select() && resume) actions.playLocal();
    else actions.refresh();
  };
  list.onchange = () => choose(() => queue.select(list.selectedIndex));
  find('use').onclick = () => {
    choose(() => queue.select(queue.index));
    dialog.querySelector<HTMLElement>('[data-ff-play]')?.focus();
  };
  find('prev').onclick = () => choose(() => queue.move(-1));
  find('next').onclick = () => choose(() => queue.move(1));
  repeat.onchange = () => {
    queue.repeat = repeat.checked;
    paint();
  };
  for (const [id, all] of [['remove', false], ['clear', true]] as const) {
    find(id).onclick = () => {
      if (getFocusSoundscapeState().mode === 'local_file') actions.silence();
      queue.remove(all);
      actions.refresh();
      (queue.current ? list : find('add')).focus({ preventScroll: true });
      actions.report(queue.current ? 'Track removed from the queue.' : 'Music queue cleared.');
    };
  }
  slider.oninput = () => {
    if (!queue.seek(slider.valueAsNumber)) actions.report('Could not seek in this file.');
    progress();
  };
  levels.onchange = () => {
    showLevels = levels.checked;
    updateMeter();
  };
  const changeMotion = () => { motion(); updateMeter(); };
  reduced.addEventListener('change', changeMotion);
  document.addEventListener('visibilitychange', updateMeter);
  return {
    paint,
    dispose: () => {
      active = false;
      stopFrame();
      reduced.removeEventListener('change', changeMotion);
      document.removeEventListener('visibilitychange', updateMeter);
    },
  };
}
