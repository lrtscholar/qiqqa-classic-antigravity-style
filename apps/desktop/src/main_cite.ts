// Citing and writing — shell wiring: Create Bibliography, Quick Copy (keys and drag), the style
// manager in Configuration, auto-export, manuscript scans, and the answers to the connector's
// /folio/export and /folio/cayw requests.

import { setToast, state } from './app_state';
import { catalogKey } from './browser_catalog';
import { fullTextResultFor, withFullTextDocuments } from './fulltext_search';
import type { DocRecord } from './bridge';
import { desktopStep, invokeDesktopOrThrow, isTauriRuntime, listenDesktopEvent } from './bridge';
import { getDocExtra, openToolMdiTab, saveDocExtrasToStorage } from './main_shell_actions';
import { saveBrowserLibraryNow, userDocs } from './browser_library';
import { shell } from './app_shell';
import { copyRichText, copyText } from './copy_text';
import { onLocalStoreChange } from './local_store';
import { newId } from './new_id';
import { chordLabel } from './ui_customization';
import { loadSmartCollections, saveSmartCollections, type SmartLibraryCollection } from './library_pro';
import { applySavedFacets } from './library_smart_ui';
import { applyLibraryFilters, createDefaultLibraryFilters } from './qiqqa_library_filters';
import { openBibliographyDialog } from './bibliography_dialog';
import { renderCiteSettings } from './cite_settings_ui';
import { openManuscriptScanDialog } from './manuscript_scan_ui';
import { caywPickFor, openCaywPicker } from './cayw_picker';
import { renderedCaywAnswer, textCaywAnswer, type CaywAnswer } from './cayw_answer';
import { setQuickCopyDragProvider } from './quick_copy_drag';
import { distinctCslItems, DuplicateExportKeyError, exportDocs, type DocWithExtra } from './csl_items_core';
import { EXPORT_FORMATS, parseQuickCopy, type ExportFormatId } from './csl_style_core';
import { loadCitePrefs, loadCslLibrary } from './csl_style_store';
import { clipboardHtml, renderCitations, type RenderedPiece } from './csl_render';
import { citationSourceFromCollections, loadAutoExports, readConnectorCitationSource, scheduleAutoExportsOnChange, setAutoExportSource, type CitationExportSource } from './auto_export';
import { exportsForChange, findCollectionByRef, textHash, type AutoExportLibrary, type AutoExportScope } from './auto_export_core';
import { buildCollectionTree, docIdsInCollection, listCollections, localLibraryModelReady, onLibraryModelChange } from './library_collections';
import { CAYW_PICKER_MS, caywKeyConflict, caywKeyCounts, caywOutcome, docsForPicks, isRenderedCayw, type CaywFormat, type CaywPick } from './cayw_core';
import { describeDesktopError } from './desktop_step';
import { advancedContext, advancedPredicate } from './adv_search_ui';
import { compileToQuery, normalizeGroup } from './adv_search_core';
import { libraryModelActions, libraryNotesCounts } from './main_library_model';
import { html } from './html_util';

const withExtra = (docs: DocRecord[]): DocWithExtra[] => docs.map((doc) => ({ doc, extra: getDocExtra(doc) }));
const exportExtra = (doc: DocRecord) => getDocExtra(doc, null);
const withExportExtra = (docs: DocRecord[]): DocWithExtra[] => docs.map((doc) => ({ doc, extra: exportExtra(doc) }));

/** The optional treegrid owns the whole selection, including an explicit
 * empty selection. Classic keeps the checked-papers, then current-paper rule. */
function selectedPaperIds(): Set<string> {
  const tree = state.libFilters.treeSelection;
  if (tree) {
    if (state.tab === 'library') return new Set(tree.libraryId === state.activeLibraryId ? tree.ids : []);
    return new Set([state.selectedDocId]);
  }
  const checked = new Set(state.libFilters.checkedDocIds);
  return checked.size ? checked : new Set([state.selectedDocId]);
}

