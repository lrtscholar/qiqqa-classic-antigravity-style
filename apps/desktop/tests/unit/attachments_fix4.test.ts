// Attachments, fix round 4:
// - browser build: two EPUB copies are compared by a hash of their chapters, so the same EPUB
//   imported twice merges (annotations move, nothing is refused); different EPUBs are "different";
// - an EPUB that can't be compared is described as an EPUB, not as an unreadable PDF;
// - the merge dialog opens at once with a busy "Comparing…" state while stored PDFs load.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DocRecord } from '../../src/bridge';
import type { DocExtraUserMeta, PdfHighlightItem } from '../../src/qiqqa_doc_extra';
import type { EpubChapterPayload } from '../../src/epub_reader';
import type { StudioModalHandle } from '../../src/ui_modal';
import { epubContentKey, fileRelation, planDuplicateMerge } from '../../src/library_dupes_core';
import { runDuplicateMerge, type MergeFlowDeps } from '../../src/library_merge_flow';
import { openDuplicateMergeDialog, uncheckedNoteMarkup } from '../../src/library_dupes_ui';

function docOf(over: Partial<DocRecord>): DocRecord {
  return {
    id: 'd1',
    doc_kind: 'epub_reflow',
    title: 'A book',
    authors_display: 'Smith, Jane',
    year: 2020,
    venue: '',
    reading_stage: '',
    rating: 0,
    is_favourite: false,
    page_or_spine_cnt: 2,
    citekey: 'smith2020',
    doi: null,
    tags: [],
    auto_tags: [],
    abstract_text: '',
    excerpt_html: '',
    portals: [],
    ...over,
  };
}

const chapters = (...texts: string[]): EpubChapterPayload[] =>
  texts.map((t, i) => ({ spine_index: i, href: `ch${i}.xhtml`, title: `Chapter ${i + 1}`, plain_text: t, cfi_prefix: `/6/${(i + 1) * 2}` }));

function fakeApp() {
  const extras = new Map<string, DocExtraUserMeta>();
  const log = { attachments: [] as string[], deleted: [] as string[], toasts: [] as string[] };
  const getExtra = (d: DocRecord) => {
    if (!extras.has(d.id)) extras.set(d.id, { bibType: 'book', comments: '', highlights: [], boxAnnotations: [], customBibFields: [] } as unknown as DocExtraUserMeta);
    return extras.get(d.id)!;
  };
  const deps: MergeFlowDeps = {
    desktop: false,
    getExtra,
    mergeOneOnDesktop: async () => null,
    loadPdf: async () => false,
    addAttachment: async (_k, name) => (log.attachments.push(name), true),
    fileNameOf: (d) => `${d.title}.epub`,
    persistDocMutation: async () => true,
    formatBibtex: (doc) => `@book{${doc.citekey},}`,
    reloadAfterDesktopMerge: async () => {},
    saveExtras: () => {},
    moveAttachments: async () => 0,
    deleteDocs: async (docs) => (log.deleted.push(...docs.map((d) => d.id)), docs.length),
    toast: (m) => void log.toasts.push(m),
    finish: () => {},
  };
  return { deps, log, getExtra };
}

test('two browser copies of the same EPUB are the same file and merge; annotations move', async () => {
  const keep = docOf({ id: 'a', citekey: 'a', epubChapters: chapters('One.', 'Two.') });
  const copy = docOf({ id: 'b', citekey: 'b', epubChapters: chapters('One.', 'Two.'), tags: ['read'] });
  assert.equal(fileRelation(keep, copy), 'same');
  const { deps, log, getExtra } = fakeApp();
  getExtra(copy).highlights = [{ id: 'h1', page: 2, text: 'Two', comment: '' } as unknown as PdfHighlightItem];
  const plan = planDuplicateMerge(keep, [copy], getExtra);
  assert.deepEqual(plan.uncheckedFileIds, []);
  assert.deepEqual(plan.differentFileIds, []);
  await runDuplicateMerge(plan, [copy], deps);
  assert.deepEqual(log.deleted, ['b'], 'the copy is merged, not refused as "holds an EPUB"');
  assert.deepEqual(log.attachments, []);
  assert.deepEqual(getExtra(keep).highlights?.map((h) => h.id), ['h1']);
  assert.doesNotMatch(log.toasts[0], /EPUB/);
});

test('EPUBs whose chapters differ are different files; the different copy stays in the library', async () => {
  const keep = docOf({ id: 'a', epubChapters: chapters('One.', 'Two.') });
  const copy = docOf({ id: 'b', citekey: 'b', epubChapters: chapters('One.', 'Two!') });
  assert.equal(fileRelation(keep, copy), 'different');
  assert.equal(fileRelation(keep, docOf({ id: 'c', epubChapters: chapters('One.Two.') })), 'different', 'same text split differently');
  const { deps, log } = fakeApp();
  await runDuplicateMerge(planDuplicateMerge(keep, [copy], deps.getExtra), [copy], deps);
  assert.deepEqual(log.deleted, []);
  assert.match(log.toasts[0], /holds an EPUB/);
});

