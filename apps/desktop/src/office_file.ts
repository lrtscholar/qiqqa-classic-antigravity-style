// A mounted Office editor can be older than the file on disk. Keep its own
// comparison base, even when several panes show the same document. Never use
// a fresh read as the base for text entered against an older view.
import { triggerBrowserDownload } from './bridge';
import { html, setHtml } from './html_util';
import { isLocalStoreLocked, preserveUnreadable, readLocal, reportLocalStoreProblem } from './local_store';
import { nativeSaveWarning } from './native_close';
import { setOfficeDraftPending, withOfficeLock, writeOfficeRaw, type OfficeWriter } from './office_store_lock';
import { buildStudioBundle, OFFICE_DRAFT_FORMAT } from './studio_vault_core';

type Model<T extends object> = {
  store: OfficeWriter;
  label: string;
  decode: (data: unknown, fallback: () => T) => T | null;
  merge: (base: T, draft: T, saved: T) => T | null;
  /** Preserve unrelated legacy sections during a targeted change. */
  encodeChange?: (raw: string, value: T) => string;
};

interface Editor<T extends object> {
  fallback: () => T;
  base: string;
  // undefined means the visible editor lacks changes present in storage.
  raw: string | null | undefined;
  value: T;
  draft?: { text: string; issue?: string };
}

const recovery = new Map<string, (host: HTMLElement) => void>();
const refresh = new WeakMap<HTMLElement, () => void>();

/** Bind recovery to the current pane, including after internal toolbar renders. */
export function mountOfficeRecovery(host: HTMLElement, store: OfficeWriter, redraw: () => void): void {
  const row = document.createElement('div');
  row.className = 'office-recovery';
  row.dataset.officeRecovery = store.key;
  row.setAttribute('role', 'alert');
  row.hidden = true;
  host.prepend(row);
  refresh.set(row, redraw);
  recovery.get(store.key)?.(row);
}

export class OfficeFile<T extends object> {
  private views = new WeakMap<T, Editor<T>>();
  private pending = new Set<Editor<T>>();
  private protect: () => void;
  private readonly model: Model<T>;

  constructor(model: Model<T>) {
    this.model = model;
    this.protect = nativeSaveWarning(
      `Open ${model.label} to review unsaved edits before closing.`, () => this.pending.size > 0,
    );
    recovery.set(model.store.key, (host) => this.renderRecovery(host));
  }

  private read(fallback: () => T, raw = readLocal(this.model.store.key, undefined, this.model.store.subject)): { raw: string | null; value: T | null } {
    const { key, subject } = this.model.store;
    if (isLocalStoreLocked(key)) return { raw, value: null };
    if (raw === null) return { raw, value: fallback() };
    try {
      const value = this.model.decode(JSON.parse(raw), fallback);
      if (value) return { raw, value };
    } catch {
      // Preserve the bytes below. A transfer must never replace them with samples.
    }
    preserveUnreadable(key, subject);
    return { raw, value: null };
  }

  open(fallback: () => T): T {
    const draft = this.pending.values().next().value;
    if (draft) return draft.value;
    const { raw, value } = this.read(fallback);
    const visible = value ?? fallback();
    this.views.set(visible, { value: visible, fallback, raw: value ? raw : undefined, base: JSON.stringify(visible) });
    return visible;
  }

  /** Apply an append or a rename to a private, current copy. Only expose
   * the result after the complete document has been read back successfully. */
  change<R>(fallback: () => T, update: (value: T) => R): Promise<R | null> {
    const { store } = this.model;
    return withOfficeLock<R | null>(store, () => {
      if (this.pending.size) return null;
      const { raw, value } = this.read(fallback);
      if (!value) return null;
      const before = JSON.stringify(value);
      const result = update(value);
      const changed = JSON.stringify(value);
      if (changed === before) return result;
      const next = raw && this.model.encodeChange ? this.model.encodeChange(raw, value) : changed;
      if (readLocal(store.key) !== raw || !writeOfficeRaw(store, next)) return null;
      return result;
    }, null);
  }

