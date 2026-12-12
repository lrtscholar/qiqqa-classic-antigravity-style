// Browser build: restores the user's library from this browser at start-up and saves it again
// whenever it changes. Saving starts only after a successful restore, so a failed or slow load
// can never make a save delete records the browser still holds.

import { setToast, state } from './app_state';
import { BROWSER_CATALOG_KEY, browserCatalogId, browserCatalogUrl, browserDirectory, catalogKey, catalogLibraries } from './browser_catalog';
import { shell } from './app_shell';
import { isTauriRuntime, type DocRecord } from './bridge';
import {
  browserStorageAvailable,
  changedStoredDocs,
  hasStoredChanges,
  loadStoredDocs,
  mergeBrowserUpdate,
  mergeRestoredDocs,
  purgeStoredTrash,
  requestPersistentStorage,
  setStoredTrashState,
  saveStoredDocs,
  idsDeletedByThisTab,
  storedVersion,
} from './browser_library_store';
import { SEED_DOCUMENTS } from './data';
import { browserTrashDocs, setBrowserTrash, takeFromBrowserTrash } from './library_trash';

const SEED_IDS = new Set(SEED_DOCUMENTS.map((d) => d.id));
const CHECK_EVERY_MS = 5000;

let restored = false;
let saving: Promise<void> | null = null;
let lastErrorAt = 0;
let askedPersist = false;
/** Versions actually read or committed by this tab. A pending edit never advances its baseline. */
let baseline = new Map<string, string>();
const channel: BroadcastChannel | null = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(catalogKey('folio-browser-library')) : null;

export type BrowserLibraryStatus = 'desktop' | 'unavailable' | 'loading' | 'ready' | 'failed';
let status: BrowserLibraryStatus = isTauriRuntime() ? 'desktop' : 'loading';

export function browserLibraryStatus(): BrowserLibraryStatus {
  return status;
}

/** The records this browser keeps: everything except the built-in sample papers. */
export function userDocs(docs: DocRecord[] = state.docs): DocRecord[] {
  return docs.filter((d) => !SEED_IDS.has(d.id));
}

/** What this browser keeps: the user's records plus the ones in the trash (until deleted for good). */
function persistedDocs(): DocRecord[] {
  return [...userDocs(), ...userDocs(browserTrashDocs())];
}

/** Splits stored records into live ones and trashed ones (the trash keeps the latter). */
function splitTrashed(docs: DocRecord[]): DocRecord[] {
  setBrowserTrash(docs.filter((d) => typeof d.trashed_at_ms === 'number'));
  return docs.filter((d) => typeof d.trashed_at_ms !== 'number');
}

export async function startBrowserLibrary(): Promise<void> {
  if (isTauriRuntime()) return;
  if (!browserStorageAvailable()) {
    status = 'unavailable';
    setToast('This browser cannot store data for Folio Studio, so imports last only until the tab closes.');
    return;
  }
  try {
    const { docs, skipped } = await loadStoredDocs();
    state.docs = mergeRestoredDocs(state.docs, splitTrashed(docs as DocRecord[]));
    if (!state.selectedDocId && state.docs.length) state.selectedDocId = state.docs[0].id;
    // Files dropped while the library was loading are still pending, even if their IDs are in memory.
    baseline = new Map(userDocs(docs).map((doc) => [doc.id, storedVersion(doc)]));
    restored = true;
    status = 'ready';
    saveBrowserLibraryIfChanged();
    if (docs.length || skipped) {
      setToast(
        `Loaded ${docs.length} reference${docs.length === 1 ? '' : 's'} saved in this browser.` +
          (skipped ? ` ${skipped} damaged entr${skipped === 1 ? 'y was' : 'ies were'} skipped.` : '')
      );
      shell.renderApp();
    }
  } catch (err) {
    status = 'failed';
    setToast(
      `This browser could not open its saved library (${err instanceof Error ? err.message : String(err)}). New imports stay only until the tab closes, and nothing saved earlier is touched.`
    );
    return;
  }
  window.setInterval(() => {
    if (document.visibilityState === 'visible') saveBrowserLibraryIfChanged();
  }, CHECK_EVERY_MS);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') saveBrowserLibraryIfChanged();
  });
  window.addEventListener('pagehide', () => saveBrowserLibraryIfChanged());
  window.addEventListener('storage', (event) => {
    if (event.key !== BROWSER_CATALOG_KEY) return;
    state.libraries = catalogLibraries();
    if (state.tab === 'start' && !document.querySelector('.rs-root')) shell.renderWorkspace();
  });
  window.addEventListener('pageshow', (event) => {
    if (!event.persisted) return;
    state.libraries = catalogLibraries();
    shell.renderApp();
  });
  // Another tab saved. Read its committed rows and keep this tab's own edits pending.
  channel?.addEventListener('message', (ev: MessageEvent<{ deleted?: string[] }>) => {
    void refreshFromOtherTab(Array.isArray(ev.data?.deleted) ? ev.data.deleted : []);
  });
}

