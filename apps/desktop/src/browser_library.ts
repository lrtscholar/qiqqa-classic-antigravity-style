// Browser build: restores the user's library from this browser at start-up and saves it again
// whenever it changes. Saving starts only after a successful restore, so a failed or slow load
// can never make a save delete records the browser still holds.

import { DOC_EXTRAS_STORAGE_KEY, docExtraStore, setToast, setToastAction, state } from './app_state';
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
  onStoredPrimaryChange,
  purgeStoredTrash,
  requestPersistentStorage,
  retiredBrowserPapers,
  setStoredTrashState,
  saveStoredDocs,
  idsDeletedByThisTab,
  storedSourcesAvailable,
  storedVersion,
  withStoredSnapshot,
  withStoredSources,
} from './browser_library_store';
import { SEED_DOCUMENTS } from './data';
import { browserTrashDocs, setBrowserTrash, takeFromBrowserTrash } from './library_trash';
import { localRevisionWrite } from './local_revision_lock';
import type { DocExtraUserMeta } from './qiqqa_doc_extra';
import { activePdfId, pdfRevision } from './pdf_file_details';
import { guardNativeClose } from './native_close';
import { reportLocalStoreProblem } from './local_store';
import { bindReadingNotes } from './qiqqa_doc_metadata_panel';
import { html, setHtml } from './html_util';
import { openStudioModal } from './ui_modal';
import { copyTextReporting } from './copy_text';
import { loadAttachmentIndex, setAttachmentPrimaryInBrowser, type AttachmentRecord, type OpResult } from './attachments_core';

const SEED_IDS = new Set(SEED_DOCUMENTS.map((d) => d.id));
const CHECK_EVERY_MS = 5000;

let restored = false;
let saving: Promise<void> | null = null;
let lastErrorAt = 0;
let lastSaveError = '';
let catalogWriting = false;
let onCatalogSaved: (() => void) | undefined;

/** A late sync summary must not mask a save conflict or publish a rejected edit. */
export function catalogWriteBlocked(): boolean {
  return catalogWriting || !!lastSaveError;
}
let askedPersist = false;
/** Versions actually read or committed by this tab. A pending edit never advances its baseline. */
let baseline = new Map<string, string>();
const channel: BroadcastChannel | null = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(catalogKey('folio-browser-library')) : null;

export type BrowserLibraryStatus = 'desktop' | 'unavailable' | 'loading' | 'ready' | 'failed';
let status: BrowserLibraryStatus = isTauriRuntime() ? 'desktop' : 'loading';

export function browserLibraryStatus(): BrowserLibraryStatus {
  return status;
}

/** A full backup or restore must never race an uncommitted paper or note. */
export function requireSettledLibrary() {
  if (docExtraStore.hasPendingNotes || unsavedDetails || pendingDetails.size || catalogWriteBlocked()) {
    throw new Error('Save your open paper edits before backing up or restoring a library.');
  }
  if (isTauriRuntime()) {
    if (state.citationLibraryLoad?.libraryId !== state.activeLibraryId
      || state.nativeCatalogLoad === 'loading' || state.nativeCatalogLoad === 'error') {
      throw new Error('Wait for the complete desktop library before backing up or restoring.');
    }
  } else if (!restored || browserCatalogId !== state.activeLibraryId || hasStoredChanges(persistedDocs(), baseline)) {
    throw new Error('Wait for the browser library to finish loading and saving before trying again.');
  }
}

/** A tab can miss a restore, import, edit or deletion while suspended. Read
 * the actual rows, including attachment metadata, even if its baseline is clean. */
export async function withBrowserBackupRows<T>(capture: (docs: DocRecord[]) => T): Promise<T> {
  requireSettledLibrary();
  if (saving) await saving;
  // A missed storage event can leave the annotation pane behind the saved data.
  // Reconcile in place so an editor keeps its own references and any conflicts.
  refreshExtras();
  return withStoredSnapshot((docs) => {
    requireSettledLibrary();
    const rows = userDocs(docs);
    if (hasStoredChanges(rows, baseline)) void refreshFromOtherTab([]);
    return capture(rows.filter((doc) => typeof doc.trashed_at_ms !== 'number'));
  });
}

/** Publish only after IndexedDB commits, to the destination of the restore.
 * A disabled channel cannot turn a completed restore into a rollback. */
