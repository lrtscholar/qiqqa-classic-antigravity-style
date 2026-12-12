import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import type { SpreadsheetWorkbookDto, WordDocumentModelDto } from '../../src/bridge';
import { onLocalStoreProblem, resetLocalStoreForTests } from '../../src/local_store';
import { appendToWriterProManuscript } from '../../src/office_clip_target';
import { wordFile, workbookFile } from '../../src/office_documents';
import { buildReferenceDocx } from '../../src/office_docx';
import { buildEvidenceXlsx } from '../../src/office_xlsx';
import { readZip } from '../../src/ooxml_zip';
import { SEED_DOCUMENTS } from '../../src/data';
import { createDefaultState, loadState, officeLabFile } from '../../src/office_state';
import { OFFICE_WRITERS, pendingOfficeWork, withOfficeLock, writeOfficeRaw } from '../../src/office_store_lock';

const { word, workbook, lab } = OFFICE_WRITERS;
const emptyWord = (): WordDocumentModelDto => ({ title: 'Draft', blocks: [] });
const blankBook = (): SpreadsheetWorkbookDto => ({
  title: 'Notebook', sheets: [{ name: 'Data', rows: 2, cols: 2, cells: [] }],
});
const data = new Map<string, string>();
const warnings: string[] = [];
const writes: string[] = [];
let failure: 'silent' | 'throw' | 'read' | null;

beforeEach(() => {
  failure = null;
  resetLocalStoreForTests();
  warnings.length = writes.length = 0;
  data.clear();
  onLocalStoreProblem((message) => warnings.push(message));
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem(key: string) {
      if (failure === 'read') throw new Error('Read denied');
      return data.get(key) ?? null;
    },
    setItem(key: string, text: string) {
      if (failure === 'throw') throw new DOMException('No space', 'QuotaExceededError');
      if (failure === 'silent') return;
      data.set(key, text);
      writes.push(key);
    },
  };
});

test('Word keeps a deliberately empty legacy document empty until an append', async () => {
  data.set(word.key, '{"blocks":[]}');
  const fallback = () => ({ title: 'Template', blocks: [{ kind: 'paragraph' as const, text: 'Sample' }] });
  const before = wordFile.open(fallback);
  assert.deepEqual(before.blocks, []);
  assert.equal(await wordFile.change(fallback, (doc) => doc.blocks.push({ kind: 'quote', text: 'First' })), 1);
  before.title = 'New title';
  assert.ok(await wordFile.save(before));
  before.title += ' again';
  assert.ok(await wordFile.save(before));
  assert.deepEqual(JSON.parse(data.get(word.key)!), { title: 'New title again', blocks: [{ kind: 'quote', text: 'First' }] });
  assert.deepEqual(warnings, []);
});

test('coalesced editor input is saved before the following export under the same writer', async () => {
  const editor = wordFile.open(emptyWord);
  editor.title = 'Unfinished';
  const earlier = wordFile.save(editor);
  editor.title = 'Finished';
  const later = wordFile.save(editor);
  const append = wordFile.change(emptyWord, (doc) => doc.blocks.push({ kind: 'quote', text: 'Newest' }));
  assert.ok(pendingOfficeWork(word.key));
  assert.deepEqual(await Promise.all([earlier, later, append]), [true, true, 1]);
  assert.deepEqual(writes, [word.key, word.key]);
  assert.deepEqual(JSON.parse(data.get(word.key)!), { title: 'Finished', blocks: [{ kind: 'quote', text: 'Newest' }] });
  assert.equal(pendingOfficeWork(word.key), false);
});

test('competing edits to the same block preserve both the saved text and the retryable local draft', async () => {
  const original = { title: 'Draft', blocks: [{ kind: 'paragraph', text: 'Beginning' }] };
  data.set(word.key, JSON.stringify(original));
  const editor = wordFile.open(emptyWord);
  const other = { ...original, blocks: [{ kind: 'paragraph', text: 'Another tab' }] };
  data.set(word.key, JSON.stringify(other));
  editor.blocks[0] = { kind: 'paragraph', text: 'My unsaved work' };
  assert.equal(await wordFile.save(editor), false);
  assert.ok(pendingOfficeWork(word.key));
  assert.equal(await wordFile.change(emptyWord, (doc) => doc.blocks.push({ kind: 'quote', text: 'Later' })), null);
  assert.deepEqual(JSON.parse(data.get(word.key)!), other);
  assert.deepEqual(wordFile.open(emptyWord), editor);
  assert.ok(warnings.some((m) => m.includes('saved copy')));
  data.set(word.key, JSON.stringify(original));
  assert.ok(await wordFile.save(editor));
  assert.deepEqual(JSON.parse(data.get(word.key)!), editor);
  assert.equal(pendingOfficeWork(word.key), false);
});