/** Keep a draft tag and the search cursor on their original control, never on a different paper. */
function redrawBrowserCatalog(): void {
  const input = document.activeElement;
  const control = input instanceof HTMLInputElement &&
    input.matches('#lc-quick-search, #zl-tag-filter, #zl-add-tag, #dm-tag-input, [data-rp-search]') ? input : null;
  const selection = control && [control.selectionStart, control.selectionEnd] as const;
  shell.renderWorkspace();
  if (!control || !selection) return;
  const next = control.id ? document.getElementById(control.id) : document.querySelector('[data-rp-search]');
  if (!(next instanceof HTMLInputElement) || next.dataset.catalogDoc !== control.dataset.catalogDoc) return;
  next.value = control.value;
  next.focus({ preventScroll: true });
  if (selection[0] !== null && selection[1] !== null) {
    next.setSelectionRange(selection[0], selection[1], control.selectionDirection ?? undefined);
  }
}

function refreshFromOtherTab(deleted: string[]): Promise<void> {
  // Share the write queue so an older read can never replace a newer acknowledged save.
  if (saving) return saving.then(() => refreshFromOtherTab(deleted));
  const run = loadStoredDocs().then(({ docs, skipped }) => {
    // Property fields commit on change. Let their binding run before replacing the catalog.
    const input = document.activeElement;
    if ((input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement) &&
      input.id.startsWith('dm-') && input.id !== 'dm-tag-input' && input.value !== input.defaultValue) {
      input.addEventListener('blur', () => void refreshFromOtherTab(deleted), { once: true });
      return;
    }
    const trash = browserTrashDocs();
    const merged = mergeBrowserUpdate(
      [...state.docs, ...trash], userDocs(docs), baseline, new Set(deleted), skipped === 0,
    );
    const next = merged.docs.filter((d) => typeof d.trashed_at_ms !== 'number');
    const nextTrash = merged.docs.filter((d) => typeof d.trashed_at_ms === 'number');
    // Preserve the active catalog's identity on a notification with no changes.
    // A removal and addition can balance out, so length alone is insufficient.
    const changed = next.length !== state.docs.length || next.some((doc, i) => doc !== state.docs[i]);
    const trashChanged = nextTrash.length !== trash.length || nextTrash.some((doc, i) => doc !== trash[i]);
    if (changed) state.docs = next;
    if (trashChanged) setBrowserTrash(nextTrash);
    baseline = merged.baseline;
    if (changed || trashChanged) redrawBrowserCatalog();
  }).catch((err: unknown) => {
    // This tab's own records still save; only the other tab's changes are not shown yet.
    setToast(
      `Another tab changed your library, but this tab could not load the change (${err instanceof Error ? err.message : String(err)}). Reload to see it; nothing was lost.`
    );
  }).finally(() => {
    saving = null;
  });
  saving = run;
  return run;
}

