import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { DocExtraStore, readableDocExtra, readingNoteConflict } from '../../src/doc_extra_store';
import { identifyPdf, selectPdf } from '../../src/pdf_file_details';
import { ensureDocExtraNormalized, type DocExtraUserMeta, type PdfHighlightItem } from '../../src/qiqqa_doc_extra';
import { onLocalStoreProblem, resetLocalStoreForTests } from '../../src/local_store';

const key = 'test-doc-extras';
const records = new Map<string, string>();
const messages: string[] = [];
let failWrites = false;
let failReads = false;
let writes = 0;

function extra(fields: Partial<DocExtraUserMeta> = {}): DocExtraUserMeta {
  return ensureDocExtraNormalized({
    comments: '', dateAdded: '2026-01-01', bibType: 'article', colour: '', volume: '', number: '',
    pages: '', publisher: '', dateLastRead: '', dateLastCited: '', boxAnnotations: [], ...fields,
  });
}

function highlight(id: string, comment = ''): PdfHighlightItem {
  return { id, comment, page: 1, text: 'excerpt', color: '#abc', tags: [], semanticLabel: '', rects: [], createdAt: '' };
}

const disk = (): Record<string, DocExtraUserMeta> => JSON.parse(records.get(key) ?? '{}');

beforeEach(() => {
  resetLocalStoreForTests();
  records.clear();
  messages.length = 0;
  failReads = failWrites = false;
  writes = 0;
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem(k: string) {
      if (failReads) throw new Error('storage unavailable');
      return records.get(k) ?? null;
    },
    setItem(k: string, text: string) {
      if (failWrites) throw new Error('write denied');
      records.set(k, text);
      writes++;
    },
  } });
  onLocalStoreProblem((message) => messages.push(message));
  records.set(key, JSON.stringify({ a: extra(), b: extra() }));
});

afterEach(() => {
  Reflect.deleteProperty(globalThis, 'localStorage');
  resetLocalStoreForTests();
});

test('an equal-size different PDF owns its own OCR, marks, password, name and outline', async () => {
  const original = await identifyPdf(new Uint8Array([1, 2, 3]));
  const supplement = await identifyPdf(new Uint8Array([3, 2, 1]));
  assert.equal(await identifyPdf(new Uint8Array([1, 2, 3])), original);
  assert.notEqual(original, supplement);
  const paper = extra({
    browserPdfId: original, primaryFileName: 'My original.pdf', comments: 'Shared reading note', pdfPassword: 'secret',
    highlights: [highlight('mark')], boxAnnotations: [
      { id: 'box', page: 3, text: 'annotation', left: 0, top: 0, width: 0.5, height: 0.1, color: '#abc', tags: [] },
    ],
    inkStrokes: { 1: [{ color: 'red', points: [] }] }, userOutline: [{ id: 'start', page: 2, title: 'Start', level: 0 }],
    importedPdfAnnots: ['1:remote'], ocrPages: { 1: { text: 'Recognized words', words: [] } },
    deepOcrPages: { 1: { markdown: 'Deep text', task: 'ocr', model: 'local', createdAt: '2026-01-01' } },
  });
  const other = ensureDocExtraNormalized(selectPdf(paper, supplement));
  assert.equal(other.comments, paper.comments);
  assert.equal(other.primaryFileName, undefined);
  assert.equal(other.pdfPassword, undefined);
  assert.equal(other.userOutline, undefined);
  assert.equal(other.deepOcrPages, undefined);
  assert.deepEqual(other.highlights, []);
  assert.deepEqual(other.boxAnnotations, []);
  assert.deepEqual(other.inkStrokes, {});
  assert.deepEqual(other.ocrPages, {});
  assert.equal(other.importedPdfAnnots, undefined);
  assert.deepEqual(selectPdf(other, original), paper);
  assert.equal(readableDocExtra(other), true);
  assert.equal(readableDocExtra({ otherPdfFiles: { bad: { highlights: [null] } } }), false);
  assert.equal(readableDocExtra({ otherPdfFiles: { bad: { otherPdfFiles: {} } } }), false);
  assert.equal(readableDocExtra({ otherPdfFiles: { constructor: {} } }), false);
});

