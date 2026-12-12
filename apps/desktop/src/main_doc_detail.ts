// Native document detail loading and grounded cross-library search Q&A.

import { openToolMdiTab } from './main_shell_actions';
import { setToast, state } from './app_state';
import {
  invokeDesktop,
  desktopStep,
  isTauriRuntime,
  type DocRecord,
  type GroundedExcerptDto,
  type NativeDocDetailPayload,
  type SearchHitDto,
} from './bridge';
import { shell } from './app_shell';
import { nativeMarginNotes, verifiedAnnotationRows } from './native_annotation_notes';

const latestDetail = new WeakMap<DocRecord, symbol>();

/** Read the exact selection afresh. The Reader cache can be empty, stale or contain private notes. */
export async function prepareAnnotationExport(
  docs: readonly DocRecord[],
  includeNotes: (doc: DocRecord) => boolean = () => true,
  canceled: () => boolean = () => false,
) {
  const { activeLibraryId: libraryId, docs: catalog, usingNativeVaultDocs: native } = state;
  const current = new Set(catalog);
  const expired = () => canceled() || state.activeLibraryId !== libraryId ||
    state.docs !== catalog || state.usingNativeVaultDocs !== native;
  const failed = (error: string) => ({ ok: false as const, error });
  const changed = 'The selection changed. Reopen the annotation export.';
  if (docs.some((doc) => !current.has(doc))) return failed(changed);
  const notes = new Map<DocRecord, string[]>();
  // Read sequentially so abandoning a report stops further native reads.
  for (const doc of docs) {
    if (!includeNotes(doc) || notes.has(doc)) continue;
    if (expired()) return failed(changed);
    if (!native) {
      notes.set(doc, state.marginNotes[doc.id] ?? []);
      continue;
    }
    const docId = doc.id;
    const read = await desktopStep<NativeDocDetailPayload | null>(
      'get_document_detail', { docId }, 'load saved annotations', () => {}
    );
    if (expired() || docId !== doc.id) return failed(changed);
    if (!read.ok) return failed(`Could not load saved annotations. ${read.error}`);
    const rows = verifiedAnnotationRows(libraryId, docId, read.value);
    if (!rows) return failed('Could not verify the saved annotations for a selected paper. Check the library and retry.');
    const { exportable } = await nativeMarginNotes(libraryId, docId, rows, () => shell.getDocExtra(doc, null));
    notes.set(doc, exportable);
  }
  if (expired()) return failed(changed);
  return { ok: true as const, notesFor: (doc: DocRecord) => notes.get(doc) ?? [], expired };
}

export async function loadNativeDocumentDetail(docId: string) {
  const doc = state.docs.find((d) => d.id === docId);
  if (!doc) return;
  const libraryId = state.activeLibraryId;
  const request = Symbol();
  latestDetail.set(doc, request);
  const current = () => latestDetail.get(doc) === request && libraryId === state.activeLibraryId && state.docs.includes(doc);
  const detail = await invokeDesktop<NativeDocDetailPayload>('get_document_detail', { docId });
  if (!detail || !current()) return;
  if (detail.document && (detail.document.id !== docId || detail.document.library_id !== libraryId)) return;
  const notes = await nativeMarginNotes(libraryId, docId, detail.annotations ?? [], () => shell.getDocExtra(doc));
  if (!current()) return;
  state.marginNotes[docId] = notes.visible;
  if (detail.epub_chapters && detail.epub_chapters.length > 0) {
    doc.epubChapters = detail.epub_chapters;
  }
  const mergedPortals: DocRecord['portals'] = [];
  if (detail.smart_jumps && detail.smart_jumps.length > 0) {
    for (const sj of detail.smart_jumps.slice(0, 12)) {
      mergedPortals.push({
        id: `sj-${sj.kind}-${sj.target_page}-${mergedPortals.length}`,
        label: sj.label,
        target: `Page ${sj.target_page}`,
        page: sj.target_page,
        caption: sj.target_snippet,
      });
    }
  }
  if (detail.portals && detail.portals.length > 0) {
    for (const p of detail.portals) {
      mergedPortals.push({
        id: p.id,
        label: p.label,
        target: 'Pinned Portal',
        page: 1,
        caption: `User-pinned synchronized portal (${p.label}).`,
      });
    }
  }
  if (mergedPortals.length > 0) {
    doc.portals = mergedPortals;
  }
  shell.renderWorkspace();
}

export async function runGroundedSearchQa(stayOnCrossSearch = false) {
  const q = state.searchQuery.trim();
  if (!q) {
    state.groundedDrawerOpen = false;
    shell.renderWorkspace();
    return;
  }
  let desktopFailure = '';
  if (isTauriRuntime()) {
    const step = await desktopStep<[SearchHitDto[], GroundedExcerptDto[]]>(
      'search_grounded_qa',
      { libraryId: state.activeLibraryId, question: q, maxExcerpts: 5 },
      'run the full-text search',
      () => {}
    );
    if (!step.ok) desktopFailure = step.error;
    else {
      const res = step.value;
      state.groundedHits = res[0];
      state.groundedExcerpts = res[1];
      state.groundedDrawerOpen = !stayOnCrossSearch;
      if (!stayOnCrossSearch) openToolMdiTab('library');
      else shell.renderWorkspace();
      setToast(
        `Hybrid BM25F + Vector RRF found ${res[0].length} hit(s) and ${res[1].length} grounded excerpt(s)`
      );
      return;
    }
  }
  const terms = q
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length > 2);
  const scored = state.docs
    .map((d) => {
      const text = `${d.title} ${d.abstract_text} ${d.tags.join(' ')}`.toLowerCase();
      const hits = terms.reduce((acc, t) => acc + (text.includes(t) ? 1 : 0), 0);
      return { d, score: hits / Math.max(1, terms.length) };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  state.groundedHits = scored.map((x) => ({
    doc_id: x.d.id,
    title: x.d.title,
    location: 'abstract',
    snippet_html: x.d.abstract_text.slice(0, 180),
    score: x.score,
  }));
  state.groundedExcerpts = scored.slice(0, 4).map((x) => ({
    doc_id: x.d.id,
    title: x.d.title,
    location: `@${x.d.citekey}`,
    sentence: x.d.abstract_text,
    score: x.score,
  }));
  state.groundedDrawerOpen = !stayOnCrossSearch;
  if (!stayOnCrossSearch) openToolMdiTab('library');
  else shell.renderWorkspace();
  setToast(
    desktopFailure
      ? `Full-text search failed (${desktopFailure}). Searched titles, abstracts and tags instead: ${state.groundedExcerpts.length} passage(s).`
      : `Grounded extractive Q&A matched ${state.groundedExcerpts.length} passage(s)`
  );
}
