import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import type { DocRecord } from '../../src/bridge';
import { withFullTextDocuments } from '../../src/fulltext_search';
import * as identifiers from '../../src/identifier_core';
import { html } from '../../src/html_util';
import { SEED_DOCUMENTS } from '../../src/data';
import { createDefaultLibraryFilters } from '../../src/qiqqa_library_filters';
import { reconcileTreeSelection, selectTreeRows } from '../../src/zotero_layout_core';
import type { QiqqaSnifferState } from '../../src/qiqqa_sniffer';
import type { openBibtexLinterModal } from '../../src/bib_linter';

type Linter = Parameters<typeof openBibtexLinterModal>[0];
type Actions = typeof import('../../src/main_actions');
type ShellActions = typeof import('../../src/main_shell_actions');

// Exercise the shell entry points and real linter callback without a desktop or network.
function load<T>(name: string) {
  const source = readFileSync(new URL(`../../src/${name}.ts`, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const script = new vm.Script(outputText, { filename: name });
  return (imports: Record<string, object>, globals: Record<string, object> = {}) => {
    const exports = {};
    script.runInNewContext({ ...globals, exports, require: (id: string) => imports[id] ?? {} });
    return exports as T;
  };
}

const loadActions = load<Actions>('main_actions');
const loadSelection = load<typeof import('../../src/main_paper_selection')>('main_paper_selection');
const loadShell = load<ShellActions>('main_shell_actions');

function fixture() {
  const a = structuredClone(SEED_DOCUMENTS.find((d) => d.id === 'doc-asreview')!);
  const b = structuredClone(SEED_DOCUMENTS.find((d) => d.id === 'doc-vanilla')!);
  const ids = [a.id, b.id];
  const filters = createDefaultLibraryFilters();
  filters.treeSelection = reconcileTreeSelection(ids, a.id, 'reading', 'library');
  const state = {
    docs: [a, b], activeLibraryId: 'reading', tab: 'library', selectedDocId: a.id,
    libFilters: filters, searchQuery: 'Display', srsCards: [], libraries: [],
    dockLayout: { focusedGroup: 'left', activeTabByGroup: { left: 'reader' }, tabs: [{ id: 'reader', kind: 'reader', docId: b.id }] },
    snifferState: {
      libraryId: 'reading', poolHasPdfOnly: true, currentDocId: a.id, loading: true,
      request: { libraryId: 'reading', docId: a.id, query: a.title },
    } as Partial<QiqqaSnifferState>,
  };
  const opened: string[] = [];
  const toasts: string[] = [];
  const app = { state, getSelectedDoc: () => a, setToast: (s: string) => toasts.push(s) };
  const selection = loadSelection({
    './app_state': app,
    './fulltext_search': { withFullTextDocuments, fullTextResultFor: (q: string, library: string) => q === 'Display' && library === 'reading'
      ? { documents: new Map([[b.id, b]]) } : null },
  });
  const { openSnifferForDoc } = loadActions({
    './app_state': app,
    './app_shell': { shell: { openToolMdiTab: (kind: string) => opened.push(kind) } },
    './main_paper_selection': selection,
  });
  let linter!: Linter;
  loadShell({
    './app_state': app,
    './app_shell': { shell: { openSnifferForDoc } },
    './bib_details': { setBibDetailsLookup() {} },
    './research_power_tools': { openBibtexLinterModal: (opts: Linter) => { linter = opts; } },
  }).openBibtexLinterNow();
  return { state, a, b, ids, filters, opened, toasts, linter, openSnifferForDoc, app, selection };
}

test('linter targets ignore an unrelated catalog highlight, empty selection and multiple selection', () => {
  for (const selection of ['one', 'empty', 'multiple']) {
    const { a, b, ids, state, filters, opened, linter } = fixture();
    if (selection !== 'one') filters.treeSelection = selectTreeRows(ids, filters.treeSelection!,
      selection === 'empty' ? a.id : b.id, 'toggle');
    const before = filters.treeSelection;
    linter.onOpenSniffer(linter.docs[1]);
    assert.deepEqual(opened, ['sniffer']);
    assert.equal(state.snifferState.currentDocId, b.id);
    assert.equal(state.snifferState.libraryTargetId, b.id);
    assert.equal(state.snifferState.query, b.title + ' ' + b.authors_display);
    assert.equal(state.snifferState.poolHasPdfOnly, true);
    assert.equal(state.snifferState.request, undefined);
    assert.equal(state.snifferState.loading, false);
    assert.equal(filters.treeSelection, before);
  }
});

test('the original catalog and paper are required even when an ID is reused', () => {
  for (const change of ['library', 'replaced', 'removed']) {
    const { state, linter, b, opened, toasts } = fixture();
    const original = state.snifferState;
    assert.ok(linter.isCurrent());
    if (change === 'library') state.activeLibraryId = 'peer';
    if (change === 'replaced') state.docs[1] = structuredClone(b);
    if (change === 'removed') state.docs.pop();
    assert.equal(linter.isCurrent(), false);
    linter.onOpenSniffer(linter.docs[1]);
    assert.deepEqual(opened, []);
    assert.equal(state.snifferState, original);
    assert.match(toasts[0], /active library/);
  }
});

test('reader queries survive a focused Library pane, while stale catalog requests and ambiguous shortcuts stop', () => {
  const { state, ids, filters, b, opened, toasts, openSnifferForDoc } = fixture();
  filters.treeSelection = selectTreeRows(ids, filters.treeSelection!, b.id, 'toggle');
  openSnifferForDoc();
  openSnifferForDoc({ doc: b, libraryId: 'reading', fromCatalog: true });
  assert.equal(toasts.length, 2);
  assert.deepEqual(opened, []);
  openSnifferForDoc({ doc: b, libraryId: 'reading', initialQuery: 'selected passage' });
  assert.equal(state.snifferState.query, 'selected passage');
  assert.equal(state.snifferState.currentDocId, b.id);
  state.tab = 'reader';
  openSnifferForDoc();
  assert.equal(state.snifferState.currentDocId, b.id);
  assert.deepEqual(opened, ['sniffer', 'sniffer']);
});

test('implicit commands resolve visible Classic and search-only records without a first-paper fallback', () => {
  const { state, b, filters, opened, openSnifferForDoc } = fixture();
  filters.treeSelection = undefined;
  openSnifferForDoc();
  assert.deepEqual(opened, []);
  filters.classicCurrent = { libraryId: 'reading', id: b.id };
  state.docs.pop();
  openSnifferForDoc();
  assert.equal(state.docs[1], b);
  assert.equal(state.snifferState.currentDocId, b.id);
  filters.classicCurrent.libraryId = 'peer';
  openSnifferForDoc();
  assert.deepEqual(opened, ['sniffer']);
});

const loadCite = load<typeof import('../../src/main_cite')>('main_cite');

// Keep the real Quick Copy and selected=1 connector flows. Capture the IDs
// at the formatter boundary and stub only local I/O and the response formats.
function citationFixture() {
  const f = fixture();
  const copied: string[] = [];
  const replies: { status: number; body: string }[] = [];
  let receive!: (event: object) => void;
  const cite = loadCite({
    './app_state': f.app,
    './main_paper_selection': f.selection,
    './main_shell_actions': { getDocExtra: () => ({}) },
    './csl_style_store': { loadCitePrefs: () => ({ quickCopy: 'export:bibtex' }) },
    './csl_style_core': { parseQuickCopy: () => ({ kind: 'export', format: 'bibtex' }), EXPORT_FORMATS: [] },
    './csl_items_core': { exportDocs: (rows: { doc: DocRecord }[]) => rows.map((r) => r.doc.id).join(',') },
    './copy_text': { copyText: async (s: string) => { copied.push(s); return { ok: true }; } },
    './auto_export': { setAutoExportSource() {}, readConnectorCitationSource: async () => ({ docs: [f.a, f.b] }) },
    './local_store': { onLocalStoreChange() {} },
    './quick_copy_drag': { setQuickCopyDragProvider() {} },
    './browser_catalog': { catalogKey: () => 'reading' },
    './bridge': {
      isTauriRuntime: () => false,
      listenDesktopEvent: (_: string, cb: typeof receive) => { receive = cb; },
      invokeDesktopOrThrow: async (_: string, reply: typeof replies[number]) => { replies.push(reply); return true; },
    },
    './cayw_picker': { caywPickFor: (d: DocRecord) => d.id },
    './cayw_core': { caywKeyCounts: () => new Map(), isRenderedCayw: () => false },
    './cayw_answer': { textCaywAnswer: (ids: string[]) => ({ status: 200, body: ids.join(',') }) },
  });
  cite.installCiteWiring();
  const verify = async (expected?: string) => {
    const n = copied.length;
    await cite.quickCopyNow('bibliography');
    assert.deepEqual(copied.slice(n), expected ? [expected] : []);
    receive({ id: 1, request: { kind: 'cayw', format: 'pandoc', selected: true } });
    await new Promise<void>((done) => setImmediate(done));
    const reply = replies.shift();
    assert.equal(reply?.status, expected ? 200 : 404);
    if (expected) assert.equal(reply?.body, expected);
  };
  return { ...f, verify };
}

test('Quick Copy and editor selection follow the filtered Classic row and scoped checks', async () => {
  const { a, b, filters, state, verify } = citationFixture();
  filters.treeSelection = undefined;
  filters.classicCurrent = { libraryId: 'reading', id: b.id };
  filters.checkedLibraryId = 'reading';
  assert.equal(state.selectedDocId, a.id);
  await verify(b.id);
  filters.checkedDocIds = [a.id];
  await verify(a.id);
  filters.scope = { kind: 'trash' };
  await verify();
  filters.scope = { kind: 'library' };
  filters.checkedLibraryId = 'another';
  await verify();
  filters.checkedDocIds = [];
  filters.classicCurrent = undefined;
  await verify();
  filters.classicCurrent = { libraryId: 'another', id: b.id };
  await verify();
});

test('Quick Copy includes Classic full-text results without retaining them or overriding a Reader', async () => {
  const { a, b, state, filters, verify } = citationFixture();
  filters.treeSelection = undefined;
  filters.classicCurrent = { libraryId: 'reading', id: b.id };
  state.docs.pop();
  await verify(b.id);
  assert.deepEqual(state.docs, [a]);
  state.docs.push(b);
  state.tab = 'reader';
  filters.checkedLibraryId = 'reading';
  filters.checkedDocIds = [a.id];
  await verify(b.id);
});

test('Quick Copy respects tree order and empty selection despite an earlier global selection', async () => {
  const { a, b, filters, verify } = citationFixture();
  const ids = [b.id, a.id];
  filters.treeSelection = selectTreeRows(ids, filters.treeSelection!, b.id, 'all');
  await verify(ids.join(','));
  filters.treeSelection = reconcileTreeSelection([], a.id, 'reading', 'library', filters.treeSelection);
  await verify();
});

const loadPalette = load<typeof import('../../src/main_palette')>('main_palette');
const loadLookup = load<typeof import('../../src/main_metadata_lookup')>('main_metadata_lookup');

test('palette lookup and references use the current paper and reject missing or ambiguous selections', () => {
  const { a, b, ids, state, app, filters, selection } = fixture();
  const invoked: string[] = [];
  const palette = loadPalette({
    './app_state': app,
    './app_shell': { shell: { handleOpenDocRefsSplit: (id: string) => invoked.push(id) } },
    './main_paper_selection': selection,
    './main_metadata_lookup': { openReferenceLookup: (doc: DocRecord) => invoked.push(doc.id) },
    './theme_and_layout': { ALL_THEMES: [] },
    './ui_customization_core': { TOOLBAR_MODES: [] },
    './ui_customization': { chordLabel: () => '', filterHiddenSuiteActions: (items: unknown) => items, loadNamedLayouts: () => [] },
    './quick_search_core': { QUICK_SEARCH_MODES: [] },
    './zotero_layout_core': { loadZoteroLayoutPrefs: () => ({ layout: 'folio' }) },
  }).buildPaletteActions();
  const invoke = () => {
    for (const id of ['v11:lookup-details', 'split:same-refs']) {
      palette.find((item) => item.id === id)!.onExecute({ shiftKey: false, altKey: false });
    }
  };
  filters.treeSelection = selectTreeRows(ids, filters.treeSelection!, b.id, 'all');
  invoke();
  filters.treeSelection = reconcileTreeSelection([], a.id, 'reading', 'library', filters.treeSelection);
  invoke();
  filters.treeSelection = undefined;
  invoke();
  assert.deepEqual(invoked, []);
  filters.classicCurrent = { libraryId: 'reading', id: b.id };
  invoke();
  assert.deepEqual(invoked, [b.id, b.id]);
  state.tab = 'reader';
  filters.classicCurrent.id = a.id;
  invoke();
  assert.deepEqual(invoked, [b.id, b.id, b.id, b.id]);
});

test('metadata confirmation cannot change or persist a replaced record', () => {
  const { b, state, app, selection, toasts } = fixture();
  type Dialog = Parameters<typeof import('../../src/metadata_lookup_ui').openReferenceLookupDialog>[0];
  let dialog!: Dialog;
  const lookup = loadLookup({
    './app_state': app,
    './main_paper_selection': selection,
    './app_shell': { shell: { getDocExtra: () => ({}), persistDocMutation: () => assert.fail('unexpected write') } },
    './metadata_lookup_ui': { openReferenceLookupDialog: (opts: Dialog) => { dialog = opts; } },
  });
  const title = b.title;
  lookup.openReferenceLookup(b);
  assert.equal(dialog.docTitle, title);
  state.docs[1] = structuredClone(b);
  dialog.onApply([{ field: 'title', proposed: 'Unexpected edit' }] as Parameters<Dialog['onApply']>[0],
    {} as Parameters<Dialog['onApply']>[1]);
  assert.equal(b.title, title);
  assert.equal(state.docs[1].title, title);
  assert.match(toasts.at(-1)!, /paper changed/);
});

test('Reader commands use the focused dock and cancel a deferred OCR click after navigation', () => {
  const { app, state, a, b, filters } = fixture();
  filters.treeSelection = undefined;
  filters.classicCurrent = { libraryId: 'reading', id: b.id };
  const opened: string[] = [];
  const clicks: string[] = [];
  const delayed: (() => void)[] = [];
  let ready = true;
  const pane = {
    dataset: { readerDocumentId: b.id, readerLibraryId: 'reading' },
    querySelector: (button: string) => ready ? { click: () => clicks.push(button) } : null,
  };
  const selection = loadSelection({
    './app_state': app,
    './app_shell': { shell: { openDocInReader: (id: string) => { opened.push(id); state.tab = 'reader'; } } },
  }, {
    document: { querySelector: (selector: string) => {
      assert.equal(selector, '[data-dtl-content="left"]');
      return pane;
    } },
    setTimeout: (run: () => void) => delayed.push(run),
  });
  selection.runReaderCommand('fit-width');
  selection.runReaderCommand('fit-page');
  assert.deepEqual(opened, [b.id]);
  assert.deepEqual(clicks, ['#pr-btn-fit-width', '#pr-btn-fit-page']);
  ready = false;
  selection.runReaderCommand('ocr');
  state.dockLayout.tabs[0].docId = a.id;
  pane.dataset.readerDocumentId = a.id;
  ready = true;
  delayed.shift()!();
  assert.equal(clicks.length, 2);
  selection.runReaderCommand('ocr');
  assert.equal(clicks.at(-1), '#pr-banner-ocr-page');
});

const loadIdentifier = load<typeof import('../../src/identifier_lookup_ui')>('identifier_lookup_ui');

test('Ctrl+L checks the selected record and current query before merging a pending result', async () => {
  for (const change of ['none', 'selection', 'library', 'record', 'query']) {
    const { app, state, a, b, ids, filters, selection } = fixture();
    const original = structuredClone(a);
    const extra = { volume: '', number: '', publisher: '', pages: '' };
    const handlers = new Map<string, () => void>();
    const input = { value: a.doi!, addEventListener: (event: string, action: () => void) => handlers.set(event, action) };
    const body = {
      querySelector: (id: string) => id === '#idl-input' ? input : {
        addEventListener: (_: string, action: () => void) => handlers.set(id, action),
        replaceChildren() {},
      },
      querySelectorAll: () => [],
    };
    let writes = 0;
    const identifier = loadIdentifier({
      './identifier_core': identifiers,
      './html_util': { html, setHtml() {} },
      './scholarly_fetch': { fetchScholarlyText: async () => JSON.stringify({
        type: 'article-journal', DOI: a.doi, title: a.title, publisher: 'Springer Nature',
      }) },
      './ui_modal': { openStudioModal: (options: { render: (body: object, handle: object) => void }) => {
        const root = { isConnected: true, querySelector: () => null };
        const handle = { root, close: () => { root.isConnected = false; }, rerender: (): void => options.render(body, handle) };
        handle.rerender();
      } },
    });
    const actions = loadActions({
      './app_state': app, './main_paper_selection': selection, './identifier_lookup_ui': identifier,
      './app_shell': { shell: { getDocExtra: () => extra, persistDocMutation: () => writes++, renderApp() {} } },
    });
    actions.openIdentifierLookupNow(a);
    handlers.get('#idl-go')!();
    await new Promise<void>((done) => setImmediate(done));
    if (change === 'selection') filters.treeSelection = selectTreeRows(ids, filters.treeSelection!, b.id, 'only');
    if (change === 'library') state.activeLibraryId = 'elsewhere';
    if (change === 'record') state.docs[0] = structuredClone(a);
    if (change === 'query') {
      input.value = '';
      handlers.get('input')!();
    }
    handlers.get('#idl-apply')!();
    await new Promise<void>((done) => setImmediate(done));
    assert.equal(writes, change === 'none' ? 1 : 0, change);
    assert.equal(extra.publisher, change === 'none' ? 'Springer Nature' : '', change);
    if (change !== 'none') assert.deepEqual(a, original, change);
  }
});
