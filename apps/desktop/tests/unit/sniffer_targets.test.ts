import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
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
  return (imports: Record<string, object>) => {
    const exports = {};
    script.runInNewContext({ exports, require: (id: string) => imports[id] ?? {} });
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
    libFilters: filters, searchQuery: 'Display',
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
    './fulltext_search': { fullTextResultFor: (q: string, library: string) => q === 'Display' && library === 'reading'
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
  return { state, a, b, ids, filters, opened, toasts, linter, openSnifferForDoc };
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
