// One close listener per window. Saving or clearing one editor must never
// remove protection for another editor. Draft text stays in memory.
import { isTauriRuntime } from './bridge';
import { html, setHtml } from './html_util';
import { reportLocalStoreProblem } from './local_store';
import { openStudioModal } from './ui_modal';

const labels = {
  todo: 'Research task', park: 'Parked thought',
  goal: 'Focus sprint goal', scratchpad: 'Quick research scratchpad',
} as const;
type DraftKey = keyof typeof labels | `split-${string}` | 'brainstorm';
function draftLabel(key: DraftKey): string {
  if (key === 'brainstorm') return 'Brainstorm board';
  if (key.startsWith('split-')) return 'Split Studio note';
  return labels[key as keyof typeof labels];
}
interface Draft {
  text: string;
  /** A Home insertion already in progress cannot safely be cancelled. */
  saving?: boolean;
  discard: () => void;
}

const drafts = new Map<DraftKey, Draft>();
let unlisten: (() => void) | undefined;
let registering = false;

function guard(e: BeforeUnloadEvent) {
  if (!drafts.size) return;
  e.preventDefault();
  e.returnValue = true;
}

function reviewBeforeClose() {
  if (document.querySelector('.qiqqa-modal-backdrop')) {
    reportLocalStoreProblem('Close the open dialog to review unsaved text before exiting.');
    return;
  }
  const homeOnly = [...drafts.keys()].every((key) => key === 'todo' || key === 'park');
  openStudioModal({
    id: 'home-unsaved-inputs', title: homeOnly ? 'Unsaved text on Home' : 'Unsaved drafts', width: '500px',
    render: (body, dialog) => {
      if (!drafts.size) return dialog.close();
      const shown = [...drafts];
      const waiting = shown.some(([, d]) => d.saving);
      setHtml(body, html`<p>Keep editing to save your work. Return to the editor or copy the draft before closing.</p>
        ${shown.map(([key, d], index) => html`<div><label>${draftLabel(key)}
          <textarea readonly rows="3">${d.text}</textarea>
        </label>${d.text.length ? '' : 'The draft is empty. Discard to keep the saved text.'}
        ${!homeOnly && shown.length > 1 && !d.saving ? html`<button class="aug-small-btn" data-clear="${index}">Discard ${draftLabel(key)}</button>` : ''}</div>`)}
        <p><button class="aug-small-btn primary" data-keep>Keep editing</button>
        ${waiting ? 'Waiting for a save. Try closing again after it finishes.'
          : html`<button class="aug-small-btn" data-discard>${homeOnly ? 'Discard unsaved Home text' : 'Discard reviewed drafts'}</button>`}</p>`);
      body.querySelector('[data-keep]')?.addEventListener('click', dialog.close);
      const discard = (items: typeof shown) => {
        // The user reviewed these exact versions. Newer typing or a delayed
        // acknowledgement invalidates the decision, even for identical text.
        if (items.some(([key, draft]) => drafts.get(key) !== draft || draft.saving)) {
          dialog.rerender();
          return;
        }
        for (const [key, draft] of items) {
          draft.discard();
          protectDraft(key, undefined);
        }
        if (!drafts.size) dialog.close();
        else {
          dialog.rerender();
          body.querySelector<HTMLElement>('[data-keep]')?.focus();
        }
      };
      body.querySelectorAll<HTMLButtonElement>('[data-clear]').forEach((button) => {
        button.addEventListener('click', () => discard([shown[Number(button.dataset.clear)]]));
      });
      body.querySelector('[data-discard]')?.addEventListener('click', () => discard(shown));
    },
  });
}

async function protectDesktop() {
  if (unlisten || registering || !isTauriRuntime()) return;
  registering = true;
  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    if (!drafts.size) return;
    const off = await getCurrentWindow().onCloseRequested((event) => {
      if (!drafts.size) return;
      event.preventDefault();
      reviewBeforeClose();
    });
    if (drafts.size) unlisten = off;
    else off();
  } catch {
    if (drafts.size) reportLocalStoreProblem('Save your drafts before closing. Folio could not enable the desktop close warning.');
  } finally {
    registering = false;
  }
}

export function protectDraft(key: DraftKey, draft: Draft | undefined): void {
  if (draft) drafts.set(key, draft);
  else drafts.delete(key);
  if (typeof window === 'undefined') return;
  if (drafts.size) {
    window.addEventListener('beforeunload', guard);
    void protectDesktop();
  } else {
    window.removeEventListener('beforeunload', guard);
    unlisten?.();
    unlisten = undefined;
  }
}
