import { buildCitationKeyLookup } from './citation_keys';
// Library organisation glue: picks where collections live (desktop vault or this browser), runs
// the trash (move, restore, delete permanently, empty, auto-empty), the retraction check, item
// data saves and tag toggles, and hands the library screen its LibraryModelActions.

import { DOC_EXTRAS_STORAGE_KEY, setToast, setToastAction, state } from './app_state';
import { shell } from './app_shell';
import { desktopStep, isTauriRuntime, type DocRecord } from './bridge';
import { applyItemToDoc, type CslItem } from './csl_item';
import { configureLibraryModel, emptyLocalCollectionTrash, forgetDocsLocally, loadLibraryModel, libraryModelBackend, trashedCollections } from './library_collections';
import { setNotesCounter } from './library_columns';
import { findLocalDuplicatePairs } from './library_dupes_core';
import { notDuplicateIds, withoutNotDuplicates } from './library_marks';
import { loadLibraryModelPrefs, updateLibraryModelPrefs } from './library_model_prefs';
import { addToBrowserTrash, autoEmptyCutoff, browserTrashDocs, loadNativeTrash, takeFromBrowserTrash, trashEntries } from './library_trash';
import { askConfirm, type LibraryModelActions } from './library_tree_ui';
import { checkRetractions, weeklyCheckDue } from './retraction_check';
import { browserLibraryStatus, purgeBrowserLibraryTrash, setBrowserLibraryTrash } from './browser_library';
import { completeBrowserPurges, pendingBrowserPurges } from './browser_library_store';
import { purgeBrowserAttachmentsOf } from './attachments_core';
import { syncAttachmentIndex } from './main_attachments';
import { editSavedLocalRecord } from './local_store';
import { observeResearchGraph } from './research_bus';

const native = () => isTauriRuntime() && state.usingNativeVaultDocs;

let started = false;

/** Called once at start-up and after every desktop hydrate: loads collections for the active library. */
export async function syncLibraryModel(render = () => shell.renderWorkspace()): Promise<void> {
  const first = !started;
  if (first) {
    started = true;
    configureLibraryModel({ report: setToast });
    setNotesCounter(notesCountFor);
  }
  const want = native() ? { kind: 'native' as const, libraryId: state.activeLibraryId } : { kind: 'local' as const };
  const cur = libraryModelBackend();
  const same = cur.kind === want.kind && (cur.kind === 'local' || (want.kind === 'native' && cur.libraryId === want.libraryId));
  if (first || !same || want.kind === 'native') await loadLibraryModel(want);
  if (want.kind === 'native') await loadNativeTrash(want.libraryId);
  const resumeCleanup = first && browserLibraryStatus() === 'ready';
  if (!resumeCleanup || (await cleanPurgedPapers())) await autoEmptyTrash();
  void weeklyRetractionCheck();
  void syncAttachmentIndex(render);
  render();
}

// ------------------------------------------------------------------------------------- notes

let notesCache: { libraryId: string; list: unknown; docs: DocRecord[]; counts: Map<string, number> } | null = null;

/** Vault notes that link the paper by citekey ([[@key]] or @key). */
export function libraryNotesCounts(docs: DocRecord[]): Map<string, number> {
  const counts = new Map<string, number>();
  const lookup = buildCitationKeyLookup(docs, true);
  for (const n of state.notesList) {
    if (n.source_scope) {
      if (state.activeLibraryId === n.source_scope.libraryId) {
        for (const id of n.source_scope.docIds) counts.set(id, (counts.get(id) ?? 0) + 1);
      }
      continue;
    }
    const seen = new Set<string>();
    for (const m of n.markdown_cache.matchAll(/@([A-Za-z0-9_:.-]+[A-Za-z0-9_])/g)) {
      const id = lookup(m[1]).doc?.id;
      if (id && !seen.has(id)) {
        seen.add(id);
        counts.set(id, (counts.get(id) ?? 0) + 1);
      }
    }
  }
  return counts;
}

function notesCountFor(docId: string): number {
  if (!notesCache || notesCache.libraryId !== state.activeLibraryId || notesCache.list !== state.notesList || notesCache.docs !== state.docs) {
    notesCache = { libraryId: state.activeLibraryId, list: state.notesList, docs: state.docs, counts: libraryNotesCounts(state.docs) };
  }
  return notesCache.counts.get(docId) ?? 0;
}

// ------------------------------------------------------------------------------------- trash

