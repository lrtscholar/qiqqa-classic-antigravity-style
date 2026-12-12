// "Suite backups" section of the Vault & Backup dialog: lists the copies the desktop vault keeps in
// suite-backups/ (suites a save removed or replaced) and restores one on request.

import { desktopStep, isTauriRuntime } from './bridge';
import { html, setHtml } from './html_util';
import { protectClipRestore } from './clip_stack_restore';
import {
  applyBundleToStore,
  collectSuiteEntries,
  restoreSuiteEntries,
  sameSuiteEntries,
  respectCaptureOptOut,
  isSyncableSuiteKey,
  SUITE_REGISTRY,
  type KeyValueStore,
  type StudioSuitesBundle,
} from './studio_vault_core';

export interface SuiteBackupInfo {
  file_name: string;
  path: string;
  kind: 'removed' | 'overwritten' | string;
  saved_at_ms: number;
  keys: string[];
  error: string | null;
}

type Preview = Record<string, string> | undefined;

export function restorePreview(): Preview {
  try { return collectSuiteEntries(localStorage); }
  catch { return undefined; }
}

export function restoreConflict(before: Preview): string | undefined {
  const now = restorePreview();
  if (!before || !now) return 'Could not verify the current suites. Nothing was restored.';
  if (before.folio_clip_stack_v1 !== now.folio_clip_stack_v1) {
    return 'Clipboard Stack changed while the confirmation was open. Review the latest clips and select the backup again.';
  }
  if (!sameSuiteEntries(before, now)) {
    return 'Saved work changed while the confirmation was open. Check the latest edits and select the backup again.';
  }
}

type Preserve = (before: Record<string, string>, target: Record<string, string>) => Promise<boolean>;

export interface SuiteBackupsCtx {
  onToast: (msg: string) => void;
  /** Saves the restored suites to the vault; resolves false (already reported) on failure. */
  flush: (changedKeys: string[]) => Promise<boolean>;
  preserve?: Preserve;
  beginRestore: () => boolean;
  endRestore: () => void;
  rerender: () => void;
}

let pendingFile: string | null = null;
let pendingSuites: Preview;
let focusAfterRender: 'cancel' | { opener: string } | null = null;
let cached: { rows: SuiteBackupInfo[] | null; error: string | null; loading: boolean } = { rows: null, error: null, loading: false };

function preventRepeatedEnter(event: KeyboardEvent): void {
  if (event.key === 'Enter' && event.repeat) event.preventDefault();
}

function suiteLabel(key: string): string {
  return SUITE_REGISTRY.find((r) => r.key === key)?.label ?? key;
}

function kindLabel(kind: string): string {
  if (kind === 'before-restore') return 'Before restore on this device';
  return kind === 'removed' ? 'Removed by a save' : kind === 'overwritten' ? 'Replaced by a save' : kind;
}

export interface RestoreSuiteBackupDeps {
  /** Reads the backup bundle; rejects or returns `{ ok:false }` on failure. */
  read: (fileName: string) => Promise<{ ok: true; value: StudioSuitesBundle | null } | { ok: false; error: string }>;
  /** Saves the restored suites (with vault backups of what they replace); false when it failed. */
  flush: (changedKeys: string[]) => Promise<boolean>;
  preserve?: Preserve;
  store: KeyValueStore;
}

function readFromVault(fileName: string) {
  return desktopStep<StudioSuitesBundle>('read_suite_backup', { fileName }, 'read the suite backup', () => {});
}

/** Applies a backup's suites over the current ones, then saves; undoes everything on failure. */
export async function restoreSuiteBackup(
  fileName: string,
  deps: RestoreSuiteBackupDeps
): Promise<{ ok: true; count: number } | { ok: false; message: string }> {
  // Confirmation applies only to the versions the user could see then.
  // Compare the same snapshot inside the writer after the desktop read.
  let before: Record<string, string>;
  let read: Awaited<ReturnType<RestoreSuiteBackupDeps['read']>>;
  try {
    before = collectSuiteEntries(deps.store);
    read = await deps.read(fileName);
  } catch {
    return { ok: false, message: 'Could not read the backup or current suites. Nothing was restored.' };
  }
  if (!read.ok) return { ok: false, message: `Could not read the backup: ${read.error}` };
  const entries = read.value?.entries ?? {};
  const keys = Object.keys(entries);
  if (keys.length === 0) return { ok: false, message: 'That backup holds no suites.' };
  if (keys.some((key) => !isSyncableSuiteKey(key) || typeof entries[key] !== 'string')) {
    return { ok: false, message: 'That backup contains an invalid suite.' };
  }
  const target = respectCaptureOptOut(before, { ...before, ...entries });
  if (!target) return { ok: false, message: 'Cannot read the clipboard in this backup. Nothing was restored.' };
  const restored = Object.fromEntries(keys.map((key) => [key, target[key]]));
  return protectClipRestore(before, target, () => applySuiteBackup(deps, restored, before));
}

