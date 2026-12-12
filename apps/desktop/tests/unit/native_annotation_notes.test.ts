import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { NativeDocDetailPayload } from '../../src/bridge.ts';
import type { DocExtraUserMeta } from '../../src/qiqqa_doc_extra.ts';
import { nativeMarginNotes, trackNativeHighlight } from '../../src/native_annotation_notes.ts';
import { deleteAnnotationsByKey } from '../../src/reader_annot_core.ts';

const quote = 'A shared opening. '.repeat(14) + 'Keep this ending.';
function row(id: string, body = ''): NativeDocDetailPayload['annotations'][number] {
  return [
    { id, color_argb: 0, body_md: body, library_id: 'here' },
    { id: 'anchor-' + id, target_id: 'paper', library_id: 'here', quote: { exact: quote }, locator: {} },
  ];
}

test('a detail read racing a native save cannot bring back an erased mark, including after reload', async () => {
  let extra = { highlights: [{ id: 'h1', text: quote }] } as DocExtraUserMeta;
  let saved = '';
  let finish!: (value: { ok: true; value: { id: string } }) => void;
  const write = new Promise<{ ok: true; value: { id: string } }>((resolve) => { finish = resolve; });
  const recorded = trackNativeHighlight('here', 'paper', write, () => extra, () => { saved = JSON.stringify(extra); });
  const rows = [row('mirror'), row('independent', 'Personal note'), row('another')];
  const refresh = nativeMarginNotes('here', 'paper', rows, () => extra);
  assert.equal(deleteAnnotationsByKey(extra, ['hl:h1']), 1);
  finish({ ok: true, value: { id: 'mirror' } });
  await recorded;
  const expected = [`"${quote}" — Personal note`, `"${quote}"`];
  assert.deepEqual(await refresh, { visible: expected, exportable: expected });
  assert.ok(!saved.includes(quote));
  extra = JSON.parse(saved);
  assert.deepEqual((await nativeMarginNotes('here', 'paper', rows, () => extra)).exportable, expected);
});

test('only a recorded native ID in this library and paper is a mirror, irrespective of remaining marks', async () => {
  const extra = { highlights: [{ id: 'h2', text: quote }] } as DocExtraUserMeta;
  let saves = 0;
  const record = (libraryId: string, id: string) => trackNativeHighlight(
    libraryId, 'paper', Promise.resolve({ ok: true, value: { id } }), () => extra, () => { saves++; });
  await record('here', 'mirror');
  await record('here', 'mirror');
  await record('elsewhere', 'not-a-mirror');
  assert.equal(saves, 2);
  const rows = [row('mirror'), row('not-a-mirror', 'Full body')];
  const read = () => nativeMarginNotes('here', 'paper', rows, () => extra);
  assert.deepEqual((await read()).exportable, [`"${quote}" — Full body`]);
  deleteAnnotationsByKey(extra, ['hl:h2']);
  assert.deepEqual((await read()).exportable, [`"${quote}" — Full body`]);
  assert.deepEqual(await nativeMarginNotes('here', 'paper', [], () => extra), { visible: [], exportable: [] });
});

test('private legacy notes remain readable while exports omit suppressed, deleted and foreign rows', async () => {
  const extra = {} as DocExtraUserMeta;
  const plain = row('plain', '[p.1] "Independent annotation"');
  plain[1].quote = null;
  const hidden = row('hidden', 'Private');
  hidden[0].suppress_in_report = true;
  const deleted = row('deleted');
  deleted[0].deleted_hlc = 'clock';
  const foreign = row('foreign');
  foreign[0].library_id = 'elsewhere';
  const unrelated = row('unrelated');
  unrelated[1].target_id = 'different';
  const notes = await nativeMarginNotes('here', 'paper', [plain, hidden, deleted, foreign, unrelated], () => extra);
  assert.deepEqual(notes.visible, [plain[0].body_md, `"${quote}" — Private`]);
  assert.deepEqual(notes.exportable, [plain[0].body_md]);
});

test('a refused save cannot claim an independent note by matching its quote', async () => {
  const extra = {} as DocExtraUserMeta;
  await trackNativeHighlight('here', 'paper', Promise.resolve({ ok: false, error: 'denied' }), () => extra, () => assert.fail());
  const notes = await nativeMarginNotes('here', 'paper', [row('independent')], () => extra);
  assert.deepEqual(notes.exportable, [`"${quote}"`]);
});