/** Moves records to the trash (desktop: soft delete; browser: kept apart until restored). */
export async function trashDocsNow(docs: DocRecord[]): Promise<number> {
  if (!docs.length) return 0;
  let moved = 0;
  if (native()) {
    for (const d of docs) {
      const r = await desktopStep('soft_delete_document', { docId: d.id }, `move "${d.title.slice(0, 32)}" to the trash`, setToast);
      if (r.ok) moved += 1;
    }
    await shell.hydrateFromNativeDesktop(true);
    await loadNativeTrash(state.activeLibraryId);
  } else if (isTauriRuntime()) {
    const ids = new Set(docs.map((d) => d.id));
    const live = state.docs.filter((d) => ids.has(d.id));
    state.docs = state.docs.filter((d) => !ids.has(d.id));
    addToBrowserTrash(live);
    moved = live.length;
  } else {
    const result = await setBrowserLibraryTrash(docs.map((d) => d.id), Date.now());
    if (!result.saved) {
      setToast(`Could not move the papers to the trash. ${result.reason}`);
      return 0;
    }
    if (result.purged && !result.count) setToast('The papers were permanently deleted in another tab.');
    moved = result.count;
  }
  return moved;
}

async function restoreDocs(ids: string[]): Promise<void> {
  let n = 0;
  if (native()) {
    for (const id of ids) {
      const r = await desktopStep('restore_document', { docId: id }, 'restore the paper', setToast);
      if (r.ok) n += 1;
    }
    await shell.hydrateFromNativeDesktop(true);
    await loadNativeTrash(state.activeLibraryId);
  } else if (isTauriRuntime()) {
    const back = takeFromBrowserTrash(ids);
    state.docs = [...back, ...state.docs.filter((d) => !ids.includes(d.id))];
    n = back.length;
  } else {
    const result = await setBrowserLibraryTrash(ids, null);
    if (!result.saved) {
      setToast(`Could not restore the papers. ${result.reason}`);
      return;
    }
    n = result.count;
    if (result.purged) {
      const skipped = result.purged === 1 ? 'A paper was permanently deleted in another tab.'
        : `${result.purged} papers were permanently deleted in another tab.`;
      setToast(n ? `Restored ${n} paper${n === 1 ? '' : 's'}. ${skipped}` : skipped);
      shell.renderWorkspace();
      return;
    }
  }
  if (n) setToast(`Restored ${n} paper${n === 1 ? '' : 's'} to the library.`);
  shell.renderWorkspace();
}

/** Cleans separate stores only once the record and its primary PDF have been removed. */
async function cleanPurgedPapers(ids?: readonly string[]): Promise<boolean> {
  const failures: string[] = [];
  try {
    const work = await pendingBrowserPurges(ids);
    if (!work.length) return true;
    const purged = work.map((item) => item.id);
    if (!(await forgetDocsLocally(purged))) failures.push('collection links');
    const savedExtras = editSavedLocalRecord(DOC_EXTRAS_STORAGE_KEY, 'the extra document details', (extras) => {
      const found = purged.filter((id) => Object.hasOwn(extras, id));
      for (const id of found) delete extras[id];
      return found.length > 0;
    });
    if (savedExtras) {
      for (const id of purged) delete state.docExtras[id];
      observeResearchGraph();
    } else {
      failures.push('annotations and extra details');
    }
    try {
      await purgeBrowserAttachmentsOf(purged);
    } catch (err) {
      failures.push(`extra attachments (${err instanceof Error ? err.message : String(err)})`);
    }
    if (!failures.length) {
      if (await completeBrowserPurges(work)) return true;
      failures.push('new data from another tab');
    }
  } catch (err) {
    failures.push(`cleanup status (${String(err)})`);
  }
  setToastAction(`Papers were deleted, but some data still needs cleanup: ${failures.join(', ')}. Folio retries when you reopen the library.`, 'Retry cleanup', () => {
    void cleanPurgedPapers(ids).then((cleaned) => {
      if (cleaned) setToast('Finished cleaning up the deleted papers.');
    });
  });
  return false;
}

async function purgeDocs(ids: string[], quiet = false): Promise<number | null> {
  let n = 0;
  if (native()) {
    for (const id of ids) {
      const r = await desktopStep<boolean>('purge_document', { docId: id }, 'delete the paper permanently', setToast);
      if (r.ok && r.value) n += 1;
    }
    await loadNativeTrash(state.activeLibraryId);
    // The engine deleted the items' files with them; refresh the attachment columns.
    if (n) void syncAttachmentIndex();
  } else {
    if (isTauriRuntime()) {
      // The desktop's sample library has no persistent records.
      const requested = new Set(ids);
      const existing = browserTrashDocs().filter((doc) => requested.has(doc.id)).map((doc) => doc.id);
      if (!(await forgetDocsLocally(existing))) return null;
      n = takeFromBrowserTrash(existing).length;
      for (const id of existing) delete state.docExtras[id];
      shell.saveDocExtrasToStorage();
    } else {
      const result = await purgeBrowserLibraryTrash(ids);
      if (!result.saved) {
        setToast(`Could not delete the papers permanently. ${result.reason}`);
        return null;
      }
      n = result.ids.length;
      if (n && !(await cleanPurgedPapers(result.ids))) {
        shell.renderWorkspace();
        return null;
      }
    }
  }
  if (n && !quiet) setToast(`Deleted ${n} paper${n === 1 ? '' : 's'} permanently.`);
  shell.renderWorkspace();
  return n;
}