function selectedPapers(docs = state.docs, ids = selectedPaperIds()): DocRecord[] {
  if (state.tab !== 'library' || !state.libFilters.treeSelection) return docs.filter((doc) => ids.has(doc.id));
  const available = docs === state.docs
    ? withFullTextDocuments(docs, fullTextResultFor(state.searchQuery, state.activeLibraryId)) : docs;
  const byId = new Map(available.map((doc) => [doc.id, doc]));
  return Array.from(ids, (id) => byId.get(id)).filter((doc): doc is DocRecord => !!doc);
}

/** Papers a smart collection shows (same rules as clicking it in the library). */
export function docsInSmartCollection(sc: SmartLibraryCollection, input?: CitationExportSource): DocRecord[] {
  const f = createDefaultLibraryFilters();
  const records = input?.docs ?? state.docs;
  const extra = input ? exportExtra : getDocExtra;
  if (sc.facets) applySavedFacets(sc, f);
  if (sc.minYear) f.facets.year.selected = [...new Set(records.map((d) => d.year).filter((y): y is number => typeof y === 'number' && y >= sc.minYear!).map(String))];
  if (sc.onlyFavourites) f.facets.rating.selected = ['★ Favourite'];
  if (sc.stage) f.facets.stage.selected = [sc.stage];
  let docs = applyLibraryFilters(records, sc.query || '', f, extra).map((r) => r.doc);
  // Saved advanced searches the query language cannot express carry their conditions.
  const adv = normalizeGroup(sc.advanced);
  if (adv && compileToQuery(adv) === null) {
    const counts = input ? libraryNotesCounts(records) : null;
    const ctx = advancedContext(extra, counts ? (id) => counts.get(id) ?? 0 : libraryModelActions.notesCount);
    if (input) ctx.collectionIds = input.collectionIds;
    const predicate = advancedPredicate(adv, ctx);
    if (predicate) docs = docs.filter(predicate);
  }
  if (sc.onlyAnnotated) {
    docs = docs.filter((d) => {
      const ex = extra(d);
      return (ex.highlights?.length ?? 0) + (ex.boxAnnotations?.length ?? 0) > 0;
    });
  }
  return docs;
}

function citationExportLibrary(): AutoExportLibrary | null {
  if (!isTauriRuntime()) return {
    id: catalogKey('browser'),
    title: state.libraries.find((lib) => lib.id === state.activeLibraryId)?.title ?? 'Browser library',
  };
  const load = state.citationLibraryLoad;
  if (!load || load.libraryId !== state.activeLibraryId) return null;
  if (!load.native) return localLibraryModelReady() ? { id: 'sample', title: 'Sample library' } : null;
  return {
    id: `vault:${load.libraryId}`,
    title: state.libraries.find((library) => library.id === load.libraryId)?.title ?? load.libraryId,
  };
}

function captureLocalCitationSource(library: string): CitationExportSource | null {
  if (citationExportLibrary()?.id !== library) return null;
  const collections = listCollections();
  const memberships = collections.flatMap(({ id }) => [...docIdsInCollection(id)].map((docId): [string, string] => [id, docId]));
  const docs = state.docs.map((doc) => ({
    ...doc,
    tags: [...doc.tags],
    auto_tags: [...doc.auto_tags],
    csl: doc.csl && structuredClone(doc.csl),
  }));
  return citationSourceFromCollections(docs, collections, memberships);
}

async function readCitationExportSource(library: AutoExportLibrary): Promise<CitationExportSource> {
  if (citationExportLibrary()?.id !== library.id) throw new Error('The export library changed or is still loading.');
  const snapshot = await readConnectorCitationSource(library.id, captureLocalCitationSource);
  if (citationExportLibrary()?.id !== library.id) throw new Error('The export library changed while its records were loading.');
  return snapshot;
}

function docsInCollection(input: CitationExportSource, id: string, subcollections: boolean): DocRecord[] | null {
  if (!input.collections.some((col) => col.id === id && col.deleted_at_ms === null)) return null;
  const ids = input.collectionDocs(id, subcollections);
  return input.docs.filter((d) => ids.has(d.id));
}

