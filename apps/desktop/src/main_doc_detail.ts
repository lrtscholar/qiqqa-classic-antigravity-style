// Native document detail loading and search in the active library.
import { refreshLibrarySearch, type LibrarySearchSheet } from './qiqqa_dock_layout';
import { foldForSearch, queryTerms } from './quick_search_core';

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
import { activePdfId, NO_PDF, pdfRevision } from './pdf_file_details';
import { currentAnnotationLocation, mergeReportHighlights, nativeMarginNotes, receiptRevision,
  type AnnotationReportSource, type ReportHighlight } from './reader_annotation_changes';
import { openStudioModal } from './ui_modal';
import { html, setHtml } from './html_util';

const pendingDetails = new Map<string, Promise<void>>();

export function loadNativeDocumentDetail(docId: string): Promise<void> {
  const libraryId = state.activeLibraryId;
  const hash = state.docs.find((d) => d.id === docId)?.content_blake3;
  const key = JSON.stringify([libraryId, docId, hash]);
  const pending = pendingDetails.get(key);
  if (pending) return pending;
  const loading = readNativeDetail(libraryId, docId, hash).finally(() => pendingDetails.delete(key));
  pendingDetails.set(key, loading);
  return loading;
}

async function readNativeDetail(libraryId: string, docId: string, hash?: string | null) {
  const priorNotes = state.marginNotes[docId];
  const prior = new Set(state.docs.find((d) => d.id === docId)?.portals.map((p) => p.id));
  const detail = await invokeDesktop<NativeDocDetailPayload>('get_document_detail', { docId });
  if (!detail || libraryId !== state.activeLibraryId) return;
  const doc = state.docs.find((d) => d.id === docId);
  if (!doc || hash !== doc.content_blake3) return;
  if (detail.document && (detail.document.id !== docId || detail.document.library_id !== libraryId ||
      detail.document.content_blake3 !== hash)) return;
  if (detail.epub_chapters && detail.epub_chapters.length > 0) {
    doc.epubChapters = detail.epub_chapters;
  } else if (doc.doc_kind.startsWith('epub')) {
    // Keep the requested chapter and let the open tab offer a retry.
    return;
  }
  if (detail.annotations && state.marginNotes[docId] === priorNotes) {
    // These short previews are for the sidebar only. Reports read the vault independently.
    const current = detail.annotations.filter((row) => currentAnnotationLocation(libraryId, doc, row));
    state.marginNotes[docId] = nativeMarginNotes(current.map(([ann, anc]) => ({
      id: ann.id,
      text: anc.quote?.exact
        ? `"${anc.quote.exact.slice(0, 120)}"${ann.body_md ? ` — ${ann.body_md}` : ''}`
        : ann.body_md,
    })));
  }
  const smart: DocRecord['portals'] = [];
  if (detail.smart_jumps && detail.smart_jumps.length > 0) {
    for (const sj of detail.smart_jumps.slice(0, 12)) {
      smart.push({
        id: `sj-${sj.kind}-${sj.target_page}-${smart.length}`,
        label: sj.label,
        target: `Page ${sj.target_page}`,
        page: sj.target_page,
        caption: sj.target_snippet,
      });
    }
  }
  const mergedPortals: DocRecord['portals'] = [];
  if (detail.portals && detail.portals.length > 0) {
    const targets = new Map(detail.portal_targets?.map((a) => [a.id, a]));
    for (const p of detail.portals) {
      const anchor = targets.get(p.target_anchor_id);
      const page = anchor?.locator?.page;
      if (!anchor?.locator || !hash || anchor.target_id !== docId || anchor.library_id !== libraryId ||
          anchor.locator.content_blake3 !== hash || !['pdf_region', 'pdf_rect'].includes(anchor.locator.kind) ||
          !page || !Number.isSafeInteger(page) || page < 1) continue;
      mergedPortals.push({
        id: p.id,
        label: p.label,
        target: `Page ${page}`,
        page,
        pdfId: activePdfId(doc),
        caption: anchor.quote?.exact ?? '',
      });
    }
  }
  // A detail request begun before a pin committed cannot erase the new pin.
  const loaded = new Set(mergedPortals.map((p) => p.id));
  mergedPortals.push(...doc.portals.filter((p) =>
    p.pdfId && p.pdfId === activePdfId(doc) && !prior.has(p.id) && !loaded.has(p.id)));
  // Explicit targets take priority over automatically detected duplicates.
  doc.portals = [...mergedPortals, ...smart.filter((jump) =>
    !mergedPortals.some((pin) => pin.label === jump.label && pin.page === jump.page))];
  shell.renderWorkspace();
}

/** Resolve only the selected papers, without opening Reader tabs or replacing
 * their portals, margin notes or highlights. A failed read cancels the export. */
