// Optional native dialog, loaded only on request. The Home controller owns
// all timer state, recovery, audio initiation, preferences and midnight rollover.
import { localYmd } from './date_local';
import type { FocusRun, FocusSessions } from './focus_clock';
import { goalHtml, setTaskGoal } from './focus_goal';
import { bindInsights, describeMinutes, insightFrame } from './focus_insights';
import { bindMusic, musicHtml, type MusicActions } from './focus_room_music';
import { SCENES, roomDial, roomLandscape } from './focus_scene';
import { getFocusSoundscapeState } from './focus_soundscape';
import { html, setHtml, type SafeHtml } from './html_util';
import { icon } from './icons';
import { loadHomeHubState } from './qiqqa_start_hub_state';

interface RoomControls extends MusicActions {
  trigger: HTMLButtonElement;
  controlsHtml: (dial: SafeHtml) => SafeHtml;
  settings: SafeHtml;
  sound: SafeHtml;
  bind: (element: HTMLDialogElement, repaint: (prefs: FocusSessions, run: FocusRun) => void) => void;
}

// These appearance choices last for this window, including closing and reopening the room.
let scene: typeof SCENES[number]['id'] = 'blue';
let quiet = false;
let keepGoal = false;

export function openTasks(todos = loadHomeHubState().todos) {
  // Count all IDs first. A completed duplicate also makes the source ambiguous.
  const counts = new Map<string, number>();
  for (const task of todos) counts.set(task.id, (counts.get(task.id) ?? 0) + 1);
  return todos.filter((task) => task.done === false && typeof task.id === 'string' && task.id.trim()
    && counts.get(task.id) === 1 && typeof task.text === 'string' && task.text.trim());
}

function bindTasks(dialog: HTMLDialogElement, report: MusicActions['report']) {
  const pick = dialog.querySelector<HTMLSelectElement>('[data-fr-tasks]')!;
  const apply = dialog.querySelector<HTMLButtonElement>('[data-fr-task]')!;
  const field = dialog.querySelector<HTMLInputElement>('[data-ff-goal]')!;
  const box = pick.closest<HTMLElement>('.fr-tasks')!;
  let tasks: ReturnType<typeof openTasks> = [];
  const update = (keep?: typeof tasks[number]) => {
    tasks = openTasks();
    box.hidden = !tasks.length;
    setHtml(pick, html`<option value="">From Home tasks…</option>
      ${tasks.map((t, i) => html`<option value="${i}">${t.text}</option>`)}`);
    pick.selectedIndex = tasks.findIndex((t) => t.id === keep?.id && t.text === keep.text) + 1;
    apply.disabled = pick.value === '';
  };
  update();
  pick.onchange = () => { apply.disabled = pick.value === ''; };
  apply.onclick = async () => {
    if (pick.value === '') return;
    const item = tasks[Number(pick.value)];
    const stillOpen = () => openTasks().some((t) => t.id === item.id && t.text === item.text);
    const result = item && stillOpen() ? await setTaskGoal(item.text, stillOpen) : 'stale';
    if (!dialog.open || result === 'superseded') return;
    const returnFocus = document.activeElement === apply;
    if (result === 'stale') {
      const selected = tasks[pick.selectedIndex - 1];
      update(selected !== item ? selected : undefined);
      report(box.hidden ? 'Home tasks changed. No open tasks are available.' : 'Home tasks changed. Choose an open task again.');
      if (returnFocus) (box.hidden ? field : pick).focus();
      return;
    }
    if (result === 'unsaved') return report('Could not save the goal. Check local storage access and try Set goal again.');
    report(result === 'saved' ? 'Sprint goal updated. Your Home task stays open.'
      : result === 'conflict' ? 'The saved goal changed. Check it before trying again.'
      : 'Review the goal above before replacing it.');
    if (returnFocus) field.focus();
  };
}

function frame(actions: RoomControls): SafeHtml {
  return html`<div class="fr-layout">
    <section class="fr-stage" aria-label="Timer and scenery">
      ${roomLandscape()}
      <header class="fr-header">
        <h2 id="fr-name">${icon('timer', 22)} Focus room</h2>
        <div class="fr-options">
          <label class="fr-scene-choice">${icon('palette', 16)}
            <select aria-label="Scenery" data-fr-scene>
              ${SCENES.map((s) => html`<option value="${s.id}">${s.label}</option>`)}
            </select>
          </label>
          <button type="button" data-fr-quiet aria-controls="fr-tools">${icon('dock_right', 16)}<span>Hide panel</span></button>
          <button type="button" data-fr-close title="Close focus room (Esc)" aria-label="Close focus room">${icon('close', 18)}</button>
        </div>
      </header>
      <div class="ff-controls fr-controls">
        ${actions.controlsHtml(roomDial())}
      </div>
      <div class="fr-bottom">
        <div class="fr-target">
          <div class="fr-split"><span>Today</span><strong data-fr-today></strong></div>
          <progress data-fr-progress aria-label="Today's completed focus minutes"></progress>
        </div>
        <button type="button" data-ff-goal-display hidden></button>
        <button type="button" data-fr-stop hidden>${icon('speaker', 16)}<span>Stop sound</span></button>
      </div>
    </section>
    <aside id="fr-tools" aria-label="Focus room tools" class="ff-controls fr-tools">
      <div class="fr-goal">
        ${goalHtml()}
        <label class="fr-keep"><input type="checkbox" data-fr-keep-goal /> Show goal beside the timer</label>
        <div class="fr-tasks">
          <select data-fr-tasks aria-label="Open Home task"></select>
          <button type="button" data-fr-task disabled>Set goal</button>
        </div>
        ${actions.settings}
      </div>
      ${musicHtml(actions.sound)}
      ${insightFrame()}
      <p class="fr-note fr-foot">Closing the room keeps your timer and sound running in Folio.</p>
    </aside>
  </div>
  <div data-ff-message role="status" aria-live="polite" aria-atomic="true"></div>`;
}

