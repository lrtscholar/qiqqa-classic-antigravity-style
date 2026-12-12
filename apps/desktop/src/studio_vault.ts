import { protectClipRestore } from './clip_stack_restore';
import { html, setHtml } from './html_util';
import { pendingOfficeWork } from './office_store_lock';
import {
  draftEntries, draftSection, keepPreviousDraft, labFiles, parseOfficeDraft,
  previousDraft, previousDraftFiles, type OfficeDraft,
} from './office_draft';
import { localYmd } from './date_local';
// v1.1.0 Unified Studio Vault glue: native hydration on boot, debounced autosave of every suite
// into the desktop vault (SQLite + portable `studio-suites.json`), and the single-file
// "Unified Studio Backup" export / restore dialog.

import { desktopStep, invokeDesktopOrThrow, isTauriRuntime, pickNativeSavePath, triggerBrowserDownload } from './bridge';
import {
  applyBundleToStore,
  STUDIO_BUNDLE_FORMAT,
  buildStudioBundle,
  restoreSuiteEntries,
  sameSuiteEntries,
  respectCaptureOptOut,
  collectSuiteEntries,
  isSyncableSuiteKey,
  summarizeSuiteEntries,
  validateStudioBundle,
  type StudioSuitesBundle,
} from './studio_vault_core';
import { escapeHtml, openStudioModal } from './ui_modal';
import { loadLocalJson, onLocalStoreChange, readLocal, removeLocal, reportLocalStoreProblem, saveLocalJson } from './local_store';
import { SuiteVaultSync, waitForVaultWrites, type HydrationState } from './studio_vault_sync';
import { invalidateSuiteBackups, renderSuiteBackups, restoreConflict, restorePreview, restoreSuiteBackup } from './studio_vault_backups';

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
  const entries = Object.fromEntries(Object.entries(before).filter(([key, value]) => target[key] !== value));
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

export interface UnifiedBackupCtx {
  /** Library documents & metadata (the classic Qiqqa bundle) so one file restores everything. */
  buildLibraryPayload: () => unknown;
  onToast: (msg: string) => void;
  /** Counts shown in the inventory so the dialog states exactly what a backup contains. */
  librarySummary?: () => { papers: number; annotatedPapers: number };
}

export async function exportUnifiedStudioBackup(ctx: UnifiedBackupCtx): Promise<void> {
  const studio = await buildStudioBundle(collectSuiteEntries(localStorage));
  const payload = {
    format: 'folio-unified-backup',
    version: 1,
    exportedAt: new Date().toISOString(),
    studio,
    library: ctx.buildLibraryPayload(),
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
    triggerBrowserDownload(filename, new TextEncoder().encode(json), 'application/json');
    ctx.onToast(`Downloaded unified backup (${Object.keys(studio.entries).length} suites + library)`);
  }
}

export const PENDING_LIBRARY_MOUNT_KEY = 'folio_pending_bundle_mount_v1';

export async function parseUnifiedBackupText(
  text: string
): Promise<{ bundle?: StudioSuitesBundle; draft?: OfficeDraft; library?: unknown; errors: string[] }> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { errors: ['File is not valid JSON'] };
  }
  const obj = parsed as { format?: string; studio?: unknown; library?: unknown };
  const isUnified = obj && obj.format === 'folio-unified-backup';
  if (!isUnified) {
    const scoped = await parseOfficeDraft(parsed);
    if (scoped) return scoped;
  }
  const candidate = isUnified ? obj.studio : parsed;
  const v = await validateStudioBundle(candidate);
  return v.ok
    ? { bundle: v.bundle, library: isUnified ? obj.library : undefined, errors: [] }
    : { errors: v.errors };
}

