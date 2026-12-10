// Citing and writing — shell wiring: Create Bibliography, Quick Copy (keys and drag), the style
// manager in Configuration, auto-export, manuscript scans, and the answers to the connector's
// /folio/export and /folio/cayw requests.

import { setToast, state } from './app_state';
import type { DocRecord } from './bridge';
import { invokeDesktopOrThrow, isTauriRuntime, listenDesktopEvent } from './bridge';
import { getDocExtra, openToolMdiTab, persistDocMutation, saveDocExtrasToStorage } from './main_shell_actions';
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
import { openCaywPicker } from './cayw_picker';
import { setQuickCopyDragProvider } from './quick_copy_drag';
import { exportDocs, type DocWithExtra } from './csl_items_core';
import { EXPORT_FORMATS, parseQuickCopy, type ExportFormatId } from './csl_style_core';
import { loadCitePrefs, loadCslLibrary } from './csl_style_store';
import { renderCitations, type RenderedPiece } from './csl_render';
import { scheduleAutoExportsOnChange, setAutoExportSource, loadAutoExports } from './auto_export';
import { exportsForChange, textHash, type AutoExportScope } from './auto_export_core';
import type { CaywFormat } from './cayw_core';
import { describeDesktopError } from './desktop_step';
import { advancedContext, advancedPredicate } from './adv_search_ui';
import { compileToQuery, normalizeGroup } from './adv_search_core';
import { libraryModelActions } from './main_library_model';
import { html, rawHtml } from './html_util';

const withExtra = (docs: DocRecord[]): DocWithExtra[] => docs.map((doc) => ({ doc, extra: getDocExtra(doc) }));

/** The library's checked papers, else the selected one. */
function selectedPapers(): DocRecord[] {
  const checked = new Set(state.libFilters.checkedDocIds);
  if (checked.size) return state.docs.filter((d) => checked.has(d.id));
  const one = state.docs.find((d) => d.id === state.selectedDocId);
  return one ? [one] : [];
}

/** Papers a smart collection shows (same rules as clicking it in the library). */
export function docsInSmartCollection(sc: SmartLibraryCollection): DocRecord[] {
  const f = createDefaultLibraryFilters();
  if (sc.facets) applySavedFacets(sc, f);
  if (sc.minYear) f.facets.year.selected = [...new Set(state.docs.map((d) => d.year).filter((y): y is number => typeof y === 'number' && y >= sc.minYear!).map(String))];
  if (sc.onlyFavourites) f.facets.rating.selected = ['★ Favourite'];
  if (sc.stage) f.facets.stage.selected = [sc.stage];
  let docs = applyLibraryFilters(state.docs, sc.query || '', f, getDocExtra).map((r) => r.doc);
  // Saved advanced searches the query language cannot express carry their conditions.
  const adv = normalizeGroup(sc.advanced);
  const advPred = adv && compileToQuery(adv) === null ? advancedPredicate(adv, advancedContext(getDocExtra, libraryModelActions.notesCount)) : null;
  if (advPred) docs = docs.filter(advPred);
  if (sc.onlyAnnotated) {
    docs = docs.filter((d) => {
      const ex = getDocExtra(d);
      return (ex.highlights?.length ?? 0) + (ex.boxAnnotations?.length ?? 0) > 0;
    });
  }
  return docs;
}

