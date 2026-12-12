// Shared by the classic Home card, the research dashboard and the always-available status bar.
// Only one scheduler owns the deadline. Redrawing any of these views never restarts the clock.
import { localYmd } from './date_local';
import {
  FOCUS_LIMITS, FOCUS_RUN_KEY, FOCUS_SESSIONS_KEY, finishIfDue, focusWeek, idleTimer,
  loadFocusRun, loadFocusSessions, millisecondsLeft, sameFocusRun, saveFocusRun,
  saveFocusSessions, startOrPause, type FocusRun, type FocusSessions,
} from './focus_clock';
import {
  FOCUS_SOUNDS, getFocusSoundscapeState, setFocusSoundscape, setFocusSoundscapeVolume,
  stopFocusSoundscape, type FocusTrack,
} from './focus_soundscape';
import {
  FOCUS_PROD_KEY, loadFocusProductivityState, recordResearchActivityPulse,
  render365DayContributionHeatmapHtml, saveFocusProductivityState,
} from './focus_productivity';
import { html, setHtml, type SafeHtml } from './html_util';
import { icon } from './icons';
import { formatPomoClock } from './qiqqa_start_format';
import { loadHomeHubState } from './qiqqa_start_hub_state';

type Toast = (message: string) => void;
type FocusPreferences = Partial<Omit<FocusSessions, 'days'>>;
const PRESETS = { focus: [10, 25, 50], break: [5, 10, 15] } as const;

function goalHtml(): SafeHtml {
  return html`<label class="ff-goal">
    <span>Focus sprint goal</span>
    <input data-ff-goal aria-label="Focus sprint goal" type="text" placeholder="What will you finish?" />
    <span class="ff-save-error" data-ff-goal-error role="status" hidden>Goal not saved. Edit it to try again.</span>
  </label>`;
}

