import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { highlightImportHash } from '../../src/import_merge_core';
import type { DocExtraUserMeta } from '../../src/qiqqa_doc_extra';
import * as core from '../../src/zotero_import_core';
import * as nativeDocumentWrites from '../../src/native_document_writes';
import type { openZoteroImportReport } from '../../src/zotero_import_ui';

type Report = Parameters<typeof openZoteroImportReport>;
type VaultNote = ReturnType<typeof core.vaultNotesFromImport>[number];
const target = { id: 'imported-paper-501', title: 'Destination paper', citekey: 'destination2026', venue: '', doc_kind: 'pdf' };
const mark: core.ZoteroDocAnnotations['highlights'][number] = {
  id: 'zotero-mark', page: 1, rects: [{ left: 0.1, top: 0.2, width: 0.3, height: 0.02 }],
  color: '#ffd400', semanticLabel: 'Zotero', text: 'highlighted text', comment: '',
  tags: [], createdAt: '2024-01-01T00:00:00Z',
};
const sourceNote: core.ZoteroImportedNote = {
  id: 'zotero-note-1-note', doc_id: target.id, zotero_key: 'note', title: 'Source note',
  markdown: 'Source text', tags: [], created_at: '2024-01-01', updated_at: '2024-01-01',
};
const itemConflict: core.ZoteroConflict = {
  kind: 'item', key: 'paper-key', title: target.title, fields: ['title'], library_id: 3,
  details: [{ fields: ['title'], label: 'title', reason: 'edited' }],
};
const outcome: core.ZoteroImportOutcome = {
  report: {
    documents_imported: 1, documents_updated: 0, conflicts: [itemConflict], attachments_linked: 1,
    extra_attachments: 0, unresolved_linked_files: 1, tags_applied: 0, automatic_tags: 0,
    coloured_tags: 0, citation_keys: 1, collections_created: 0, collections_updated: 0,
    collection_memberships: 0, saved_searches_imported: 0, saved_searches_skipped: [],
    notes_imported: 1, annotations_imported: 1, annotations_skipped: 0, relations_linked: 0,
    items_trashed: 0, skipped: [], skipped_items: 0,
  },
  notes: [sourceNote], annotations: [{ doc_id: target.id, highlights: [mark], boxes: [], ink: [] }],
  tag_colors: [], smart_collections: [], extra_attachments: [], linked_base_dir: null, attachments_sidecar_path: null,
};

