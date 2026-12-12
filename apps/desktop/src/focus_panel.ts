// Shared by the classic Home card, the research dashboard and the always-available status bar.
// Only one scheduler owns the deadline. Redrawing any of these views never restarts the clock.
import { localYmd } from './date_local';
import {
  FOCUS_LIMITS, FOCUS_PREFERENCES_KEY, FOCUS_RUN_KEY, FOCUS_SESSIONS_KEY, finishIfDue, focusWeek, idleTimer,
  loadFocusRun, loadFocusSessions, millisecondsLeft, sameFocusRun, saveFocusRun,
  saveFocusPreferences, startOrPause, withFocusTimerWrite, type FocusPreferences, type FocusRun, type FocusSessions,
} from './focus_clock';
import {
  FOCUS_SOUNDS, getFocusSoundscapeState, setFocusSoundscape, setFocusSoundscapeVolume,
  stopFocusSoundscape, type FocusTrack, type PlaybackChoice,
} from './focus_soundscape';
import {
  FOCUS_GOAL_KEY, FOCUS_PROD_KEY, loadFocusProductivityState, render365DayContributionHeatmapHtml,
} from './focus_productivity';
import { bindGoal, goalHtml, updateGoal } from './focus_goal';
import { focusPlaylist } from './focus_playlist';
export { setFocusGoal } from './focus_goal';
import { html, setHtml, type SafeHtml } from './html_util';
import { icon } from './icons';
import { onLocalStoreChange } from './local_store';
import { formatPomoClock, renderWeeklyActivityHtml } from './qiqqa_start_format';
import { loadHomeHubState } from './qiqqa_start_hub_state';

type Toast = (message: string) => void;
const PRESETS = { focus: [10, 25, 50], break: [5, 10, 15] } as const;

function settingsHtml(): SafeHtml {
  return html`
      <details class="ff-settings">
        <summary>Settings</summary>
        <form data-ff-settings>
          <label>Focus (min)<input name="focusMinutes" type="number" inputmode="numeric" required min="1" max="${FOCUS_LIMITS.focusMinutes}" /></label>
          <label>Break (min)<input name="breakMinutes" type="number" inputmode="numeric" required min="1" max="${FOCUS_LIMITS.breakMinutes}" /></label>
          <label>Daily goal (min)<input name="dailyTarget" type="number" inputmode="numeric" required min="0" max="${FOCUS_LIMITS.dailyTarget}" /></label>
          <p>Use 0 to hide the daily goal. Changes apply to the next timer.</p>
          <label class="ff-stop-at-end"><input name="stopAtEnd" type="checkbox" />Stop sound when the timer finishes</label>
          <button type="submit" class="ff-action">Save settings</button>
        </form>
      </details>`;
}

function soundHtml(): SafeHtml {
  return html`
    <div class="ff-sound">
      <select aria-label="Background sound" data-ff-track>
        ${FOCUS_SOUNDS.map((track) => html`<option value="${track.id}">${track.label}</option>`)}
      </select>
      <button type="button" data-ff-play>Play</button>
      <input aria-label="Sound volume" data-ff-vol type="range" min="0" max="100" step="1" />
    </div>
    <div class="ff-save-error" data-ff-volume-error role="status" hidden>
      Volume is set in this window only.
      <button type="button" data-ff-volume-retry>Retry saving volume</button>
    </div>
    <div class="ff-save-error" data-ff-sound-error role="status" hidden>
      Sound choice is set in this window only.
      <button type="button" data-ff-sound-retry>Retry saving sound</button>
    </div>`;
}

function controlsHtml(dial?: SafeHtml): SafeHtml {
  return html`
    <div class="ff-topline">
      <div role="group" aria-label="Timer phase" class="ff-phases">
        <button type="button" data-ff-phase="focus">Focus</button>
        <button type="button" data-ff-phase="break">Break</button>
      </div>
      <span class="ff-end" data-ff-end></span>
      ${!dial && html`<button type="button" class="ff-open-room" data-ff-room aria-haspopup="dialog">${icon('fullscreen', 15)} Focus room</button>`}
    </div>
    <div class="ff-time-row">
      ${dial ?? html`<span role="timer" class="ff-clock" data-ff-clock></span>`}
      <div class="ff-actions">
        <button type="button" class="ff-action" data-ff-toggle>Start</button>
        <button type="button" aria-label="Reset timer" data-ff-reset>Reset</button>
      </div>
    </div>
    <div class="ff-schedule">
      <div role="group" class="ff-presets" aria-label="Focus duration">
        ${PRESETS.focus.map((minutes) => html`
          <button type="button" data-pomo-min="${minutes}" title="Focus for ${minutes} minutes">${minutes}m</button>
        `)}
      </div>
      ${!dial && settingsHtml()}
    </div>
    <p class="ff-save-error" data-ff-retry role="status" hidden>Timer finished. Check access to your local data and free space, then retry.</p>
    ${!dial && soundHtml()}`;
}