export function announceRestoredCatalog(id: string) {
  if (typeof BroadcastChannel === 'undefined') return;
  let destination: BroadcastChannel | undefined;
  try {
    if (id === browserCatalogId && channel) {
      channel.postMessage({ deleted: [], restored: true });
      return;
    }
    destination = new BroadcastChannel(catalogKey('folio-browser-library', id));
    destination.postMessage({ deleted: [], restored: true });
  } catch {
    reportLocalStoreProblem('The library was restored. Reload other open tabs to see the changes.');
  } finally {
    destination?.close();
  }
}

/** The records this browser keeps: everything except the built-in sample papers. */
export function userDocs(docs: DocRecord[] = state.docs): DocRecord[] {
  return docs.filter((d) => !SEED_IDS.has(d.id));
}

export async function browserSourcesAvailable(ids: string[]): Promise<boolean> {
  const stored = ids.filter((id) => !SEED_IDS.has(id));
  if (!stored.length) return true;
  if (saving) await saving;
  return storedSourcesAvailable(stored);
}

export async function refreshBrowserSources(): Promise<void> {
  if (!isTauriRuntime() && restored && browserCatalogId === state.activeLibraryId) {
    await refreshFromOtherTab([]);
  }
}

/** Freeze metadata at preview time. A missing row must stay missing too:
 * a restore can change its reference or reassign the same ID. */
export function sourceVerifier(linked: ReadonlyMap<string, DocRecord | undefined>) {
  const desktop = isTauriRuntime();
  const versions = new Map([...linked].map(([id, doc]) => [id, doc && storedVersion(doc)]));
  const expected = new Map([...versions].filter(([id]) => !SEED_IDS.has(id)));
  const libraryId = state.activeLibraryId;
  return async (action: () => boolean): Promise<boolean> => {
    const accept = () => {
      if (state.activeLibraryId !== libraryId) return false;
      const live = new Map(state.docs.filter((doc) => versions.has(doc.id)).map((doc) => [doc.id, doc]));
      for (const [id, version] of versions) {
        const doc = live.get(id);
        if ((doc && storedVersion(doc)) !== version) return false;
      }
      return action();
    };
    try {
      if (desktop || !expected.size) return accept();
      if (saving) await saving;
      if (browserCatalogId !== libraryId || !restored || lastSaveError) return false;
      return await withStoredSources(expected, accept);
    } catch { return false; }
  };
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

export async function startBrowserLibrary(afterCatalogSave?: () => void): Promise<void> {
  onCatalogSaved = afterCatalogSave;
  docExtraStore.onNoteProtectionChanged = () => {
    protectDetails();
    if (!docExtraStore.hasPendingNotes) orphanedNotes.clear();
    if (isTauriRuntime()) protectDesktopNotes();
  };
  bindReadingNotes(docExtraStore, () => {
    // Reading notes live in document extras. Saving them should never issue a
    // metadata write for a row that was just replaced or belongs to another tab.
    if (shell.saveDocExtrasToStorage() === false) shell.renderWorkspace();
  });
  if (isTauriRuntime()) return;
  onStoredPrimaryChange((doc, saved) => {
    // Merge only this record. The in-flight Reader still holds its object, so
    // retain that reference and the previous precondition for unsaved drafts.
    const merged = mergeBrowserUpdate([doc], [saved], baseline, new Set(), false);
    const next = merged.docs[0];
    if (!next || next.browserPdfRevision !== saved.browserPdfRevision) {
      throw new Error('The paper changed while opening the PDF. Reopen it before continuing.');
    }
    if (next !== doc) {
      for (const key of Object.keys(doc)) Reflect.deleteProperty(doc, key);
      Object.assign(doc, next);
    }
    if (state.docs.includes(doc)) {
      baseline = merged.baseline;
      docExtraStore.selectFile(doc.id, activePdfId(doc));
      docExtraStore.refresh();
      onCatalogSaved?.();
    }
    void loadAttachmentIndex(browserCatalogId);
  });
  window.addEventListener('storage', (event) => {
    if (event.key === DOC_EXTRAS_STORAGE_KEY || event.key === null) refreshExtras();
  });
  refreshExtras();
  if (!browserStorageAvailable()) {
    status = 'unavailable';
    setToast('This browser cannot store data for Folio Studio, so imports last only until the tab closes.');
    return;
  }
  try {
    const { docs, skipped } = await loadStoredDocs();
    for (const doc of docs) docExtraStore.selectFile(doc.id, activePdfId(doc));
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
    refreshExtras();
    shell.renderApp();
  });
  // Another tab saved. Read its committed rows and keep this tab's own edits pending.
  channel?.addEventListener('message', (ev: MessageEvent<{ deleted?: string[]; restored?: boolean; primary?: boolean }>) => {
    if (ev.data?.restored) refreshExtras();
    const deleted = Array.isArray(ev.data?.deleted) ? ev.data.deleted : [];
    if (ev.data?.primary) void loadAttachmentIndex(browserCatalogId).then(() => refreshFromOtherTab(deleted));
    else void refreshFromOtherTab(deleted);
  });
}