function resolveScope(input: CitationExportSource, scope: AutoExportScope): DocRecord[] | null {
  if (scope.kind === 'library') return input.docs;
  if (scope.kind === 'tag') return input.docs.filter((d) => d.tags.includes(scope.tag));
  if (scope.kind === 'collection') return docsInCollection(input, scope.id, scope.subcollections);
  const sc = loadSmartCollections().find((c) => c.id === scope.id);
  return sc ? docsInSmartCollection(sc, input) : null;
}

export function openBibliographyForDocs(docs: DocRecord[], label: string): void {
  openBibliographyDialog({
    sourceLabel: label,
    items: withExtra(docs),
    onToast: setToast,
    onManageStyles: () => openToolMdiTab('settings', 'Configuration (Shift-F1)', 'settings'),
  });
}

export function openBibliographyForSelectionNow(): void {
  const docs = selectedPapers();
  openBibliographyForDocs(docs, `${docs.length} selected paper${docs.length === 1 ? '' : 's'}`);
}

async function tagManuscriptDocs(library: AutoExportLibrary, ids: string[], tag: string): Promise<number | null> {
  if (citationExportLibrary()?.id !== library.id) {
    setToast(`Reopen ${library.title} to tag the papers from this scan.`);
    return null;
  }
  if (library.id.startsWith('vault:')) {
    const libraryId = library.id.slice('vault:'.length);
    const result = await desktopStep<string[]>('tag_library_documents', { libraryId, docIds: ids, tag }, 'save the manuscript tag', setToast);
    if (!result.ok) return null;
    if (citationExportLibrary()?.id === library.id) await shell.hydrateFromNativeDesktop(false, libraryId, true);
    return result.value.length;
  }
  if (library.id !== catalogKey('browser')) return null;
  const targets = new Set(ids);
  const docs = userDocs().filter((doc) => targets.has(doc.id));
  const changes = docs.filter((doc) => !doc.tags.includes(tag)).map((doc) => ({
    doc, before: doc.tags, after: [...doc.tags, tag],
  }));
  for (const { doc, after } of changes) doc.tags = after;
  if (changes.length) {
    const result = await saveBrowserLibraryNow();
    if (!result.saved) {
      for (const { doc, before, after } of changes) if (doc.tags === after) doc.tags = before;
      setToast(`The manuscript tag could not be saved (${result.reason}).`);
      return null;
    }
  }
  shell.renderWorkspace();
  return userDocs().filter((doc) => targets.has(doc.id)).length;
}

function saveManuscriptCollection(tag: string): string | null {
  const collections = loadSmartCollections();
  const byName = new Map(collections.map((view) => [view.name, view]));
  let available = tag;
  for (let suffix = 2; ; suffix++) {
    const existing = byName.get(available);
    if (!existing) break;
    const tags = existing.facets?.tags;
    const isTagView = !existing.query && Object.keys(existing.facets ?? {}).length === 1 &&
      tags?.selected.length === 1 && tags.selected[0] === tag && tags.op === 'OR' && !tags.negate &&
      Object.keys(existing).every((key) => ['id', 'name', 'query', 'facets'].includes(key));
    if (isTagView) return existing.name;
    available = `${tag} (${suffix})`;
  }
  const view: SmartLibraryCollection = { id: newId('sc'), name: available, query: '', facets: { tags: { selected: [tag], op: 'OR', negate: false } } };
  return saveSmartCollections([...collections, view]) ? available : null;
}