test('a portal retrieves only the saved matching password without changing the displayed file', () => {
  records.set(key, JSON.stringify({ a: extra({
    browserPdfId: 'first', pdfPassword: 'original', otherPdfFiles: { second: { pdfPassword: 'replacement' } },
  }) }));
  const store = new DocExtraStore(key);
  store.records.a.pdfPassword = 'pending';
  assert.equal(store.savedPdfPassword('a', 'first'), 'original');
  assert.equal(store.savedPdfPassword('a', 'second'), 'replacement');
  assert.equal(store.savedPdfPassword('a', 'third'), undefined);
  assert.equal(store.savedPdfPassword('a', '__proto__'), undefined);
  assert.equal(store.savedPdfPassword('absent', 'first'), undefined);
  assert.equal(store.records.a.browserPdfId, 'first');
  assert.equal(store.records.a.pdfPassword, 'pending');
  assert.equal(writes, 0);
});

test('Research Bus snapshots see only committed marks for the newly selected file', () => {
  const store = new DocExtraStore(key);
  store.selectFile('a', 'first', true);
  store.records.a.highlights!.push(highlight('original'));
  assert.deepEqual(store.savedAnnotations('a').highlights, []);
  assert.equal(store.save().saved, true);
  assert.deepEqual(store.savedAnnotations('a').highlights, [highlight('original')]);
  store.selectFile('a', 'second', true);
  assert.deepEqual(store.savedAnnotations('a').highlights, []);
  store.records.a.highlights!.push(highlight('new'));
  failWrites = true;
  assert.equal(store.save().saved, false);
  assert.deepEqual(store.savedAnnotations('a').highlights, []);
  failWrites = false;
  assert.equal(store.save().saved, true);
  assert.deepEqual(store.savedAnnotations('a').highlights, [highlight('new')]);
  store.selectFile('a', 'first', true);
  assert.deepEqual(store.savedAnnotations('a').highlights, [highlight('original')]);
});

test('a delayed mark from a window viewing the former primary cannot relabel the current file', () => {
  records.set(key, JSON.stringify({ a: extra({
    browserPdfId: 'first', primaryFileName: 'first.pdf', comments: 'Shared review', highlights: [highlight('one')],
  }) }));
  const old = new DocExtraStore(key);
  old.selectFile('a', 'first');
  const active = new DocExtraStore(key);
  active.selectFile('a', 'second', true);
  active.records.a.primaryFileName = 'second.pdf';
  active.records.a.highlights!.push(highlight('two'));
  assert.equal(active.save().saved, true);
  old.records.a.highlights!.push(highlight('three'));
  assert.equal(old.save().saved, true);
  assert.equal(disk().a.browserPdfId, 'second');
  assert.equal(disk().a.primaryFileName, 'second.pdf');
  assert.deepEqual(disk().a.highlights, [highlight('two')]);
  assert.deepEqual(disk().a.otherPdfFiles!.first.highlights, [highlight('one'), highlight('three')]);
  assert.equal(active.refresh().saved, true);
  active.selectFile('a', 'first', true);
  assert.equal(active.records.a.comments, 'Shared review');
  assert.deepEqual(active.records.a.highlights, [highlight('one'), highlight('three')]);
  assert.equal(active.save().saved, true);
  assert.deepEqual(disk().a.otherPdfFiles!.second.highlights, [highlight('two')]);
  assert.equal(messages.length, 0);
});

