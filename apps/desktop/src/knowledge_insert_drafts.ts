// In-memory versions for additions that must not mutate a displayed suite
// while a writer is queued. A submission can outlive its editor and tab.
import { protectDraft } from './focus_draft_guard';
import { html, setHtml } from './html_util';
import { reportLocalStoreProblem } from './local_store';

type Kind = 'step' | 'card';
interface Addition {
  key: string;
  token: `${Kind}-${number}`;
  summary: string;
  saving: boolean;
  failed: boolean;
  write: () => Promise<boolean>;
  clear: () => void;
  confirmed: () => void;
}

let version = 0;
const pending = new Set<Addition>();
let refreshRecovery: (() => void) | undefined;

export function hasStepDraft(dbId: string, rowId: string): boolean {
  const key = JSON.stringify([dbId, rowId]);
  return [...pending].some((entry) => entry.key === key && entry.token.startsWith('step-'));
}

function forget(entry: Addition) {
  pending.delete(entry);
  protectDraft(entry.token, undefined);
  entry.clear();
  refreshRecovery?.();
}

function protect(entry: Addition) {
  pending.add(entry);
  protectDraft(entry.token, { text: entry.summary, saving: entry.saving, discard: () => forget(entry) });
}

async function commit(entry: Addition) {
  if (!pending.has(entry) || entry.saving) return;
  entry.saving = true;
  protect(entry);
  refreshRecovery?.();
  let saved = false;
  try {
    saved = await entry.write();
  } catch {
    reportLocalStoreProblem('Could not confirm this addition. Check Knowledge before retrying.');
  }
  entry.saving = false;
  if (saved) {
    forget(entry);
    entry.confirmed();
  } else {
    entry.failed = true;
    protect(entry);
    refreshRecovery?.();
  }
}

/** Each form owns one editable version. Submitted versions belong to the
 * recovery list until acknowledged or explicitly discarded. */
export function additionForms<T>(kind: Kind) {
  const drafts = new Map<string, Addition & { value: T }>();
  return function bind(key: string, form: {
    reset: () => void;
    populate: (value: T) => void;
    summarize: (value: T) => string;
    save: (value: T) => Promise<boolean>;
    confirmed: () => void;
  }) {
    const connect = (entry: Addition & { value: T }) => {
      entry.clear = () => {
        if (drafts.get(key) !== entry) return;
        drafts.delete(key);
        form.reset();
      };
      entry.write = () => form.save(entry.value);
      entry.confirmed = form.confirmed;
    };
    const existing = drafts.get(key);
    if (existing) {
      connect(existing);
      form.populate(existing.value);
    }
    const edit = (value: T | undefined) => {
      const previous = drafts.get(key);
      // Keep the close listener active between keystrokes. Only a submitted
      // version needs to be separated from subsequent input.
      if (previous && !previous.saving && !previous.failed && value !== undefined) {
        previous.value = value;
        previous.summary = form.summarize(value);
        protect(previous);
        return;
      }
      drafts.delete(key);
      if (previous && !previous.saving && !previous.failed) forget(previous);
      if (value === undefined) return;
      const entry: Addition & { value: T } = {
        key, token: `${kind}-${++version}`, value, summary: form.summarize(value),
        saving: false, failed: false, clear: form.reset, write: () => form.save(value), confirmed: form.confirmed,
      };
      connect(entry);
      drafts.set(key, entry);
      protect(entry);
    };
    return {
      edit,
      value: () => drafts.get(key)?.value,
      save: () => {
        const current = drafts.get(key);
        if (current) return commit(current);
      },
      discard: () => {
        const current = drafts.get(key);
        if (current && !current.saving) forget(current);
      },
    };
  };
}

export function bindAdditionRecovery(container: HTMLElement): void {
  const host = container.querySelector<HTMLElement>('#fks-addition-recovery')!;
  refreshRecovery = () => {
    if (!host.isConnected) return;
    const failed = [...pending].filter((entry) => entry.failed);
    host.hidden = !failed.length;
    setHtml(host, html`${failed.map((entry) => html`<section>
      <label>${entry.token.startsWith('step-') ? 'Unsaved checklist step' : 'Unsaved flashcard'}
        <textarea readonly rows="2">${entry.summary}</textarea>
      </label>
      <button class="fks-btn" data-addition-retry ${entry.saving && html`disabled`}>Retry save</button>
      <button class="fks-btn" data-addition-discard ${entry.saving && html`disabled`}>Discard</button>
    </section>`)}`);
    host.querySelectorAll('section').forEach((row, index) => {
      const entry = failed[index];
      row.querySelector('[data-addition-retry]')?.addEventListener('click', () => void commit(entry));
      row.querySelector('[data-addition-discard]')?.addEventListener('click', () => {
        if (!entry.saving) forget(entry);
      });
    });
  };
  refreshRecovery();
}
