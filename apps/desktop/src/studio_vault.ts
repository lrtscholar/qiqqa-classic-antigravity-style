import { localYmd } from './date_local';
// v1.1.0 Unified Studio Vault glue: native hydration on boot, debounced autosave of every suite
// into the desktop vault (SQLite + portable `studio-suites.json`), and the single-file
// "Unified Studio Backup" export / restore dialog.

import { desktopStep, invokeDesktopOrThrow, isTauriRuntime, pickNativeSavePath, triggerBrowserDownload, type DocRecord } from './bridge';
import { shareBundle } from './bundle_archive';
import { backupBrowserPins } from './browser_library_store';
import {
  buildStudioBundle,
  commitSuiteRestore,
  sameSuiteEntries,
  collectSuiteEntries,
  isSyncableSuiteKey,
  libraryRestoreEntries,
  privateBackupEntries,
  sha256Hex,
  summarizeSuiteEntries,
  validateStudioBundle,
  type BackupScope,
  type StudioSuitesBundle,
} from './studio_vault_core';
import { escapeHtml, openStudioModal } from './ui_modal';
import { onLocalStoreChange, reportLocalStoreProblem } from './local_store';
import { SuiteVaultSync, waitForVaultWrites, type HydrationState } from './studio_vault_sync';
import { invalidateSuiteBackups, renderSuiteBackups, restoreConflict, restorePreview, restoreSuiteBackup } from './studio_vault_backups';
import { html, setHtml } from './html_util';
import { pendingOfficeWork, OFFICE_WRITERS } from './office_store_lock';
import { keepPreviousDraft, parseOfficeDraft, previousDraft, previousDraftFiles, type OfficeDraft } from './office_draft';

export type VaultSyncPhase = 'browser-local' | 'idle' | 'dirty' | 'saving' | 'saved' | 'error';

interface VaultSyncStatus {
  phase: VaultSyncPhase;
  lastSavedAt: number | null;
  lastError: string | null;
  keys: number;
}

const status: VaultSyncStatus = {
  phase: 'browser-local',
  lastSavedAt: null,
  lastError: null,
  keys: 0,
};
const listeners = new Set<(s: VaultSyncStatus) => void>();
let flushTimer: number | null = null;
let autosaveInstalled = false;

function emitStatus() {
  for (const l of listeners) l({ ...status });
}