test('Sheet preserves peer rows through repeated formula evaluations that replace the model', async () => {
  const editor = workbookFile.open(blankBook);
  await workbookFile.change(blankBook, (book) => book.sheets.unshift({ name: 'Clips', cols: 4, rows: 12, cells: [
    { row: 2, col: 3, input: 'Peer text', display: 'Peer text' },
  ] }));
  const newer = structuredClone(editor);
  newer.sheets[0].cells.push({ row: 1, col: 1, input: '=SUM(C1:C2)', display: '0' });
  assert.ok(await workbookFile.save(newer, editor));
  const latest = structuredClone(newer);
  latest.sheets[0].rows = 44;
  assert.ok(await workbookFile.save(latest, newer));
  const stored = JSON.parse(data.get(workbook.key)!);
  assert.equal(stored.sheets[0].cells[0].input, 'Peer text');
  assert.deepEqual(stored.sheets[1], latest.sheets[0]);
});

test('Writer Pro preserves exact body whitespace and untouched legacy Office sections', async () => {
  const original = {
    writer: { title: 'Study', bodyMarkdown: 'Original ending  \n\n\n', metadata: { future: true } },
    calc: { cells: { '14:1': 'MEAN', '14:2': '=COUNT(C2:C13)', '15:1': 'MEDIAN / SD', '17:1': 'User values' } },
    slides: { slides: [] }, activeSubSuite: 'slides', extension: [1, 2, 3],
  };
  data.set(lab.key, JSON.stringify(original));
  assert.deepEqual(await appendToWriterProManuscript([], 'Appended passage'), { title: 'Study', words: 2 });
  assert.deepEqual(JSON.parse(data.get(lab.key)!), {
    ...original, activeSubSuite: 'writer',
    writer: { ...original.writer, bodyMarkdown: original.writer.bodyMarkdown + 'Appended passage\n' },
  });
});

test('an earlier Writer Pro editor rebases only its own changes and leaves peer work alone', async () => {
  const base = createDefaultState([]);
  base.writer.bodyMarkdown = 'A paragraph';
  data.set(lab.key, JSON.stringify(base));
  const editor = loadState([]);
  base.calc.cells['2:3'] = 'Changed while writing';
  data.set(lab.key, JSON.stringify(base));
  await appendToWriterProManuscript([], 'Another window');
  editor.writer.bodyMarkdown += ' with edits';
  assert.ok(await officeLabFile.save(editor));
  editor.writer.title = 'Changed title';
  assert.ok(await officeLabFile.save(editor));
  const result = JSON.parse(data.get(lab.key)!);
  assert.equal(result.writer.bodyMarkdown, 'A paragraph with edits\n\nAnother window\n');
  assert.equal(result.writer.title, 'Changed title');
  assert.equal(result.calc.cells['2:3'], 'Changed while writing');
});

test('corrupt, blocked and silently refused destinations are never reported as saved', async () => {
  for (const [store, corrupt, run] of [
    [word, '{"blocks":[null]}', () => wordFile.change(emptyWord, (doc) => doc.blocks.push({ kind: 'paragraph', text: 'No' }))],
    [workbook, '{"sheets":[]}', () => workbookFile.change(blankBook, (book) => book.sheets.push(blankBook().sheets[0]))],
    [lab, '{"writer":{"bodyMarkdown":42}}', () => appendToWriterProManuscript([], 'No')],
  ] as const) {
    data.set(store.key, corrupt);
    assert.equal(await run(), null);
    assert.equal(data.get(store.key), corrupt);
    data.delete(store.key);
  }
  for (failure of ['silent', 'throw', 'read'] as const) {
    assert.equal(await withOfficeLock(word, () => writeOfficeRaw(word, 'new data'), false), false);
    assert.equal(await appendToWriterProManuscript([], 'No'), null);
    assert.equal(data.has(lab.key), false);
  }
  assert.ok(warnings.some((w) => w.includes('verify')));
  assert.ok(warnings.some((w) => w.includes('full')));
  assert.ok(warnings.some((w) => w.includes('denied')));
});

test('Library downloads contain only the requested references or literal evidence fields', async () => {
  const decode = (bytes?: Uint8Array) => new TextDecoder().decode(bytes);
  const doc = await readZip(buildReferenceDocx(['A & B <citation>'], false));
  assert.match(decode(doc.get('word/document.xml')), /A &amp; B &lt;citation&gt;/);
  assert.equal(doc.has('word/comments.xml'), false);
  const book = await readZip(buildEvidenceXlsx([{ ...SEED_DOCUMENTS[0], title: '=SUM(C1:C2)' }], true));
  assert.match(decode(book.get('xl/sharedStrings.xml')), /=SUM\(C1:C2\)/);
  assert.match(decode(book.get('xl/workbook.xml')), /Sample library/);
  assert.doesNotMatch(decode(book.get('xl/worksheets/sheet1.xml')), /<f>/);
  assert.deepEqual(writes, []);
});