export function openManuscriptScanNow(): void {
  const library = citationExportLibrary();
  if (!library) {
    setToast('The library is still loading. Try scanning the manuscript again.');
    return;
  }
  void readCitationExportSource(library).then(({ docs }) => {
    openManuscriptScanDialog({
      docs,
      libraryTitle: library.title,
      taggableIds: library.id.startsWith('vault:') ? undefined
        : new Set(library.id === catalogKey('browser') ? userDocs(docs).map((doc) => doc.id) : []),
      onToast: setToast,
      onTagDocs: (ids, tag) => tagManuscriptDocs(library, ids, tag),
      onSaveSmartCollection: saveManuscriptCollection,
    });
  }, (error) => setToast(`Could not read the library for this scan: ${describeDesktopError(error)}`));
}

/** Configuration → Citing and writing. */
export function mountCiteSettings(host: HTMLElement): void {
  renderCiteSettings(host, {
    onToast: setToast,
    smartCollections: () => loadSmartCollections().map((c) => ({ id: c.id, name: c.name })),
    collections: () => buildCollectionTree(listCollections(), new Set(listCollections().map((c) => c.id))).map((r) => ({ id: r.collection.id, name: r.collection.name, depth: r.depth })),
    tags: () => [...new Set(state.docs.flatMap((d) => d.tags))].sort((a, b) => a.localeCompare(b)),
    apiSettings: async () => {
      try {
        const s = await invokeDesktopOrThrow<{ enabled: boolean; token: string }>('get_local_api_settings');
        return { enabled: s.enabled === true, token: s.token || '' };
      } catch {
        // The section shows that the setting could not be read.
        return null;
      }
    },
    setApiEnabled: async (on) => {
      let allowWrite = false;
      try {
        allowWrite = on && (await invokeDesktopOrThrow<{ allowWrite: boolean }>('get_local_api_settings')).allowWrite === true;
      } catch {
        // Keep write access off when the current setting cannot be read.
      }
      const res = await desktopStep<{ enabled: boolean; token: string }>('set_local_api_settings', { enabled: on, allowWrite }, 'change the local API setting', setToast);
      return res.ok ? { enabled: res.value.enabled === true, token: res.value.token || '' } : null;
    },
    quickCopyShortcuts: () => ({ bibliography: chordLabel('quickCopyBibliography'), citation: chordLabel('quickCopyCitation') }),
    onScanManuscript: openManuscriptScanNow,
  });
}

/** Formats papers with the Quick Copy setting. */
async function quickCopyPieces(docs: DocRecord[], mode: 'bibliography' | 'citation'): Promise<{ pieces: RenderedPiece[]; exportText: string | null; label: string }> {
  const prefs = loadCitePrefs();
  const qc = parseQuickCopy(prefs.quickCopy);
  if (qc.kind === 'export') {
    return { pieces: [], exportText: exportDocs(withExtra(docs), qc.format), label: EXPORT_FORMATS.find((f) => f.id === qc.format)?.label ?? qc.format };
  }
  const lib = await loadCslLibrary();
  const items = distinctCslItems(withExtra(docs));
  const res = await renderCitations(
    {
      items,
      styleKey: lib.styles.some((s) => s.key === qc.key) ? qc.key : prefs.defaultStyle,
      locale: prefs.locale,
      // A citation of several papers is one cluster, as in a document.
      clusters: mode === 'citation' ? [items.map((i) => ({ id: i.cslId }))] : [],
      bibliography: mode === 'bibliography',
    },
    lib.styles,
    lib.locales,
    prefs
  );
  return { pieces: mode === 'bibliography' ? res.entries : res.citations, exportText: null, label: res.styleTitle };
}

export async function quickCopyNow(mode: 'bibliography' | 'citation'): Promise<void> {
  const docs = selectedPapers();
  if (docs.length === 0) {
    setToast('Select or check papers in the library first.');
    return;
  }
  try {
    const { pieces, exportText, label } = await quickCopyPieces(docs, mode);
    const what = `${docs.length} paper${docs.length === 1 ? '' : 's'}`;
    if (exportText !== null) {
      const r = await copyText(exportText);
      setToast(r.ok ? `Copied ${what} as ${label}.` : `Could not copy to the clipboard: ${r.error}`);
      return;
    }
    const text = pieces.map((p) => p.text).join('\n');
    const markup = clipboardHtml(pieces);
    const r = loadCitePrefs().copyAsHtml ? await copyRichText(markup, text) : await copyText(text);
    setToast(r.ok ? `Copied the ${mode} of ${what} (${label}).` : `Could not copy to the clipboard: ${r.error}`);
  } catch (e) {
    setToast(`Could not format the ${mode}: ${describeDesktopError(e)}`);
  }
}

