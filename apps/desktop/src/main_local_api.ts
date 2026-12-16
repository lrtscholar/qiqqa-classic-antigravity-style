// The window's side of the local read API: answers `folio://local-api-request` events from the
// connector (desktop) with the library's data. The Rust side has already checked the token, the
// "local API" and "allow write" switches and every parameter.

import { setToast, state } from './app_state';
import type { DocRecord, NoteRecord } from './bridge';
import { invokeDesktopOrThrow, listenDesktopEvent } from './bridge';
import { getDocExtra, persistDocMutation } from './main_shell_actions';
import { shell } from './app_shell';
import { describeDesktopError } from './desktop_step';
import { answerApiRequest, apiNoteFor, notesLinkedTo, type ApiRequest, type LocalApiData } from './local_api_core';
import { withSuite } from './suite_loader';
import { collectionIdsOfDoc, docIdsInCollection, listCollections } from './library_collections';
import { loadSmartCollections } from './library_pro';
import { describeSmartCollection } from './library_smart_ui';
import { docsInSmartCollection } from './main_cite';
import { fullTextHitsForApi } from './fulltext_search';
import { distinctCslItems, exportDocs } from './csl_items_core';
import { loadCitePrefs, loadCslLibrary } from './csl_style_store';
import { renderCitations } from './csl_render';
import { newId } from './new_id';

function notesFor(d: DocRecord, notes: NoteRecord[]): { id: string; title: string; markdown: string }[] {
  return notesLinkedTo(notes, d, state.docs, state.activeLibraryId)
    .map((n) => ({ id: n.id, title: n.title, markdown: n.markdown_cache }));
}

async function renderBibliography(docs: DocRecord[], opts: { style: string | null; locale: string | null; mode: 'bibliography' | 'citation' }) {
  const prefs = loadCitePrefs();
  const lib = await loadCslLibrary();
  let styleKey = prefs.defaultStyle;
  if (opts.style) {
    const want = opts.style.trim().toLowerCase();
    const found = lib.styles.find((s) => s.key.toLowerCase() === want || s.meta.id.toLowerCase() === want || s.meta.title.toLowerCase() === want || s.meta.id.toLowerCase().endsWith(`/${want}`));
    if (!found) return { error: `no installed style "${opts.style}"; installed: ${lib.styles.map((s) => s.key).join(', ')}` };
    styleKey = found.key;
  }
  const items = distinctCslItems(docs.map((doc) => ({ doc, extra: getDocExtra(doc) })));
  const res = await renderCitations(
    {
      items,
      styleKey,
      locale: opts.locale ?? prefs.locale,
      clusters: opts.mode === 'citation' ? [items.map((i) => ({ id: i.cslId }))] : [],
      bibliography: opts.mode === 'bibliography',
    },
    lib.styles,
    lib.locales,
    prefs
  );
  const pieces = opts.mode === 'bibliography' ? res.entries : res.citations;
  return { style: res.styleTitle, pieces: pieces.map((p) => ({ text: p.text, html: p.html })) };
}

function apiData(notes: NoteRecord[]): LocalApiData {
  const smart = loadSmartCollections();
  return {
    docs: state.docs,
    getExtra: getDocExtra,
    collections: listCollections(),
    docIdsInCollection: (id) => docIdsInCollection(id, true),
    collectionIdsOfDoc,
    savedSearches: smart.map((s) => ({ id: s.id, name: s.name, description: describeSmartCollection(s) })),
    docsInSavedSearch: (id) => {
      const sc = smart.find((s) => s.id === id);
      return sc ? docsInSmartCollection(sc) : null;
    },
    notesFor: (doc) => notesFor(doc, notes),
    fullText: (q, limit, docId) => fullTextHitsForApi(q, state.activeLibraryId, limit, docId),
    renderBibliography,
    exportText: (docs, format) => exportDocs(docs.map((doc) => ({ doc, extra: getDocExtra(doc) })), format),
    addTags: async (d, tags) => {
      const before = d.tags;
      d.tags = [...d.tags, ...tags];
      const saved = await persistDocMutation(d, tags);
      // Not saved: the record goes back to what is stored, so the window shows no unsaved tags.
      if (!saved) d.tags = before;
      shell.renderWorkspace();
      if (saved) setToast(`A tool on this computer tagged "${d.title.slice(0, 50)}" with ${tags.join(', ')}.`);
      return saved;
    },
    addNote: async (d, markdown) => {
      // Saved (and linked to the record by docId and citekey) before the tool is told it was.
      const note = apiNoteFor(d, markdown, newId('note'), new Date().toISOString());
      const r = await withSuite('knowledge', async (k) => {
        const res = await k.upsertVaultNotes([note]);
        state.notesList = k.vaultNoteRecords();
        return res;
      });
      if (!r.saved) return false;
      setToast(`A tool on this computer added a note on "${d.title.slice(0, 50)}" to ${note.folder}.`);
      return true;
    },
  };
}

interface LocalApiEvent {
  id: number;
  request: ApiRequest;
}

async function handle(ev: LocalApiEvent): Promise<void> {
  let status = 500;
  let body: unknown = { error: 'INTERNAL', message: 'the request failed' };
  try {
    const catalog = state.nativeCatalogLoad;
    if (catalog === 'loading' || catalog === 'error') {
      status = 503;
      body = {
        error: 'LIBRARY_UNAVAILABLE',
        message: catalog === 'loading'
          ? 'The library is loading. Retry the request shortly.'
          : 'The library did not finish loading. Retry the library load in Folio Studio.',
      };
    } else {
      // The boot mirror can lag another window, including a note deletion.
      // Read a fresh, scoped snapshot under the same lock as the editors.
      const libraryId = state.activeLibraryId;
      const notes = ev.request.kind === 'itemNotes'
        ? await withSuite('knowledge', (k) => k.withKnowledgeWrite<NoteRecord[] | null>(() => k.vaultNoteRecords(), null))
        : [];
      if (!notes || libraryId !== state.activeLibraryId || catalog !== state.nativeCatalogLoad) {
        status = 503;
        body = { error: 'LIBRARY_UNAVAILABLE', message: 'Could not verify the current notes. Retry the request.' };
      } else {
        const res = await answerApiRequest(ev.request, apiData(notes));
        status = res.status;
        body = res.body;
      }
    }
  } catch (e) {
    body = { error: 'INTERNAL', message: e instanceof Error ? e.message : String(e) };
  }
  try {
    await invokeDesktopOrThrow('resolve_local_api_request', { id: ev.id, status, body });
  } catch (e) {
    setToast(`Could not answer a local API request: ${describeDesktopError(e)}`);
  }
}

/** Called once at boot (main window only). */
export function installLocalApiWiring(): void {
  void listenDesktopEvent<LocalApiEvent>('folio://local-api-request', (ev) => {
    void handle(ev);
  });
}