function weekHtml(settings: FocusSessions): SafeHtml {
  const week = focusWeek(settings);
  const total = week.reduce((sum, day) => sum + day.value, 0);
  const max = Math.max(1, ...week.map((day) => day.value));
  const today = settings.days[localYmd()] ?? { minutes: 0, count: 0 };
  const goal = settings.dailyTarget;
  return html`
    <div class="ff-today">
      <span>Today <strong>${today.minutes}${goal ? ` / ${goal}` : ''} min</strong></span>
      <span>${today.count} session${today.count === 1 ? '' : 's'}</span>
    </div>
    ${goal > 0 && html`<progress class="ff-progress" aria-label="Daily focus goal in minutes" max="${goal}"
      value="${Math.min(goal, today.minutes)}" aria-valuetext="${today.minutes} of ${goal} minutes"></progress>`}
    <figure class="ff-week">
      <figcaption><span>Last 7 days</span><strong>${total} min</strong></figcaption>
      <ol aria-label="Completed focus minutes by day">
        ${week.map(({ ymd, day, value }) => html`
          <li title="${ymd} · ${value} min" aria-label="${ymd}, ${value} minute${value === 1 ? '' : 's'}">
            <div class="ff-bar" aria-hidden="true"><progress value="${value}" max="${max}"></progress></div>
            <span class="ff-bar-value">${value}</span><span>${day}</span>
          </li>`)}
      </ol>
    </figure>
    ${settings.undated && html`<span>Earlier focus time without a date · ${settings.undated.minutes} min
      (${settings.undated.count} session${settings.undated.count === 1 ? '' : 's'})</span>`}`;
}

let run: FocusRun = idleTimer();
let settings: FocusSessions;
let toast: Toast;
let installed = false;
let wakeup: number | undefined;
let savingCompletion = false;
let retryCompletion = false;
let dayAtPaint = '';
let localVolume: number | undefined;
let volumeUnsaved = false;
let localSound: FocusTrack | undefined;
let soundUnsaved = false;
let soundRequest = 0;
const refitStatus = new WeakMap<HTMLElement, () => void>();

const roomUpdates = new WeakMap<HTMLElement, (prefs: FocusSessions, current: FocusRun) => void>();
// Native draft review dismisses the room. Preserve only its edited settings
// in this window, without leaking unsubmitted values into the active clock.
const roomEdits = new Map<string, { version: string; value: string; checked: boolean }>();
let inputVersion = 0;

const roomStatus = () => document.querySelector<HTMLElement>('dialog.ff-room[open] [data-ff-message]');

function report(message: string, source = ''): void {
  const area = roomStatus();
  if (!area) return toast(message);
  area.dataset.source = source;
  area.textContent = message;
}

/** A successful retry can only retire its own notice. */
function clearNotice(source: string): void {
  const area = roomStatus();
  if (area?.dataset.source === source) area.textContent = '';
}

function silence(): void {
  soundRequest++;
  stopFocusSoundscape();
}