function controlsHtml(): SafeHtml {
  return html`
    <div class="ff-topline">
      <div role="group" aria-label="Timer phase" class="ff-phases">
        <button type="button" data-ff-phase="focus">Focus</button>
        <button type="button" data-ff-phase="break">Break</button>
      </div>
      <span class="ff-end" data-ff-end></span>
    </div>
    <div class="ff-time-row">
      <span role="timer" class="ff-clock" data-ff-clock></span>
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
      </details>
    </div>
    <p class="ff-save-error" data-ff-retry role="status" hidden>Timer finished. Free storage space and retry to save it.</p>
    <div class="ff-sound">
      <select aria-label="Background sound" data-ff-track>
        ${FOCUS_SOUNDS.map((track) => html`<option value="${track.id}">${track.label}</option>`)}
      </select>
      <button type="button" data-ff-play>Play</button>
      <input aria-label="Sound volume" data-ff-vol type="range" min="0" max="100" step="1" />
    </div>`;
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
    </figure>`;
}

let run: FocusRun = idleTimer();
let settings: FocusSessions;
let toast: Toast;
let installed = false;
let wakeup: number | undefined;
let savingCompletion = false;
let retryCompletion = false;
let dayAtPaint = '';
let unsavedGoal: string | undefined;
let soundRequest = 0;
const refitStatus = new WeakMap<HTMLElement, () => void>();

function showGoal(panel: HTMLElement, text: string, force = false) {
  const input = panel.querySelector<HTMLInputElement>('[data-ff-goal]')!;
  if (input.value !== text && (force || document.activeElement !== input)) input.value = text;
  panel.querySelector<HTMLElement>('[data-ff-goal-error]')!.hidden = unsavedGoal === undefined;
}

function updateGoal(text = unsavedGoal ?? loadFocusProductivityState().sprintIntention, force = false) {
  document.querySelectorAll<HTMLElement>('[data-ff-root]').forEach((panel) => showGoal(panel, text, force));
}

/** Called by article and project actions as well as both timer panels. */
export function setFocusGoal(goal: string): boolean {
  const st = loadFocusProductivityState();
  st.sprintIntention = goal;
  const saved = saveFocusProductivityState(st);
  unsavedGoal = saved ? undefined : goal;
  if (typeof document !== 'undefined') updateGoal(goal, true);
  return saved;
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
  panel.querySelector<HTMLButtonElement>('[data-ff-reset]')!.disabled = !active || retryCompletion;
  const play = panel.querySelector<HTMLElement>('[data-ff-play]')!;
  play.textContent = playing ? 'Stop' : 'Play';
  play.setAttribute('aria-label', playing ? 'Stop background sound' : 'Play background sound');
  const track = panel.querySelector<HTMLSelectElement>('[data-ff-track]')!;
  track.value = settings.sound;
  const volume = panel.querySelector<HTMLInputElement>('[data-ff-vol]')!;
  if (!volume.dataset.dragging) volume.value = String(Math.round(settings.volume * 100));
  volume.setAttribute('aria-valuetext', `${volume.value}%`);
  const form = panel.querySelector<HTMLFormElement>('[data-ff-settings]')!;
  for (const key of ['focusMinutes', 'breakMinutes', 'dailyTarget'] as const) {
    const input = form.querySelector<HTMLInputElement>(`[name="${key}"]`)!;
    if (!input.dataset.dirty) input.value = String(settings[key]);
  }
  const stop = form.querySelector<HTMLInputElement>('[name=stopAtEnd]')!;
  if (!stop.dataset.dirty) stop.checked = settings.stopAtEnd;
  setHtml(panel.querySelector<HTMLElement>('[data-ff-stats]')!, weekHtml(settings));
}

function paintTime(now: number): void {
  const text = formatPomoClock(Math.ceil(millisecondsLeft(run, settings, now) / 1000));
  for (const el of document.querySelectorAll<HTMLElement>('[data-ff-clock]')) {
    if (el.textContent !== text) el.textContent = text;
  }
  const playing = getFocusSoundscapeState().mode !== 'off';
  for (const host of document.querySelectorAll<HTMLElement>('[data-ff-status]')) {
    const button = host.querySelector('button')!;
    const phase = run.phase === 'focus' ? 'Focus' : 'Break';
    const prefix = run.session?.endsAt === null ? 'Paused' : phase;
    const sound = settings.volume === 0 ? 'Sound muted' : 'Sound on';
    const next = run.session ? `${prefix} ${text}` : sound;
    if (button.textContent !== next) button.textContent = next;
    // Only refit for a width change, never on every tick. The shell owns the hidden property.
    const widthKey = run.session ? `${prefix}-${text.length}` : playing ? sound : 'idle';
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
function refreshHeatmap(): void {
  document.querySelectorAll<HTMLElement>('[data-ff-heat]').forEach((host) => {
    const oldScroll = host.querySelector<HTMLElement>('[data-heat-scroll]');
    const left = oldScroll?.scrollLeft;
    const wasOpen = host.querySelector<HTMLDetailsElement>('details')?.open;
    const focused = document.activeElement;
    const target = focused && host.contains(focused)
      ? focused.closest('summary') ? 'summary' : '[data-heat-scroll]'
      : null;
    setHtml(host, render365DayContributionHeatmapHtml(loadFocusProductivityState().dailyActivityByYmd));
    if (wasOpen) host.querySelector('details')!.open = true;
    if (left != null) host.querySelector<HTMLElement>('[data-heat-scroll]')!.scrollLeft = left;
    if (target) host.querySelector<HTMLElement>(target)?.focus({ preventScroll: true });
  });
}

function refresh(): void {
  const previous = run;
  run = loadFocusRun();
  settings = loadFocusSessions(loadHomeHubState);
  if (!sameFocusRun(previous, run)) {
    retryCompletion = false;
    if (previous.session?.endsAt && previous.session.endsAt <= Date.now() && settings.stopAtEnd) silence();
    const finished = previous.phase === 'focus' && previous.session?.id;
    if (finished && Object.values(settings.days).some((day) => day.lastId === finished)) refreshHeatmap();
  }
  const { mode } = getFocusSoundscapeState();
  if (mode !== 'off' && mode !== settings.sound) silence();
  if (!document.querySelector('[data-ff-vol][data-dragging]')) setFocusSoundscapeVolume(settings.volume);
  dayAtPaint = localYmd();
  document.querySelectorAll<HTMLElement>('[data-ff-root]').forEach(paintPanel);
  document.querySelectorAll<HTMLElement>('[data-hub-card="parking"] .q-park-hint').forEach((hint) => {
    hint.textContent = run.phase === 'focus' && run.session?.endsAt
      ? 'Sprint running: park the thought and deal with it at the break.'
      : 'Park stray thoughts during a focus sprint, then clear them or turn them into to-dos.';
  });
  schedule();
}

// Web Locks serialize writes across windows. Older WebViews still re-read immediately before
// changing anything, and a replayed completion has the same id and the same deadline.
async function locked(action: () => void): Promise<void> {
  try {
    if (navigator.locks) await navigator.locks.request('folio-focus-timer', action);
    else action();
  } catch (error) {
    if (savingCompletion) retryCompletion = true;
    toast(`Could not update the timer. ${error instanceof Error ? error.message : String(error)}`);
  }
  refresh();
}

async function settle(): Promise<void> {
  savingCompletion = true;
  await locked(() => {
    const actual = loadFocusRun();
    const st = loadFocusSessions(loadHomeHubState);
    if (actual.session?.endsAt && actual.session.endsAt <= Date.now() && st.stopAtEnd) silence();
    const result = finishIfDue(actual, st, Date.now(), (date) => recordResearchActivityPulse(3, date));
    retryCompletion = result.status === 'unsaved';
    if (result.status === 'completed') {
      toast(result.phase === 'focus'
        ? `Completed ${result.minutes} minute${result.minutes === 1 ? '' : 's'} of focus. Start a break when ready.`
        : 'Break complete. Ready to focus again.');
    }
  });
  savingCompletion = false;
}

function changeTimer(action: 'toggle' | 'reset' | 'break' | 'focus', duration?: number): void {
  if (retryCompletion) {
    void settle();
    return;
  }
  const expected = run;
  void locked(() => {
    const actual = loadFocusRun();
    if (!sameFocusRun(actual, expected)) return;
    const now = Date.now();
    if (actual.session?.endsAt && actual.session.endsAt <= now) return;
    const st = loadFocusSessions(loadHomeHubState);
    if (action === 'toggle') saveFocusRun(startOrPause(actual, st, now));
    else if (action === 'reset') saveFocusRun(idleTimer(actual.phase));
    else if (!actual.session) {
      if (duration) {
        const key = action === 'focus' ? 'focusMinutes' : 'breakMinutes';
        if (!saveFocusSessions({ ...st, [key]: duration })) return;
      }
      if (action !== actual.phase) saveFocusRun(idleTimer(action));
    }
  });
}

function changePreferences(values: FocusPreferences, onSaved?: () => void): void {
  void locked(() => {
    const st = loadFocusSessions(loadHomeHubState);
    if (saveFocusSessions({ ...st, ...values })) onSaved?.();
  });
}

function init(onToast: Toast): void {
  toast = onToast;
  if (installed) return;
  installed = true;
  window.addEventListener('storage', (e) => {
    if (!e.key || e.key === FOCUS_RUN_KEY || e.key === FOCUS_SESSIONS_KEY) refresh();
    if (!e.key || e.key === FOCUS_PROD_KEY) updateGoal();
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

function bindPanel(panel: HTMLElement, onToast: Toast): void {
  init(onToast);
  panel.dataset.ffRoot = '';
  panel.querySelector('[data-ff-toggle]')!.addEventListener('click', () => changeTimer('toggle'));
  panel.querySelector('[data-ff-reset]')!.addEventListener('click', () => changeTimer('reset'));
  panel.querySelectorAll<HTMLButtonElement>('[data-ff-phase]').forEach((button) => {
    button.addEventListener('click', () => changeTimer(button.dataset.ffPhase === 'break' ? 'break' : 'focus'));
  });
  panel.querySelectorAll<HTMLButtonElement>('[data-pomo-min]').forEach((button) => {
    button.addEventListener('click', () => changeTimer(run.phase, Number(button.dataset.pomoMin)));
  });
  const goal = panel.querySelector<HTMLInputElement>('[data-ff-goal]')!;
  showGoal(panel, unsavedGoal ?? loadFocusProductivityState().sprintIntention);
  goal.addEventListener('input', () => setFocusGoal(goal.value));
  goal.addEventListener('blur', () => updateGoal());
  const form = panel.querySelector<HTMLFormElement>('[data-ff-settings]')!;
  form.addEventListener('input', (event) => {
    if (event.target instanceof HTMLInputElement) event.target.dataset.dirty = '1';
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    // A second window may have changed unrelated settings while this form was open.
    const edits: FocusPreferences = {};
    const dirty = form.querySelectorAll<HTMLInputElement>('input[data-dirty]');
    for (const input of dirty) {
      const key = input.name;
      if (key === 'stopAtEnd') edits.stopAtEnd = input.checked;
      else if (key === 'focusMinutes' || key === 'breakMinutes' || key === 'dailyTarget') edits[key] = input.valueAsNumber;
    }
    changePreferences(edits, () => {
      dirty.forEach((input) => { delete input.dataset.dirty; });
      const details = form.closest('details')!;
      details.open = false;
      details.querySelector('summary')?.focus();
    });
  });
  const track = panel.querySelector<HTMLSelectElement>('[data-ff-track]')!;
  const volume = panel.querySelector<HTMLInputElement>('[data-ff-vol]')!;
  track.addEventListener('change', () => {
    silence();
    changePreferences({ sound: track.value as FocusTrack });
  });
  panel.querySelector('[data-ff-play]')!.addEventListener('click', async () => {
    const request = ++soundRequest;
    const selected = getFocusSoundscapeState().mode !== 'off' ? 'off' : track.value as FocusTrack;
    const started = await setFocusSoundscape(selected);
    if (request !== soundRequest) return;
    if (!started) onToast('Sound could not start. Check audio access and try again.');
    refresh();
  });
  volume.addEventListener('input', () => {
    volume.dataset.dragging = '1';
    setFocusSoundscapeVolume(Number(volume.value) / 100);
    volume.setAttribute('aria-valuetext', `${volume.value}%`);
  });
  volume.addEventListener('change', () => {
    delete volume.dataset.dragging;
    changePreferences({ volume: Number(volume.value) / 100 });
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