async function emptyTrash(): Promise<void> {
  const docs = trashEntries(native());
  if (!(await askConfirm('Empty the trash?', `${docs.length} paper${docs.length === 1 ? '' : 's'} and every trashed collection are removed for good, with the papers' stored files and removed attachments (files another item still uses are kept; linked files on disk are never deleted). This cannot be undone.`, 'Empty trash'))) return;
  await emptyTrashOlderThan(null, false);
}

/** Removes everything trashed before `cutoff` (null = everything). */
async function emptyTrashOlderThan(cutoff: number | null, quiet: boolean): Promise<void> {
  if (native()) {
    const r = await desktopStep<[number, number]>('empty_trash', { libraryId: state.activeLibraryId, olderThanMs: cutoff }, 'empty the trash', setToast);
    await loadLibraryModel({ kind: 'native', libraryId: state.activeLibraryId });
    await loadNativeTrash(state.activeLibraryId);
    if (r.ok && (r.value[0] || r.value[1] || !quiet)) {
      setToast(`${quiet ? 'Auto-empty removed' : 'Removed'} ${r.value[0]} paper${r.value[0] === 1 ? '' : 's'} and ${r.value[1]} collection${r.value[1] === 1 ? '' : 's'} from the trash.`);
    }
  } else {
    const docs = trashEntries(false).filter((e) => cutoff === null || (e.deletedAtMs > 0 && e.deletedAtMs < cutoff));
    const n = docs.length ? await purgeDocs(docs.map((e) => e.doc.id), true) : 0;
    if (n === null) return;
    const c = await emptyLocalCollectionTrash(cutoff);
    if (c !== null && (n || c || !quiet)) setToast(`${quiet ? 'Auto-empty removed' : 'Removed'} ${n} paper${n === 1 ? '' : 's'} and ${c} collection${c === 1 ? '' : 's'} from the trash.`);
  }
  shell.renderWorkspace();
}

async function autoEmptyTrash(): Promise<void> {
  const cut = autoEmptyCutoff(loadLibraryModelPrefs().trashAutoEmptyDays);
  if (cut === null) return;
  const anyDocs = trashEntries(native()).some((e) => e.deletedAtMs > 0 && e.deletedAtMs < cut);
  const anyCols = trashedCollections().some((c) => {
    const deletedAt = c.deleted_at_ms ?? 0;
    return deletedAt > 0 && deletedAt < cut;
  });
  if (anyDocs || anyCols) await emptyTrashOlderThan(cut, true);
}

// ------------------------------------------------------------------------------- retractions

async function runRetractionCheck(docs: DocRecord[], quietWhenClear = false): Promise<void> {
  const withDoi = docs.filter((d) => d.doi);
  if (!withDoi.length) {
    if (!quietWhenClear) setToast('None of these papers has a DOI, so they cannot be checked for retractions.');
    return;
  }
  setToast(`Checking ${withDoi.length} DOI${withDoi.length === 1 ? '' : 's'} with Crossref for retractions…`);
  const res = await checkRetractions(withDoi.map((d) => d.doi), {
    onProgress: (done, total) => {
      if (total > 10 && done % 10 === 0) setToast(`Checking for retractions: ${done} of ${total}…`);
    },
  });
  const parts = [`Checked ${res.checked} paper${res.checked === 1 ? '' : 's'} with Crossref`];
  if (res.flagged.length) parts.push(`${res.flagged.length} retracted or under an expression of concern (see Retracted items)`);
  else parts.push('none retracted');
  if (res.notInCrossref.length) parts.push(`${res.notInCrossref.length} DOI${res.notInCrossref.length === 1 ? ' is' : 's are'} not in Crossref and could not be checked`);
  if (res.failed.length) parts.push(`${res.failed.length} could not be checked (${res.failed[0].error})`);
  if (res.skippedNoDoi) parts.push(`${res.skippedNoDoi} without a DOI skipped`);
  if (!quietWhenClear || res.flagged.length || res.failed.length) setToast(`${parts.join('; ')}.`);
  shell.renderWorkspace();
}