// ---------------------------------------------------------------------------------------------
// Drag papers into another app as a formatted bibliography.
// ---------------------------------------------------------------------------------------------

const dragCache = new Map<string, { html: string; text: string }>();

function installDragProvider(): void {
  setQuickCopyDragProvider({
    warm: (ids) => {
      if (!ids.length || ids.length > 50) return;
      const key = JSON.stringify([state.activeLibraryId, ids]);
      if (dragCache.has(key)) return;
      const docs = selectedPapers(state.docs, new Set(ids));
      if (docs.length !== ids.length) return;
      void quickCopyPieces(docs, 'bibliography')
        .then(({ pieces, exportText }) => {
          if (dragCache.size > 30) dragCache.clear();
          if (exportText !== null) dragCache.set(key, { html: html`<pre>${exportText}</pre>`.toString(), text: exportText });
          else
            dragCache.set(key, {
              html: clipboardHtml(pieces),
              text: pieces.map((p) => p.text).join('\n'),
            });
        })
        .catch(() => {
          // Without a formatted version the drag still carries the citekeys as plain text.
        });
    },
    get: (ids) => dragCache.get(JSON.stringify([state.activeLibraryId, ids])) ?? null,
  });
  // Formatting depends on the records and the settings; drop stale entries when either changes.
  onLocalStoreChange((key) => {
    if (key === catalogKey('folio_qiqqa_doc_extra_v5') || key === 'folio_cite_prefs_v1') dragCache.clear();
  });
}

// ---------------------------------------------------------------------------------------------
// Connector requests: GET /folio/export and GET /folio/cayw.
// ---------------------------------------------------------------------------------------------

interface CiteRequestEvent {
  id: number;
  request:
    | { kind: 'export'; format: ExportFormatId; library?: string | null; collection: string | null; subcollections?: boolean; tag: string | null }
    | { kind: 'cayw'; format: CaywFormat; brackets: boolean; command: string | null; clipboard: boolean; selected?: boolean; style?: string | null; html?: boolean };
}

/** Answers a pending connector request. False when the editor is no longer waiting. */
async function reply(id: number, status: number, body: string, contentType = 'text/plain; charset=utf-8'): Promise<boolean> {
  try {
    return (await invokeDesktopOrThrow<boolean>('resolve_cite_request', { id, status, contentType, body })) === true;
  } catch (e) {
    setToast(`Could not answer the editor's request: ${describeDesktopError(e)}`);
    return false;
  }
}

/** Tells the desktop the picker for a request is on screen. False when the request expired. */
async function markShown(id: number): Promise<boolean> {
  try {
    return (await invokeDesktopOrThrow<boolean>('cite_request_shown', { id })) === true;
  } catch (e) {
    setToast(`Could not open the citation picker for your editor: ${describeDesktopError(e)}`);
    return false;
  }
}

/**
 * The papers a pull export asks for. `collection` names a collection (id, name or
 * "Parent/Child" path; with `subcollections`, papers in collections under it too) or, failing
 * that, a smart collection (id or name).
 */
function exportScopeFor(input: CitationExportSource, collection: string | null, tag: string | null, subcollections = false): { docs: DocRecord[] } | { error: string } {
  const byTag = (docs: DocRecord[]) => (tag ? docs.filter((d) => d.tags.includes(tag)) : docs);
  if (collection) {
    const col = findCollectionByRef(input.collections, collection);
    if (col) return { docs: byTag(docsInCollection(input, col.id, subcollections) ?? []) };
    const want = collection.trim().toLowerCase();
    const sc = loadSmartCollections().find((c) => c.id === collection || c.name.trim().toLowerCase() === want);
    if (!sc) return { error: `No collection or smart collection named "${collection}" (or the name matches more than one collection; use its id or "Parent/Child" path)` };
    return { docs: byTag(docsInSmartCollection(sc, input)) };
  }
  return { docs: byTag(input.docs) };
}