/** Saves when the records differ from the last save (cheap enough to call after any change). */
export function saveBrowserLibraryIfChanged(): void {
  if (!restored) return;
  if (saving || !hasStoredChanges(persistedDocs(), baseline)) return;
  void saveBrowserLibraryNow();
}

export type BrowserSaveResult = { saved: true } | { saved: false; reason: string };

/** Switch only after the current catalog has been saved. An outstanding browser
 * write retains the old database handle throughout the navigation. */
export async function openBrowserCatalog(id: string): Promise<void> {
  if (isTauriRuntime()) return;
  if (id === browserCatalogId) {
    shell.openToolMdiTab('library');
    return;
  }
  if (saving) await saving;
  if (!restored) {
    setToast(`Cannot switch libraries because ${notSavedReason()}.`);
    return;
  }
  if (hasStoredChanges(persistedDocs(), baseline)) {
    const status = await saveBrowserLibraryNow();
    if (!status.saved || hasStoredChanges(persistedDocs(), baseline)) {
      setToast('The library has unsaved changes. Save them before switching.');
      return;
    }
  }
  if (!browserDirectory().libraries.some((lib) => lib.id === id)) {
    setToast('This browser could not find that library. Refresh and try again.');
    return;
  }
  window.location.assign(browserCatalogUrl(window.location.href, id));
}

function notSavedReason(): string {
  if (status === 'unavailable') return 'this browser cannot store data for Folio Studio';
  if (status === 'failed') return 'this browser could not open its saved library';
  return 'the saved library is still loading';
}

type BrowserTrashStateResult = { saved: true; count: number; purged: number } | Extract<BrowserSaveResult, { saved: false }>;

/** Saves the requested move before changing the visible library or Trash. */
export function setBrowserLibraryTrash(ids: readonly string[], deletedAtMs: number | null): Promise<BrowserTrashStateResult> {
  if (saving) return saving.then(() => setBrowserLibraryTrash(ids, deletedAtMs));
  const requested = new Set(ids);
  const source = deletedAtMs === null ? browserTrashDocs() : state.docs;
  const candidates = source.filter((doc) => requested.has(doc.id));
  const stored = restored ? candidates.filter((doc) => !SEED_IDS.has(doc.id)) : [];
  const sessionOnly = candidates.filter((doc) => !restored || SEED_IDS.has(doc.id));
  // Moving a row reads its latest stored metadata. Flush a pending edit first or retain it on conflict.
  if (changedStoredDocs(stored, baseline).length) {
    return saveBrowserLibraryNow().then((result) => result.saved ? setBrowserLibraryTrash(ids, deletedAtMs) : result);
  }
  const update = ({ changedDocs, purged }: { changedDocs: DocRecord[]; purged: string[] }): BrowserTrashStateResult => {
    const session = sessionOnly.map(({ trashed_at_ms: prior, ...doc }) =>
      deletedAtMs === null ? doc : { ...doc, trashed_at_ms: prior ?? deletedAtMs });
    const updated = [...changedDocs, ...session];
    const gone = new Set([...updated.map((doc) => doc.id), ...purged]);
    takeFromBrowserTrash([...gone]);
    state.docs = state.docs.filter((doc) => !gone.has(doc.id));
    if (deletedAtMs === null) state.docs = [...updated, ...state.docs];
    else setBrowserTrash([...updated, ...browserTrashDocs()]);
    for (const doc of changedDocs) baseline.set(doc.id, storedVersion(doc));
    for (const id of purged) baseline.delete(id);
    if (changedDocs.length) channel?.postMessage({ deleted: [] });
    return { saved: true, count: updated.length, purged: purged.length };
  };
  if (!stored.length) return Promise.resolve(update({ changedDocs: [], purged: [] }));

  const run = setStoredTrashState(stored, deletedAtMs).then(
    update,
    (err: unknown): BrowserTrashStateResult => ({
      saved: false,
      reason: err instanceof Error ? err.message : String(err),
    }),
  ).finally(() => {
    saving = null;
  });
  saving = run.then(() => undefined);
  return run;
}

