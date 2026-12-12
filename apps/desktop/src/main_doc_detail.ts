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
  if (detail.annotations && detail.annotations.length > 0) {
    // Keep prior or unverified pages in the native report, never on the current file.
    const current = detail.annotations.filter(([, { locator }]) => doc.doc_kind === 'pdf'
      ? !!hash && (locator?.kind === 'pdf_region' || locator?.kind === 'pdf_rect') && locator.content_blake3 === hash
      : locator?.kind === 'epub_cfi' && doc.doc_kind.startsWith('epub'));
    state.marginNotes[docId] = current.map(([ann, anc]) =>
      anc.quote?.exact
        ? `"${anc.quote.exact.slice(0, 120)}"${ann.body_md ? ` — ${ann.body_md}` : ''}`
        : ann.body_md
    );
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
