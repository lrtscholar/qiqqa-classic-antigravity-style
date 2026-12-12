// Attachments, fix round 3: the duplicate merge runs as a flow over injected steps
// (library_merge_flow.ts), so these tests drive the real merge with a recorded app around it:
// - browser build: two copies of the same PDF that are stored but not loaded are compared by
//   their bytes, so annotations move with their positions and no second copy is kept;
// - tags, details and rating come only from copies that were merged;
// - the kept record is saved through persistDocMutation (the save that renames files).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DocRecord } from '../../src/bridge';
import type { DocExtraUserMeta, PdfHighlightItem } from '../../src/qiqqa_doc_extra';
import { fileRelation, planDuplicateMerge } from '../../src/library_dupes_core';
import { runDuplicateMerge, type DesktopMergeOutcome, type MergeFlowDeps } from '../../src/library_merge_flow';

function docOf(over: Partial<DocRecord>): DocRecord {
  return {
    id: 'd1',
    doc_kind: 'pdf',
    title: 'A paper',
    authors_display: 'Smith, Jane',
    year: 2020,
    venue: 'Journal',
    reading_stage: '',
    rating: 0,
    is_favourite: false,
    page_or_spine_cnt: 1,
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

const hl = (id: string, page: number, text: string) => ({ id, page, text, comment: '' }) as unknown as PdfHighlightItem;

/** The app around the merge, recorded. `stored` is this browser's PDF storage. */
function fakeApp(over: Partial<MergeFlowDeps> & { stored?: Map<string, Uint8Array> } = {}) {
  const extras = new Map<string, DocExtraUserMeta>();
  const stored = over.stored ?? new Map();
  const log = {
    saves: [] as { id: string; tags: string[]; bibtexRaw?: string | null }[],
    attachments: [] as { keep: string; name: string; title: string }[],
    deleted: [] as string[],
    toasts: [] as string[],
    finished: '' as string,
    reloads: [] as string[][],
    loads: [] as string[],
  };
  const getExtra = (d: DocRecord) => {
    if (!extras.has(d.id)) extras.set(d.id, { bibType: 'article', comments: '', highlights: [], boxAnnotations: [], customBibFields: [] } as unknown as DocExtraUserMeta);
    return extras.get(d.id)!;
  };
  const deps: MergeFlowDeps = {
    desktop: false,
    getExtra,
    mergeOneOnDesktop: async () => null,
    loadPdf: async (d) => {
      log.loads.push(d.id);
      if (d.localPdfBytes) return true;
      const b = d.browserStoredPdf ? stored.get(d.id) : undefined;
      if (!b) return false;
      d.localPdfBytes = b;
      return true;
    },
    addAttachment: async (keep, name, _bytes, title) => (log.attachments.push({ keep: keep.id, name, title }), true),
    fileNameOf: (d) => `${d.title}.pdf`,
    persistDocMutation: async (doc, tags, opts) => (log.saves.push({ id: doc.id, tags: [...tags], bibtexRaw: opts?.bibtexRaw }), true),
    formatBibtex: (doc) => `@article{${doc.citekey},}`,
    reloadAfterDesktopMerge: async (gone) => void log.reloads.push([...gone]),
    saveExtras: () => {},
    moveAttachments: async () => 0,
    deleteDocs: async (docs) => (log.deleted.push(...docs.map((d) => d.id)), docs.length),
    toast: (m) => void log.toasts.push(m),
    finish: (id) => void (log.finished = id),
    ...over,
  };
  return { deps, log, getExtra };
}

test('two stored-only copies with the same bytes: annotations move, nothing kept as an attachment', async () => {
  const keep = docOf({ id: 'k', citekey: 'keep', browserStoredPdf: true });
  const copy = docOf({ id: 'c', citekey: 'copy', browserStoredPdf: true, tags: ['read'] });
  const stored = new Map([
    ['k', new Uint8Array([1, 2, 3])],
    ['c', new Uint8Array([1, 2, 3])],
  ]);
  const { deps, log, getExtra } = fakeApp({ stored });
  getExtra(copy).highlights = [hl('h1', 2, 'a key sentence')];
  // Before the bytes are loaded the files can't be compared: unknown, not "different".
  assert.equal(fileRelation(keep, copy), 'unknown');
  const shown = planDuplicateMerge(keep, [copy], getExtra);
  assert.deepEqual(shown.uncheckedFileIds, ['c']);
  await runDuplicateMerge(shown, [copy], deps);
  assert.deepEqual(log.attachments, [], 'the same PDF is not stored a second time');
  assert.deepEqual(getExtra(keep).highlights?.map((h) => [h.id, h.page]), [['h1', 2]], 'moved with its page position');
  assert.equal(getExtra(keep).comments, '', 'nothing flattened into the comments');
  assert.deepEqual(log.deleted, ['c']);
  assert.deepEqual(log.saves, [{ id: 'k', tags: ['read'], bibtexRaw: undefined }], 'saved through persistDocMutation');
  assert.match(log.toasts[0], /^Merged 2 records into "A paper"; 1 annotation moved/);
  assert.equal(log.finished, 'k');
});

test('a stored-only copy with different bytes keeps its PDF as an attachment; its annotations go to the comments', async () => {
  const keep = docOf({ id: 'k', browserStoredPdf: true });
  const copy = docOf({ id: 'c', citekey: 'copy', browserStoredPdf: true });
  const stored = new Map([
    ['k', new Uint8Array([1])],
    ['c', new Uint8Array([2])],
  ]);
  const { deps, log, getExtra } = fakeApp({ stored });
  getExtra(copy).highlights = [hl('h1', 3, 'other text')];
  await runDuplicateMerge(planDuplicateMerge(keep, [copy], getExtra), [copy], deps);
  assert.deepEqual(log.attachments, [{ keep: 'k', name: 'A paper.pdf', title: 'File of merged copy @copy' }]);
  assert.deepEqual(getExtra(keep).highlights, []);
  assert.match(getExtra(keep).comments, /Annotations from merged copy @copy \(a different file\):\n\[p\.3\] other text/);
});

test('browser merge: tags, details and rating come only from the copies that were merged', async () => {
  const keep = docOf({ id: 'k', localPdfBytes: new Uint8Array([1]), tags: ['mine'], venue: '', rating: 1 });
  const good = docOf({ id: 'g', citekey: 'good', localPdfBytes: new Uint8Array([1]), tags: ['good'], venue: '', rating: 2 });
  // An EPUB copy can't be kept as an attachment in the browser, so it stays unmerged.
  const epub = docOf({ id: 'e', citekey: 'ep', doc_kind: 'epub_reflow', epubChapters: [{} as never], tags: ['epub-only'], venue: 'EPUB venue', rating: 5, is_favourite: true });
  const { deps, log, getExtra } = fakeApp();
  const shown = planDuplicateMerge(keep, [good, epub], getExtra);
  assert.ok(shown.tags.includes('epub-only'), 'the dialog plan still has every copy');
  await runDuplicateMerge(shown, [good, epub], deps);
  assert.deepEqual(log.deleted, ['g']);
  assert.deepEqual(keep.tags, ['mine', 'good']);
  assert.equal(keep.venue, '', 'no details from the copy left in the library');
  assert.equal(keep.rating, 2);
  assert.equal(keep.is_favourite, false);
  assert.deepEqual(log.saves.map((s) => s.tags), [['mine', 'good']]);
  assert.match(log.toasts[0], /\(1 could not be merged and are still in the library\).*not merged because "A paper" holds an EPUB/);
});

test('desktop merge: a copy whose Rust step failed adds nothing; the kept record is saved with its BibTeX through persistDocMutation', async () => {
  const keep = docOf({ id: 'k', content_blake3: 'aa', tags: ['mine'] });
  const ok = docOf({ id: 'o', citekey: 'ok', content_blake3: 'aa', tags: ['merged'], doi: '10.1/x' });
  const bad = docOf({ id: 'b', citekey: 'bad', content_blake3: 'aa', tags: ['failed'], rating: 4 });
  const outcome: DesktopMergeOutcome = { file_moved: false, annotations_moved: 2, notes_moved: 0, ink_notebooks_moved: 0, ink_notebooks_left: 0, unanchored: [] };
  const { deps, log } = fakeApp({ desktop: true, mergeOneOnDesktop: async (_k, from) => (from.id === 'o' ? outcome : null) });
  await runDuplicateMerge(planDuplicateMerge(keep, [ok, bad], deps.getExtra), [ok, bad], deps);
  assert.deepEqual(keep.tags, ['mine', 'merged']);
  assert.equal(keep.doi, '10.1/x');
  assert.equal(keep.rating, 0);
  assert.deepEqual(log.saves, [{ id: 'k', tags: ['mine', 'merged'], bibtexRaw: '@article{smith2020,}' }]);
  assert.deepEqual(log.reloads, [['o']]);
  assert.deepEqual(log.loads, [], 'the desktop compares vault hashes, nothing is loaded');
  assert.match(log.toasts[0], /^Merged 2 records .*\(1 could not be merged.*2 annotations moved; old citekeys kept as aliases/);
});

test('desktop merge: nothing is saved when the first Rust step fails', async () => {
  const keep = docOf({ id: 'k', content_blake3: 'aa' });
  const copy = docOf({ id: 'c', content_blake3: 'aa' });
  const { deps, log } = fakeApp({ desktop: true });
  await runDuplicateMerge(planDuplicateMerge(keep, [copy], deps.getExtra), [copy], deps);
  assert.deepEqual(log.saves, []);
  assert.equal(log.finished, '');
});