export async function readAnnotationReportSource(docs: DocRecord[]): Promise<AnnotationReportSource | undefined> {
  const { activeLibraryId: libraryId, docs: catalog, usingNativeVaultDocs } = state;
  const active = new Set(catalog);
  if (!docs.length || docs.some((doc) => !active.has(doc) || doc.trashed_at_ms)) {
    setToast('Choose papers in the active library before exporting annotations.');
    return;
  }
  const native = usingNativeVaultDocs && isTauriRuntime();
  const files = docs.map((doc) => ({
    doc, id: doc.id, kind: doc.doc_kind, hash: doc.content_blake3, revision: pdfRevision(libraryId, doc),
    receipts: native ? receiptRevision(state.docExtras[doc.id]?.highlights) : undefined,
  }));
  const changedLibrary = () => libraryId !== state.activeLibraryId || catalog !== state.docs ||
    usingNativeVaultDocs !== state.usingNativeVaultDocs;
  const changedFile = ({ doc, id, kind, hash, revision, receipts }: typeof files[number]) => doc.id !== id ||
    !!doc.trashed_at_ms || doc.doc_kind !== kind || doc.content_blake3 !== hash || pdfRevision(libraryId, doc) !== revision ||
    (native && receiptRevision(state.docExtras[id]?.highlights) !== receipts);
  const expired = () => {
    const current = new Set(state.docs);
    return changedLibrary() || files.some((file) => !current.has(file.doc) || changedFile(file));
  };
  const highlights = new Map<DocRecord, ReportHighlight[]>();
  const progress = native && docs.length > 1 ? openStudioModal({
    id: 'annotation-report-progress', title: 'Reading saved annotations', width: '420px',
    render(body, modal) {
      setHtml(body, html`<p role="status"></p><button type="button" class="aug-small-btn">Cancel</button>`);
      body.querySelector('button')!.onclick = modal.close;
    },
  }) : undefined;
  const stale = () => {
    setToast('The library or file changed. Reopen the annotation report.');
    return undefined;
  };
  try {
    for (const file of files) {
      if (changedLibrary() || changedFile(file)) return stale();
      const { doc, id, hash, kind } = file;
      let rows: NativeDocDetailPayload['annotations'] | undefined;
      if (native && kind !== 'vanilla') {
        if (progress) progress.body.querySelector('p')!.textContent = `Paper ${highlights.size + 1} of ${files.length}`;
        const read = await desktopStep<NativeDocDetailPayload | null>('get_document_detail',
          { docId: id, annotationsOnly: true }, 'read saved annotations for ' + doc.title, setToast);
        if (!read.ok || (progress && !progress.root.isConnected)) return;
        const detail = read.value, owner = detail?.document;
        if (changedLibrary() || changedFile(file) || !detail || !owner || owner.id !== id ||
            owner.library_id !== libraryId || owner.deleted_hlc || owner.doc_kind !== kind ||
            owner.content_blake3 !== hash || !Array.isArray(detail.annotations)) return stale();
        rows = detail.annotations;
      }
      const extra = shell.getDocExtra(doc);
      if (extra.browserPdfId && extra.browserPdfId !== (activePdfId(doc) ?? NO_PDF)) return stale();
      highlights.set(doc, mergeReportHighlights(libraryId, doc, extra.highlights ?? [], rows));
    }
    if (expired()) return stale();
    return { highlights, native, expired };
  } finally {
    progress?.close();
  }
}

let drawerRequest = 0;

export async function runGroundedSearchQa(stayOnCrossSearch = false, query = state.searchQuery) {
  const q = query.trim();
  const libraryId = state.activeLibraryId;
  const sheet: LibrarySearchSheet = { query: q, libraryId, source: 'pending', hits: [], excerpts: [] };
  const request = stayOnCrossSearch ? 0 : ++drawerRequest;
  const current = () => libraryId === state.activeLibraryId && (stayOnCrossSearch
    ? state.searchSheet === sheet : request === drawerRequest && state.searchQuery.trim() === q);
  if (stayOnCrossSearch) state.searchSheet = q ? sheet : undefined;
  else state.groundedDrawerOpen = false;
  const render = (submitted = false) => {
    const root = document.querySelector<HTMLElement>('.cls-workspace');
    if (!root) return;
    if (submitted) root.querySelector<HTMLInputElement>('#cls-input')!.value = q;
    refreshLibrarySearch(root, state.searchSheet, state.docs, state.nativeCatalogLoad);
  };
  if (stayOnCrossSearch) render(true);
  else if (!q) shell.renderWorkspace();
  if (!q) return;
  const show = (hits: SearchHitDto[], excerpts: GroundedExcerptDto[], source: 'index' | 'catalog') => {
    if (!current()) return;
    if (!stayOnCrossSearch) {
      state.groundedExcerpts = excerpts;
      state.groundedDrawerOpen = true;
      if (state.tab === 'library') openToolMdiTab('library');
      return;
    }
    Object.assign(sheet, { hits, excerpts, source });
    render();
  };
  if (isTauriRuntime()) {
    const step = await desktopStep<[SearchHitDto[], GroundedExcerptDto[]]>(
      'search_grounded_qa',
      { libraryId, question: q, maxExcerpts: 5 },
      'run the full-text search',
      () => {}
    );
    if (!current()) return;
    if (step.ok) return show(step.value[0], step.value[1], 'index');
    setToast(`Full-text search failed (${step.error}). Showing matches in loaded records.`);
  }
  const { words, phrases } = queryTerms(q);
  const terms = [...words, ...phrases];
  const scored = state.docs
    .map((d) => {
      const text = foldForSearch(`${d.title} ${d.authors_display} ${d.abstract_text} ${d.tags.join(' ')}`)
        .replace(/[^\p{L}\p{N}' -]+/gu, ' ').replace(/\s+/g, ' ');
      const hits = terms.reduce((acc, t) => acc + (text.includes(t) ? 1 : 0), 0);
      return { d, score: terms.length ? hits / terms.length : 0 };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  show(scored.map(({ d, score }) => ({
    doc_id: d.id, title: d.title, location: 'abstract', score,
    snippet_html: d.abstract_text.length <= 180 ? d.abstract_text : d.abstract_text.slice(0, 180).replace(/\s+\S*$/, '') + '…',
  })), scored.filter(({ d }) => d.abstract_text.trim()).slice(0, 4).map(({ d, score }) => ({
    doc_id: d.id, title: d.title, location: `@${d.citekey}`, sentence: d.abstract_text, score,
  })), 'catalog');
}