async function weeklyRetractionCheck(): Promise<void> {
  const p = loadLibraryModelPrefs();
  if (!weeklyCheckDue(p.weeklyRetractionCheck, p.lastRetractionCheckMs)) return;
  updateLibraryModelPrefs({ lastRetractionCheckMs: Date.now() });
  await runRetractionCheck(state.docs, true);
}

// --------------------------------------------------------------------------------- item data

async function saveItem(doc: DocRecord, item: CslItem): Promise<boolean> {
  const extra = shell.getDocExtra(doc);
  applyItemToDoc(doc, item, extra);
  doc.modified_at_ms = Date.now();
  const ok = await shell.persistDocMutation(doc, [], { csl: item });
  if (!ok) return false;
  setToast(`Saved "${doc.title.slice(0, 50)}".`);
  shell.renderWorkspace();
  return true;
}

function setTag(docs: DocRecord[], tag: string, add: boolean): void {
  let n = 0;
  for (const d of docs) {
    const has = d.tags.some((t) => t.toLowerCase() === tag.toLowerCase());
    if (add && !has) {
      d.tags = [...d.tags, tag];
      void shell.persistDocMutation(d, [tag]);
      n++;
    } else if (!add && has) {
      const removed = d.tags.filter((t) => t.toLowerCase() === tag.toLowerCase());
      d.tags = d.tags.filter((t) => t.toLowerCase() !== tag.toLowerCase());
      void import('./main_library_actions').then((m) => m.removeDocTags(d, removed));
      if (!native()) void shell.persistDocMutation(d);
      n++;
    }
  }
  setToast(n ? `${add ? 'Added' : 'Removed'} "${tag}" ${add ? 'to' : 'from'} ${n} paper${n === 1 ? '' : 's'}.` : `Nothing to change for "${tag}".`);
  shell.renderWorkspace();
}

// ------------------------------------------------------------------------------- duplicates

let dupCache: { docs: DocRecord[]; clusters: unknown; marks: string; ids: Set<string>; partners: Map<string, string[]> } | null = null;

function duplicateData(): { ids: Set<string>; partners: Map<string, string[]> } {
  const marks = readMarksSig();
  if (dupCache && dupCache.docs === state.docs && dupCache.clusters === state.duplicateClusters && dupCache.marks === marks) return dupCache;
  const ids = new Set<string>();
  const partners = new Map<string, string[]>();
  const link = (a: string, b: string) => {
    ids.add(a);
    ids.add(b);
    for (const [x, y] of [[a, b], [b, a]]) {
      const l = partners.get(x) ?? [];
      if (!l.includes(y)) l.push(y);
      partners.set(x, l);
    }
  };
  // Pairs the user marked "not duplicates" are left out.
  for (const c of withoutNotDuplicates(state.duplicateClusters)) link(c.primary_id, c.duplicate_id);
  for (const p of withoutNotDuplicates(findLocalDuplicatePairs(state.docs))) link(p.primary_id, p.duplicate_id);
  dupCache = { docs: state.docs, clusters: state.duplicateClusters, marks, ids, partners };
  return dupCache;
}

function readMarksSig(): string {
  return [...notDuplicateIds()].sort().join(',');
}

/** Records in a duplicate pair: the duplicate audit's clusters, else the library's own DOI/title check. */
function duplicateIds(): Set<string> {
  return duplicateData().ids;
}

/** The records a record is paired with as a likely duplicate. */
export function duplicatePartners(docId: string): string[] {
  return duplicateData().partners.get(docId) ?? [];
}

export const libraryModelActions: LibraryModelActions = {
  native,
  rerender: () => shell.renderWorkspace(),
  toast: setToast,
  trashDocs: async (docs) => {
    const n = await trashDocsNow(docs);
    if (n) setToast(`Moved ${n} paper${n === 1 ? '' : 's'} to the trash. Restore ${n === 1 ? 'it' : 'them'} from Trash in the collections pane.`);
    shell.renderApp();
  },
  restoreDocs,
  purgeDocs: async (ids) => {
    await purgeDocs(ids);
  },
  emptyTrash,
  refreshTrash: async () => {
    if (native()) await loadNativeTrash(state.activeLibraryId);
  },
  duplicateIds,
  checkRetractions: (docs) => runRetractionCheck(docs),
  saveItem,
  setTag,
  notesCount: notesCountFor,
  duplicatePartners,
  lastRead: (d) => shell.getDocExtra(d).dateLastRead || '',
};

/** Trash size for the collections pane. */
export function trashCount(): number {
  return native() ? trashEntries(true).length : browserTrashDocs().length;
}
