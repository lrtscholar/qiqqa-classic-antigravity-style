// One close listener per window. Saving or clearing one editor must never
// remove protection for another editor. Draft text stays in memory.
import { guardNativeClose } from './native_close';
import { html, setHtml } from './html_util';
import { reportLocalStoreProblem } from './local_store';
import { openStudioModal } from './ui_modal';

const labels = {
  todo: 'Research task', park: 'Parked thought',
  goal: 'Focus sprint goal', scratchpad: 'Quick research scratchpad',
  toolbar: 'Knowledge Quick Capture',
} as const;
type DraftKey = keyof typeof labels | `split-${string}` | 'brainstorm'
  | `home-${'park' | 'todo'}-${number}` | `card-${number}` | `step-${number}`;
function draftLabel(key: DraftKey): string {
  if (key.startsWith('home-')) return key.startsWith('home-park-') ? 'Unsaved parked thought' : 'Unsaved research task';
  if (key.startsWith('card-')) return 'Flashcard draft';
  if (key.startsWith('step-')) return 'Checklist step';
  if (key === 'brainstorm') return 'Brainstorm board';
  if (key.startsWith('split-')) return 'Split Studio note';
  return labels[key as keyof typeof labels];
}
interface Draft {
  text: string;
  /** A submitted save already in progress cannot safely be cancelled. */
  saving?: boolean;
  discard: () => void;
}

const drafts = new Map<DraftKey, Draft>();
let unlisten: (() => void) | undefined;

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
  const homeOnly = [...drafts.keys()].every((key) => key === 'todo' || key === 'park' || key.startsWith('home-'));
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

export function protectDraft(key: DraftKey, draft: Draft | undefined): void {
  if (draft) drafts.set(key, draft);
  else drafts.delete(key);
  if (typeof window === 'undefined') return;
  if (drafts.size) {
    window.addEventListener('beforeunload', guard);
    unlisten ??= guardNativeClose(() => drafts.size > 0, reviewBeforeClose);
  } else {
    window.removeEventListener('beforeunload', guard);
    unlisten?.();
    unlisten = undefined;
  }
}
