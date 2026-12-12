// The same local goal can appear on Home and in the research dashboard. Each editor
// remembers what it actually displayed, even when a storage event arrives during typing.
import { loadFocusText, saveFocusIntention, withFocusTextLock, type FocusTextWrite } from './focus_productivity';
import { html, type SafeHtml } from './html_util';
import { protectDraft } from './focus_draft_guard';

interface GoalDraft {
  base: string;
  text: string;
  status: 'saving' | 'unsaved' | 'conflict';
  reviewed?: string;
}

const displayed = new WeakMap<HTMLInputElement, string>();
let pending: GoalDraft | undefined;
let goalVersion = 0;

export function goalHtml(): SafeHtml {
  return html`<div class="ff-goal">
    <label>Focus sprint goal
      <input data-ff-goal aria-label="Focus sprint goal" type="text" placeholder="What will you finish?" />
    </label>
    <div data-ff-goal-error hidden>
      <p class="ff-save-error" role="status">Goal not saved. Retry or copy it before closing Folio.</p>
      <button type="button" data-ff-goal-retry>Retry saving goal</button>
    </div>
    <div data-ff-goal-conflict hidden>
      <p role="status">Another window changed the saved goal. Your draft is above.</p>
      <p>Saved goal</p>
      <p data-ff-goal-other></p>
      <div class="ff-goal-choices">
        <button type="button" data-ff-goal-both>Keep both</button>
        <button type="button" data-ff-goal-mine>Replace saved goal</button>
        <button type="button" data-ff-goal-saved>Use saved goal</button>
      </div>
    </div>
  </div>`;
}

function paintGoal(panel: HTMLElement, saved: string, force: boolean): void {
  const input = panel.querySelector<HTMLInputElement>('[data-ff-goal]')!;
  const focused = document.activeElement;
  const failed = panel.querySelector<HTMLElement>('[data-ff-goal-error]')!;
  const conflict = panel.querySelector<HTMLElement>('[data-ff-goal-conflict]')!;
  const restoreFocus = failed.contains(focused) || conflict.contains(focused);
  if (force || pending || focused !== input) {
    const text = pending?.text ?? saved;
    if (input.value !== text) input.value = text;
    displayed.set(input, pending?.base ?? saved);
  }
  const reminder = panel.querySelector<HTMLButtonElement>('[data-ff-goal-display]');
  if (reminder) {
    const text = input.value.trim();
    const runes = Array.from(text);
    reminder.textContent = runes.length > 96 ? runes.slice(0, 95).join('') + '…' : text;
    reminder.title = text;
    reminder.hidden = !text || !panel.querySelector<HTMLInputElement>('[data-fr-keep-goal]')?.checked;
  }
  failed.hidden = pending?.status !== 'unsaved';
  conflict.hidden = pending?.status !== 'conflict';
  if (!conflict.hidden) {
    panel.querySelector<HTMLElement>('[data-ff-goal-other]')!.textContent = pending?.reviewed || '(Empty goal)';
  }
  if (restoreFocus && failed.hidden && conflict.hidden) input.focus({ preventScroll: true });
}

/** A storage change may refresh a clean, unfocused input. Never silently rebase a live draft. */
export function updateGoal(saved = loadFocusText('sprintIntention'), force = false): void {
  document.querySelectorAll<HTMLElement>('[data-ff-root]').forEach((panel) => paintGoal(panel, saved, force));
}

async function submitGoal(base: string, text: string, expected = base, desired = text): Promise<boolean> {
  goalVersion++;
  const draft: GoalDraft = { base, text, status: 'saving' };
  pending = draft;
  protectDraft('goal', {
    text,
    discard: () => {
      if (pending !== draft) return;
      pending = undefined;
      updateGoal(loadFocusText('sprintIntention'), true);
    },
  });
  updateGoal(base, true);
  let saved = false;
  const finish = (result: FocusTextWrite) => {
    if (pending !== draft) return;
    if (result.status === 'saved') {
      saved = true;
      pending = undefined;
      protectDraft('goal', undefined);
      updateGoal(result.text, true);
    } else {
      draft.status = result.status;
      if (result.status === 'conflict') draft.reviewed = result.current;
      updateGoal(base, true);
    }
  };
  const ok = await withFocusTextLock('sprintIntention', () => {
    // Another keystroke can supersede this request while the previous tab still owns the lock.
    if (pending === draft) finish(saveFocusIntention(expected, desired));
  });
  if (!ok) finish({ status: 'unsaved' });
  return saved;
}

/** Article and project actions may replace a saved goal, never another unresolved draft. */
export async function setFocusGoal(goal: string): Promise<boolean> {
  if (pending) return false;
  return submitGoal(loadFocusText('sprintIntention'), goal);
}

type TaskGoalResult = FocusTextWrite['status'] | 'busy' | 'stale' | 'superseded';

/** A selected task is already saved on Home. Keep the existing goal visible
 * until the source and destination have both been checked under the goal lock.
 * A newer keystroke wins even if that edit has already finished saving. */
export async function setTaskGoal(text: string, stillOpen: () => boolean): Promise<TaskGoalResult> {
  if (pending) return 'busy';
  const version = ++goalVersion;
  const base = loadFocusText('sprintIntention');
  let result: FocusTextWrite['status'] | 'stale' = 'unsaved';
  await withFocusTextLock('sprintIntention', () => {
    if (version !== goalVersion) return;
    result = stillOpen() ? saveFocusIntention(base, text).status : 'stale';
    updateGoal(loadFocusText('sprintIntention'), true);
  });
  return version === goalVersion ? result : 'superseded';
}

export function bindGoal(panel: HTMLElement): void {
  const input = panel.querySelector<HTMLInputElement>('[data-ff-goal]')!;
  paintGoal(panel, loadFocusText('sprintIntention'), true);
  const edit = () => void submitGoal(displayed.get(input) ?? '', input.value);
  input.addEventListener('input', edit);
  input.addEventListener('blur', () => updateGoal());
  panel.querySelector('[data-ff-goal-retry]')!.addEventListener('click', edit);
  const resolve = (choice: 'mine' | 'saved' | 'both') => {
    if (pending?.status !== 'conflict' || pending.reviewed === undefined) return;
    const { base, text, reviewed } = pending;
    const desired = choice === 'both' ? [reviewed, text].filter(Boolean).join(' · ')
      : choice === 'mine' ? text : reviewed;
    void submitGoal(base, text, reviewed, desired);
  };
  panel.querySelector('[data-ff-goal-mine]')!.addEventListener('click', () => resolve('mine'));
  panel.querySelector('[data-ff-goal-saved]')!.addEventListener('click', () => resolve('saved'));
  panel.querySelector('[data-ff-goal-both]')!.addEventListener('click', () => resolve('both'));
}
