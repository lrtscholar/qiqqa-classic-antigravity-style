import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DocRecord } from '../../src/bridge';
import type { DocExtraUserMeta } from '../../src/qiqqa_doc_extra';
import {
  MAX_ANNOTATION_ROWS,
  childRowsOf,
  creatorSummary,
  dateSummary,
  defaultZoteroLayoutPrefs,
  hasChildRows,
  linkedNotesIndex,
  normalizeZoteroLayoutPrefs,
  reconcileTreeSelection,
  selectTreeRows,
  tagSelectorModel,
  toggleExpanded,
  toggleSection,
  withSecondarySort,
} from '../../src/zotero_layout_core';

function doc(id: string, over: Partial<DocRecord> = {}): DocRecord {
  return { id, title: `Paper ${id}`, authors_display: '', year: null, venue: '', doi: null, citekey: '', doc_kind: 'vanilla', tags: [], auto_tags: [], reading_stage: 'Unread', rating: 0, is_favourite: false, page_or_spine_cnt: 0, abstract_text: '', ...over } as unknown as DocRecord;
}
function extra(over: Partial<DocExtraUserMeta> = {}): DocExtraUserMeta {
  return { bibType: '', volume: '', number: '', pages: '', publisher: '', comments: '', colour: '', dateAdded: '', dateLastRead: '', dateLastCited: '', boxAnnotations: [], ...over };
}

test('layout prefs: off by default, unknown values dropped', () => {
  assert.equal(defaultZoteroLayoutPrefs().layout, 'folio');
  assert.deepEqual(normalizeZoteroLayoutPrefs({ layout: 'zotero', collapsedSections: ['info', 'bogus', 'info'], expanded: ['a', 'a', 3], secondarySort: 'nope' }), {
    layout: 'zotero',
    collapsedSections: ['info'],
    expanded: ['a'],
    secondarySort: '',
  });
  assert.equal(normalizeZoteroLayoutPrefs({ layout: 'other' })!.layout, 'folio');
  assert.equal(normalizeZoteroLayoutPrefs('x'), null);
});

test('toggle, range and plain selection have one ordered set, current row and stable anchor', () => {
  const ids = ['a', 'b', 'c', 'd', 'e'];
  let s = reconcileTreeSelection(ids, 'b', 'local', 'library');
  assert.deepEqual(s.ids, ['b']);
  s = selectTreeRows(ids, s, 'c', 'toggle');
  assert.deepEqual(s.ids, ['b', 'c']);
  assert.equal(s.current, 'c');
  s = selectTreeRows(ids, s, 'c', 'toggle');
  assert.deepEqual(s.ids, ['b']);
  assert.equal(s.current, 'b');
  s = selectTreeRows(ids, s, 'e', 'range');
  assert.deepEqual(s.ids, ['b', 'c', 'd', 'e']);
  assert.equal(s.current, 'e');
  assert.equal(s.anchor, 'b');
  s = selectTreeRows(ids, s, 'a', 'range');
  assert.deepEqual(s.ids, ['a', 'b']);
  assert.equal(s.anchor, 'b');
  s = selectTreeRows(ids, s, 'd', 'addRange');
  assert.deepEqual(s.ids, ['a', 'b', 'c', 'd']);
  s = selectTreeRows(ids, s, 'e', 'only');
  assert.deepEqual(s.ids, ['e']);
  assert.equal(s.anchor, 'e');
  s = selectTreeRows(ids, s, 'e', 'toggle');
  assert.deepEqual(s.ids, []);
  assert.equal(s.current, null);
  assert.equal(s.anchor, null);
  assert.deepEqual(reconcileTreeSelection(ids, 'e', 'local', 'library', s).ids, []);
});

