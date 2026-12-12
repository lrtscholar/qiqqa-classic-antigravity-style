import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DocRecord } from '../../src/bridge.ts';
import { pdfSourceAvailable } from '../../src/pdf_file_details';
import { SEED_DOCUMENTS } from '../../src/data.ts';
import type { DocExtraUserMeta, PdfHighlightItem } from '../../src/qiqqa_doc_extra.ts';
import {
  annotationSources, compareTerms, filterPapers, indexPapers, matchPapers, paperAbstract, paperSource, savedMatrixCells,
  sameSavedPassage, sharedPaperLabels, type PaperFilters, type PaperSource,
} from '../../src/research_papers_core.ts';
import { inspectPaper, paperDetailHtml, type PaperSection } from '../../src/research_papers_detail.ts';
import type { MatrixCellData, SynthesisMatrixPersistedState } from '../../src/synthesis_matrix.ts';

function paper(id: string, changes: Partial<DocRecord> = {}): DocRecord {
  return {
    id, title: 'Untitled document', authors_display: '', year: null, venue: '', rating: 0, reading_stage: 'Unread',
    doc_kind: 'pdf', tags: [], auto_tags: [], citekey: '', doi: null, page_or_spine_cnt: 8, is_favourite: false,
    abstract_text: '', excerpt_html: '', portals: [], ...changes,
  };
}

function highlight(page: number, text: string, comment = ''): PdfHighlightItem {
  return { id: String(page), page, text, comment, rects: [], color: '', semanticLabel: '', tags: [], createdAt: '' };
}

function extra(changes: Partial<DocExtraUserMeta>): DocExtraUserMeta {
  return {
    comments: '', highlights: [], boxAnnotations: [], bibType: '', volume: '', number: '', pages: '', publisher: '',
    colour: '', dateAdded: '', dateLastRead: '', dateLastCited: '', ...changes,
  };
}

function matrix(columns: string[], cells: SynthesisMatrixPersistedState['cells']): SynthesisMatrixPersistedState {
  return {
    title: '', filterQuery: '', includedDocIds: [], cells,
    columns: columns.map((id) => ({ id, label: id, builtIn: false })),
  };
}

function cell(value: string, changes: Partial<MatrixCellData> = {}): MatrixCellData {
  return { value, autoExtracted: true, verified: false, ...changes };
}

const docs = [
  paper('a', { title: 'Leadership and organizational trust', authors_display: 'Rivera, Lucía', year: 2020,
    tags: [' Team dynamics ', 'team dynamics'], auto_tags: ['TEAM DYNAMICS'], rating: 3, reading_stage: 'Read' }),
  paper('b', { title: 'Team dynamics in practice', authors_display: 'Lucia Rivera', year: 2015,
    tags: ['Team dynamics'], venue: 'Workshop', is_favourite: true, citekey: 'rivera2015', rating: 5 }),
  paper('c', { title: 'Automation and AI', authors_display: 'Rivera, Ben', doi: '10.0000/abc-123', rating: 1 }),
  paper('d', { title: 'Leadership training', authors_display: 'Rivera', year: 2024, rating: 4 }),
];
const entries = indexPapers(docs);
const members = new Set(['a']);
const defaults: PaperFilters = { query: '', favourites: false, scope: 'library', order: 'best', stage: '' };

test('project recommendations exclude self and explain each signal once', () => {
  const matches = matchPapers(entries, '', members);
  assert.deepEqual(matches[0].reasons, []);
  assert.equal(matches[0].score, 0);
  assert.deepEqual(matches[1].reasons, ['Shared tags · Team dynamics', 'Author names · Lucia Rivera']);
  assert.deepEqual(matches[2].reasons, []);
  assert.deepEqual(matches[3].reasons, ['Shared terms · leadership']);
  assert.deepEqual(entries[0].tags, ['Team dynamics']);
  assert.deepEqual(sharedPaperLabels(entries[0], entries[1]), { tags: ['Team dynamics'], names: ['Lucía Rivera'] });
  assert.deepEqual(docs[0].tags, [' Team dynamics ', 'team dynamics']);
  const both = matchPapers(entries, '', new Set(['a', 'd']));
  assert.deepEqual(both[0].reasons, ['Shared terms · leadership']);
});