const restorable = '#lc-quick-search, #zl-tag-filter, #zl-add-tag, #dm-tag-input, [data-rp-search]';

/** Property fields commit on change, just before blur. Never advance their baseline or
 * destroy a live editor while the user's text is still only in the control. */
function editing(): HTMLElement | null {
  const input = document.activeElement;
  // Research dialogs commit explicitly, independently from the catalog. Keep
  // the live list current so the form can reject a removed source on save.
  if (!(input instanceof HTMLElement) || input.matches(restorable) || input.closest('#rs-editor')) return null;
  if (input.isContentEditable || input instanceof HTMLTextAreaElement) return input;
  return input instanceof HTMLInputElement &&
    !input.matches('[type=button],[type=checkbox],[type=radio],[type=submit],[type=range]') ? input : null;
}

/** These dialogs commit on Save or close, rather than on blur of an individual control. */
function deferForEditor(retry: () => void): boolean {
  const dialog = document.querySelector('#qiqqa-box-annot-editor, #qiqqa-hl-popover, #qiqqa-bib-popup-modal');
  if (dialog) {
    const observer = new MutationObserver(() => {
      if (dialog.isConnected) return;
      observer.disconnect();
      retry();
    });
    observer.observe(document.body, { childList: true });
    return true;
  }
  const input = editing();
  if (!input) return false;
  input.addEventListener('blur', retry, { once: true });
  return true;
}

let unsavedDetails = false;
let detailsWriteFailed = false;
const pendingDetails = new Set<Promise<boolean>>();
function guardDetails(event: BeforeUnloadEvent) {
  event.preventDefault();
  event.returnValue = true;
  if (orphanedNotes.size) window.setTimeout(() => recoverNote(true), 0);
}

function protectDetails(unsaved = unsavedDetails) {
  unsavedDetails = unsaved;
  if (unsaved || pendingDetails.size || docExtraStore.hasPendingNotes || catalogWriteBlocked()) window.addEventListener('beforeunload', guardDetails);
  else window.removeEventListener('beforeunload', guardDetails);
}

let stopCloseListener: (() => void) | undefined;

const orphanedNotes = new Set<string>();

function checkDeletedNotes(deleted: ReadonlySet<string>) {
  if (!docExtraStore.hasPendingNotes) return;
  if (!docExtraStore.unsavedNote(deleted)) return;
  for (const id of deleted) orphanedNotes.add(id);
  recoverNote(true);
}