async function applySuiteBackup(
  deps: RestoreSuiteBackupDeps, entries: Record<string, string>, before: Record<string, string>,
): Promise<{ ok: true; count: number } | { ok: false; message: string }> {
  const keys = Object.keys(entries);
  if (!sameSuiteEntries(before, collectSuiteEntries(deps.store))) {
    return { ok: false, message: 'Saved work changed while preparing the restore. Check the latest changes before retrying.' };
  }
  try {
    const target = { ...before, ...entries };
    if (deps.preserve && !await deps.preserve(before, target)) throw new Error('Could not back up the current versions. Nothing was restored.');
  } catch {
    return { ok: false, message: 'Could not back up the current versions. Nothing was restored.' };
  }
  if (!sameSuiteEntries(before, collectSuiteEntries(deps.store))) {
    return { ok: false, message: 'Saved work changed while preparing the restore. Check the latest changes before retrying.' };
  }
  const applied = applyBundleToStore(deps.store, { entries }, 'merge');
  if (applied.error) {
    return {
      ok: false,
      message: `Restore stopped: ${applied.error}. ${applied.rollbackIncomplete ? 'Some suites could not be put back; export a backup now.' : 'Your current suites are unchanged.'}`,
    };
  }
  let flushed = false;
  try {
    flushed = await deps.flush(keys);
  } catch {
    // A rejected native save must also roll back only our own writes.
  }
  if (!flushed) {
    const back = restoreSuiteEntries(deps.store, before, { ...before, ...entries });
    return {
      ok: false,
      message: `Restore undone: the desktop vault did not save it. ${back ? 'Your current suites are unchanged.' : 'Some suites could not be put back; export a backup now.'}`,
    };
  }
  return { ok: true, count: keys.length };
}

/** The question shown before a restore: which suites, from when, and what happens to the current ones. */
export function restoreQuestion(info: Pick<SuiteBackupInfo, 'keys' | 'saved_at_ms' | 'kind'>): string {
  const when = info.saved_at_ms ? new Date(info.saved_at_ms).toLocaleString() : 'an unknown time';
  return `Restore ${info.keys.length} suite(s) from the backup saved ${when}: ${info.keys.map(suiteLabel).join('; ')}? Your current versions of these suites are replaced, and the desktop vault keeps a backup copy of them first. Restoring cannot turn clipboard capture on.`;
}