test('discovery works from the question alone, ignores sentence glue, and keeps short subject terms', () => {
  const question = 'How does AI affect automation in a study from 2020?';
  const matches = matchPapers(entries, question, new Set());
  const rows = filterPapers(matches, new Set(), { ...defaults, scope: 'discover' });
  assert.deepEqual(rows.map((r) => r.entry.doc.id), ['c']);
  assert.deepEqual(rows[0].reasons, ['Question terms · automation, ai']);
  const none = indexPapers([paper('1', { authors_display: 'Unknown Author' }), paper('2', { authors_display: 'Unknown Author' })]);
  assert.equal(matchPapers(none, '', new Set(['1']))[1].score, 0);
});

test('compare separates shared and paper-specific terms, including non-Latin and accented terms', () => {
  const [a, b] = indexPapers([
    paper('a', { title: 'An analysis of Māori leadership', tags: ['組織'] }),
    paper('b', { title: 'Maori culture', auto_tags: ['組織'] }),
  ]);
  assert.deepEqual(compareTerms(a, b), {
    shared: ['maori', '組織'], firstOnly: ['analysis', 'leadership'], secondOnly: ['culture'],
  });
});

test('Folio import tags stay searchable without recommending every imported paper', () => {
  const tags = ['imported', 'web-capture', 'journal-watch', 'intranet-sync', 'test-venue'];
  const entries = indexPapers(['a', 'b'].map((id) => paper(id, { tags, venue: 'Test Venue' })));
  const matches = matchPapers(entries, 'How should we capture imported papers?', members);
  assert.deepEqual(matches[1].reasons, []);
  assert.deepEqual(entries[0].tags, tags);
  assert.deepEqual(sharedPaperLabels(entries[0], entries[1]).tags, []);
  assert.equal(filterPapers(matches, members, { ...defaults, query: 'imported' }).length, 2);
});

test('library, project and discover scopes stay distinct, with comparison excluding only its anchor', () => {
  const included = new Set(['a', 'b']);
  const matches = matchPapers(entries, 'leadership', included);
  const ids = (scope: PaperFilters['scope'], pin?: string) =>
    filterPapers(matches, included, { ...defaults, scope }, pin).map((r) => r.entry.doc.id);
  assert.deepEqual(ids('project'), ['a', 'b']);
  assert.deepEqual(ids('discover'), ['d']);
  assert.deepEqual(ids('discover', 'a'), ['b', 'd']);
  assert.deepEqual(ids('project', 'a'), ['b']);
  assert.equal(ids('library').length, docs.length);
  assert.deepEqual(ids('library', 'a').sort(), ['b', 'c', 'd']);
});

test('search combines creator, year, title, venue, citation key, stage, tags and DOI with filters', () => {
  const matches = matchPapers(entries, '', members);
  const ids = (query: string, changes: Partial<PaperFilters> = {}) =>
    filterPapers(matches, members, { ...defaults, query, ...changes }).map((r) => r.entry.doc.id);
  assert.deepEqual(ids('  luCIA   2020 TEAM leadership ', { stage: 'Read' }), ['a']);
  assert.deepEqual(ids('RIVERA @rivera2015 workshop unread', { favourites: true }), ['b']);
  assert.deepEqual(ids('10.0000/AbC-123'), ['c']);
  assert.deepEqual(ids('leadership', { favourites: true }), []);
  assert.deepEqual(ids('trust', { stage: 'Unread' }), []);
  assert.deepEqual(ids('', { order: 'oldest' }), ['b', 'a', 'd', 'c']);
  assert.deepEqual(ids('', { order: 'newest' }), ['d', 'a', 'b', 'c']);
  assert.deepEqual(ids('', { order: 'rating' }), ['b', 'd', 'a', 'c']);
  assert.deepEqual(ids('', { order: 'title' }), ['c', 'a', 'd', 'b']);
  assert.deepEqual(matches.map((r) => r.entry.doc.id), ['a', 'b', 'c', 'd']);
});

test('search reaches the last record of a large catalog without reading PDF bytes or abstracts', () => {
  const library = Array.from({ length: 10_000 }, (_, i) => {
    const doc = paper(String(i), { citekey: `key${i}` });
    return Object.defineProperties(doc, {
      localPdfBytes: { get: () => assert.fail('no PDF reads') },
      abstract_text: { get: () => assert.fail('no abstract reads') },
    });
  });
  const matches = matchPapers(indexPapers(library), '', new Set());
  assert.deepEqual(filterPapers(matches, new Set(), { ...defaults, query: '@key9999' }).map((r) => r.entry.doc.id), ['9999']);
});