test('a stale open merges the date with the saved note and sees other papers without replacing editor objects', () => {
  const first = new DocExtraStore(key);
  const second = new DocExtraStore(key);
  const editor = second.records.a;
  first.records.a.comments = 'saved in the first window';
  first.records.b.highlights!.push(highlight('remote'));
  assert.equal(first.save().saved, true);
  editor.dateLastRead = '2026-02-16';
  assert.equal(second.save().saved, true);
  assert.equal(second.records.a, editor);
  assert.equal(editor.comments, 'saved in the first window');
  assert.equal(disk().a.comments, editor.comments);
  assert.equal(disk().a.dateLastRead, editor.dateLastRead);
  assert.deepEqual(disk().b.highlights, [highlight('remote')]);
  assert.equal(writes, 2);
  second.save();
  assert.equal(writes, 2, 'a second open on the same date does not rewrite storage');
});

test('a lazy default is not an edit, and an import cannot clear a comment entered since the last refresh', () => {
  const earlier = new DocExtraStore(key);
  earlier.records.c = extra();
  earlier.rememberDefaults('c', earlier.records.c);
  const current = new DocExtraStore(key);
  current.records.c = extra({ comments: 'new note', publisher: 'new publisher' });
  current.save();
  earlier.records.d = extra({ pages: '3–9' });
  earlier.records.c.dateLastRead = '2026-02-02';
  assert.equal(earlier.save().saved, true);
  assert.equal(disk().c.comments, 'new note');
  assert.equal(disk().c.publisher, 'new publisher');
  assert.equal(disk().c.dateLastRead, '2026-02-02');
  assert.equal(disk().d.pages, '3–9');
});

test('refresh folds in clean fields while independent local changes are still pending', () => {
  const a = new DocExtraStore(key), b = new DocExtraStore(key);
  b.records.a.comments = 'local draft';
  a.records.a.highlights!.push(highlight('added by A'));
  a.save();
  const changed = b.refresh().changed;
  assert.deepEqual([...changed], ['a']);
  assert.equal(b.records.a.comments, 'local draft');
  assert.deepEqual(b.records.a.highlights, [highlight('added by A')]);
  assert.equal(disk().a.comments, '');
  b.save();
  assert.equal(disk().a.comments, 'local draft');
  assert.deepEqual(disk().a.highlights, [highlight('added by A')]);
  assert.deepEqual(messages, []);
});

test('a conflicting field stays unsaved across refreshes and later writes without blocking independent changes', () => {
  const a = new DocExtraStore(key), b = new DocExtraStore(key);
  b.records.a.comments = 'mine';
  a.records.a.comments = 'theirs';
  a.save();
  assert.deepEqual([...b.refresh().conflicts], ['a']);
  b.records.b.publisher = 'saved despite conflict';
  b.records.a.colour = 'violet';
  assert.equal(b.save().saved, false);
  a.records.a.number = '12';
  assert.equal(a.save().saved, true);
  b.refresh();
  b.records.c = extra({ volume: '10' });
  assert.equal(b.save().saved, false);
  assert.equal(b.records.a.comments, 'mine');
  assert.equal(b.records.a.number, '12');
  assert.equal(disk().a.comments, 'theirs');
  assert.equal(disk().a.colour, 'violet');
  assert.equal(disk().b.publisher, 'saved despite conflict');
  assert.equal(disk().c.volume, '10');
  assert.match(messages[0], /Another tab.*Copy/);
  b.records.a.comments = 'theirs';
  assert.equal(b.save().saved, true);
  b.records.a.comments = 'new revision';
  assert.equal(b.save().saved, true);
  assert.equal(disk().a.comments, 'new revision');
});