export function openFocusRoom(actions: RoomControls): void {
  const dialog = document.createElement('dialog');
  dialog.className = 'ff-room';
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-labelledby', 'fr-name');
  dialog.dataset.scene = scene;
  setHtml(dialog, frame(actions));
  const sceneChoice = dialog.querySelector<HTMLSelectElement>('[data-fr-scene]')!;
  sceneChoice.value = scene;
  sceneChoice.onchange = () => {
    scene = SCENES.find((s) => s.id === sceneChoice.value)?.id ?? 'blue';
    dialog.dataset.scene = scene;
  };
  const toggle = dialog.querySelector<HTMLButtonElement>('[data-fr-quiet]')!;
  const dock = dialog.querySelector<HTMLElement>('#fr-tools')!;
  const stop = dialog.querySelector<HTMLButtonElement>('[data-fr-stop]')!;
  const showPanel = () => {
    dock.hidden = quiet;
    dialog.dataset.quiet = String(quiet);
    toggle.setAttribute('aria-expanded', String(!quiet));
    toggle.querySelector('span')!.textContent = quiet ? 'Show panel' : 'Hide panel';
    stop.hidden = !quiet || getFocusSoundscapeState().mode === 'off';
  };
  toggle.onclick = () => {
    quiet = !quiet;
    showPanel();
    actions.refresh();
  };
  stop.onclick = () => {
    actions.silence();
    actions.refresh();
    toggle.focus();
  };
  dialog.querySelector<HTMLButtonElement>('[data-fr-close]')!.onclick = () => dialog.close();
  const pin = dialog.querySelector<HTMLInputElement>('[data-fr-keep-goal]')!;
  const goal = dialog.querySelector<HTMLInputElement>('[data-ff-goal]')!;
  const reminder = dialog.querySelector<HTMLButtonElement>('[data-ff-goal-display]')!;
  pin.checked = keepGoal;
  pin.onchange = () => {
    keepGoal = pin.checked;
    reminder.hidden = !keepGoal || !goal.value.trim();
  };
  reminder.onclick = () => {
    if (quiet) toggle.click();
    goal.focus();
  };
  bindTasks(dialog, actions.report);
  const renderHistory = bindInsights(dialog);
  const music = bindMusic(dialog, actions);
  const progress = dialog.querySelector<HTMLProgressElement>('[data-fr-progress]')!;
  const repaint = (prefs: FocusSessions, run: FocusRun) => {
    const minutes = prefs.days[localYmd()]?.minutes ?? 0;
    const text = describeMinutes(minutes);
    dialog.querySelector('[data-fr-today]')!.textContent = prefs.dailyTarget
      ? `${text} of ${describeMinutes(prefs.dailyTarget)}` : text;
    progress.hidden = !prefs.dailyTarget;
    if (prefs.dailyTarget) {
      progress.max = prefs.dailyTarget;
      progress.value = Math.min(minutes, prefs.dailyTarget);
      progress.setAttribute('aria-valuetext', `${minutes} of ${prefs.dailyTarget} minutes`);
    }
    const target = run.session?.minutes ?? (run.phase === 'focus' ? prefs.focusMinutes : prefs.breakMinutes);
    dialog.querySelector('[data-fr-duration]')!.textContent = `${target} minute${target === 1 ? '' : 's'}`;
    dialog.querySelector('[data-fr-phase]')!.textContent = run.phase === 'focus' ? 'Focus' : 'Break';
    showPanel();
    if (!quiet) renderHistory(prefs);
    music.paint();
  };
  const close = () => {
    music.dispose();
    dialog.remove();
    // Native close restores the previous element synchronously, then queues
    // this event. Recovery or another dialog may already own focus by now.
    if (document.activeElement !== document.body || document.querySelector('.qiqqa-modal-backdrop, dialog[open]')) return;
    if (actions.trigger.isConnected) actions.trigger.focus({ preventScroll: true });
    else document.querySelector<HTMLElement>('[data-ff-room], [data-ff-status] button')?.focus();
  };
  dialog.addEventListener('close', close, { once: true });
  try {
    showPanel();
    document.body.appendChild(dialog);
    dialog.showModal();
    actions.bind(dialog, repaint);
    dialog.querySelector<HTMLButtonElement>('[data-ff-toggle]')!.focus({ preventScroll: true });
  } catch (error) {
    close();
    throw error;
  }
}