function paintPanel(panel: HTMLElement): void {
  const active = run.session;
  const playing = getFocusSoundscapeState().mode !== 'off';
  const end = panel.querySelector<HTMLElement>('[data-ff-end]')!;
  const toggle = panel.querySelector<HTMLButtonElement>('[data-ff-toggle]')!;
  panel.querySelectorAll<HTMLButtonElement>('[data-ff-phase]').forEach((button) => {
    button.disabled = !!active;
    button.setAttribute('aria-pressed', String(button.dataset.ffPhase === run.phase));
  });
  const phase = run.phase === 'focus' ? 'Focus' : 'Break';
  const duration = run.phase === 'focus' ? settings.focusMinutes : settings.breakMinutes;
  panel.querySelector('.ff-presets')!.setAttribute('aria-label', `${phase} duration`);
  panel.querySelectorAll<HTMLButtonElement>('[data-pomo-min]').forEach((button, index) => {
    const minutes = PRESETS[run.phase][index];
    button.dataset.pomoMin = String(minutes);
    button.textContent = `${minutes}m`;
    button.title = `${phase} for ${minutes} minutes`;
    button.disabled = !!active;
    button.setAttribute('aria-pressed', String(minutes === (active?.minutes ?? duration)));
  });
  panel.querySelector<HTMLElement>('[data-ff-clock]')!.setAttribute('aria-label', `${phase} time remaining`);
  end.textContent = active?.endsAt
    ? `Ends ${new Date(active.endsAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`
    : active ? 'Paused' : '';
  toggle.textContent = active?.endsAt ? 'Pause' : active ? 'Resume' : 'Start';
  if (retryCompletion) {
    toggle.textContent = 'Retry save';
    end.textContent = 'Finished';
  }
  panel.querySelector<HTMLElement>('[data-ff-retry]')!.hidden = !retryCompletion;
  const reset = panel.querySelector<HTMLButtonElement>('[data-ff-reset]')!;
  const disableReset = !active || retryCompletion;
  if (disableReset && reset === document.activeElement) toggle.focus({ preventScroll: true });
  reset.disabled = disableReset;
  const play = panel.querySelector<HTMLElement>('[data-ff-play]')!;
  const file = focusPlaylist.selected && focusPlaylist.current;
  play.textContent = playing ? file ? 'Pause' : 'Stop' : file && focusPlaylist.position ? 'Resume' : 'Play';
  play.setAttribute('aria-label', file ? `${play.textContent} local music` : playing ? 'Stop background sound' : 'Play background sound');
  const track = panel.querySelector<HTMLSelectElement>('[data-ff-track]')!;
  const option = track.querySelector<HTMLOptionElement>('option[value="local_file"]');
  if (focusPlaylist.current) {
    const choice = option ?? new Option('My music', 'local_file');
    if (!option) track.add(choice);
    choice.textContent = `My music · ${focusPlaylist.index + 1} of ${focusPlaylist.tracks.length}`;
  } else option?.remove();
  track.value = file ? 'local_file' : localSound ?? settings.sound;
  panel.querySelector<HTMLElement>('[data-ff-sound-error]')!.hidden = !soundUnsaved || !!file;
  const volume = panel.querySelector<HTMLInputElement>('[data-ff-vol]')!;
  volume.value = String(Math.round((localVolume ?? settings.volume) * 100));
  volume.setAttribute('aria-valuetext', `${volume.value}%`);
  panel.querySelector<HTMLElement>('[data-ff-volume-error]')!.hidden = !volumeUnsaved;
  const form = panel.querySelector<HTMLFormElement>('[data-ff-settings]')!;
  for (const key of ['focusMinutes', 'breakMinutes', 'dailyTarget'] as const) {
    const input = form.querySelector<HTMLInputElement>(`[name="${key}"]`)!;
    if (!input.dataset.dirty) input.value = String(settings[key]);
  }
  const stop = form.querySelector<HTMLInputElement>('[name=stopAtEnd]')!;
  if (!stop.dataset.dirty) stop.checked = settings.stopAtEnd;
  const updateRoom = roomUpdates.get(panel);
  if (updateRoom) updateRoom(settings, run);
  else setHtml(panel.querySelector<HTMLElement>('[data-ff-stats]')!, weekHtml(settings));
}

function paintTime(now: number): void {
  const left = millisecondsLeft(run, settings, now);
  const text = formatPomoClock(Math.ceil(left / 1000));
  const ring = document.querySelector('[data-ff-ring]');
  if (ring) {
    const total = (run.session?.minutes ?? (run.phase === 'focus' ? settings.focusMinutes : settings.breakMinutes)) * 60000;
    ring.setAttribute('stroke-dashoffset', String(100 - Math.min(100, 100 * left / total)));
  }
  for (const el of document.querySelectorAll<HTMLElement>('[data-ff-clock]')) {
    if (el.textContent !== text) el.textContent = text;
  }
  const playing = getFocusSoundscapeState().mode !== 'off';
  for (const host of document.querySelectorAll<HTMLElement>('[data-ff-status]')) {
    const button = host.querySelector('button')!;
    const phase = run.phase === 'focus' ? 'Focus' : 'Break';
    const prefix = run.session?.endsAt === null ? 'Paused' : phase;
    const sound = (localVolume ?? settings.volume) === 0 ? 'Sound muted' : 'Sound on';
    const next = retryCompletion ? `${phase} · Retry save` : run.session ? `${prefix} ${text}` : sound;
    if (button.textContent !== next) button.textContent = next;
    // Only refit for a width change, never on every tick. The shell owns the hidden property.
    const widthKey = retryCompletion ? next : run.session ? `${prefix}-${text.length}` : playing ? sound : 'idle';
    if (host.dataset.ffStatus !== widthKey) {
      host.dataset.ffStatus = widthKey;
      refitStatus.get(host)?.();
    }
  }
}