test('storage messages cannot become abstracts and sample sources are explicitly marked', () => {
  for (const value of [
    ' ', 'Imported file.pdf (840 KB).',
    'Stored in local BLAKE3 CAS and indexed in Tantivy BM25F + SQLite WAL.',
  ]) assert.equal(paperAbstract(paper('x', { abstract_text: value })), '');
  assert.equal(paperAbstract(paper('x', { abstract_text: '  Actual text.  ' })), 'Actual text.');
  assert.equal(paperSource(SEED_DOCUMENTS[0], 'text', 'Summary').kind, 'Sample · Summary');
  for (const page of [0, -1, NaN, Infinity, 1.5, Number.MAX_SAFE_INTEGER]) {
    assert.deepEqual(paperSource(docs[0], 'A', 'Highlight', page), { docId: 'a', kind: 'Highlight', text: 'A' });
  }
});

test('comments, highlights and box excerpts are separate, ordered and page-addressable', () => {
  const notes = extra({
    comments: 'reading note',
    highlights: [highlight(7, ' a  quote ', 'my comment'), highlight(4, '  '), highlight(3, 'earlier text')],
    boxAnnotations: [{
      id: '1', page: 5, text: 'box note', extractedText: 'box extract',
      left: 0, top: 0, width: 1, height: 1, color: '', tags: [],
    }],
  });
  assert.deepEqual(annotationSources(docs[0], notes), [
    { docId: 'a', text: 'reading note', kind: 'Reading note' },
    { docId: 'a', page: 3, text: 'earlier text', kind: 'Highlight' },
    { docId: 'a', page: 5, text: 'box note', kind: 'Box note' },
    { docId: 'a', page: 5, text: 'box extract', kind: 'Box excerpt' },
    { docId: 'a', page: 7, text: ' a  quote ', kind: 'Highlight' },
    { docId: 'a', page: 7, text: 'my comment', kind: 'Highlight comment' },
  ]);
});

test('Papers combines verified passages with separate comments and drafts without changing Reader data', () => {
  const hash = 'a'.repeat(64);
  const doc = paper('native', { content_blake3: hash });
  const note = extra({ browserPdfId: 'blake3-' + hash, highlights: [
    { ...highlight(2, 'Removed'), nativeAnnotation: { id: 'deleted', anchor_id: 'old', modified_at_ms: 1 } },
    { ...highlight(3, 'Peer quote'), nativeDraft: { status: 'unknown', libraryId: 'lib', docId: 'native', contentBlake3: hash } },
  ] });
  const before = structuredClone(note);
  const ref = { id: 'peer', anchor_id: 'a', modified_at_ms: 3 };
  const rows = annotationSources(doc, note, [{
    ...highlight(3, 'Peer quote', 'Local comment'), nativeAnnotation: ref, libraryComment: 'Peer comment',
  }]);
  assert.deepEqual(rows.map((s) => [s.text, s.kind, !!s.nativeDraft]), [
    ['Peer quote', 'Highlight', false], ['Local comment', 'Highlight comment', false],
    ['Peer comment', 'Library comment', false], ['Peer quote', 'Highlight', true],
  ]);
  assert.deepEqual(note, before);
  const shown = rows[0];
  assert.equal(sameSavedPassage(shown, structuredClone(shown)), true);
  for (const changed of [rows[1], rows[3], { ...shown, page: 1 }, { ...shown, text: 'Edited' },
    { ...shown, nativeFile: 'other' }, { ...shown, nativeAnnotation: { ...ref, id: 'other' } },
    { ...shown, nativeAnnotation: { ...ref, modified_at_ms: 4 } }]) {
    assert.equal(sameSavedPassage(shown, changed), false);
  }
});