function resolveScope(scope: AutoExportScope): DocRecord[] | null {
  if (scope.kind === 'library') return state.docs;
  if (scope.kind === 'tag') return state.docs.filter((d) => d.tags.includes(scope.tag));
  const sc = loadSmartCollections().find((c) => c.id === scope.id);
  return sc ? docsInSmartCollection(sc) : null;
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

async function tagDocs(ids: string[], tag: string): Promise<number> {
  let n = 0;
  for (const d of state.docs.filter((x) => ids.includes(x.id))) {
    if (!d.tags.includes(tag)) d.tags = [...d.tags, tag];
    if (await persistDocMutation(d, [tag])) n++;
  }
  shell.renderWorkspace();
  return n;
}

export function openManuscriptScanNow(): void {
  openManuscriptScanDialog({
    docs: state.docs,
    onToast: setToast,
    onTagDocs: tagDocs,
    onSaveSmartCollection: (name, tag) => {
      const cols = loadSmartCollections().filter((c) => c.name !== name);
      saveSmartCollections([...cols, { id: newId('sc'), name, query: '', facets: { tags: { selected: [tag], op: 'OR', negate: false } } }]);
    },
  });
}

/** Configuration → Citing and writing. */
export function mountCiteSettings(host: HTMLElement): void {
  renderCiteSettings(host, {
    onToast: setToast,
    smartCollections: () => loadSmartCollections().map((c) => ({ id: c.id, name: c.name })),
    tags: () => [...new Set(state.docs.flatMap((d) => d.tags))].sort((a, b) => a.localeCompare(b)),
    connectorToken: async () => {
      if (state.connectorSettings?.token) return state.connectorSettings.token;
      try {
        const s = await invokeDesktopOrThrow<{ token: string; allowZoteroConnector: boolean }>('get_connector_settings');
        state.connectorSettings = s;
        return s.token;
      } catch {
        // The caller tells the user the token could not be read.
        return null;
      }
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
  const items = withExtra(docs);
  const res = await renderCitations(
    {
      items,
      styleKey: lib.styles.some((s) => s.key === qc.key) ? qc.key : prefs.defaultStyle,
      locale: prefs.locale,
      // A citation of several papers is one cluster, as in a document.
      clusters: mode === 'citation' ? [items.map((i) => ({ id: i.doc.citekey?.trim() || i.doc.id }))] : [],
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
    const markup = html`${pieces.map((p) => html`<div class="csl-entry">${rawHtml(p.html)}</div>`)}`.toString();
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
      const key = ids.join('|');
      if (dragCache.has(key)) return;
      const docs = state.docs.filter((d) => ids.includes(d.id));
      if (docs.length === 0 || docs.length > 50) return;
      void quickCopyPieces(docs, 'bibliography')
        .then(({ pieces, exportText }) => {
          if (dragCache.size > 30) dragCache.clear();
          if (exportText !== null) dragCache.set(key, { html: html`<pre>${exportText}</pre>`.toString(), text: exportText });
          else
            dragCache.set(key, {
              html: html`${pieces.map((p) => html`<div class="csl-entry">${rawHtml(p.html)}</div>`)}`.toString(),
              text: pieces.map((p) => p.text).join('\n'),
            });
        })
        .catch(() => {
          // Without a formatted version the drag still carries the citekeys as plain text.
        });
    },
    get: (ids) => dragCache.get(ids.join('|')) ?? null,
  });
  // Formatting depends on the records and the settings; drop stale entries when either changes.
  onLocalStoreChange((key) => {
    if (key === 'folio_qiqqa_doc_extra_v5' || key === 'folio_cite_prefs_v1') dragCache.clear();
  });
}

// ---------------------------------------------------------------------------------------------
// Connector requests: GET /folio/export and GET /folio/cayw.
// ---------------------------------------------------------------------------------------------

interface CiteRequestEvent {
  id: number;
  request:
    | { kind: 'export'; format: ExportFormatId; collection: string | null; tag: string | null }
    | { kind: 'cayw'; format: CaywFormat; brackets: boolean; command: string | null; clipboard: boolean };
}

async function reply(id: number, status: number, body: string, contentType = 'text/plain; charset=utf-8'): Promise<void> {
  try {
    await invokeDesktopOrThrow('resolve_cite_request', { id, status, contentType, body });
  } catch (e) {
    setToast(`Could not answer the editor's request: ${describeDesktopError(e)}`);
  }
}

function exportScopeFor(collection: string | null, tag: string | null): { docs: DocRecord[] } | { error: string } {
  if (collection) {
    const want = collection.trim().toLowerCase();
    const sc = loadSmartCollections().find((c) => c.id === collection || c.name.trim().toLowerCase() === want);
    if (!sc) return { error: `No smart collection named "${collection}"` };
    const docs = docsInSmartCollection(sc);
    return { docs: tag ? docs.filter((d) => d.tags.includes(tag)) : docs };
  }
  if (tag) return { docs: state.docs.filter((d) => d.tags.includes(tag)) };
  return { docs: state.docs };
}

let caywChain: Promise<void> = Promise.resolve();

async function handleCiteRequest(ev: CiteRequestEvent): Promise<void> {
  const req = ev.request;
  if (req.kind === 'export') {
    const scope = exportScopeFor(req.collection, req.tag);
    if ('error' in scope) return reply(ev.id, 404, scope.error);
    const body = exportDocs(withExtra(scope.docs), req.format);
    const type = req.format === 'csljson' ? 'application/json; charset=utf-8' : req.format === 'ris' ? 'application/x-research-info-systems; charset=utf-8' : 'application/x-bibtex; charset=utf-8';
    return reply(ev.id, 200, body, type);
  }
  // One picker at a time; later requests wait their turn.
  caywChain = caywChain.then(
    () =>
      new Promise<void>((resolve) => {
        openCaywPicker({
          docs: state.docs,
          format: req.format,
          options: { brackets: req.brackets, command: req.command ?? undefined },
          onDone: (_picks, text) => {
            void (async () => {
              if (text && req.clipboard) await copyText(text);
              await reply(ev.id, 200, text);
              if (text) setToast('Sent the citation to your editor.');
              resolve();
            })();
          },
        });
      })
  );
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
  setAutoExportSource((scope) => {
    const docs = resolveScope(scope);
    return docs ? withExtra(docs) : null;
  }, setToast);
  if (!isTauriRuntime()) return;
  onLocalStoreChange((key) => {
    if (key === 'folio_qiqqa_doc_extra_v5' || key === 'folio_smart_collections_v10') scheduleAutoExportsOnChange();
  });
  // Imports, deletions and sync change the records without touching the extras; a cheap
  // signature check catches those too.
  let last = '';
  window.setInterval(() => {
    if (exportsForChange(loadAutoExports()).length === 0) return;
    const sig = librarySignature();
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