function recoverNote(deleted = false) {
  const note = docExtraStore.unsavedNote(deleted ? orphanedNotes : undefined);
  if (!note) {
    if (!deleted) setToast('Save your reading note before closing Folio. Press Tab to save your edits.');
    return;
  }
  if (document.getElementById('unsaved-reading-note')) return;
  const title = state.docs.find((doc) => doc.id === note.id)?.title;
  let confirming = false;
  openStudioModal({
    id: 'unsaved-reading-note', title: 'Unsaved reading note', width: '500px',
    onClose() {
      if (deleted && docExtraStore.unsavedNote(orphanedNotes)) {
        setToastAction('An unsaved reading note belongs to a deleted paper.', 'Review note', () => recoverNote(true));
      }
    },
    render(body, modal) {
      setHtml(body, html`
        <p>${deleted
          ? 'Another window permanently deleted this paper. Its reading note is only in this window.'
          : (title ?? 'This paper') + ' has a reading note that could not be saved.'} Copy it before discarding it.</p>
        <textarea class="is-c57c25b" aria-label="Unsaved reading note" readonly></textarea>
        <button type="button" class="aug-small-btn" data-return>${deleted ? 'Keep in this window' : 'Return to editing'}</button>
        ${deleted ? html`<button type="button" class="aug-small-btn" data-copy>Copy note</button>`
          : html`<button type="button" class="aug-small-btn" data-retry>Retry save</button>`}
        <button type="button" class="aug-small-btn" data-discard>${confirming ? 'Discard unsaved note' : 'Discard…'}</button>
        <p role="status"></p>
      `);
      body.querySelector('textarea')!.value = note.text;
      body.querySelector('[data-return]')!.addEventListener('click', modal.close);
      body.querySelector('[data-copy]')?.addEventListener('click', () => {
        void copyTextReporting(note.text, 'Reading note copied.', (message) => {
          body.querySelector('[role=status]')!.textContent = message;
        });
      });
      body.querySelector('[data-retry]')?.addEventListener('click', () => {
        if (shell.saveDocExtrasToStorage() === true) modal.close();
        else body.querySelector('[role=status]')!.textContent = 'Save failed. Return to editing to review any conflicting notes.';
      });
      body.querySelector('[data-discard]')!.addEventListener('click', () => {
        if (!confirming) {
          confirming = true;
          modal.rerender();
          body.querySelector<HTMLButtonElement>('[data-return]')!.focus();
          return;
        }
        if (!docExtraStore.discardNote(note)) setToast('The note changed again. Review the latest version before discarding.');
        else orphanedNotes.delete(note.id);
        modal.close();
        if (deleted) refreshExtras();
        shell.renderWorkspace();
        if (deleted) recoverNote(true);
      });
    },
  });
}

function protectDesktopNotes() {
  if (docExtraStore.hasPendingNotes) {
    stopCloseListener ??= guardNativeClose(() => docExtraStore.hasPendingNotes, () => recoverNote());
  } else {
    stopCloseListener?.();
    stopCloseListener = undefined;
  }
}

function redrawExtras(changed: Set<string>) {
  if (!changed.size) return;
  if (deferForEditor(() => redrawExtras(changed))) return;
  for (const pane of document.querySelectorAll('[data-rp-detail]')) {
    pane.dispatchEvent(new CustomEvent('folio:paper-details', { detail: changed }));
  }
  if (!document.querySelector('#lc-listview, .doc-meta-panel') && state.tab !== 'reader') return;
  redrawBrowserCatalog();
}

function refreshExtras() {
  if (deferForEditor(refreshExtras)) return;
  const result = docExtraStore.refresh();
  if (result.saved || result.conflicts.size) protectDetails(detailsWriteFailed || result.conflicts.size > 0);
  redrawExtras(result.changed);
}

/** Browser saves and permanent deletion share one lock per library. The receipt catches
 * a window whose local storage is still stale even though it obtained the writer lock. */
type StageDetails = () => Record<string, DocExtraUserMeta> | undefined;
export async function saveBrowserExtras(cleanup?: ReadonlySet<string>, stage?: StageDetails): Promise<boolean> {
  const pending = commitBrowserExtras(cleanup, stage);
  pendingDetails.add(pending);
  protectDetails();
  try {
    return await pending;
  } finally {
    pendingDetails.delete(pending);
    protectDetails();
  }
}

async function commitBrowserExtras(cleanup?: ReadonlySet<string>, stage?: StageDetails): Promise<boolean> {
  let purged: ReadonlySet<string>;
  try {
    purged = cleanup ?? await retiredBrowserPapers();
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    reportLocalStoreProblem(`Your changes are open in this tab but NOT saved in this browser. Folio could not check for deleted papers (${reason}).`);
    detailsWriteFailed = true;
    protectDetails(true);
    return false;
  }
  const saved = await localRevisionWrite({
    name: catalogKey('folio-document-details'), subject: 'your document details', currentRevision: docExtraStore.revision,
  }, () => {
    const input = editing();
    const editingNote = input?.id === 'dm-comments' ? input.dataset.catalogDoc : undefined;
    if (editingNote) input!.addEventListener('blur', refreshExtras, { once: true });
    const replacements = stage?.();
    if (stage && !replacements) return { saved: false, conflicts: new Set<string>(), changed: new Set<string>() };
    return docExtraStore.save({ purged, cleanup: !!cleanup, editingNote, replacements });
  }, null);
  if (!cleanup && !stage) detailsWriteFailed = !saved?.saved && !saved?.conflicts.size;
  if (!cleanup || saved?.conflicts.size) protectDetails(detailsWriteFailed || !!saved?.conflicts.size);
  if (saved) redrawExtras(saved.changed);
  checkDeletedNotes(purged);
  return saved?.saved ?? false;
}