export function onVaultSyncStatus(cb: (s: VaultSyncStatus) => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function getVaultSyncStatus(): VaultSyncStatus {
  return { ...status };
}

export function describeVaultSyncStatus(s: VaultSyncStatus = status): string {
  switch (s.phase) {
    case 'browser-local':
      return 'Suites: browser storage';
    case 'dirty':
      return 'Vault: unsaved…';
    case 'saving':
      return 'Vault: saving…';
    case 'saved':
      return `Vault: saved ${s.lastSavedAt ? new Date(s.lastSavedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}`;
    case 'error':
      return 'Vault: save failed';
    default:
      return 'Vault: in sync';
  }
}

let vaultSync: SuiteVaultSync | null = null;
let saveFailureReported = false;

// The live WebView can have newer work than SQLite during the autosave
// interval. Copy the affected local versions before replacing any of them.
async function preserveLocalBeforeRestore(
  before: Record<string, string>, target: Record<string, string>,
): Promise<boolean> {
  if (!isTauriRuntime()) return true;
  const entries = privateBackupEntries(Object.fromEntries(Object.entries(before).filter(([key, value]) => target[key] !== value)));
  if (!Object.keys(entries).length) return true;
  const saved = await desktopStep<void>(
    'back_up_before_restore', { entries }, 'back up current suites before restoring', reportLocalStoreProblem
  );
  if (saved.ok) invalidateSuiteBackups();
  return saved.ok;
}

function getVaultSync(): SuiteVaultSync {
  if (!vaultSync) {
    vaultSync = new SuiteVaultSync({
      store: localStorage,
      load: () => invokeDesktopOrThrow<StudioSuitesBundle>('load_studio_suite_snapshot'),
      save: async (entries, pruneMissing, backUpOverwritten) => {
        const res = await desktopStep<{ written: number; unchanged: number; removed: number; backups?: string[] }>(
          'save_studio_suite_snapshot',
          { entries, pruneMissing, backUpOverwritten },
          'save to the desktop vault',
          () => {}
        );
        return res.ok ? { ok: true, backups: res.value?.backups ?? [] } : { ok: false, error: res.error };
      },
      report: reportLocalStoreProblem,
      inform: reportLocalStoreProblem,
      setTimer: (fn, ms) => window.setTimeout(fn, ms),
    });
  }
  return vaultSync;
}

/**
 * Loads suite payloads from the desktop vault into localStorage before any suite renders. A load
 * that times out or fails is reported, and until a load succeeds autosave never prunes the vault.
 */
export async function hydrateSuitesFromNativeVault(timeoutMs = 2500): Promise<{ state: HydrationState; written: number }> {
  if (!isTauriRuntime()) return { state: 'ok', written: 0 };
  const sync = getVaultSync();
  const res = await sync.hydrate(timeoutMs);
  if (res.state === 'ok') {
    status.phase = 'idle';
    status.keys = Object.keys(collectSuiteEntries(localStorage)).length;
    emitStatus();
  }
  return res;
}

/**
 * True once this window holds the vault's suites, so a save cannot overwrite vault data the window
 * never loaded. After a timeout it waits up to waitMs for the late load; otherwise it answers false.
 */
export async function vaultReadyForWrites(waitMs = 15000): Promise<boolean> {
  if (!isTauriRuntime()) return true;
  return waitForVaultWrites(getVaultSync(), waitMs);
}

/**
 * Saves every syncable suite payload into the desktop vault now. Suites missing here are deleted
 * from the vault only when the vault was loaded at start (or `forcePrune` for a full restore);
 * `backUpOverwritten` makes the vault copy every value the save replaces into a backup first.
 */
export async function flushSuitesToNativeVault(opts: { forcePrune?: boolean; backUpOverwritten?: boolean } = {}): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  if (flushTimer !== null) {
    window.clearTimeout(flushTimer);
    flushTimer = null;
  }
  status.phase = 'saving';
  emitStatus();
  const res = await getVaultSync().flush(opts);
  if (res.ok) {
    status.phase = res.skipped ? 'idle' : 'saved';
    if (!res.skipped) status.lastSavedAt = Date.now();
    status.lastError = null;
    saveFailureReported = false;
    status.keys = Object.keys(collectSuiteEntries(localStorage)).length;
    if (res.backups && res.backups.length > 0) {
      invalidateSuiteBackups();
      reportLocalStoreProblem(
        `The desktop vault kept a copy of the suites this save removed or replaced: ${res.backups.join(', ')}. Restore them from Vault & Backup if they were still needed.`
      );
    }
  } else {
    status.phase = 'error';
    status.lastError = `The desktop vault did not save your suites: ${res.error}`;
    // Said once per failure streak; the status bar keeps showing "Vault: save failed".
    if (!saveFailureReported) {
      saveFailureReported = true;
      reportLocalStoreProblem(`${status.lastError}. Changes stay in this window and are retried on the next edit.`);
    }
  }
  emitStatus();
  return res.ok;
}

function scheduleFlush() {
  if (!isTauriRuntime()) return;
  status.phase = 'dirty';
  emitStatus();
  if (flushTimer !== null) window.clearTimeout(flushTimer);
  flushTimer = window.setTimeout(() => {
    flushTimer = null;
    void flushSuitesToNativeVault();
  }, 1200);
}

/**
 * Mirrors every `folio_*` change made through local_store into the desktop vault with a 1.2 s
 * debounce, plus a final flush when the window hides.
 */
export function installSuiteAutosave() {
  if (autosaveInstalled) return;
  autosaveInstalled = true;
  onLocalStoreChange((key) => {
    if (!isSyncableSuiteKey(key)) return;
    getVaultSync().markChanged(key);
    scheduleFlush();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && status.phase === 'dirty') void flushSuitesToNativeVault();
  });
  window.addEventListener('beforeunload', () => {
    if (status.phase === 'dirty') void flushSuitesToNativeVault();
  });
  if (isTauriRuntime()) {
    status.phase = 'idle';
    // First run after upgrading from v1.0.0: push existing browser-stored suites into the vault.
    // Only once the vault has loaded here, so a slow start never writes stale values over it.
    window.setTimeout(() => {
      if (getVaultSync().canPrune()) void flushSuitesToNativeVault();
    }, 1500);
  }
  emitStatus();
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

