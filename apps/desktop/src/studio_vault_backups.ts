// "Suite backups" section of the Vault & Backup dialog: lists the copies the desktop vault keeps in
// suite-backups/ (suites a save removed or replaced) and restores one on request.

import { desktopStep, isTauriRuntime } from './bridge';
import { html, setHtml } from './html_util';
import { applyBundleToStore, collectSuiteEntries, restoreSuiteEntries, SUITE_REGISTRY, type StudioSuitesBundle } from './studio_vault_core';

export interface SuiteBackupInfo {
  file_name: string;
  path: string;
  kind: 'removed' | 'overwritten' | string;
  saved_at_ms: number;
  keys: string[];
  error: string | null;
}

export interface SuiteBackupsCtx {
  onToast: (msg: string) => void;
  /** Saves the restored suites to the vault; resolves false (already reported) on failure. */
  flush: (changedKeys: string[]) => Promise<boolean>;
  rerender: () => void;
}

let cached: { rows: SuiteBackupInfo[] | null; error: string | null; loading: boolean } = { rows: null, error: null, loading: false };

function suiteLabel(key: string): string {
  return SUITE_REGISTRY.find((r) => r.key === key)?.label ?? key;
}

function kindLabel(kind: string): string {
  return kind === 'removed' ? 'Removed by a save' : kind === 'overwritten' ? 'Replaced by a save' : kind;
}

/** Applies a backup's suites over the current ones, then saves; undoes everything on failure. */
export async function restoreSuiteBackup(
  fileName: string,
  ctx: Pick<SuiteBackupsCtx, 'flush'>
): Promise<{ ok: true; count: number } | { ok: false; message: string }> {
  const read = await desktopStep<StudioSuitesBundle>('read_suite_backup', { fileName }, 'read the suite backup', () => {});
  if (!read.ok) return { ok: false, message: `Could not read the backup: ${read.error}` };
  const entries = read.value?.entries ?? {};
  const keys = Object.keys(entries);
  if (keys.length === 0) return { ok: false, message: 'That backup holds no suites.' };
  const before = collectSuiteEntries(localStorage);
  const applied = applyBundleToStore(localStorage, { entries }, 'merge');
  if (applied.error) {
    return {
      ok: false,
      message: `Restore stopped: ${applied.error}. ${applied.rollbackIncomplete ? 'Some suites could not be put back; export a backup now.' : 'Your current suites are unchanged.'}`,
    };
  }
  if (!(await ctx.flush(keys))) {
    const back = restoreSuiteEntries(localStorage, before);
    return {
      ok: false,
      message: `Restore undone: the desktop vault did not save it. ${back ? 'Your current suites are unchanged.' : 'Some suites could not be put back; export a backup now.'}`,
    };
  }
  return { ok: true, count: keys.length };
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
    html`<h3 style="font-size:13px;margin:12px 0 4px;">Suite backups kept by the vault</h3>
      <p style="margin:0 0 6px;font-size:12px;">
        Before a save removes or replaces a suite, the vault copies it into the <code>suite-backups</code> folder (the newest 50 of each kind are kept).
      </p>
      ${cached.error ? html`<div role="alert" style="color:var(--accent-danger);font-size:12.5px;">Could not list the backups: ${cached.error}</div>` : ''}
      ${cached.loading ? html`<p style="font-size:12px;">Loading…</p>` : ''}
      ${!cached.loading && !cached.error && rows.length === 0 ? html`<p style="font-size:12px;">No suites have been removed or replaced.</p>` : ''}
      ${rows.length > 0
        ? html`<table class="studio-table" style="width:100%;border-collapse:collapse;font-size:12px;">
            <caption style="text-align:left;font-weight:700;padding-bottom:4px;">${rows.length} backup file(s)</caption>
            <thead><tr><th scope="col" style="text-align:left;">When</th><th scope="col" style="text-align:left;">What</th><th scope="col" style="text-align:left;">Suites</th><th scope="col"><span class="sr-only">Action</span></th></tr></thead>
            <tbody>
              ${rows.map(
                (r) => html`<tr>
                  <td title="${r.path}">${r.saved_at_ms ? new Date(r.saved_at_ms).toLocaleString() : r.file_name}</td>
                  <td>${kindLabel(r.kind)}</td>
                  <td>${r.error ? html`<span style="color:var(--accent-danger);">Unreadable: ${r.error}</span>` : r.keys.map(suiteLabel).join('; ')}</td>
                  <td style="text-align:right;">${r.error ? '' : html`<button class="aug-small-btn" data-svm-backup="${r.file_name}">${r.kind === 'removed' ? 'Restore removed suites' : 'Restore replaced suites'}</button>`}</td>
                </tr>`
              )}
            </tbody>
          </table>`
        : ''}`
  );
  host.querySelectorAll<HTMLButtonElement>('[data-svm-backup]').forEach((btn) =>
    btn.addEventListener('click', async () => {
      const file = btn.dataset.svmBackup ?? '';
      btn.disabled = true;
      const res = await restoreSuiteBackup(file, ctx);
      if (!res.ok) {
        ctx.onToast(res.message);
        btn.disabled = false;
        return;
      }
      ctx.onToast(`Restored ${res.count} suite(s) from the backup — reloading…`);
      window.setTimeout(() => window.location.reload(), 300);
    })
  );
}

/** Forget the cached list (after a save wrote a new backup, or for tests). */
export function invalidateSuiteBackups(): void {
  cached = { rows: null, error: null, loading: false };
}