function schedule(): void {
  window.clearTimeout(wakeup);
  const now = Date.now();
  const date = new Date(now);
  if (dayAtPaint !== localYmd(date)) {
    refresh();
    return;
  }
  paintTime(now);
  if (run.session?.endsAt != null && !retryCompletion) {
    const left = millisecondsLeft(run, settings, now);
    if (left === 0) {
      if (!savingCompletion) void settle();
      return;
    }
    wakeup = window.setTimeout(schedule, left % 1000 || 1000);
    return;
  }
  // Even a paused clock needs its 7-day labels and totals to roll over at local midnight.
  date.setHours(24, 0, 0, 0);
  wakeup = window.setTimeout(schedule, Math.max(1, date.getTime() - now));
}

/** Leave Home editors and the user's place in the daily counts alone when a sprint finishes. */
function refreshActivityCharts(): void {
  if (!document.querySelector('[data-library-weekly-activity], [data-ff-heat]')) return;
  const activity = loadFocusProductivityState().dailyActivityByYmd;
  document.querySelectorAll<HTMLElement>('[data-library-weekly-activity]').forEach((host) => {
    setHtml(host, renderWeeklyActivityHtml(activity));
  });
  document.querySelectorAll<HTMLElement>('[data-ff-heat]').forEach((host) => {
    const wasOpen = host.querySelector<HTMLDetailsElement>('details')?.open;
    const focused = document.activeElement;
    const regions = ['[data-heat-scroll]', 'summary', '.q-heat-days-scroll'].map((selector) => {
      const el = host.querySelector<HTMLElement>(selector);
      return { selector, left: el?.scrollLeft, top: el?.scrollTop, active: !!el && el.contains(focused) };
    });
    setHtml(host, render365DayContributionHeatmapHtml(activity));
    if (wasOpen) host.querySelector('details')!.open = true;
    for (const { selector, left, top, active } of regions) {
      const region = host.querySelector<HTMLElement>(selector);
      if (!region) continue;
      if (left != null) region.scrollLeft = left;
      if (top != null) region.scrollTop = top;
      if (active) region.focus({ preventScroll: true });
    }
  });
}

function refresh(): void {
  const previous = run;
  const previousDays = settings?.days;
  run = loadFocusRun();
  settings = loadFocusSessions(loadHomeHubState, settings);
  if (!sameFocusRun(previous, run)) {
    retryCompletion = false;
    if (previous.session?.endsAt && previous.session.endsAt <= Date.now() && settings.stopAtEnd) silence();
  }
  if (previousDays && (dayAtPaint !== localYmd()
    || Object.keys(previousDays).length !== Object.keys(settings.days).length
    || Object.entries(settings.days).some(([date, day]) =>
      previousDays[date]?.count !== day.count || previousDays[date].priorActivityCount !== day.priorActivityCount))) {
    refreshActivityCharts();
  }
  const { mode } = getFocusSoundscapeState();
  if (mode !== 'off' && mode !== 'local_file' && mode !== (localSound ?? settings.sound)) silence();
  setFocusSoundscapeVolume(localVolume ?? settings.volume);
  dayAtPaint = localYmd();
  document.querySelectorAll<HTMLElement>('[data-ff-root]').forEach(paintPanel);
  document.querySelectorAll<HTMLElement>('[data-hub-card="parking"] .q-park-hint').forEach((hint) => {
    hint.textContent = run.phase === 'focus' && run.session?.endsAt
      ? 'Sprint running: park the thought and deal with it at the break.'
      : 'Park stray thoughts during a focus sprint, then clear them or turn them into to-dos.';
  });
  schedule();
}