let deferredRedraw: MutationObserver | undefined;

/** Keep a draft tag and the search cursor on their original control, never on a different paper. */
function redrawBrowserCatalog(): void {
  if (deferForEditor(redrawBrowserCatalog)) return;
  const dialog = document.getElementById('rs-editor');
  if (dialog) {
    // A refreshed array is not a new library. Keep the form's original project
    // and source selection until Save or Cancel, then redraw from the live list.
    if (!deferredRedraw) {
      deferredRedraw = new MutationObserver(() => {
        if (dialog.isConnected) return;
        deferredRedraw?.disconnect();
        deferredRedraw = undefined;
        redrawBrowserCatalog();
      });
      deferredRedraw.observe(document.body, { childList: true });
    }
    return;
  }
  const input = document.activeElement;
  const control = input instanceof HTMLInputElement && input.matches(restorable) ? input : null;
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
    if (deferForEditor(() => void refreshFromOtherTab(deleted))) return;
    const trash = browserTrashDocs();
    const merged = mergeBrowserUpdate(
      [...state.docs, ...trash], userDocs(docs), baseline, new Set(deleted), skipped === 0,
    );
    const next = merged.docs.filter((d) => typeof d.trashed_at_ms !== 'number');
    for (const doc of merged.docs) docExtraStore.selectFile(doc.id, activePdfId(doc));
    const nextTrash = merged.docs.filter((d) => typeof d.trashed_at_ms === 'number');
    // Preserve the active catalog's identity on a notification with no changes.
    // A removal and addition can balance out, so length alone is insufficient.
    const changed = next.length !== state.docs.length || next.some((doc, i) => doc !== state.docs[i]);
    const trashChanged = nextTrash.length !== trash.length || nextTrash.some((doc, i) => doc !== trash[i]);
    if (changed) state.docs = next;
    if (trashChanged) setBrowserTrash(nextTrash);
    baseline = merged.baseline;
    if (changed) onCatalogSaved?.();
    if (changed || trashChanged) redrawBrowserCatalog();
    if (deleted.length) checkDeletedNotes(new Set(deleted));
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
  if (saving) return;
  if (!hasStoredChanges(persistedDocs(), baseline)) {
    // A user can undo an edit locally after a failed save.
    if (lastSaveError) {
      lastSaveError = '';
      protectDetails();
      onCatalogSaved?.();
    }
    return;
  }
  void saveBrowserLibraryNow();
}

export type BrowserSaveResult = { saved: true } | { saved: false; reason: string };

/** Commit a portal without mutating the live paper first. The existing
 * catalog writer checks the saved version in the same transaction and
 * serializes with any pending file exchange or metadata edit. */
export async function pinBrowserPortal(
  doc: DocRecord, revision: string, portal: DocRecord['portals'][number],
): Promise<BrowserSaveResult> {
  if (saving) return saving.then(() => pinBrowserPortal(doc, revision, portal));
  const current = () => state.activeLibraryId === browserCatalogId && state.docs.includes(doc) &&
    revision === pdfRevision(browserCatalogId, doc) && portal.pdfId === activePdfId(doc);
  const expected = baseline.get(doc.id);
  if (!restored || !expected || expected !== storedVersion(doc) || !current() || !doc.browserStoredPdf || lastSaveError) {
    return { saved: false, reason: 'The paper changed or is still unsaved. Reopen the PDF to pin this portal.' };
  }
  const next = structuredClone({ ...doc, localPdfBytes: undefined, portals: [...doc.portals, portal] });
  catalogWriting = true;
  protectDetails();
  const run = saveStoredDocs([next], [], browserCatalogId, new Map([[doc.id, expected]]))
    .then(({ purged }): BrowserSaveResult => {
      if (purged.length || !current()) return { saved: false, reason: 'The paper is no longer open. Check its saved portals.' };
      baseline.set(doc.id, storedVersion(next));
      doc.portals = next.portals;
      channel?.postMessage({ deleted: [] });
      return { saved: true };
    })
    .catch((error): BrowserSaveResult => ({ saved: false, reason: error instanceof Error ? error.message : String(error) }))
    .finally(() => {
      saving = null;
      catalogWriting = false;
      protectDetails();
      onCatalogSaved?.();
    });
  saving = run.then(() => undefined);
  return run;
}

