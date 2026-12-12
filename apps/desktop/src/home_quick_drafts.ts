// Home's task and parking inputs share the Home lists throughout this window.
// They are short-lived drafts. They must never enter a library, backup or
// sync stream until the user explicitly adds them.
import { isTauriRuntime } from './bridge';
import { html, setHtml } from './html_util';
import { reportLocalStoreProblem } from './local_store';
import { openStudioModal } from './ui_modal';

type Kind = 'todo' | 'park';
interface Draft {
  text: string;
  priority: 'high' | 'medium' | 'low';
  milestone: string;
}

interface LiveInput {
  input: HTMLInputElement;
  afterSave: () => void;
  add: HTMLButtonElement;
  priority: HTMLSelectElement | null;
  milestone: HTMLSelectElement | null;
}

const drafts = new Map<Kind, Draft>();
const saving = new Set<Kind>();
const mounted = new Map<Kind, LiveInput>();
let unlisten: (() => void) | undefined;
let registering = false;

function hasText() {
  return !!(drafts.get('todo')?.text.trim() || drafts.get('park')?.text.trim() || saving.size);
}

function guard(e: BeforeUnloadEvent) {
  if (!hasText()) return;
  e.preventDefault();
  e.returnValue = true;
}

function discard(kind: Kind) {
  drafts.delete(kind);
  const el = mounted.get(kind);
  if (!el) return;
  el.input.value = '';
  if (el.priority) el.priority.value = 'medium';
  if (el.milestone) el.milestone.value = 'Literature Review';
}

function reviewBeforeClose() {
  if (document.querySelector('.qiqqa-modal-backdrop')) {
    reportLocalStoreProblem('Close the open dialog to review unsaved Home text before exiting.');
    return;
  }
  openStudioModal({
    id: 'home-unsaved-inputs', title: 'Unsaved text on Home', width: '500px',
    render: (body, dialog) => {
      const shown = [...drafts];
      setHtml(body, html`<p>Return to Classic Home to save this text. If its card is hidden, show it in Customize Home.</p>
        ${shown.map(([kind, d]) => d.text.trim() && html`<label>${kind === 'todo' ? 'Research task' : 'Parked thought'}
          <textarea readonly rows="3">${d.text}</textarea>
        </label>`)}
        <p><button class="aug-small-btn primary" data-keep>Keep editing</button>
        ${saving.size ? 'Waiting for a save. Try closing again after it finishes.'
          : html`<button class="aug-small-btn" data-discard>Discard unsaved Home text</button>`}</p>`);
      body.querySelector('[data-keep]')?.addEventListener('click', dialog.close);
      body.querySelector('[data-discard]')?.addEventListener('click', () => {
        if (saving.size || drafts.size !== shown.length || shown.some(([k, d]) => drafts.get(k) !== d)) {
          dialog.rerender();
          return;
        }
        for (const [kind] of shown) discard(kind);
        protect();
        dialog.close();
      });
    },
  });
}

async function protectDesktop() {
  if (unlisten || registering || !isTauriRuntime()) return;
  registering = true;
  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    if (!hasText()) return;
    const off = await getCurrentWindow().onCloseRequested((event) => {
      if (!hasText()) return;
      event.preventDefault();
      reviewBeforeClose();
    });
    if (hasText()) unlisten = off;
    else off();
  } catch {
    if (hasText()) reportLocalStoreProblem('Save your Home text before closing. Folio could not enable the desktop close warning.');
  } finally {
    registering = false;
  }
}

function protect() {
  if (hasText()) {
    window.addEventListener('beforeunload', guard);
    void protectDesktop();
  } else {
    window.removeEventListener('beforeunload', guard);
    unlisten?.();
    unlisten = undefined;
  }
}

/** An input or filter change creates a new version even when the user
 * retypes identical text. Only a committed version can be cleared. */
export function bindHomeDraft(
  host: HTMLElement,
  kind: Kind,
  submit: (draft: Draft) => Promise<boolean>,
  afterSave: () => void
) {
  const input = host.querySelector<HTMLInputElement>(`#sp-${kind}-in`);
  const add = host.querySelector<HTMLButtonElement>(`#sp-${kind}-add`);
  if (!input || !add) {
    mounted.delete(kind);
    return;
  }
  const priority = kind === 'todo' ? host.querySelector<HTMLSelectElement>('#sp-todo-prio') : null;
  const milestone = kind === 'todo' ? host.querySelector<HTMLSelectElement>('#sp-todo-ms') : null;
  const live = { input, add, priority, milestone, afterSave };
  mounted.set(kind, live);
  add.disabled = saving.has(kind);
  const existing = drafts.get(kind);
  if (existing) {
    input.value = existing.text;
    if (priority) priority.value = existing.priority;
    if (milestone) milestone.value = existing.milestone;
  }
  const capture = () => {
    if (mounted.get(kind) !== live) return;
    const p = priority?.value;
    drafts.set(kind, {
      text: input.value, priority: p === 'low' || p === 'high' ? p : 'medium',
      milestone: milestone?.value ?? 'Literature Review',
    });
    protect();
  };
  input.addEventListener('input', capture);
  priority?.addEventListener('change', capture);
  milestone?.addEventListener('change', capture);
  const save = async () => {
    if (saving.has(kind) || !input.value.trim() || mounted.get(kind) !== live) return;
    capture();
    const draft = drafts.get(kind)!;
    saving.add(kind);
    add.disabled = true;
    let ok = false;
    try {
      ok = await submit(draft);
      if (ok && drafts.get(kind) === draft) discard(kind);
    } catch {
      reportLocalStoreProblem('Could not confirm the Home save. Check the list before trying again.');
    } finally {
      saving.delete(kind);
      const current = mounted.get(kind);
      if (current) current.add.disabled = false;
      protect();
    }
    if (!ok) return;
    const current = mounted.get(kind);
    if (!current?.input.isConnected) return;
    const focused = document.activeElement;
    const refocus = focused === current.input || focused === current.add || focused === document.body;
    current.afterSave();
    if (refocus) window.requestAnimationFrame(() => {
      const field = mounted.get(kind)?.input;
      if (field?.isConnected && document.activeElement === document.body) field.focus({ preventScroll: true });
    });
  };
  add.addEventListener('click', () => void save());
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      void save();
    }
  });
}