test('epubContentKey depends only on the chapters and is cached per chapter list', () => {
  const a = docOf({ epubChapters: chapters('x'.repeat(5000), 'y') });
  const b = docOf({ epubChapters: chapters('x'.repeat(5000), 'y') });
  assert.equal(epubContentKey(a), epubContentKey(b));
  assert.notEqual(epubContentKey(a), epubContentKey(docOf({ epubChapters: chapters('x'.repeat(5000), 'z') })));
  assert.equal(epubContentKey(a), epubContentKey(a));
});

test('an EPUB that can\'t be compared is described as an EPUB, not as an unreadable PDF', () => {
  const epub = docOf({ id: 'e', citekey: 'ep' });
  const pdf = docOf({ id: 'p', citekey: 'pd', doc_kind: 'pdf' });
  const both = String(uncheckedNoteMarkup([epub, pdf]));
  assert.match(both, /The EPUB of @ep can't be compared with the kept file in this browser, so that copy stays in the library/);
  assert.match(both, /The PDF of @pd could not be read from this browser's storage/);
  assert.doesNotMatch(String(uncheckedNoteMarkup([epub])), /PDF/);
  assert.equal(String(uncheckedNoteMarkup([])), '');
});

/** A recording stand-in for openStudioModal: the body keeps its markup and aria-busy. */
function recordingModal() {
  const attrs = new Map<string, string>();
  const body = {
    innerHTML: '',
    setAttribute: (k: string, v: string) => void attrs.set(k, v),
    removeAttribute: (k: string) => void attrs.delete(k),
    querySelector: () => null,
    querySelectorAll: () => [],
  } as unknown as HTMLElement;
  let closeHook: (() => void) | undefined;
  let handle!: StudioModalHandle;
  const openModal = ((o: { render: (b: HTMLElement, h: StudioModalHandle) => void; onClose?: () => void }) => {
    closeHook = o.onClose;
    handle = { root: body, body, close: () => closeHook?.(), rerender: () => o.render(body, handle) };
    o.render(body, handle);
    return handle;
  }) as unknown as typeof import('../../src/ui_modal').openStudioModal;
  return { body, attrs, openModal, close: () => handle.close() };
}

function pdfPair() {
  return [docOf({ id: 'k', citekey: 'keep', doc_kind: 'pdf', browserStoredPdf: true }), docOf({ id: 'c', citekey: 'copy', doc_kind: 'pdf', browserStoredPdf: true })];
}

test('the merge dialog opens at once, busy, while the stored PDFs load; then it shows the plan', async () => {
  const m = recordingModal();
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const docs = pdfPair();
  const { getExtra } = fakeApp();
  const done = openDuplicateMergeDialog({
    docs,
    getExtra,
    onMerge: () => {},
    openModal: m.openModal,
    loadPdf: async (d) => {
      await gate;
      d.localPdfBytes = new Uint8Array([7]);
    },
  });
  // Before any file has loaded, the dialog is already open and says it is comparing.
  assert.equal(m.attrs.get('aria-busy'), 'true');
  assert.match(m.body.innerHTML, /role="status"[^>]*>Comparing the files of 2 copies…/);
  assert.match(m.body.innerHTML, /id="dm-cancel"/);
  release();
  await done;
  assert.equal(m.attrs.has('aria-busy'), false);
  assert.match(m.body.innerHTML, /Keep which record\?/);
  assert.doesNotMatch(m.body.innerHTML, /could not be read|different file/, 'same bytes after loading');
});

test('a load that throws still shows the plan, with the copy as not compared', async () => {
  const m = recordingModal();
  const { getExtra } = fakeApp();
  await openDuplicateMergeDialog({
    docs: pdfPair(),
    getExtra,
    onMerge: () => {},
    openModal: m.openModal,
    loadPdf: async () => {
      throw new Error('IndexedDB is gone');
    },
  });
  assert.match(m.body.innerHTML, /The PDF of @copy could not be read from this browser's storage/);
});

test('closing the dialog while comparing does not show the plan afterwards', async () => {
  const m = recordingModal();
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const { getExtra } = fakeApp();
  const done = openDuplicateMergeDialog({ docs: pdfPair(), getExtra, onMerge: () => {}, openModal: m.openModal, loadPdf: () => gate });
  m.close();
  release();
  await done;
  assert.doesNotMatch(m.body.innerHTML, /Keep which record\?/);
});