type BrowserPurgeResult = { saved: true; ids: string[] } | Extract<BrowserSaveResult, { saved: false }>;

/** Commits a permanent deletion of records and primary PDFs before publishing it in this tab. */
export function purgeBrowserLibraryTrash(ids: readonly string[]): Promise<BrowserPurgeResult> {
  if (!restored) return Promise.resolve({ saved: false, reason: notSavedReason() });
  if (saving) return saving.then(() => purgeBrowserLibraryTrash(ids));

  const requested = new Set(ids);
  const live = new Set(state.docs.map((d) => d.id));
  const purged = browserTrashDocs().filter((d) => requested.has(d.id) && !live.has(d.id)).map((d) => d.id);
  if (!purged.length) return Promise.resolve({ saved: true, ids: [] });

  const run = purgeStoredTrash(purged)
    .then(
      (): BrowserPurgeResult => {
        takeFromBrowserTrash(purged);
        for (const id of purged) baseline.delete(id);
        channel?.postMessage({ deleted: purged });
        return { saved: true, ids: purged };
      },
      (err: unknown): BrowserPurgeResult => ({
        saved: false,
        reason: err instanceof Error ? err.message : String(err),
      }),
    )
    .finally(() => {
      saving = null;
    });
  saving = run.then(() => undefined);
  return run;
}

/** Saves now and says whether it worked, so callers never claim a save that did not happen. */
export function saveBrowserLibraryNow(): Promise<BrowserSaveResult> {
  if (!restored) return Promise.resolve({ saved: false, reason: notSavedReason() });
  // A save is running: wait for it, then save again so this caller's changes are included.
  if (saving) return saving.then(() => saveBrowserLibraryNow());
  const docs = persistedDocs();
  const current = new Set(docs.map((d) => d.id));
  const deleted = idsDeletedByThisTab(baseline.keys(), current);
  const pending = changedStoredDocs(docs, baseline);
  const run: Promise<BrowserSaveResult> = saveStoredDocs(pending, deleted, browserCatalogId, baseline)
    .then(async ({ written, purged }): Promise<BrowserSaveResult> => {
      // Acknowledge the snapshot, never a newer edit made while IndexedDB was writing it.
      const pdfs = new Set(written);
      const retired = new Set(purged);
      const live = new Map(written.length ? persistedDocs().map((d) => [d.id, d] as const) : []);
      for (const doc of pending) {
        if (retired.has(doc.id)) continue;
        if (pdfs.has(doc.id)) {
          doc.browserStoredPdf = true;
          const currentDoc = live.get(doc.id);
          if (currentDoc && currentDoc.localPdfBytes === doc.localPdfBytes) currentDoc.browserStoredPdf = true;
        }
        baseline.set(doc.id, storedVersion(doc));
      }
      for (const id of deleted) baseline.delete(id);
      if (purged.length) {
        takeFromBrowserTrash(purged);
        state.docs = state.docs.filter((d) => !retired.has(d.id));
        for (const id of purged) baseline.delete(id);
        shell.renderApp();
      }
      if (pending.length || deleted.length || purged.length) channel?.postMessage({ deleted: [...deleted, ...purged] });
      if (written.length && !askedPersist) {
        askedPersist = true;
        const kept = await requestPersistentStorage();
        if (!kept) setToast('Saved in this browser. The browser may clear site data when space runs low, so export a backup now and then.');
      }
      return { saved: true };
    })
    .catch((err: unknown): BrowserSaveResult => {
      const reason = err instanceof Error ? err.message : String(err);
      const now = Date.now();
      if (now - lastErrorAt > 30000) {
        lastErrorAt = now;
        setToast(`Could not save your library in this browser (${reason}). Your changes are still open in this tab.`);
      }
      return { saved: false, reason };
    })
    .finally(() => {
      saving = null;
    });
  saving = run.then(() => undefined);
  return run;
}