test('the treegrid follows the current library and visible order through filters and scope changes', () => {
  const ids = ['a', 'b', 'c'];
  const start = reconcileTreeSelection(ids, 'a', 'local', 'library');
  const all = selectTreeRows(ids, start, 'a', 'all');
  const narrowed = reconcileTreeSelection(['c', 'b'], 'a', 'local', 'library', all);
  assert.deepEqual(narrowed.ids, ['c', 'b']);
  assert.equal(narrowed.current, 'c');
  assert.equal(narrowed.anchor, 'c');
  assert.deepEqual(reconcileTreeSelection([], 'b', 'local', 'trash', all).ids, []);
  assert.deepEqual(reconcileTreeSelection(ids, 'b', 'local', 'unfiled', all).ids, ['b']);
  assert.deepEqual(reconcileTreeSelection(ids, 'a', 'peer', 'library', all).ids, ['a']);
  assert.equal(selectTreeRows(ids, start, 'unknown', 'range'), start);
});

test('expanding rows and collapsing sections', () => {
  let p = defaultZoteroLayoutPrefs();
  p = toggleExpanded(p, 'd1');
  assert.deepEqual(p.expanded, ['d1']);
  assert.equal(toggleExpanded(p, 'd1', true), p, 'no change when already open');
  p = toggleExpanded(p, 'd1', false);
  assert.deepEqual(p.expanded, []);
  p = toggleSection(p, 'abstract');
  assert.deepEqual(p.collapsedSections, ['abstract']);
  p = toggleSection(p, 'abstract', true);
  assert.deepEqual(p.collapsedSections, []);
});

test('secondary sort orders ties of the primary field only', () => {
  const rows = [
    doc('a', { authors_display: 'Smith, A', title: 'Zeta' }),
    doc('b', { authors_display: 'Smith, A', title: 'Alpha' }),
    doc('c', { authors_display: 'Adams, B', title: 'Mid' }),
  ].map((d) => ({ doc: d }));
  // Rows arrive sorted by creator descending (Smith, Smith, Adams).
  const out = withSecondarySort(rows, 'author', 'title', () => extra());
  assert.deepEqual(out.map((r) => r.doc.id), ['b', 'a', 'c']);
  assert.equal(withSecondarySort(rows, 'author', '', () => extra()), rows);
});

test('secondary sort distinguishes whole years and attachment groups without reordering other groups', () => {
  const rows = [
    doc('a', { authors_display: 'Zulu', year: 2025, doc_kind: 'pdf' }),
    doc('b', { authors_display: 'Beta', year: 2025, doc_kind: 'epub_reflow' }),
    doc('c', { authors_display: 'Alpha', year: 2024, doc_kind: 'pdf' }),
    doc('d', { authors_display: 'Able', year: 2023, doc_kind: 'vanilla' }),
  ].map((d) => ({ doc: d }));
  const by = (primary: 'year' | 'attachment') =>
    withSecondarySort(rows, primary, 'author', () => extra()).map((r) => r.doc.id);
  assert.deepEqual(by('year'), ['b', 'a', 'c', 'd']);
  assert.deepEqual(by('attachment'), ['c', 'b', 'a', 'd']);
  assert.deepEqual(rows.map((r) => r.doc.id), ['a', 'b', 'c', 'd']);
});

test('tag selector: coloured first, filter, automatic tags toggle', () => {
  const docs = [doc('1', { tags: ['theory', 'method'], auto_tags: ['learning'] }), doc('2', { tags: ['theory'] })];
  const m = tagSelectorModel({ docs, colored: [{ name: 'to-read', color: '#d93025' }, { name: 'theory', color: '#1a73e8' }], showAutomatic: true, filter: '', selected: ['theory'], selectedAuto: [] });
  assert.deepEqual(m.colored.map((t) => [t.name, t.count, t.position, t.selected]), [['to-read', 0, 1, false], ['theory', 2, 2, true]]);
  assert.deepEqual(m.tags.map((t) => [t.name, t.automatic]), [['learning', true], ['method', false]]);
  const filtered = tagSelectorModel({ docs, colored: [], showAutomatic: false, filter: 'THE', selected: [], selectedAuto: [] });
  assert.deepEqual(filtered.tags.map((t) => t.name), ['theory']);
});