type SaveSubject = 'timer' | 'duration' | 'settings' | 'sound choice' | 'volume';

async function locked(subject: SaveSubject, action: () => boolean | undefined, onFailure?: () => void): Promise<void> {
  // Acquiring the lock does not guarantee that the local write succeeded.
  // An outdated action that no longer applies makes no write at all.
  let saved: boolean | undefined;
  const accepted = await withFocusTimerWrite(() => { saved = action(); });
  if (!accepted || saved === false) {
    onFailure?.();
    // The shell already displays the storage error outside the modal.
    if (roomStatus()) report(`Could not save the ${subject}. ${accepted
      ? 'Check local storage access and free space, then try again.'
      : 'Check storage access and finish edits in other windows, then try again.'}`, subject);
  } else if (saved) clearNotice(subject);
  refresh();
}

async function settle(): Promise<void> {
  if (savingCompletion) return;
  const expired = run;
  // The audio graph belongs to this window. A stalled or denied writer must
  // never extend playback beyond the deadline this window just observed.
  if (run.session?.endsAt && run.session.endsAt <= Date.now() && settings.stopAtEnd) {
    silence();
    document.querySelectorAll<HTMLElement>('[data-ff-root]').forEach(paintPanel);
  }
  savingCompletion = true;
  const accepted = await withFocusTimerWrite(() => {
    const actual = loadFocusRun();
    if (!sameFocusRun(expired, actual)) return;
    const result = finishIfDue(actual, Date.now(), loadHomeHubState);
    retryCompletion = result.status === 'unsaved';
    if (result.status === 'completed') {
      report(result.phase === 'focus'
        ? `Completed ${result.minutes} minute${result.minutes === 1 ? '' : 's'} of focus. Start a break when ready.`
        : 'Break complete. Ready to focus again.');
    }
  });
  if (!accepted && sameFocusRun(expired, run)) retryCompletion = true;
  if (retryCompletion && roomStatus()) report('Timer finished. Check local storage access and free space, then retry saving.', 'timer');
  savingCompletion = false;
  refresh();
}

function changeTimer(action: 'toggle' | 'reset' | 'break' | 'focus', duration?: number): void {
  if (retryCompletion) {
    void settle();
    return;
  }
  const expected = run;
  void locked(duration ? 'duration' : 'timer', () => {
    const actual = loadFocusRun();
    if (!sameFocusRun(actual, expected)) return;
    const now = Date.now();
    if (actual.session?.endsAt && actual.session.endsAt <= now) return;
    const st = loadFocusSessions(loadHomeHubState, settings);
    if (action === 'toggle') return saveFocusRun(startOrPause(actual, st, now));
    if (action === 'reset') return saveFocusRun(idleTimer(actual.phase));
    if (actual.session) return;
    if (duration) {
      const key = action === 'focus' ? 'focusMinutes' : 'breakMinutes';
      return saveFocusPreferences({ [key]: duration });
    }
    if (action !== actual.phase) return saveFocusRun(idleTimer(action));
  });
}

function changePreferences(subject: SaveSubject, values: Partial<FocusPreferences>, onSaved: () => void, onFailure?: () => void): void {
  void locked(subject, () => {
    if (!saveFocusPreferences(values)) return false;
    onSaved();
    return true;
  }, onFailure);
}

let volumeChange = 0;
/** A failed preference write must never unmute playback or move the slider back. */
function persistVolume(value: number): void {
  const change = ++volumeChange;
  localVolume = value;
  volumeUnsaved = true;
  setFocusSoundscapeVolume(value);
  changePreferences('volume', { volume: value }, () => {
    if (change !== volumeChange || localVolume !== value) return;
    localVolume = undefined;
    volumeUnsaved = false;
  });
}

let soundChange = 0;
function persistSound(value: FocusTrack): void {
  const change = ++soundChange;
  localSound = value;
  soundUnsaved = false;
  changePreferences('sound choice', { sound: value }, () => {
    if (change === soundChange) localSound = undefined;
  }, () => {
    if (change === soundChange) soundUnsaved = true;
  });
  refresh();
}