test('merge separate highlights and pages while a deletion racing an edit stays unresolved', () => {
  records.set(key, JSON.stringify({ a: extra({ highlights: [highlight('left'), highlight('right')] }) }));
  const a = new DocExtraStore(key), b = new DocExtraStore(key);
  a.records.a.highlights!.splice(0, 1);
  a.records.a.highlights!.push(highlight('first addition'));
  a.records.a.ocrPages![1] = { text: 'page one', words: [] };
  a.save();
  b.records.a.highlights![0].comment = 'keep my text';
  b.records.a.highlights![1].comment = 'another mark';
  b.records.a.highlights!.push(highlight('second addition'));
  b.records.a.ocrPages![2] = { text: 'page two', words: [] };
  assert.equal(b.save().saved, false);
  assert.deepEqual(disk().a.highlights, [highlight('right', 'another mark'), highlight('first addition'), highlight('second addition')]);
  assert.equal(b.records.a.highlights!.find((h) => h.id === 'left')?.comment, 'keep my text');
  assert.deepEqual(Object.keys(disk().a.ocrPages!), ['1', '2']);
  b.refresh();
  b.records.a.publisher = 'same paper';
  assert.equal(b.save().saved, false);
  assert.equal(disk().a.highlights!.some((h) => h.id === 'left'), false);
  assert.equal(disk().a.publisher, 'same paper');
});

test('a permanent deletion wins even for a stale, newly edited record and cleanup does not save drafts', () => {
  const a = new DocExtraStore(key), b = new DocExtraStore(key);
  a.records.b.comments = 'pending';
  const retired = new Set(['a', 'c']);
  assert.equal(a.save({ purged: retired, cleanup: true }).saved, true);
  assert.equal(disk().a, undefined);
  assert.equal(disk().b.comments, '');
  b.records.a.comments = 'recover this draft';
  b.records.c = extra({ comments: 'never saved' });
  assert.equal(b.save({ purged: retired }).saved, false);
  assert.equal(b.records.a.comments, 'recover this draft');
  assert.equal(disk().a, undefined);
  assert.equal(disk().c, undefined);
  b.records.b.volume = '4';
  assert.equal(b.save({ purged: retired }).saved, false);
  assert.equal(disk().b.volume, '4');
  assert.equal(disk().a, undefined);
});

test('the same annotation accepts independent edits while competing comments stay separate', () => {
  records.set(key, JSON.stringify({ a: extra({ highlights: [highlight('mark')] }) }));
  const a = new DocExtraStore(key), b = new DocExtraStore(key);
  const openInspector = b.records.a.highlights![0];
  a.records.a.highlights![0].color = 'yellow';
  a.records.a.highlights![0].comment = 'first comment';
  a.save();
  b.records.a.highlights![0].tags.push('topic');
  b.records.a.highlights![0].comment = 'second comment';
  assert.equal(b.save().saved, false);
  b.refresh();
  assert.equal(b.save().saved, false);
  assert.equal(b.records.a.highlights![0], openInspector);
  assert.deepEqual(b.records.a.highlights![0], { ...highlight('mark', 'second comment'), color: 'yellow', tags: ['topic'] });
  assert.deepEqual(disk().a.highlights![0], { ...highlight('mark', 'first comment'), color: 'yellow', tags: ['topic'] });
});

test('Zotero replacements apply synchronously and atomically, preserving a newer reading note', () => {
  const a = new DocExtraStore(key), b = new DocExtraStore(key);
  const drafts = { a: extra({ highlights: [highlight('imported')] }), b: extra({ publisher: 'B' }) };
  a.records.a.comments = 'newer note';
  a.save();
  failWrites = true;
  assert.equal(b.save({ replacements: drafts }).saved, false);
  assert.deepEqual(b.records.a.highlights, []);
  assert.equal(b.records.b.publisher, '');
  assert.equal(disk().b.publisher, '');
  failWrites = false;
  assert.equal(b.save({ replacements: drafts }).saved, true);
  assert.equal(b.records.a.comments, 'newer note');
  assert.deepEqual(disk().a.highlights, [highlight('imported')]);
  assert.equal(b.records.b.publisher, 'B');
  a.records.a.comments = 'even newer';
  a.save();
  drafts.a.comments = 'would conflict';
  drafts.b.publisher = 'changed';
  assert.equal(b.save({ replacements: drafts }).saved, false);
  assert.equal(disk().a.comments, 'even newer');
  assert.equal(disk().b.publisher, 'B');
  assert.equal(b.records.b.publisher, 'B');
});

