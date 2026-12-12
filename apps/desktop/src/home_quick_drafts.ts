// Home's task and parking inputs share the Home lists throughout this window.
// They are short-lived drafts. They must never enter a library, backup or
// sync stream until the user explicitly adds them.
import { protectDraft } from './focus_draft_guard';
import { html, setHtml } from './html_util';
import { reportLocalStoreProblem } from './local_store';

type Kind = 'todo' | 'park';
interface Draft {
  text: string;
  priority: 'high' | 'medium' | 'low';
  milestone: string;
  version: number;
}

interface LiveInput {
  input: HTMLInputElement;
  afterSave: () => void;
  add: HTMLButtonElement;
  priority: HTMLSelectElement | null;
  milestone: HTMLSelectElement | null;
  refresh: () => void;
}

const drafts = new Map<Kind, Draft>();
let version = 0;
const saving = new Map<Kind, Draft>();
const rejected = { todo: new Set<Draft>(), park: new Set<Draft>() };
const mounted = new Map<Kind, LiveInput>();
function discard(kind: Kind) {
  drafts.delete(kind);
  const el = mounted.get(kind);
  if (!el) return;
  el.input.value = '';
  if (el.priority) el.priority.value = 'medium';
  if (el.milestone) el.milestone.value = 'Literature Review';
}

function protect(kind: Kind) {
  const draft = drafts.get(kind);
  const text = draft?.text ?? '';
  protectDraft(kind, draft && text.trim() && !rejected[kind].has(draft) && saving.get(kind) !== draft
    ? { text, discard: () => discard(kind) } : undefined);
}

function forget(kind: Kind, draft: Draft) {
  rejected[kind].delete(draft);
  if (drafts.get(kind) === draft) discard(kind);
  protectDraft(`home-${kind}-${draft.version}`, undefined);
  mounted.get(kind)?.refresh();
}

function options(kind: Kind, draft: Draft): string {
  return kind === 'todo' ? `${draft.priority} priority · ${draft.milestone}` : '';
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
  const recovery = host.querySelector<HTMLElement>(`#sp-${kind}-recovery`)!;
  const refresh = () => {
    const list = [...rejected[kind]];
    setHtml(recovery, html`${list.map((draft, index) => html`
      <div class="q-park-undo" data-home-failed="${index}">
        <span class="q-park-text">Unsaved · ${draft.text} ${options(kind, draft)}</span>
        <button class="aug-small-btn" data-home-retry>Retry save</button>
        <button class="aug-small-btn" data-home-discard>Discard</button>
      </div>`)}`);
    recovery.querySelectorAll<HTMLElement>('[data-home-failed]').forEach((row, index) => {
      const draft = list[index];
      const retry = row.querySelector<HTMLButtonElement>('[data-home-retry]')!;
      const remove = row.querySelector<HTMLButtonElement>('[data-home-discard]')!;
      retry.disabled = saving.has(kind);
      remove.disabled = saving.get(kind) === draft;
      retry.addEventListener('click', () => void save(draft));
      remove.addEventListener('click', () => {
        if (saving.get(kind) !== draft) forget(kind, draft);
        input.focus({ preventScroll: true });
      });
    });
  };
  const live = { input, add, priority, milestone, afterSave, refresh };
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
      version: ++version,
      text: input.value, priority: p === 'low' || p === 'high' ? p : 'medium',
      milestone: milestone?.value ?? 'Literature Review',
    });
    protect(kind);
  };
  input.addEventListener('input', capture);
  priority?.addEventListener('change', capture);
  milestone?.addEventListener('change', capture);
  const save = async (retry?: Draft) => {
    if (saving.has(kind) || mounted.get(kind) !== live) return;
    if (!retry && drafts.get(kind)?.text !== input.value) capture();
    const draft = retry ?? drafts.get(kind);
    if (!draft?.text.trim() || (retry && !rejected[kind].has(retry))) return;
    saving.set(kind, draft);
    const guard = (pending: boolean) => protectDraft(`home-${kind}-${draft.version}`, {
      saving: pending, text: [draft.text, options(kind, draft)].filter(Boolean).join('\n'), discard: () => forget(kind, draft),
    });
    guard(true);
    protect(kind);
    refresh();
    add.disabled = true;
    let ok = false;
    try {
      ok = await submit(draft);
    } catch {
      reportLocalStoreProblem('Could not confirm the Home save. Check the list before trying again.');
    } finally {
      saving.delete(kind);
      if (ok) forget(kind, draft);
      else {
        rejected[kind].add(draft);
        guard(false);
      }
      const current = mounted.get(kind);
      if (current) current.add.disabled = false;
      current?.refresh();
      protect(kind);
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
  refresh();
  add.addEventListener('click', () => void save());
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      void save();
    }
  });
}