let caywChain: Promise<void> = Promise.resolve();

async function handleCiteRequest(ev: CiteRequestEvent): Promise<void> {
  const req = ev.request;
  if (req.kind === 'export') {
    const library = citationExportLibrary();
    if (!req.library && !library) {
      await reply(ev.id, 503, 'The active library is still loading. Try the export again.');
      return;
    }
    try {
      const input = req.library
        ? await readConnectorCitationSource(req.library, captureLocalCitationSource)
        : await readCitationExportSource(library!);
      const scope = exportScopeFor(input, req.collection, req.tag, req.subcollections === true);
      if ('error' in scope) {
        await reply(ev.id, 404, scope.error);
        return;
      }
      const body = exportDocs(withExportExtra(scope.docs), req.format);
      const type = req.format === 'csljson' ? 'application/json; charset=utf-8' : req.format === 'ris' ? 'application/x-research-info-systems; charset=utf-8' : 'application/x-bibtex; charset=utf-8';
      await reply(ev.id, 200, body, type);
    } catch (e) {
      const detail = describeDesktopError(e);
      if (e instanceof DuplicateExportKeyError) await reply(ev.id, 409, detail);
      else await reply(ev.id, 503, `Could not read the complete export: ${detail}`);
    }
    return;
  }
  // Capture identity and selection at request arrival, before this picker waits its turn.
  const library = citationExportLibrary();
  if (!library) {
    await reply(ev.id, 503, 'The active library is still loading. Try the citation again.');
    return;
  }
  const readDocs = async (): Promise<DocRecord[] | null> => {
    try {
      return (await readConnectorCitationSource(library.id, captureLocalCitationSource)).docs;
    } catch (e) {
      await reply(ev.id, 503, `Could not read the citation library: ${describeDesktopError(e)}`);
      return null;
    }
  };
  // Render from the picker or selection's copy of the library records.
  const answerFor = async (docs: DocRecord[], picks: CaywPick[], counts: ReadonlyMap<string, number>): Promise<CaywAnswer> => {
    if (!isRenderedCayw(req.format)) return textCaywAnswer(picks, req.format, { brackets: req.brackets, command: req.command ?? undefined }, counts);
    if (picks.length === 0) return { status: 200, body: '', contentType: 'text/plain; charset=utf-8' };
    try {
      return await renderedCaywAnswer(withExportExtra(docsForPicks(docs, picks)), picks, req.format, { style: req.style, html: req.html, keyCounts: counts });
    } catch (e) {
      return { status: 500, body: `Could not format the citation: ${describeDesktopError(e)}`, contentType: 'text/plain; charset=utf-8' };
    }
  };
  if (req.selected) {
    // selected=1: the papers checked or selected in the library, without a picker.
    const pickedIds = selectedPaperIds();
    const records = await readDocs();
    if (!records) return;
    const docs = selectedPapers(records, pickedIds);
    if (docs.length === 0) {
      await reply(ev.id, 404, 'No papers are selected in the Folio Studio library');
      return;
    }
    const ans = await answerFor(records, docs.map(caywPickFor), caywKeyCounts(records));
    const delivered = await reply(ev.id, ans.status, ans.body, ans.contentType);
    if (ans.status !== 200) {
      setToast(ans.body);
      return;
    }
    if (req.clipboard) {
      const r = await copyText(ans.body);
      if (!r.ok) setToast(`Could not copy the citation: ${r.error}`);
    }
    if (!delivered) setToast('An editor asked for the selected papers but stopped waiting.');
    return;
  }
  // One picker at a time; later requests wait their turn. Each picker's time limit starts when
  // it is shown (the desktop is told so), and the picker closes before the editor gives up.
  caywChain = caywChain.then(async () => {
    const docs = await readDocs();
    if (!docs) return;
    const counts = caywKeyCounts(docs);
    if (!(await markShown(ev.id))) {
      setToast('An editor asked for a citation, but stopped waiting before the picker could open.');
      return;
    }
    await new Promise<void>((resolve) => {
      const settle = async (text: string, delivered: boolean, reason: 'done' | 'expired') => {
        const out = caywOutcome(text, delivered, reason);
        if (text && (req.clipboard || out.copy)) {
          const r = await copyText(text);
          if (!r.ok && out.copy) {
            setToast(`Your editor stopped waiting and the citation could not be copied: ${r.error}`);
            return resolve();
          }
        }
        if (out.message) setToast(out.message);
        resolve();
      };
      openCaywPicker({
        docs,
        libraryTitle: library.title,
        keyCounts: counts,
        format: req.format,
        options: { brackets: req.brackets, command: req.command ?? undefined },
        expiresInMs: CAYW_PICKER_MS,
        onExpired: (_text, picks) => {
          void (async () => {
            const conflict = isRenderedCayw(req.format) ? null : caywKeyConflict(picks, counts);
            await reply(ev.id, conflict ? 409 : 504, conflict ?? 'No citation was picked in time');
            const ans = await answerFor(docs, picks, counts);
            if (ans.status !== 200) {
              setToast(ans.body);
              return resolve();
            }
            await settle(ans.body, false, 'expired');
          })();
        },
        onDone: (picks) => {
          void (async () => {
            const ans = await answerFor(docs, picks ?? [], counts);
            const delivered = await reply(ev.id, ans.status, ans.body, ans.contentType);
            if (ans.status !== 200) setToast(ans.body);
            await settle(ans.status === 200 ? ans.body : '', delivered, 'done');
          })();
        },
      });
    });
  });
  return caywChain;
}

