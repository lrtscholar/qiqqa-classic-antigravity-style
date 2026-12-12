import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import type { SpreadsheetWorkbookDto } from '../../src/bridge';
import { onLocalStoreProblem, resetLocalStoreForTests } from '../../src/local_store';
import { isWorkbook, workbookFile } from '../../src/office_documents';
import { buildReferenceDocx } from '../../src/office_docx';
import { buildEvidenceXlsx } from '../../src/office_xlsx';
import { readZip } from '../../src/ooxml_zip';
import { SEED_DOCUMENTS } from '../../src/data';
import { OFFICE_DRAFT_FORMAT, OFFICE_WRITERS, pendingOfficeWork } from '../../src/office_store_lock';
import { keepPreviousDraft, parseOfficeDraft, previousDraft, previousDraftFiles } from '../../src/office_draft';
import { buildStudioBundle, isSyncableSuiteKey, validateStudioBundle } from '../../src/studio_vault_core';

const { workbook } = OFFICE_WRITERS;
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
    removeItem(key: string) { data.delete(key); },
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

test('queued keystrokes are coalesced before the next sheet is prepended', async () => {
  const editor = workbookFile.open(blankBook);
  editor.title = 'Unfinished';
  const first = workbookFile.save(editor);
  editor.title = 'Finished';
  const second = workbookFile.save(editor);
  const added = workbookFile.change(blankBook, (book) => book.sheets.unshift({ ...blankBook().sheets[0], name: 'Clips' }));
  assert.ok(pendingOfficeWork(workbook.key));
  assert.deepEqual(await Promise.all([first, second, added]), [true, true, 2]);
  assert.deepEqual(writes, [workbook.key, workbook.key]);
  const saved = JSON.parse(data.get(workbook.key)!);
  assert.equal(saved.title, 'Finished');
  assert.equal(saved.sheets[0].name, 'Clips');
  assert.equal(pendingOfficeWork(workbook.key), false);
});

test('conflicts preserve both versions and block transfers until the draft is resolved', async () => {
  const original = JSON.stringify(blankBook());
  data.set(workbook.key, original);
  const editor = workbookFile.open(blankBook);
  const peer = blankBook();
  peer.sheets[0].cols++;
  data.set(workbook.key, JSON.stringify(peer));
  editor.sheets[0].rows++;
  assert.equal(await workbookFile.save(editor), false);
  assert.ok(pendingOfficeWork(workbook.key));
  assert.equal(await workbookFile.change(blankBook, (book) => ++book.sheets[0].rows), null);
  assert.deepEqual(JSON.parse(data.get(workbook.key)!), peer);
  assert.equal(workbookFile.open(blankBook), editor);
  assert.ok(warnings.some((m) => m.includes('saved copy')));
  data.set(workbook.key, original);
  assert.ok(await workbookFile.save(editor));
  assert.deepEqual(JSON.parse(data.get(workbook.key)!), editor);
  assert.equal(pendingOfficeWork(workbook.key), false);
});

test('an editor cannot recreate a deleted workbook or introduce a colliding sheet name', async () => {
  const original = JSON.stringify(blankBook());
  data.set(workbook.key, original);
  const editor = workbookFile.open(blankBook);
  data.delete(workbook.key);
  editor.sheets.push({ ...blankBook().sheets[0], name: 'Clips' });
  assert.equal(await workbookFile.save(editor), false);
  assert.equal(data.has(workbook.key), false);
  const peer = blankBook();
  peer.sheets.unshift({ ...blankBook().sheets[0], name: 'CLIPS' });
  data.set(workbook.key, JSON.stringify(peer));
  assert.equal(await workbookFile.save(editor), false);
  assert.deepEqual(JSON.parse(data.get(workbook.key)!), peer);
  data.set(workbook.key, original);
  assert.ok(await workbookFile.save(editor));
});

test('invalid workbooks and refused, dropped or unreadable writes cannot claim success', async () => {
  const change = () => workbookFile.change(blankBook, (book) => ++book.sheets[0].rows);
  for (const corrupt of ['{"sheets":[]}', '{"sheets":[{"name":"Bad","rows":1,"cols":1,"cells":[null]}]}']) {
    data.set(workbook.key, corrupt);
    assert.equal(await change(), null);
    assert.equal(data.get(workbook.key), corrupt);
    data.delete(workbook.key);
  }
  for (failure of ['silent', 'throw', 'read'] as const) {
    assert.equal(await change(), null);
    assert.equal(data.has(workbook.key), false);
  }
  for (const reason of ['verify', 'full', 'denied']) assert.ok(warnings.some((w) => w.includes(reason)));
});

test('Sheet drafts preserve literal values and restore only a valid checksummed workbook', async () => {
  const book = blankBook();
  book.sheets[0].cells.push({ row: 1, col: 2, input: '=09', display: '=09', literal: true });
  const raw = JSON.stringify(book);
  const file = { ...await buildStudioBundle({ [workbook.key]: raw }), format: OFFICE_DRAFT_FORMAT };
  assert.equal((await validateStudioBundle(file)).ok, false);
  assert.equal((await parseOfficeDraft(file))?.draft?.bundle.entries[workbook.key], raw);
  assert.equal((await parseOfficeDraft(await buildStudioBundle(file.entries)))?.draft?.writer, workbook);
  for (const invalid of [
    { ...file, sha256: undefined }, { ...file, version: 3 },
    { ...file, entries: { [workbook.key]: raw + ' ' } },
    { ...await buildStudioBundle({ ...file.entries, folio_clip_stack_v1: '{}' }), format: OFFICE_DRAFT_FORMAT },
    { ...await buildStudioBundle({ [workbook.key]: '{}' }), format: OFFICE_DRAFT_FORMAT },
    { ...await buildStudioBundle({ 'folio_word_doc_v8:default': raw }), format: OFFICE_DRAFT_FORMAT },
  ]) {
    const checked = await parseOfficeDraft(invalid);
    assert.ok(checked?.errors.length);
    assert.equal(checked.draft, undefined);
  }
  assert.equal(await parseOfficeDraft(await buildStudioBundle({ folio_clip_stack_v1: '{}' })), undefined);
  book.sheets[0].cells[0].row = 0;
  assert.equal(isWorkbook(book), false);
});

test('a failed restore retains the last recovery copy outside synced entries', async () => {
  const raw = JSON.stringify(blankBook());
  const undo = await keepPreviousDraft(workbook, raw);
  assert.ok(undo);
  assert.deepEqual(previousDraftFiles(), [workbook]);
  assert.equal(isSyncableSuiteKey(writes[0]), false);
  const rollback = await keepPreviousDraft(workbook, JSON.stringify({ ...blankBook(), title: 'Next' }));
  assert.ok(rollback);
  rollback();
  assert.equal(JSON.parse(previousDraft(workbook)!).entries[workbook.key], raw);
  undo();
  assert.deepEqual(previousDraftFiles(), []);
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