test('child rows: the file with its annotations in page order, then notes', () => {
  const d = doc('p', { doc_kind: 'pdf' });
  const ex = extra({
    highlights: [{ id: 'h2', page: 3, rects: [], color: '#ffd400', semanticLabel: '', text: 'later', comment: '', tags: [], createdAt: '' }],
    boxAnnotations: [{ id: 'b1', page: 1, left: 0, top: 0, width: 0.1, height: 0.1, color: '#5fb236', text: 'first', tags: [] }],
  });
  const { rows, moreAnnotations } = childRowsOf(d, ex, [{ id: 'n1', title: 'My note' }]);
  assert.deepEqual(rows.map((r) => [r.kind, r.label, r.level]), [['attachment', 'PDF file', 2], ['annotation', 'first', 3], ['annotation', 'later', 3], ['note', 'My note', 2]]);
  assert.equal(moreAnnotations, 0);
  assert.equal(hasChildRows(doc('v'), []), false);
  assert.equal(hasChildRows(doc('v'), [{ id: 'n', title: '' }]), true);
  const many = extra({ highlights: Array.from({ length: MAX_ANNOTATION_ROWS + 5 }, (_, i) => ({ id: `h${i}`, page: i, rects: [], color: '', semanticLabel: '', text: 't', comment: '', tags: [], createdAt: '' })) });
  assert.equal(childRowsOf(d, many, []).moreAnnotations, 5);
});

test('linked notes come from the vault by docId', () => {
  const idx = linkedNotesIndex(JSON.stringify({ obsidian: { notes: [{ id: 'n1', title: 'A', frontmatter: { docId: 'd1' } }, { id: 'n2', title: 'B', frontmatter: {} }] } }));
  assert.deepEqual(idx.get('d1'), [{ id: 'n1', title: 'A' }]);
  assert.equal(linkedNotesIndex('{bad').size, 0);
  assert.equal(linkedNotesIndex(null).size, 0);
});

test('linked notes obey library ownership, captured paper IDs and legacy Notes visibility', () => {
  const owner = { citationLibraryId: 'local', citationSource: 'literature' };
  const frontmatter = { docId: 'd1' };
  const raw = JSON.stringify({ obsidian: { notes: [
    { id: 'mine', ...owner, frontmatter },
    { id: 'peer', ...owner, citationLibraryId: 'peer', frontmatter },
    { id: 'legacy', frontmatter },
    { id: 'excerpts-old', frontmatter },
    { id: 'wrong-paper', ...owner, frontmatter, capturedPapers: [{ docId: 'd2', libraryId: 'local' }] },
    { id: 'wrong-library', ...owner, frontmatter, capturedPapers: [{ docId: 'd1', libraryId: 'peer' }] },
    { id: 'another', ...owner, frontmatter: { docId: 'd2' } },
  ] } });
  const index = linkedNotesIndex(raw, 'local');
  assert.deepEqual(index.get('d1')?.map((n) => n.id), ['mine', 'legacy']);
  assert.deepEqual(index.get('d2')?.map((n) => n.id), ['another']);
  assert.deepEqual(linkedNotesIndex(raw, 'peer').get('d1')?.map((n) => n.id), ['peer', 'legacy']);
});

test('creator and date columns', () => {
  const base = { authors_display: 'Weick, K; Sutcliffe, K; Obstfeld, D', year: 2005, csl: { type: 'article-journal', author: [{ family: 'Weick', given: 'K' }, { family: 'Sutcliffe', given: 'K' }, { family: 'Obstfeld', given: 'D' }], issued: { 'date-parts': [[2005, 7]] } } };
  assert.equal(creatorSummary(doc('a', base), extra()), 'Weick et al.');
  assert.equal(creatorSummary(doc('b', { authors_display: 'March, J; Simon, H', csl: { type: 'book', editor: [{ family: 'March', given: 'J' }, { family: 'Simon', given: 'H' }] } } as Partial<DocRecord>), extra()), 'March and Simon');
  assert.equal(dateSummary(doc('a', base), extra()), '2005-07');
  assert.equal(dateSummary(doc('c', { year: 1999 }), extra()), '1999');
});