test('a failed save never acknowledges the local version or later overwrites a competing write', () => {
  const a = new DocExtraStore(key), b = new DocExtraStore(key);
  a.records.a.comments = 'unsaved';
  failWrites = true;
  assert.equal(a.save().saved, false);
  failWrites = false;
  b.records.a.comments = 'saved';
  b.save();
  assert.equal(a.save().saved, false);
  assert.equal(a.records.a.comments, 'unsaved');
  assert.equal(disk().a.comments, 'saved');
  assert.match(messages[0], /write denied/);
});

test('an earlier save finishing while typing cannot advance the unseen note baseline', () => {
  const a = new DocExtraStore(key), b = new DocExtraStore(key);
  a.records.a.comments = 'changed during typing';
  a.save();
  b.records.a.volume = '2';
  b.save({ editingNote: 'a' });
  assert.equal(b.records.a.comments, '');
  assert.equal(disk().a.comments, 'changed during typing');
  assert.equal(disk().a.volume, '2');
  b.records.a.comments = 'typed draft';
  assert.equal(b.save().saved, false);
  const conflict = readingNoteConflict(b.records.a)!;
  assert.equal(conflict.saved, 'changed during typing');
  assert.equal(conflict.combine(), true);
  assert.equal(conflict.combine(), false);
  a.records.a.comments = 'another intervening edit';
  a.save();
  assert.equal(b.save().saved, false);
  assert.equal(disk().a.comments, 'another intervening edit');
  assert.equal(b.records.a.comments, 'changed during typing\n\ntyped draft');
  const updated = readingNoteConflict(b.records.a)!;
  assert.equal(updated.saved, 'another intervening edit');
  assert.equal(updated.combine(), true);
  assert.equal(b.save().saved, true);
  assert.equal(disk().a.comments, 'another intervening edit\n\nchanged during typing\n\ntyped draft');
  assert.equal(readingNoteConflict(b.records.a), undefined);
});

test('focused input is protected immediately and undo compares with the last committed note', () => {
  records.set(key, JSON.stringify({ a: extra({ comments: 'saved' }), b: extra() }));
  const store = new DocExtraStore(key);
  const changes: boolean[] = [];
  store.onNoteProtectionChanged = () => changes.push(store.hasPendingNotes);
  store.editNote('a', '', 'typing');
  assert.equal(store.hasPendingNotes, true, 'clearing a note is an edit');
  store.editNote('a', 'saved', 'typing');
  assert.equal(store.hasPendingNotes, false);
  store.editNote('a', 'new version', 'typing');
  store.records.b.volume = '3';
  assert.equal(store.save().saved, true);
  assert.equal(disk().a.comments, 'saved', 'an unrelated save cannot publish unfinished text');
  assert.equal(disk().b.volume, '3');
  assert.equal(store.records.a.comments, 'new version');
  assert.equal(store.hasPendingNotes, true);
  store.editNote('a', 'new version', 'submitted');
  failWrites = true;
  assert.equal(store.save().saved, false);
  assert.equal(store.hasPendingNotes, true);
  failWrites = false;
  store.refresh();
  assert.equal(store.hasPendingNotes, true);
  assert.equal(store.save().saved, true);
  assert.equal(disk().a.comments, 'new version');
  assert.equal(store.hasPendingNotes, false);
  store.editNote('a', 'saved', 'typing');
  assert.equal(store.hasPendingNotes, true);
  store.editNote('a', 'new version', 'typing');
  assert.deepEqual(changes, [true, false, true, false, true, false]);
});