function init(onToast: Toast): void {
  toast = onToast;
  if (installed) return;
  installed = true;
  onLocalStoreChange((key) => {
    if (key === FOCUS_PROD_KEY) refreshActivityCharts();
  });
  window.addEventListener('storage', (e) => {
    if (!e.key || e.key === FOCUS_RUN_KEY || e.key === FOCUS_SESSIONS_KEY || e.key === FOCUS_PREFERENCES_KEY) refresh();
    if (!e.key || e.key === FOCUS_PROD_KEY || e.key === FOCUS_GOAL_KEY) updateGoal();
    if (!e.key || e.key === FOCUS_PROD_KEY) refreshActivityCharts();
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refresh();
  });
  window.addEventListener('pageshow', refresh);
  window.addEventListener('pagehide', () => {
    window.clearTimeout(wakeup);
    silence();
  });
}

async function playSound(choice: PlaybackChoice): Promise<void> {
  const request = ++soundRequest;
  const transition = (failed: boolean) => {
    if (request !== soundRequest) return;
    if (failed) report(choice === 'local_file'
      ? 'This file could not play. Choose a supported audio file and try again.'
      : 'Sound could not start. Check audio access and try again.', 'playback');
    else clearNotice('playback');
    refresh();
  };
  const started = setFocusSoundscape(choice, transition);
  // Expose Pause or Stop immediately, including while a media decoder starts.
  refresh();
  transition(!await started);
}

async function launchRoom(trigger: HTMLButtonElement, onToast: Toast): Promise<void> {
  if (trigger.getAttribute('aria-busy') === 'true') return;
  trigger.setAttribute('aria-busy', 'true');
  try {
    const { openFocusRoom } = await import('./focus_room');
    // A pending desktop close can open a review while this chunk loads.
    if (!trigger.isConnected || document.querySelector('.qiqqa-modal-backdrop, dialog[open]')) return;
    openFocusRoom({
      trigger, controlsHtml, settings: settingsHtml(), sound: soundHtml(), report,
      silence, playLocal: () => void playSound('local_file'), refresh,
      bind: (dialog, repaint) => {
        roomUpdates.set(dialog, repaint);
        bindPanel(dialog, onToast);
      },
    });
  } catch {
    onToast('Focus room could not open. Your regular timer is still available.');
  } finally {
    trigger.removeAttribute('aria-busy');
  }
}