export interface LibraryRestorePlan {
  summary: string;
  scope: BackupScope;
  commit: (write: () => void) => Promise<string | undefined>;
  afterCommit?: () => void;
}

export interface UnifiedLibrarySource {
  id: string;
  title: string;
  docs: DocRecord[];
  detailsKey: string;
}

export interface UnifiedBackupCtx {
  /** The callback reads the suites while the catalog snapshot is current. */
  withLibrary: <T>(capture: (source: UnifiedLibrarySource) => T) => Promise<T>;
  planRestore: (library: unknown, isolated?: boolean) => LibraryRestorePlan;
  onToast: (msg: string) => void;
  /** Counts shown in the inventory so the dialog states exactly what a backup contains. */
  librarySummary?: () => { papers: number; annotatedPapers: number };
}

export async function exportUnifiedStudioBackup(ctx: UnifiedBackupCtx): Promise<void> {
  const { source, entries } = await ctx.withLibrary((source) => ({
    source, entries: privateBackupEntries(collectSuiteEntries(localStorage)),
  }));
  // Use the exact saved annotations validated for the private snapshot. The
  // tab's live inspector can still be waiting for a storage notification.
  const extras = JSON.parse(entries[source.detailsKey] ?? '{}');
  const library = {
    ...shareBundle(source, source.docs, extras),
    storage: isTauriRuntime() ? 'desktop' : 'browser',
    ...(!isTauriRuntime() && { browserPortalFiles: backupBrowserPins(source.docs) }),
  };
  const studio = await buildStudioBundle(entries);
  const payload = {
    format: 'folio-unified-backup',
    version: 1,
    exportedAt: new Date().toISOString(),
    studio,
    library,
    librarySha256: await sha256Hex(JSON.stringify([studio.sha256, library])),
  };
  const json = JSON.stringify(payload, null, 1);
  const stamp = localYmd();
  const filename = `folio-studio-backup-${stamp}.json`;
  if (isTauriRuntime()) {
    const path = await pickNativeSavePath({ title: 'Save Unified Studio Backup', defaultPath: filename, extensions: ['json'] });
    if (!path) return;
    const wrote = await desktopStep<number>('write_text_file', { outputPath: path, content: json }, 'save the backup', ctx.onToast);
    if (!wrote.ok) return;
    ctx.onToast(`Saved unified backup (${Object.keys(studio.entries).length} suites) to ${path}`);
  } else {
    const bytes = new TextEncoder().encode(json);
    // Hashing yields twice. Recheck inside a second read transaction and start
    // the download there, without leaving a gap for a catalog writer.
    await ctx.withLibrary((current) => {
      if (source.id !== current.id || source.title !== current.title || source.detailsKey !== current.detailsKey
        || source.docs.length !== current.docs.length
        || source.docs.some((row, index) => JSON.stringify(row) !== JSON.stringify(current.docs[index]))) {
        throw new Error('The library changed during export. Try making the backup again.');
      }
      const latest = privateBackupEntries(collectSuiteEntries(localStorage));
      if (!sameSuiteEntries(entries, latest)) {
        throw new Error('Saved work changed during export. Try making the backup again.');
      }
      triggerBrowserDownload(filename, bytes, 'application/json');
    });
    ctx.onToast(`Downloaded unified backup (${Object.keys(studio.entries).length} suites + library)`);
  }
}

export async function parseUnifiedBackupText(
  text: string
): Promise<{ bundle?: StudioSuitesBundle; draft?: OfficeDraft; library?: unknown; errors: string[] }> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { errors: ['File is not valid JSON'] };
  }
  const obj = parsed as { format?: string; version?: number; studio?: unknown; library?: unknown; librarySha256?: unknown };
  const isUnified = obj && obj.format === 'folio-unified-backup';
  if (isUnified && (obj.version !== 1 || !obj.library)) return { errors: ['Missing library or unsupported unified backup version.'] };
  if (!isUnified) {
    const single = await parseOfficeDraft(parsed);
    if (single) return single;
  }
  const candidate = isUnified ? obj.studio : parsed;
  const v = await validateStudioBundle(candidate);
  if (isUnified && v.ok && obj.librarySha256 !== undefined
    && obj.librarySha256 !== await sha256Hex(JSON.stringify([v.bundle?.sha256, obj.library]))) {
    return { errors: ['Library integrity check failed. Choose an unchanged backup.'] };
  }
  return v.ok
    ? { bundle: v.bundle, library: isUnified ? obj.library : undefined, errors: [] }
    : { errors: v.errors };
}