/** Serialize with this tab's catalog queue and publish only a confirmed swap.
 * The store also checks the committed version and bytes against other tabs. */
export async function promoteBrowserPdf(doc: DocRecord, source: AttachmentRecord, previousName: string): Promise<OpResult<true>> {
  if (saving) return saving.then(() => promoteBrowserPdf(doc, source, previousName));
  const expected = baseline.get(doc.id);
  const validate = () => {
    if (!restored || source.library_id !== browserCatalogId || state.activeLibraryId !== browserCatalogId
      || !state.docs.includes(doc) || !expected || expected !== storedVersion(doc) || lastSaveError
      || (doc.localPdfBytes?.length && !doc.browserStoredPdf)) {
      throw new Error('The paper changed or was not saved. Reopen it before replacing the file.');
    }
  };
  const promote = async (): Promise<OpResult<true>> => {
    validate();
    const saved = await setAttachmentPrimaryInBrowser({ ...doc }, source, previousName, validate);
    baseline.set(doc.id, storedVersion(saved));
    // A local metadata edit while the transaction finished is still a draft.
    const current = state.docs.find((row) => row.id === doc.id);
    if (current && (current.browserStoredPdf || !current.localPdfBytes)) {
      current.doc_kind = saved.doc_kind;
      current.browserPdfName = saved.browserPdfName;
      current.browserStoredPdf = true;
      current.content_blake3 = saved.content_blake3;
      current.localPdfBytes = saved.localPdfBytes;
      current.page_or_spine_cnt = saved.page_or_spine_cnt;
      current.ocr_status = saved.ocr_status;
      current.browserPdfId = saved.browserPdfId;
      current.browserPdfRevision = saved.browserPdfRevision;
      current.portals = saved.portals;
      current.browserPortalFiles = saved.browserPortalFiles;
      docExtraStore.selectFile(current.id, activePdfId(current), true);
    }
    channel?.postMessage({ deleted: [], primary: true });
    await loadAttachmentIndex(browserCatalogId);
    return { ok: true, value: true };
  };
  catalogWriting = true;
  protectDetails();
  const run = promote().catch((error): OpResult<true> => ({
    ok: false, error: error instanceof Error ? error.message : String(error),
  })).finally(() => {
    saving = null;
    catalogWriting = false;
    protectDetails();
    onCatalogSaved?.();
  });
  saving = run.then(() => undefined);
  return run;
}

/** Switch only after the current catalog has been saved. An outstanding browser
 * write retains the old database handle throughout the navigation. */
export async function openBrowserCatalog(id: string): Promise<void> {
  if (isTauriRuntime()) return;
  if (id === browserCatalogId) {
    shell.openToolMdiTab('library');
    return;
  }
  if (saving) await saving;
  if (pendingDetails.size) await Promise.all(pendingDetails);
  if (unsavedDetails || docExtraStore.hasPendingNotes) {
    setToast('Some document edits are only in this window. Copy or save them before switching libraries.');
    recoverNote(true);
    return;
  }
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
  const protect = !!(pending.length || deleted.length || lastSaveError);
  if (protect) {
    catalogWriting = true;
    protectDetails();
  }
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
          if (currentDoc && currentDoc.localPdfBytes === doc.localPdfBytes) {
            currentDoc.browserStoredPdf = true;
            currentDoc.browserPdfId = doc.browserPdfId;
            currentDoc.browserPdfRevision = doc.browserPdfRevision;
            currentDoc.portals = doc.portals;
            currentDoc.browserPortalFiles = doc.browserPortalFiles;
            docExtraStore.selectFile(currentDoc.id, activePdfId(currentDoc), true);
          }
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
      lastSaveError = '';
      return { saved: true };
    })
    .catch((err: unknown): BrowserSaveResult => {
      const reason = err instanceof Error ? err.message : String(err);
      const now = Date.now();
      if (lastSaveError !== reason || now - lastErrorAt > 30000) {
        lastErrorAt = now;
        setToast(`Could not save your library in this browser (${reason}). Your changes are still open in this tab.`);
      }
      if (protect) lastSaveError = reason;
      return { saved: false, reason };
    })
    .finally(() => {
      saving = null;
      if (protect) {
        catalogWriting = false;
        protectDetails();
        if (!lastSaveError) onCatalogSaved?.();
      }
    });
  saving = run.then(() => undefined);
  return run;
}