// Run the actual orchestration with the desktop, app state and modal boundaries supplied by the test.
function loadModule<T>(name: string, imports: Record<string, object>): T {
  const source = readFileSync(new URL(`../../src/${name}.ts`, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  vm.runInNewContext(outputText, { exports, require: (id: string) => imports[id] ?? {}, structuredClone }, { filename: name });
  return exports as T;
}

function emptyExtra(): DocExtraUserMeta {
  return { bibType: '', volume: '', number: '', pages: '', publisher: '', comments: '', colour: '', dateAdded: '', dateLastRead: '', dateLastCited: '', boxAnnotations: [] };
}

function startImportFlow(incoming = outcome) {
  const docs = [{ id: 'paper-in-other-library' }];
  const state = {
    activeLibraryId: 'destination',
    libraries: [{ id: 'destination', title: 'Destination' }, { id: 'other', title: 'Other' }],
    docs,
    docExtras: {} as Record<string, DocExtraUserMeta>,
  };
  const folderPicks = ['zotero-source', 'linked-attachments'];
  const imports: object[] = [];
  const lookups: object[] = [];
  const hydrations: unknown[][] = [];
  const reports: Report[] = [];
  const toasts: string[] = [];
  const notes = new Map<string, VaultNote>();
  const storage = { writable: true, preferencesWritable: true };
  const knowledge = {
    vaultNoteRecords: () => [...notes.values()].map((note) => ({ id: note.id, doc_id: note.frontmatter.docId })),
    upsertVaultNotes: (rows: VaultNote[]) => {
      for (const note of rows) notes.set(note.id, note);
      return { added: rows.length, updated: 0, saved: true, conflicts: [] };
    },
  };
  const { handleImportZotero } = loadModule<typeof import('../../src/main_zotero_import')>('main_zotero_import', {
    './app_state': { state, setToast: (message: string) => toasts.push(message) },
    './app_shell': { shell: {
      hydrateFromNativeDesktop: async (...args: unknown[]) => {
        hydrations.push(args);
        if (args[1]) state.activeLibraryId = String(args[1]);
        return true;
      },
      renderWorkspace: () => {},
      openToolMdiTab: () => {},
    } },
    './bridge': {
      isTauriRuntime: () => true,
      listenDesktopEvent: async () => undefined,
      pickNativeFolder: async () => {
        state.activeLibraryId = 'other';
        return folderPicks.shift();
      },
      desktopStep: async (command: string, data: { libraryId: string; docIds?: string[] }) => {
        if (command === 'import_zotero_local') {
          imports.push(structuredClone(data));
          return { ok: true, value: structuredClone(incoming) };
        }
        assert.equal(command, 'get_zotero_import_documents');
        lookups.push(structuredClone(data));
        return { ok: true, value: data.libraryId === 'destination' && data.docIds?.includes(target.id) ? [target] : [] };
      },
    },
    './library_model_prefs': {
      loadColoredTags: () => [],
      saveColoredTags: () => storage.preferencesWritable,
    },
    './library_pro': {
      loadSmartCollections: () => [],
      saveSmartCollections: () => storage.preferencesWritable,
    },
    './main_shell_actions': {
      getDocExtra: (doc: { id: string }, drafts: Record<string, DocExtraUserMeta>) => (drafts[doc.id] ??= emptyExtra()),
      saveDocExtrasToStorage: (drafts: Record<string, DocExtraUserMeta>) => {
        if (storage.writable) Object.assign(state.docExtras, drafts);
        return storage.writable;
      },
    },
    './suite_loader': { withSuite: async (_id: string, action: (module: typeof knowledge) => unknown) => action(knowledge) },
    './zotero_import_core': core,
    './zotero_import_ui': { openZoteroImportReport: (...args: Report) => reports.push(args) },
  });
  return { handleImportZotero, docs, state, storage, imports, lookups, hydrations, reports, toasts, notes };
}

test('background Zotero import and report retries stay in their destination and use exact paper IDs', async () => {
  const f = startImportFlow();
  f.notes.set(sourceNote.id, { ...core.vaultNotesFromImport([sourceNote], () => 'Other paper', () => 'other2026')[0],
    frontmatter: { tags: [], aliases: [], status: 'literature', citekey: 'other2026', docId: f.docs[0].id } });
  await f.handleImportZotero();
  assert.equal(f.state.activeLibraryId, 'other');
  assert.equal(f.state.docs, f.docs);
  assert.deepEqual(f.hydrations, []);
  assert.deepEqual(f.lookups, [{ libraryId: 'destination', docIds: [target.id] }]);
  assert.equal(f.state.docExtras[target.id].highlights?.[0].id, mark.id);
  assert.equal(f.reports[0][0].report.annotations_imported, 1);
  assert.equal(f.reports[0][2].libraryTitle, 'Destination');
  assert.equal(f.notes.get(sourceNote.id)?.frontmatter.docId, f.docs[0].id);
  const linked = [...f.notes.values()].find((note) => note.frontmatter.docId === target.id);
  assert.equal(linked?.frontmatter.citekey, target.citekey);
  assert.match(linked?.body ?? '', /Zotero note on Destination paper/);

  await f.reports[0][2].chooseBaseAndReimport();
  await f.reports[1][2].resolveConflicts(f.reports[1][1], true);
  assert.deepEqual(f.imports, [
    { zoteroDir: 'zotero-source', libraryId: 'destination', linkedBaseDir: null, choices: [] },
    { zoteroDir: 'zotero-source', libraryId: 'destination', linkedBaseDir: 'linked-attachments', choices: [] },
    { zoteroDir: 'zotero-source', libraryId: 'destination', linkedBaseDir: 'linked-attachments',
      choices: [{ library_id: 3, key: 'paper-key', field: 'title', take_zotero: true }] },
  ]);
  assert.equal(f.notes.size, 2, 'report retries keep both vault note links stable');
  assert.deepEqual(f.hydrations, []);
  await f.reports[2][2].openLibrary();
  assert.equal(f.state.activeLibraryId, 'destination');
  assert.deepEqual(f.hydrations, [[false, 'destination']]);
});

test('unsaved reader marks are reported and failed conflict choices can be retried', async () => {
  const first = startImportFlow();
  first.storage.writable = false;
  await first.handleImportZotero();
  assert.equal(first.reports[0][0].report.annotations_imported, 0);
  assert.match(first.reports[0][2].localWarnings[0], /could not be saved/);
  assert.equal(first.state.docExtras[target.id], undefined);

  const changed = structuredClone(outcome);
  changed.annotations[0].highlights[0].comment = 'new Zotero comment';
  const f = startImportFlow(changed);
  f.state.docExtras[target.id] = { ...emptyExtra(),
    highlights: [{ ...mark, comment: 'Folio edit', zoteroHash: highlightImportHash(mark) }] };
  await f.handleImportZotero();
  const conflict = f.reports[0][1].find((c) => c.kind === 'annotation')!;
  assert.ok(conflict);
  f.storage.writable = false;
  await f.reports[0][2].resolveConflicts([conflict], true);
  assert.ok(f.reports[1][1].includes(conflict));
  assert.match(f.toasts.at(-1) ?? '', /remain in the report/);
  assert.equal(f.state.docExtras[target.id].highlights?.[0].comment, 'Folio edit');
  f.storage.writable = true;
  await f.reports[1][2].resolveConflicts([conflict], true);
  assert.ok(!f.reports[2][1].includes(conflict));
  assert.equal(f.state.docExtras[target.id].highlights?.[0].comment, 'new Zotero comment');
  assert.equal(f.state.activeLibraryId, 'other');
});

test('Zotero import reports failed preference writes and still finishes the other import steps', async () => {
  const incoming = structuredClone(outcome);
  incoming.report.coloured_tags = 1;
  incoming.report.saved_searches_imported = 1;
  incoming.tag_colors = [{ name: 'Read', color: '#123456', position: 0 }];
  incoming.smart_collections = [{ id: 'zotero-search-1', name: 'Open papers', query: 'open' }];
  incoming.attachments_sidecar_error = 'Access denied';
  const f = startImportFlow(incoming);
  f.storage.preferencesWritable = false;
  await f.handleImportZotero();

  const [result, , actions] = f.reports[0];
  assert.equal(result.report.coloured_tags, 0);
  assert.equal(result.report.saved_searches_imported, 0);
  assert.equal(result.attachments_sidecar_error, 'Access denied');
  assert.equal(result.report.notes_imported, 1);
  assert.equal(result.report.annotations_imported, 1);
  assert.match(actions.localWarnings.join('\n'), /tag colours could not be saved/);
  assert.match(actions.localWarnings.join('\n'), /saved searches could not be saved/);

  f.storage.preferencesWritable = true;
  await actions.chooseBaseAndReimport();
  assert.equal(f.reports[1][0].report.coloured_tags, 1);
  assert.equal(f.reports[1][0].report.saved_searches_imported, 1);
  assert.deepEqual([...f.reports[1][2].localWarnings], []);
});

test('a guarded native refresh leaves a newly selected library visible after its pending reads finish', async () => {
  const docs = [{ id: 'other-paper' }];
  const state = { activeLibraryId: 'destination', docs };
  let finishSettings!: () => void;
  const pendingSettings = new Promise<void>((resolve) => { finishSettings = resolve; });
  const { hydrateFromNativeDesktop } = loadModule<typeof import('../../src/main_native')>('main_native', {
    './native_document_writes': nativeDocumentWrites,
    './app_state': { state },
    './bridge': {
      isTauriRuntime: () => true,
      invokeDesktop: async (command: string) => {
        if (command === 'bootstrap_library_state') return { active_library_id: 'destination' };
        if (command === 'get_connector_settings') return pendingSettings;
        assert.equal(command, 'get_connector_proxies');
      },
    },
    './app_shell': { shell: { renderApp: () => assert.fail('stale import refresh rendered') } },
  });
  const refresh = hydrateFromNativeDesktop(true, 'destination', true);
  await Promise.resolve();
  state.activeLibraryId = 'other';
  finishSettings();
  await refresh;
  assert.equal(state.activeLibraryId, 'other');
  assert.equal(state.docs, docs);
});