/** Renders the section into `host` (loads the list the first time). */
export function renderSuiteBackups(host: HTMLElement, ctx: SuiteBackupsCtx): void {
  if (!isTauriRuntime()) {
    host.hidden = true;
    return;
  }
  if (cached.rows === null && !cached.loading && cached.error === null) {
    cached.loading = true;
    void desktopStep<SuiteBackupInfo[]>('list_suite_backups', undefined, 'list the suite backups', () => {}).then((res) => {
      cached = res.ok ? { rows: res.value ?? [], error: null, loading: false } : { rows: null, error: res.error, loading: false };
      ctx.rerender();
    });
  }
  const rows = cached.rows ?? [];
  setHtml(
    host,
    html`<h3 class="svm-bk-title">Suite backups kept by the vault</h3>
      <p class="svm-bk-intro">
        Before a save removes or replaces a suite, the vault copies it into the <code>suite-backups</code> folder (the newest 50 of each kind, and every backup from the last 30 days, are kept).
      </p>
      ${cached.error ? html`<div role="alert" class="svm-bk-error">Could not list the backups: ${cached.error}</div>` : ''}
      ${cached.loading ? html`<p class="svm-bk-note">Loading…</p>` : ''}
      ${(() => {
        const p = pendingFile ? rows.find((r) => r.file_name === pendingFile) : undefined;
        return p
          ? html`<div role="alertdialog" aria-label="Confirm restore" aria-describedby="svm-bk-question" class="svm-bk-confirm">
              <p class="svm-bk-note" id="svm-bk-question">${restoreQuestion(p)}</p>
              <button class="aug-small-btn" data-svm-cancel="1">Cancel</button>
              <button class="aug-small-btn primary" data-svm-confirm="1">Restore now</button>
            </div>`
          : '';
      })()}
      ${!cached.loading && !cached.error && rows.length === 0 ? html`<p class="svm-bk-note">No suites have been removed or replaced.</p>` : ''}
      ${rows.length > 0
        ? html`<table class="studio-table svm-bk-table">
            <caption class="svm-bk-caption">${rows.length} backup file(s)</caption>
            <thead><tr><th scope="col" class="svm-bk-left">When</th><th scope="col" class="svm-bk-left">What</th><th scope="col" class="svm-bk-left">Suites</th><th scope="col"><span class="sr-only">Action</span></th></tr></thead>
            <tbody>
              ${rows.map(
                (r) => html`<tr>
                  <td title="${r.path}">${r.saved_at_ms ? new Date(r.saved_at_ms).toLocaleString() : r.file_name}</td>
                  <td>${kindLabel(r.kind)}</td>
                  <td>${r.error ? html`<span class="svm-bk-bad">Unreadable: ${r.error}</span>` : r.keys.map(suiteLabel).join('; ')}</td>
                  <td class="svm-bk-right">${r.error ? '' : html`<button class="aug-small-btn" data-svm-backup="${r.file_name}">${r.kind === 'removed' ? 'Restore removed suites' : 'Restore replaced suites'}</button>`}</td>
                </tr>`
              )}
            </tbody>
          </table>`
        : ''}`
  );
  host.querySelectorAll<HTMLButtonElement>('[data-svm-backup]').forEach((btn) => {
    btn.addEventListener('keydown', preventRepeatedEnter);
    btn.addEventListener('click', () => {
      pendingFile = btn.dataset.svmBackup ?? null;
      pendingSuites = restorePreview();
      focusAfterRender = 'cancel';
      ctx.rerender();
    });
  });
  host.querySelector<HTMLElement>('.svm-bk-confirm')?.addEventListener('keydown', preventRepeatedEnter);
  const cancel = host.querySelector<HTMLButtonElement>('[data-svm-cancel]');
  cancel?.addEventListener('click', () => {
    if (pendingFile) focusAfterRender = { opener: pendingFile };
    pendingFile = null;
    pendingSuites = undefined;
    ctx.rerender();
  });
  if (focusAfterRender) {
    const want = focusAfterRender;
    focusAfterRender = null;
    const el =
      want === 'cancel'
        ? cancel
        : Array.from(host.querySelectorAll<HTMLButtonElement>('[data-svm-backup]')).find((b) => b.dataset.svmBackup === want.opener);
    el?.focus();
  }
  host.querySelector<HTMLButtonElement>('[data-svm-confirm]')?.addEventListener('click', async (e) => {
    const file = pendingFile;
    if (!file || !ctx.beginRestore()) return;
    (e.currentTarget as HTMLButtonElement).textContent = 'Restoring…';
    const conflict = restoreConflict(pendingSuites);
    const res = conflict
      ? { ok: false as const, message: conflict }
      : await restoreSuiteBackup(file, { read: readFromVault, preserve: ctx.preserve, flush: ctx.flush, store: localStorage })
        .catch(() => ({ ok: false as const, message: 'Restore stopped. Review your saved work before retrying.' }));
    pendingFile = null;
    pendingSuites = undefined;
    if (!res.ok) {
      ctx.endRestore();
      focusAfterRender = { opener: file };
      ctx.onToast(res.message);
      ctx.rerender();
      return;
    }
    ctx.onToast(`Restored ${res.count} suite(s) from the backup — reloading…`);
    window.setTimeout(() => window.location.reload(), 300);
  });
}

/** Forget the cached list (after a save wrote a new backup, or for tests). */
export function invalidateSuiteBackups(): void {
  cached = { rows: null, error: null, loading: false };
  pendingFile = null;
  pendingSuites = undefined;
  focusAfterRender = null;
}