async function restoreOfficeDraft(draft: OfficeDraft, preview?: Record<string, string>, section?: string) {
  const { writer, bundle } = draft;
  const entries = draftEntries(draft, preview?.[writer.key], section);
  if (!entries || pendingOfficeWork(writer.key)) {
    return { ok: false as const, message: `Check the current version of ${writer.subject} and any pending drafts. Nothing was restored.` };
  }
  let undoCopy: (() => void) | undefined;
  const result = await restoreSuiteBackup(writer.name, {
    store: localStorage,
    read: async () => ({ ok: true, value: { ...bundle, entries } }),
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

function draftNotice(draft: OfficeDraft, saved?: string) {
  const section = draftSection(draft, saved);
  return html`<p><strong>Restore an Office draft</strong> · ${draft.bundle.sha256 ? 'Checksum verified' : 'No checksum supplied'}</p>
    ${section
      ? html`<label>Replace
          <select id="svm-office-part">
            ${labFiles.map(([id, name]) => html`<option value="${id}">${name}</option>`)}
            <option value="all">All four Office tools</option>
          </select>
        </label>`
      : html`<p>Only ${draft.writer.subject} will be replaced.</p>`}
    <p>Your library and other suites stay unchanged. Folio will reload.
      ${saved === undefined ? '' : isTauriRuntime()
        ? 'The desktop vault will keep a copy of the current file.'
        : 'This browser keeps the last replaced file here for download.'}</p>`;
}

export function openStudioVaultDialog(ctx: UnifiedBackupCtx) {
  let pendingDraft: OfficeDraft | undefined;
  let pendingRestore: StudioSuitesBundle | null = null;
  let pendingSuites: ReturnType<typeof restorePreview>;
  let pendingLibrary: unknown = undefined;
  let selection = 0;
  let restoring = false;
  let restoreErrors: string[] = [];
  openStudioModal({
    id: 'studio-vault-modal',
    onClose: invalidateSuiteBackups,
    title: 'Unified Studio Vault & Backup',
    canClose: () => !restoring,
    width: '780px',
    render: (body, handle) => {
      const entries = collectSuiteEntries(localStorage);
      const previous = isTauriRuntime() ? [] : previousDraftFiles();
      const rows = summarizeSuiteEntries(entries);
      const total = rows.reduce((s, r) => s + r.bytes, 0);
      const st = getVaultSyncStatus();
      const lib = ctx.librarySummary?.();
      body.innerHTML = `
        <p class="is-98bfc4c">
          A unified backup is one file with your library (<strong>${lib ? `${lib.papers} paper record(s), ${lib.annotatedPapers} with highlights, notes or ink` : 'paper records and annotations'}</strong>)
          plus every suite listed below. A suite appears in the table once you have used it. PDF files themselves stay in your library folder.
          ${
            isTauriRuntime()
              ? `Every change is mirrored into the desktop vault (<code>meta.sqlite</code> + portable <code>studio-suites.json</code>), so folder sync and folder backups capture all suites. <strong>${escapeHtml(describeVaultSyncStatus(st))}</strong>.`
              : 'In browser mode suites live in this browser; export a unified backup to move them.'
          }
        </p>
        <div class="is-627e422 studio-vault-actions">
          <button class="aug-small-btn primary" id="svm-export">⬇ Export unified backup (.json)</button>
          <label class="is-3b6a3a6 aug-small-btn" for="svm-restore-file">⬆ Open backup or draft…</label>
          <input type="file" id="svm-restore-file" accept=".json,application/json" class="is-850ad70" />
          ${previous.map((writer) => html`<button type="button" class="aug-small-btn" data-svm-previous="${writer.name}">
            Download previous copy of ${writer.subject}</button>`).join('')}
          ${isTauriRuntime() ? '<button class="aug-small-btn" id="svm-flush">Save to vault now</button>' : ''}
        </div>
        ${
          pendingRestore
            ? `<div role="alert" class="is-7f3f4b1">
                <div id="svm-restore-notice"></div>
                <div class="is-69c229b">
                  <button class="aug-small-btn primary" id="svm-restore-confirm">Restore now</button>
                  <button class="aug-small-btn" id="svm-restore-cancel">Cancel</button>
                </div>
              </div>`
            : ''
        }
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
          ? draftNotice(pendingDraft, pendingSuites?.[pendingDraft.writer.key])
          : html`Backup from <strong>${new Date(pendingRestore.saved_at_ms).toLocaleString()}</strong> holds
              <strong>${Object.keys(pendingRestore.entries).length}</strong> suite payloads${pendingRestore.sha256 ? ' (checksum verified)' : ' (no checksum supplied)'}.
              Restoring replaces current suite data${isTauriRuntime() ? ' (the desktop vault keeps a backup copy of what it replaces)' : ''}${pendingLibrary ? ' and re-mounts the backed-up library references' : ''},
              then reloads the window. Restoring cannot turn clipboard capture on.`);
      }
      const part = body.querySelector<HTMLSelectElement>('#svm-office-part');
      if (pendingDraft && part) part.value = draftSection(pendingDraft, pendingSuites?.[pendingDraft.writer.key]) ?? '';
      for (const button of body.querySelectorAll<HTMLButtonElement>('[data-svm-previous]')) {
        button.addEventListener('click', () => {
          const writer = previous.find((item) => item.name === button.dataset.svmPrevious);
          if (!writer) return;
          const raw = previousDraft(writer);
          if (!raw) return ctx.onToast('The previous copy is no longer available.');
          triggerBrowserDownload(`${writer.name}-previous.json`, new TextEncoder().encode(raw), 'application/json');
        });
      }

      // File imports and desktop backups share one confirmation boundary.
      // Keep Close, Escape, Cancel and other actions in sync through slow reads.
      const beginRestore = () => {
        if (restoring || !body.isConnected) return false;
        restoring = true;
        selection++;
        handle.root.setAttribute('aria-busy', 'true');
        for (const control of handle.root.querySelectorAll<HTMLInputElement | HTMLButtonElement | HTMLSelectElement>('button, input, select')) control.disabled = true;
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

      body.querySelector('#svm-export')?.addEventListener('click', () => void exportUnifiedStudioBackup(ctx));
      body.querySelector('#svm-flush')?.addEventListener('click', async () => {
        const ok = await flushSuitesToNativeVault();
        ctx.onToast(ok ? 'All suites saved to the desktop vault' : 'Vault save failed');
        if (!restoring && body.isConnected) handle.rerender();
      });
      body.querySelector<HTMLInputElement>('#svm-restore-file')?.addEventListener('change', async (e) => {
        const f = (e.target as HTMLInputElement).files?.[0];
        if (!f) return;
        const turn = ++selection;
        pendingRestore = null;
        pendingDraft = undefined;
        pendingLibrary = undefined;
        pendingSuites = restorePreview();
        try {
          const { bundle, draft, library, errors } = await parseUnifiedBackupText(await f.text());
          if (turn !== selection || !body.isConnected) return;
          pendingDraft = draft;
          pendingRestore = draft?.bundle ?? bundle ?? null;
          pendingLibrary = library;
          restoreErrors = errors;
        } catch {
          if (turn !== selection || !body.isConnected) return;
          restoreErrors = ['Could not read this backup. Choose the file again.'];
        }
        handle.rerender();
      });
      body.querySelector('#svm-restore-cancel')?.addEventListener('click', () => {
        selection++;
        pendingRestore = null;
        pendingDraft = undefined;
        pendingSuites = undefined;
        handle.rerender();
      });
      body.querySelector('#svm-restore-confirm')?.addEventListener('click', async () => {
        if (!pendingRestore || !beginRestore()) return;
        const conflict = restoreConflict(pendingSuites);
        const outcome = conflict
          ? { ok: false as const, message: conflict }
          : await (pendingDraft
            ? restoreOfficeDraft(pendingDraft, pendingSuites, part?.value)
            : restoreUnifiedBackup(pendingRestore, pendingLibrary)).catch(() => ({
            ok: false as const, message: 'Restore stopped. Check your data and export a backup before retrying.',
          }));
        if (!outcome.ok) {
          endRestore();
          pendingSuites = undefined;
          restoreErrors = [outcome.message];
          pendingRestore = null;
          ctx.onToast(outcome.message);
          handle.rerender();
          return;
        }
        ctx.onToast(pendingDraft ? 'Restored Office draft. Reloading…' : 'Restored unified backup — reloading…');
        window.setTimeout(() => window.location.reload(), 300);
      });
    },
  });
}

/**
 * Applies a verified backup: snapshot the current suites, replace them, stash the library
 * references, and save to the desktop vault. Any failure puts the snapshot back and says so;
 * the caller reloads only on success.
 */
export async function restoreUnifiedBackup(
  bundle: StudioSuitesBundle,
  library: unknown
): Promise<{ ok: true } | { ok: false; message: string }> {
  if (bundle.format !== STUDIO_BUNDLE_FORMAT) {
    return { ok: false, message: 'A draft cannot replace the full Studio. Open it as a single Office file.' };
  }
  const before = collectSuiteEntries(localStorage);
  const entries = respectCaptureOptOut(before, bundle.entries);
  if (!entries) return { ok: false, message: 'Cannot read the clipboard in this backup. Nothing was restored.' };
  return protectClipRestore(before, entries, async () => {
    if (!sameSuiteEntries(before, collectSuiteEntries(localStorage))) {
      return { ok: false as const, message: 'Saved work changed while preparing the restore. Check the latest changes before retrying.' };
    }
    if (!await preserveLocalBeforeRestore(before, entries)) {
      return { ok: false as const, message: 'Could not back up the current versions. Nothing was restored.' };
    }
    if (!sameSuiteEntries(before, collectSuiteEntries(localStorage))) {
      return { ok: false as const, message: 'Saved work changed while preparing the restore. Check the latest changes before retrying.' };
    }
    return applyUnifiedBackup({ ...bundle, entries }, library, before);
  });
}

async function applyUnifiedBackup(
  bundle: StudioSuitesBundle, library: unknown, before: Record<string, string>,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const undo = (): string =>
    restoreSuiteEntries(localStorage, before, bundle.entries)
      ? 'Your current suites are unchanged.'
      : 'Some suites could not be put back; export a backup now and restart the app.';
  const applied = applyBundleToStore(localStorage, bundle, 'replace');
  if (applied.error) {
    const rest = applied.rollbackIncomplete
      ? 'Some suites could not be put back; export a backup now and restart the app.'
      : 'Your current suites are unchanged.';
    return { ok: false, message: `Restore stopped: ${applied.error}. ${rest}` };
  }
  if (library) {
    // Library references are re-mounted by the shell after reload (see consumePendingLibraryMount).
    if (!saveLocalJson(PENDING_LIBRARY_MOUNT_KEY, library, 'the library references from the backup')) {
      return { ok: false, message: `Restore stopped: the library references could not be saved. ${undo()}` };
    }
  }
  if (isTauriRuntime()) {
    // A restore replaces vault values wholesale, so the vault backs up every value it replaces.
    const saved = await flushSuitesToNativeVault({ forcePrune: true, backUpOverwritten: true });
    if (!saved) {
      if (library) removeLocal(PENDING_LIBRARY_MOUNT_KEY, 'the pending library references');
      const reason = getVaultSyncStatus().lastError ?? 'the desktop vault did not save it';
      return { ok: false, message: `Restore undone: ${reason}. ${undo()}` };
    }
  }
  return { ok: true };
}

/** Returns (and clears) a library payload stashed by a unified-backup restore. */
export function consumePendingLibraryMount(): unknown {
  if (readLocal(PENDING_LIBRARY_MOUNT_KEY) === null) return undefined;
  // Unreadable text is copied aside (and the user told) by loadLocalJson before it is removed.
  const payload = loadLocalJson<unknown>(PENDING_LIBRARY_MOUNT_KEY, 'library references from the backup', (v) => v ?? null, () => undefined);
  removeLocal(PENDING_LIBRARY_MOUNT_KEY, 'the pending library references');
  return payload;
}