  /** Keep the newest keystroke in memory while an earlier save is queued.
   * Evaluated spreadsheets and imported documents can have a new identity. */
  save(value: T, previous: T = value): Promise<boolean> {
    const editor = this.views.get(previous);
    if (!editor) {
      reportLocalStoreProblem(`Open ${this.model.label} again before saving. This edit has no comparison copy.`);
      return Promise.resolve(false);
    }
    editor.value = value;
    this.views.set(value, editor);
    const draft = { text: JSON.stringify(value) };
    editor.draft = draft;
    this.pending.add(editor);
    setOfficeDraftPending(this.model.store, editor, true);
    this.protect();
    return this.saveDraft(editor, draft);
  }

  private async saveDraft(editor: Editor<T>, draft: { text: string; issue?: string }): Promise<boolean> {
    const { store, label, merge } = this.model;
    const failed = `Could not save your edits in ${label}.`;
    const issue = await withOfficeLock<string | null>(store, () => {
      if (editor.draft !== draft) return null;
      const raw = readLocal(store.key, undefined, store.subject);
      if (isLocalStoreLocked(store.key)) return failed;
      let next = draft.text;
      if (editor.raw !== raw) {
        const { value } = this.read(editor.fallback, raw);
        if (!value) return failed;
        const merged = raw !== null && merge(JSON.parse(editor.base), JSON.parse(draft.text), value);
        if (!merged) return `The saved copy in ${label} changed.`;
        next = JSON.stringify(merged);
      }
      if (raw !== next && (readLocal(store.key) !== raw || !writeOfficeRaw(store, next))) return failed;
      editor.base = draft.text;
      editor.raw = next === draft.text ? next : undefined;
      if (editor.draft === draft) this.forget(editor);
      return null;
    }, failed);
    if (issue && editor.draft === draft) {
      draft.issue = issue;
      reportLocalStoreProblem(`${issue} Review your unsaved draft in ${label}.`);
    }
    this.refreshRecovery();
    return !issue;
  }

  private forget(editor: Editor<T>): void {
    delete editor.draft;
    this.pending.delete(editor);
    setOfficeDraftPending(this.model.store, editor, false);
    this.protect();
  }

  private refreshRecovery(): void {
    if (typeof document === 'undefined') return;
    for (const host of document.querySelectorAll<HTMLElement>(`[data-office-recovery="${this.model.store.key}"]`)) {
      this.renderRecovery(host);
    }
  }

  private renderRecovery(host: HTMLElement): void {
    const failed = [...this.pending].filter((editor) => editor.draft?.issue);
    host.hidden = !failed.length;
    host.replaceChildren();
    for (const editor of failed) {
      const draft = editor.draft!;
      const row = document.createElement('div');
      setHtml(row, html`
        <span>${draft.issue} Your draft is only in this window. Reopen a download with Ctrl+Alt+B.</span>
        <button type="button" class="btn" data-office-retry>Retry save</button>
        <button type="button" class="btn" data-office-download>Download draft</button>
        <button type="button" class="btn" data-office-discard>Discard draft</button>
      `);
      row.querySelector('[data-office-retry]')!.addEventListener('click', () => {
        if (editor.draft !== draft) return;
        void this.save(editor.value);
        this.refreshRecovery();
      });
      row.querySelector('[data-office-download]')!.addEventListener('click', async () => {
        try {
          const bundle = await buildStudioBundle({ [this.model.store.key]: draft.text });
          const bytes = new TextEncoder().encode(JSON.stringify({ ...bundle, format: OFFICE_DRAFT_FORMAT }));
          triggerBrowserDownload(`${this.model.store.name}-draft.json`, bytes, 'application/json');
        } catch {
          reportLocalStoreProblem('Could not download the draft. Keep this window open and try again.');
        }
      });
      row.querySelector('[data-office-discard]')!.addEventListener('click', () => {
        if (editor.draft !== draft || !window.confirm('Discard these unsaved edits and reopen the saved copy?')) return;
        const { raw, value } = this.read(editor.fallback);
        if (!value) return;
        // Drop stale optional fields too. Treat restored names like __proto__
        // as own data, never as assignment to an inherited setter.
        for (const key of Object.keys(editor.value)) Reflect.deleteProperty(editor.value, key);
        Object.defineProperties(editor.value, Object.getOwnPropertyDescriptors(value));
        editor.raw = raw;
        editor.base = JSON.stringify(value);
        this.forget(editor);
        this.refreshRecovery();
        refresh.get(host)?.();
      });
      host.append(row);
    }
  }
}