// ---------------------------------------------------------------------------------------------
// Auto-export on library changes.
// ---------------------------------------------------------------------------------------------

function librarySignature(): string {
  let acc = `${state.docs.length}`;
  for (const d of state.docs) acc = textHash(`${acc}|${d.id}|${d.citekey}|${d.title}|${d.authors_display}|${d.year}|${d.venue}|${d.doi}|${d.tags.join(',')}|${d.abstract_text.length}`);
  return acc;
}

function installAutoExport(): void {
  setAutoExportSource({
    current: citationExportLibrary,
    items: async (library, scope) => {
      const input = await readCitationExportSource(library);
      const docs = resolveScope(input, scope);
      return docs === null ? null : withExportExtra(docs);
    },
  }, setToast);
  if (!isTauriRuntime()) return;
  onLocalStoreChange((key) => {
    if (key === catalogKey('folio_qiqqa_doc_extra_v5') || key === catalogKey('folio_smart_collections_v10')) scheduleAutoExportsOnChange();
  });
  // Collection membership, renames and moves live in the library model.
  onLibraryModelChange(() => scheduleAutoExportsOnChange());
  // Imports, deletions and sync change the records without touching the extras; a cheap
  // signature check catches those too.
  let last = '';
  window.setInterval(() => {
    const libraryId = citationExportLibrary()?.id ?? null;
    if (exportsForChange(loadAutoExports(), libraryId).length === 0) return;
    const sig = `${libraryId}:${librarySignature()}`;
    if (last && sig !== last) scheduleAutoExportsOnChange();
    last = sig;
  }, 10_000);
}

/** Called once at boot (main window only). */
export function installCiteWiring(): void {
  installDragProvider();
  installAutoExport();
  void listenDesktopEvent<CiteRequestEvent>('folio://cite-request', (ev) => {
    void handleCiteRequest(ev);
  });
}

/** For the extras saved by the linter or key dialog: keeps auto-exports current. */
export function noteCitationDataChanged(): void {
  saveDocExtrasToStorage();
  scheduleAutoExportsOnChange();
}