test('a saved matrix source and archived marks keep their own file, including when the PDF is absent', () => {
  const doc = paper('x', { browserStoredPdf: true, browserPdfId: 'replacement' });
  const saved = matrix(['Old', 'New', 'Legacy', 'Note'], { x: {
    Old: cell('Earlier', { sourcePage: 3, sourcePdfId: 'prior', sourceQuote: 'Earlier text' }),
    New: cell('Current', { sourcePage: 1, sourcePdfId: 'replacement', sourceQuote: 'Current text' }),
    Legacy: cell('Unbound', { sourcePage: 2, sourceQuote: 'Legacy text' }),
    Note: cell('Shared note', { sourceKind: 'your notes', sourcePage: 1 }),
  } });
  const rows = savedMatrixCells(doc, saved);
  assert.deepEqual(rows.map((row) => pdfSourceAvailable(doc, row.source)), [false, true, false, true]);
  assert.equal(pdfSourceAvailable(doc, rows[0].quote!), false);
  assert.equal(pdfSourceAvailable(doc, rows[1].quote!), true);
  const sources = annotationSources(doc, extra({
    browserPdfId: 'replacement', comments: 'Shared reading note', highlights: [highlight(1, 'current')],
    otherPdfFiles: { prior: { highlights: [highlight(3, 'old text', 'old comment')] } },
  }));
  assert.deepEqual(sources.map((source) => source.pdfId), [undefined, 'replacement', 'prior', 'prior']);
  assert.deepEqual(sources.map((source) => pdfSourceAvailable(doc, source)), [true, true, false, false]);
  const missing = { ...doc, browserStoredPdf: false, browserPdfId: undefined };
  assert.deepEqual(sources.map((source) => pdfSourceAvailable(missing, source)), [true, false, false, false]);
  assert.equal(pdfSourceAvailable({ ...doc, browserPdfId: 'prior' }, sources[2]), true);
});

test('saved matrix cells retain status and real page references, omitting removed or empty columns', () => {
  const saved = matrix(['Objective', 'Note', 'Method', 'Finding', 'Manual', 'Placeholder', 'Empty'], {
    a: {
      Objective: cell('Aim', { sourceKind: 'abstract', sourcePage: 1 }),
      Note: cell('Observation', { sourceKind: 'your notes', sourcePage: 1 }),
      Method: cell('Method', { sourceKind: 'page 4 text', sourcePage: 4, verified: true, sourceQuote: 'Text' }),
      Finding: cell('Answer', { unverifiedModelAnswer: true }),
      Manual: cell('My draft', { autoExtracted: false }),
      Empty: cell(' '), Placeholder: cell('Imported file.pdf (840 KB).'), Removed: cell('old'),
    },
  });
  const before = structuredClone(saved);
  const result = savedMatrixCells(docs[0], saved);
  assert.deepEqual(result.map((c) => [c.label, c.source.kind, c.source.page, c.unsupported]), [
    ['Objective', 'Matrix suggestion', undefined, false],
    ['Note', 'Matrix suggestion', undefined, false],
    ['Method', 'Verified matrix', 4, false],
    ['Finding', 'Matrix suggestion · Local model answer', undefined, true],
    ['Manual', 'Unchecked matrix', undefined, false],
  ]);
  assert.deepEqual(result[2].quote, { docId: 'a', text: 'Text', page: 4, kind: 'Saved matrix text · page 4 text' });
  assert.deepEqual(savedMatrixCells(docs[1], saved), []);
  assert.deepEqual(saved, before);
});

function render(sheets: ReturnType<typeof inspectPaper>[], section: PaperSection, sourcePage = 0) {
  const captures: PaperSource[] = [];
  const markup = paperDetailHtml({
    sheets, section, sourcePage, members: new Set(), canCompare: true, comparing: sheets.length > 1,
    register: (source) => captures.push(source) - 1,
  }).toString();
  return { markup, captures };
}