test('a newer focused edit survives a queued save, competing note, and failed attempt to keep both', () => {
  const a = new DocExtraStore(key), b = new DocExtraStore(key);
  a.editNote('a', 'earlier text', 'submitted');
  a.editNote('a', 'local draft', 'typing');
  b.records.a.comments = 'peer text';
  b.save();
  assert.equal(a.save().saved, false);
  assert.equal(a.hasPendingNotes, true);
  assert.equal(a.records.a.comments, 'local draft');
  assert.equal(disk().a.comments, 'peer text');
  a.editNote('a', 'local draft', 'submitted');
  assert.equal(a.save().saved, false);
  assert.equal(readingNoteConflict(a.records.a)?.combine(), true);
  failWrites = true;
  assert.equal(a.save().saved, false);
  assert.equal(a.hasPendingNotes, true);
  assert.equal(a.records.a.comments, 'peer text\n\nlocal draft');
  failWrites = false;
  assert.equal(a.save().saved, true);
  assert.equal(a.hasPendingNotes, false);
  assert.equal(disk().a.comments, 'peer text\n\nlocal draft');
});

test('a new paper keeps its unsaved first note through independent saves and a second draft', () => {
  const store = new DocExtraStore(key);
  store.records.c = extra();
  store.rememberDefaults('c', store.records.c);
  store.editNote('c', 'unfinished', 'typing');
  store.editNote('b', 'other', 'submitted');
  assert.equal(store.save().saved, true);
  assert.equal(disk().c.comments, '');
  assert.equal(disk().b.comments, 'other');
  assert.equal(store.hasPendingNotes, true);
  store.editNote('c', 'finished', 'submitted');
  assert.equal(store.save().saved, true);
  assert.equal(disk().c.comments, 'finished');
  assert.equal(store.hasPendingNotes, false);
});

test('a stale import or discard cannot overwrite a later edit and discarding restores the peer note without writing', () => {
  const store = new DocExtraStore(key), peer = new DocExtraStore(key);
  store.editNote('a', 'draft', 'typing');
  assert.equal(store.save({ replacements: { a: extra({ comments: 'staged before typing' }) } }).saved, false);
  assert.equal(store.records.a.comments, 'draft');
  assert.equal(disk().a.comments, '');
  peer.records.a.comments = 'other window';
  peer.save();
  store.editNote('a', 'draft', 'submitted');
  assert.equal(store.save().saved, false);
  const stale = store.unsavedNote()!;
  store.editNote('a', 'latest draft', 'submitted');
  assert.equal(store.discardNote(stale), false);
  assert.equal(store.records.a.comments, 'latest draft');
  assert.equal(store.hasPendingNotes, true);
  const count = writes;
  assert.equal(store.discardNote(store.unsavedNote()!), true);
  assert.equal(writes, count);
  assert.equal(store.records.a.comments, 'other window');
  assert.equal(store.hasPendingNotes, false);
  assert.equal(readingNoteConflict(store.records.a), undefined);
});

test('sparse legacy details do not become writes and unknown fields survive old window saves', () => {
  const source = { a: { comments: 'legacy', unknown: { value: 'future field' } }, b: { highlights: [highlight('only')] } };
  records.set(key, JSON.stringify(source));
  const a = new DocExtraStore(key), b = new DocExtraStore(key);
  a.save();
  assert.equal(writes, 0);
  a.records.a.comments = 'latest';
  a.save();
  b.records.a.dateLastRead = '2026-02-01';
  b.save();
  assert.equal(disk().a.comments, 'latest');
  assert.deepEqual((disk().a as unknown as typeof source.a).unknown, source.a.unknown);
  assert.deepEqual(disk().b, source.b);
});

test('damaged or blocked reads leave the stored bytes untouched', () => {
  const a = new DocExtraStore(key);
  a.records.a.comments = 'unsaved';
  for (const damaged of ['{truncated', '[]', '{"a":null}', '{"a":[]}', '{"a":{"highlights":[null]}}', '{"a":{"inkStrokes":"damaged"}}', '']) {
    records.set(key, damaged);
    assert.equal(a.save().saved, false);
    assert.equal(records.get(key), damaged);
  }
  failReads = true;
  assert.equal(a.save().saved, false);
  failReads = false;
  assert.equal(a.save().saved, false);
  assert.equal(a.records.a.comments, 'unsaved');
  assert.ok(messages.some((m) => m.includes('storage unavailable')));
});