function bindPanel(panel: HTMLElement, onToast: Toast): void {
  init(onToast);
  panel.dataset.ffRoot = '';
  const trigger = panel.querySelector<HTMLButtonElement>('[data-ff-room]');
  trigger?.addEventListener('click', () => void launchRoom(trigger, onToast));
  panel.querySelector('[data-ff-toggle]')!.addEventListener('click', () => changeTimer('toggle'));
  panel.querySelector('[data-ff-reset]')!.addEventListener('click', () => changeTimer('reset'));
  panel.querySelectorAll<HTMLButtonElement>('[data-ff-phase]').forEach((button) => {
    button.addEventListener('click', () => changeTimer(button.dataset.ffPhase === 'break' ? 'break' : 'focus'));
  });
  panel.querySelectorAll<HTMLButtonElement>('[data-pomo-min]').forEach((button) => {
    button.addEventListener('click', () => changeTimer(run.phase, Number(button.dataset.pomoMin)));
  });
  bindGoal(panel);
  const form = panel.querySelector<HTMLFormElement>('[data-ff-settings]')!;
  const inRoom = roomUpdates.has(panel);
  if (inRoom && roomEdits.size) {
    for (const input of form.querySelectorAll('input')) {
      const draft = roomEdits.get(input.name);
      if (!draft) continue;
      input.dataset.dirty = draft.version;
      input.value = draft.value;
      input.checked = draft.checked;
    }
    form.closest('details')!.open = true;
  }
  form.addEventListener('input', (event) => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement)) return;
    const version = input.dataset.dirty = String(++inputVersion);
    if (inRoom) roomEdits.set(input.name, { version, value: input.value, checked: input.checked });
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    // A second window may have changed unrelated settings while this form was open.
    const edits: Partial<FocusPreferences> = {};
    const dirty = [...form.querySelectorAll<HTMLInputElement>('input[data-dirty]')]
      .map((input) => ({ input, version: input.dataset.dirty }));
    const origin = document.activeElement;
    for (const { input } of dirty) {
      const key = input.name;
      if (key === 'stopAtEnd') edits.stopAtEnd = input.checked;
      else if (key === 'focusMinutes' || key === 'breakMinutes' || key === 'dailyTarget') edits[key] = input.valueAsNumber;
    }
    changePreferences('settings', edits, () => {
      // Waiting on a different window can outlast the next keystroke.
      // Clear only submitted versions and leave newer settings visible.
      const visible = inRoom ? document.querySelector<HTMLFormElement>('dialog.ff-room[open] [data-ff-settings]') : form;
      for (const { input, version } of dirty) {
        if (inRoom && roomEdits.get(input.name)?.version === version) roomEdits.delete(input.name);
        const current = visible?.elements.namedItem(input.name);
        if (current instanceof HTMLInputElement && current.dataset.dirty === version) delete current.dataset.dirty;
      }
      if (!form.isConnected || form.querySelector('input[data-dirty]')) return;
      const details = form.closest('details')!;
      const focused = document.activeElement;
      if (focused !== origin && form.contains(focused)) return;
      const returnFocus = details.contains(focused);
      details.open = false;
      if (returnFocus) details.querySelector('summary')?.focus({ preventScroll: true });
    });
  });
  const track = panel.querySelector<HTMLSelectElement>('[data-ff-track]')!;
  const volume = panel.querySelector<HTMLInputElement>('[data-ff-vol]')!;
  track.addEventListener('change', () => {
    silence();
    focusPlaylist.selected = track.value === 'local_file' && !!focusPlaylist.current;
    if (focusPlaylist.selected) refresh();
    else persistSound(track.value as FocusTrack);
  });
  panel.querySelector('[data-ff-sound-retry]')!.addEventListener('click', () => {
    if (localSound !== undefined) persistSound(localSound);
    track.focus();
  });
  panel.querySelector('[data-ff-play]')!.addEventListener('click', () => {
    if (getFocusSoundscapeState().mode !== 'off') {
      silence();
      refresh();
    } else void playSound(track.value as PlaybackChoice);
  });
  volume.addEventListener('input', () => {
    localVolume = Number(volume.value) / 100;
    setFocusSoundscapeVolume(localVolume);
    volume.setAttribute('aria-valuetext', `${volume.value}%`);
  });
  volume.addEventListener('change', () => persistVolume(Number(volume.value) / 100));
  panel.querySelector('[data-ff-volume-retry]')!.addEventListener('click', () => {
    if (localVolume !== undefined) persistVolume(localVolume);
  });
  refresh();
  if (!panel.isConnected) {
    // A dashboard can build its column off-screen and attach the finished tree afterwards.
    paintPanel(panel);
    panel.querySelector<HTMLElement>('[data-ff-clock]')!.textContent =
      formatPomoClock(Math.ceil(millisecondsLeft(run, settings, Date.now()) / 1000));
  }
}

export function mountFocusPanel(host: HTMLElement, onToast: Toast): void {
  setHtml(host, html`<section class="ff-panel" aria-label="Focus timer">
    <h3 class="ff-heading">${icon('timer', 17)} Focus session</h3>
    ${goalHtml()}
    <div class="ff-controls">${controlsHtml()}</div>
    <div class="ff-stats" data-ff-stats></div>
  </section>`);
  bindPanel(host.querySelector<HTMLElement>('.ff-panel')!, onToast);
}

/** The classic quote card keeps its goal and weekly figures beside the clock on wide layouts. */
export function mountHomeFocus(card: HTMLElement, onToast: Toast): void {
  setHtml(card.querySelector('[data-ff-home-summary]')!, html`${goalHtml()}<div class="ff-stats" data-ff-stats></div>`);
  setHtml(card.querySelector('.ff-controls')!, controlsHtml());
  for (const [part, id] of Object.entries({
    goal: 'sp-sprint-intention', clock: 'sp-pomo-clock', toggle: 'sp-pomo-toggle',
    reset: 'sp-pomo-reset', vol: 'sp-sound-vol',
  })) card.querySelector<HTMLElement>(`[data-ff-${part}]`)!.id = id;
  bindPanel(card, onToast);
}

export function mountFocusStatus(host: HTMLElement, onToast: Toast, onOpen: () => void, onResize?: () => void): void {
  init(onToast);
  if (onResize) refitStatus.set(host, onResize);
  setHtml(host, html`<button type="button" class="ff-status-button" title="Open focus timer and music"></button>`);
  host.dataset.ffStatus = '';
  host.querySelector('button')!.addEventListener('click', onOpen);
  refresh();
}