test('overview escapes imported fields without altering captured text or identity', () => {
  const hostile = '<img src=x onerror="bad()">';
  const id = 'a" onclick="bad()';
  const [match] = matchPapers(indexPapers([paper(id, {
    title: hostile, authors_display: hostile, abstract_text: hostile, venue: hostile, tags: [hostile],
  })]), '', new Set());
  const { markup, captures } = render([inspectPaper(match)], 'overview');
  assert.doesNotMatch(markup, /<img| onclick="bad/);
  assert.match(markup, /&lt;img/);
  assert.deepEqual(captures, [{ docId: id, kind: 'Abstract', text: hostile }]);
});

test('annotation paging bounds the DOM and clamps a restored page after notes change', () => {
  const [match] = matchPapers(entries, '', members);
  const notes = extra({ highlights: Array.from({ length: 14 }, (_, i) => highlight(i + 1, `Text ${i + 1}`)) });
  const sheet = inspectPaper(match, notes);
  const page = render([sheet], 'annotations', 1);
  assert.deepEqual(page.captures.map((s) => s.page), [7, 8, 9, 10, 11, 12]);
  assert.match(page.markup, /data-rp-page="7"/);
  assert.doesNotMatch(page.markup, /Text 13/);
  const end = render([sheet], 'annotations', 9);
  assert.deepEqual(end.captures.map((s) => s.page), [13, 14]);
  assert.match(end.markup, /data-rp-source-step="-1" data-rp-to="1"/);
});

test('side-by-side matrix aligns columns and blocks unsupported model answers from evidence', () => {
  const [a, b] = matchPapers(entries, '', members);
  const saved = matrix(['Objective', 'Note'], {
    a: { Objective: cell('Check this answer', { unverifiedModelAnswer: true }) },
    b: { Objective: cell('Manual check', { verified: true }), Note: cell('Suggestion') },
  });
  const { markup, captures } = render([inspectPaper(a, undefined, saved), inspectPaper(b, undefined, saved)], 'matrix');
  assert.match(markup, /The model could not match a quote/);
  assert.match(markup, /No saved value for this paper/);
  assert.match(markup, /Shared terms in titles and tags/);
  assert.match(markup, /Paper 2 · @rivera2015/);
  assert.match(markup, /Shared author names/);
  assert.equal(markup.match(/>Objective<\/h4>/g)?.length, 1);
  assert.deepEqual(captures, [
    { docId: 'b', kind: 'Verified matrix', text: 'Manual check' },
    { docId: 'b', kind: 'Matrix suggestion', text: 'Suggestion' },
  ]);
});

test('matrix answers and saved passages register separate captures with their own origins', () => {
  const [match] = matchPapers(entries, '', members);
  const saved = matrix(['Findings', 'Notes', 'Summary', 'Unsupported'], {
    a: {
      Findings: cell('A paraphrased answer', {
        fillMethod: 'local-model', sourceQuote: 'Original <text>', sourceKind: 'highlight p. 4', sourcePage: 4,
      }),
      Notes: cell('Checked later', {
        verified: true, fillMethod: 'local-model', sourceQuote: 'My notes', sourceKind: 'your notes', sourcePage: 1,
      }),
      Summary: cell('Same text', {
        fillMethod: 'sentence-match', sourceQuote: 'Same text', sourceKind: 'abstract', sourcePage: 1,
      }),
      Unsupported: cell('Not grounded', {
        unverifiedModelAnswer: true, sourceQuote: 'Rejected passage', sourceKind: 'highlight p. 2', sourcePage: 2,
      }),
    },
  });
  const { captures, markup } = render([inspectPaper(match, undefined, saved)], 'matrix');
  assert.deepEqual(captures, [
    { docId: 'a', kind: 'Matrix suggestion · Local model answer', page: 4, text: 'A paraphrased answer' },
    { docId: 'a', kind: 'Saved matrix text · highlight p. 4', page: 4, text: 'Original <text>' },
    { docId: 'a', kind: 'Verified matrix · Local model answer', text: 'Checked later' },
    { docId: 'a', kind: 'Saved matrix text · your notes', text: 'My notes' },
    { docId: 'a', kind: 'Matrix suggestion', text: 'Same text' },
    { docId: 'a', kind: 'Saved matrix text · abstract', text: 'Same text' },
  ]);
  assert.match(markup, /Original &lt;text&gt;/);
  assert.doesNotMatch(markup, /Rejected passage/);
  assert.equal(markup.match(/Capture saved text/g)?.length, 3);
});

test('EPUB highlights and saved matrix sources identify chapters, including the stored origin label', () => {
  for (const kind of ['epub_reflow', 'epub_fixed'] as const) {
    const [match] = matchPapers(indexPapers([paper('book', { doc_kind: kind })]), '', new Set());
    const saved = matrix(['Quote'], {
      book: { Quote: cell('Answer', { sourceQuote: 'Text', sourceKind: 'highlight p. 3', sourcePage: 3 }) },
    });
    const sheet = inspectPaper(match, extra({ highlights: [highlight(5, 'Text')] }), saved);
    const display = render([sheet], 'matrix');
    assert.match(display.markup, /Open chapter 3/);
    assert.doesNotMatch(display.markup, /p\. 3/);
    assert.deepEqual(display.captures[1], { docId: 'book', kind: 'Saved matrix text · highlight chapter 3', page: 3, text: 'Text' });
    assert.match(render([sheet], 'annotations').markup, /Open chapter 5/);
  }
});