async function restoreOfficeDraft(draft: OfficeDraft, preview?: Record<string, string>) {
  const { writer, bundle } = draft;
  if (!preview || pendingOfficeWork(writer.key)) {
    return { ok: false as const, message: `Check the current version of ${writer.subject} and any pending drafts. Nothing was restored.` };
  }
  let undoCopy: (() => void) | undefined;
  const result = await restoreSuiteBackup(writer.name, {
    store: localStorage,
    read: async () => ({ ok: true, value: bundle }),
    preserve: async (before, target) => {
      if (before[writer.key] !== preview?.[writer.key] || pendingOfficeWork(writer.key)) return false;
      if (isTauriRuntime()) return preserveLocalBeforeRestore(before, target);
      const old = before[writer.key];
      if (old === undefined || old === target[writer.key]) return true;
      undoCopy = await keepPreviousDraft(writer, old);
      return !!undoCopy;
    },
    flush: async () => {
      if (!isTauriRuntime()) return true;
      getVaultSync().markChanged(writer.key);
      return flushSuitesToNativeVault({ backUpOverwritten: true });
    },
  });
  if (!result.ok) undoCopy?.();
  return result;
}

export function openStudioVaultDialog(ctx: UnifiedBackupCtx) {
  if (document.getElementById('studio-vault-modal')) return;
  let pendingDraft: OfficeDraft | undefined;
  let pendingRestore: StudioSuitesBundle | null = null;
  let pendingSuites: ReturnType<typeof restorePreview>;
  let plan: LibraryRestorePlan | undefined;
  let recover: LibraryRestorePlan | undefined;
  let restoring = false;
  let selection = 0;
  let exportError = '';
  let restoreErrors: string[] = [];
  openStudioModal({
    id: 'studio-vault-modal',
    onClose: invalidateSuiteBackups,
    title: 'Unified Studio Vault & Backup',
    canClose: () => !restoring,
    width: '780px',
    render: (body, handle) => {
      const entries = collectSuiteEntries(localStorage);
      const rows = summarizeSuiteEntries(entries);
      const total = rows.reduce((s, r) => s + r.bytes, 0);
      const st = getVaultSyncStatus();
      const lib = ctx.librarySummary?.();
      body.innerHTML = `
        <p class="is-98bfc4c">
          A unified backup is one file with your library (<strong>${lib ? `${lib.papers} paper record(s), ${lib.annotatedPapers} with highlights, notes or ink` : 'paper records and annotations'}</strong>)
          plus every suite listed below. Keep this file private. It includes saved notes, ink and OCR across libraries.
          PDF files and saved PDF passwords stay on this device.
          ${
            isTauriRuntime()
              ? `Every change is mirrored into the desktop vault (<code>meta.sqlite</code> + portable <code>studio-suites.json</code>), so folder sync and folder backups capture all suites. <strong>${escapeHtml(describeVaultSyncStatus(st))}</strong>.`
              : 'This private backup includes portal pins. Attach the same PDF after restoring to see its pins again.'
          }
        </p>
        <div class="is-627e422 studio-vault-actions">
          <button class="aug-small-btn primary" id="svm-export">⬇ Export unified backup (.json)</button>
          <label class="is-3b6a3a6 aug-small-btn" for="svm-restore-file">⬆ Restore from backup…</label>
          <input type="file" id="svm-restore-file" accept=".json,application/json" class="is-850ad70" />
          ${isTauriRuntime() ? '<button class="aug-small-btn" id="svm-flush">Save to vault now</button>' : ''}
        </div>
        ${
          pendingRestore
            ? `<div role="alert" class="is-7f3f4b1">
                <div id="svm-restore-notice"></div>
                <div class="is-69c229b">
                  ${plan || !recover ? '<button class="aug-small-btn primary" id="svm-restore-confirm">Restore now</button>' : ''}
                  ${recover ? '<button class="aug-small-btn" id="svm-recover">Recover references separately</button>' : ''}
                  <button class="aug-small-btn" id="svm-restore-cancel">Cancel</button>
                </div>
              </div>`
            : ''
        }
        ${exportError ? `<div role="alert" class="is-da13488">${escapeHtml(exportError)}</div>` : ''}
        ${restoreErrors.length ? `<div role="alert" class="is-da13488">${restoreErrors.map(escapeHtml).join('<br/>')}</div>` : ''}
        <table class="is-6b26614 studio-table">
          <caption class="is-3e97131">${rows.length} suite payloads · ${formatBytes(total)}</caption>
          <thead><tr><th scope="col" class="is-6be0d8b">Area</th><th scope="col" class="is-6be0d8b">Contents</th><th scope="col" class="is-54c2afb">Size</th></tr></thead>
          <tbody>
            ${rows
              .map(
                (r) =>
                  `<tr><td>${escapeHtml(r.group)}</td><td title="${escapeHtml(r.key)}">${escapeHtml(r.label)}</td><td class="is-54c2afb">${formatBytes(r.bytes)}</td></tr>`
              )
              .join('')}
          </tbody>
        </table>
        <section id="svm-backups" aria-label="Suite backups kept by the vault"></section>`;

      const notice = body.querySelector('#svm-restore-notice');
      if (notice && pendingRestore) {
        setHtml(notice, pendingDraft
          ? html`<p><strong>Restore a Quick Sheet draft</strong> · ${pendingRestore.sha256 ? 'Checksum verified' : 'No checksum supplied'}</p>
              <p>Only the spreadsheet will be replaced. Folio will reload.
                ${isTauriRuntime() ? 'The desktop vault backs up the current file first.' : 'You can download the previous file from this dialog after restoring.'}</p>`
          : html`Backup from <strong>${new Date(pendingRestore.saved_at_ms).toLocaleString()}</strong> holds
              <strong>${Object.keys(pendingRestore.entries).length}</strong> suite payloads.
              ${plan?.summary ?? recover?.summary ?? 'Replace the current studio suites without importing any references.'}
              ${isTauriRuntime() ? 'The desktop vault keeps a backup copy of what it replaces.' : ''} Folio reloads after restoring. Restoring cannot turn clipboard capture on.`);
      }
      if (!isTauriRuntime()) for (const writer of previousDraftFiles()) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'aug-small-btn';
        button.dataset.svmPrevious = writer.name;
        button.textContent = 'Download previous copy of ' + writer.subject;
        button.addEventListener('click', () => {
          const raw = previousDraft(writer);
          if (!raw) return ctx.onToast('The previous copy is no longer available.');
          triggerBrowserDownload(`${writer.name}-previous.json`, new TextEncoder().encode(raw), 'application/json');
        });
        body.querySelector('.studio-vault-actions')?.appendChild(button);
      }

      // File imports and desktop backups share one confirmation boundary.
      // Keep Close, Escape, Cancel and other actions in sync through slow reads.
      const beginRestore = () => {
        if (restoring || !body.isConnected) return false;
        if (pendingOfficeWork(OFFICE_WRITERS.workbook.key)) {
          ctx.onToast('Finish saving your spreadsheet or resolve its unsaved draft before restoring.');
          return false;
        }
        restoring = true;
        selection++;
        handle.root.setAttribute('aria-busy', 'true');
        for (const control of handle.root.querySelectorAll<HTMLInputElement | HTMLButtonElement>('button, input')) control.disabled = true;
        return true;
      };
      const endRestore = () => {
        restoring = false;
        handle.root.removeAttribute('aria-busy');
        handle.root.querySelector<HTMLButtonElement>('[data-close-modal]')!.disabled = false;
      };
      const backupsHost = body.querySelector<HTMLElement>('#svm-backups');
      if (backupsHost) {
        renderSuiteBackups(backupsHost, {
          onToast: ctx.onToast,
          beginRestore,
          endRestore,
          rerender: () => { if (!restoring && body.isConnected) handle.rerender(); },
          preserve: preserveLocalBeforeRestore,
          flush: async (keys) => {
            for (const k of keys) getVaultSync().markChanged(k);
            return flushSuitesToNativeVault({ backUpOverwritten: true });
          },
        });
      }

      const exportButton = body.querySelector<HTMLButtonElement>('#svm-export')!;
      exportButton.addEventListener('click', async () => {
        exportButton.disabled = true;
        try {
          await exportUnifiedStudioBackup(ctx);
          if (!exportError) return;
          exportError = '';
        } catch (error) {
          exportError = `Backup stopped. ${error instanceof Error ? error.message : String(error)}`;
          ctx.onToast(exportError);
        } finally {
          if (!restoring) exportButton.disabled = false;
        }
        if (body.isConnected && !restoring) handle.rerender();
      });
      body.querySelector('#svm-flush')?.addEventListener('click', async () => {
        const ok = await flushSuitesToNativeVault();
        ctx.onToast(ok ? 'All suites saved to the desktop vault' : 'Vault save failed');
        if (!restoring && body.isConnected) handle.rerender();
      });
      body.querySelector<HTMLInputElement>('#svm-restore-file')?.addEventListener('change', async (e) => {
        const f = (e.target as HTMLInputElement).files?.[0];
        if (!f) return;
        const turn = ++selection;
        pendingDraft = undefined;
        pendingRestore = null;
        pendingSuites = restorePreview();
        plan = recover = undefined;
        try {
          const { bundle, draft, library, errors } = await parseUnifiedBackupText(await f.text());
          if (turn !== selection || !body.isConnected) return;
          restoreErrors = errors;
          if (bundle && library !== undefined) {
            try {
              plan = ctx.planRestore(library);
            } catch (error) {
              restoreErrors = [error instanceof Error ? error.message : String(error)];
              if (isTauriRuntime()) return handle.rerender();
            }
            if (!isTauriRuntime()) {
              try { recover = ctx.planRestore(library, true); }
              catch {
                // Empty, invalid or incomplete catalogs cannot be imported separately.
                if (!plan) return handle.rerender();
              }
            }
          }
          pendingDraft = draft;
          pendingRestore = draft?.bundle ?? bundle ?? null;
        } catch (error) {
          if (turn !== selection || !body.isConnected) return;
          restoreErrors = [`Cannot read this backup. ${String(error)}`];
        }
        handle.rerender();
      });
      body.querySelector('#svm-restore-cancel')?.addEventListener('click', () => {
        selection++;
        pendingDraft = undefined;
        pendingRestore = null;
        pendingSuites = undefined;
        plan = recover = undefined;
        restoreErrors = [];
        handle.rerender();
      });
      const restore = async (target?: LibraryRestorePlan) => {
        if (!pendingRestore || !beginRestore()) return;
        const conflict = restoreConflict(pendingSuites);
        const outcome = conflict
          ? { ok: false as const, message: conflict }
          : await (pendingDraft
            ? restoreOfficeDraft(pendingDraft, pendingSuites)
            : restoreUnifiedBackup(pendingRestore, target)).catch(() => ({
            ok: false as const, message: 'Restore stopped. Review your saved work before retrying.',
          }));
        if (!outcome.ok) {
          endRestore();
          restoreErrors = [outcome.message];
          if (!conflict && recover && target !== recover) plan = undefined;
          else pendingRestore = null;
          ctx.onToast(outcome.message);
          handle.rerender();
          return;
        }
        ctx.onToast(pendingDraft ? 'Spreadsheet restored. Reloading…' : 'Backup restored. Reloading…');
        if ('url' in outcome && outcome.url) window.location.assign(outcome.url);
        else window.location.reload();
      };
      body.querySelector('#svm-restore-confirm')?.addEventListener('click', () => void restore(plan));
      body.querySelector('#svm-recover')?.addEventListener('click', () => void restore(recover));
    },
  });
}

/** Only a bound restore plan can import records. Its transaction calls write
 * once, after checking the live catalog. A later abort rolls back suite data. */
export async function restoreUnifiedBackup(
  bundle: StudioSuitesBundle,
  plan?: LibraryRestorePlan,
): Promise<{ ok: true; url?: string } | { ok: false; message: string }> {
  try {
    const before = collectSuiteEntries(localStorage);
    const entries = plan ? libraryRestoreEntries(before, bundle.entries, plan.scope) : bundle.entries;
    const outcome = await commitSuiteRestore(localStorage, before, entries, async (write, target) => {
      if (!await preserveLocalBeforeRestore(before, target)) throw new Error('Could not back up the current versions. Nothing was restored.');
      const destination = plan ? await plan.commit(write) : write();
      if (isTauriRuntime() && !await flushSuitesToNativeVault({ forcePrune: true, backUpOverwritten: true })) {
        throw new Error(getVaultSyncStatus().lastError ?? 'The desktop vault did not save it.');
      }
      return destination || undefined;
    });
    if (!outcome.ok) return outcome;
    plan?.afterCommit?.();
    return { ok: true, url: outcome.value };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return { ok: false, message: `Restore stopped. ${reason}` };
  }
}
