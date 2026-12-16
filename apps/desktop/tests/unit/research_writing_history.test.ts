import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addClip, clipCaptures, createClipStackState, formatClips } from '../../src/clip_stack_core.ts';
import { SEED_DOCUMENTS } from '../../src/data.ts';
import { buildWriterDocx, citationClustersOf } from '../../src/office_docx.ts';
import { createDefaultState } from '../../src/office_state.ts';
import { buildWriterLatex, renderRichScholarlyMarkdown } from '../../src/office_writer_core.ts';
import { readZip } from '../../src/ooxml_zip.ts';
import { rewriteCitationBatch } from '../../src/research_bus_core.ts';
import { updateDraftKeys } from '../../src/research_renames.ts';
import { renderWritingPreview } from '../../src/research_writing.ts';
import { analyzeDraft, draftForNotes, writingCatalog } from '../../src/research_writing_core.ts';
import { bindCitations } from '../../src/writing_bindings.ts';
import { citationLocator, writingCitations } from '../../src/writing_citations.ts';
import { WritingHistory, watchWritingHistory, type WritingState } from '../../src/writing_history.ts';
import { portableMarkdown, textEdit } from '../../src/writing_ranges.ts';

const libraryId = 'default';
const first = { ...SEED_DOCUMENTS.find((d) => d.id === 'doc-fsrs')!, browserStoredPdf: true, browserPdfId: 'file-a' };
const second = SEED_DOCUMENTS.find((d) => d.id === 'doc-asreview')!;
const docs = [first, second];
const catalog = writingCatalog(docs, libraryId);
const key = first.citekey;
const mention = '[@' + key + ']';
const measured = '> 0.5 mg/kg and a * b * c. Literal ' + mention + '.';
const origin = { libraryId, docId: second.id, page: 2 };
const cited = { start: 1, text: '@' + key, docId: first.id, libraryId, pdfId: 'file-a', page: 2 };

for (const grouped of [true, false]) test('directional undo and redo restore both identities across 120 edits, grouped=' + grouped, () => {
  const prefix = 'A'.repeat(121_375) + '\n\n';
  const original = prefix + measured + mention;
  const source = { captured: [{ text: measured, start: prefix.length, source: origin }],
    bindings: [{ ...cited, start: original.lastIndexOf('@') }] };
  const history = new WritingHistory<WritingState>();
  const values = [original];
  let state: WritingState = source;
  for (let i = 0; i < 120; i++) {
    const before = values.at(-1)!;
    const edit = { start: i ? before.length : prefix.length, end: before.length, replacement: 'x' };
    history.record(before, edit, state, { start: edit.start, end: edit.end, scrollTop: 123 });
    values.push(before.slice(0, edit.start) + 'x');
    state = {};
  }
  const end = values.at(-1)!;
  for (let run = 0; run < 2; run++) {
    if (grouped) state = history.restore(end, original, state, false)!;
    else for (let i = values.length - 1; i > 0; i--) {
      const prior = history.target(values[i], false)!;
      assert.equal(prior.value, values[i - 1]);
      if (i === 1) assert.deepEqual(prior.caret, { start: prefix.length, end: original.length, scrollTop: 123 });
      state = history.restore(values[i], prior.value, state, false)!;
    }
    assert.deepEqual(state, source);
    assert.equal(history.target(original, false), undefined);
    if (grouped) state = history.restore(original, end, state, true)!;
    else for (let i = 0; i < values.length - 1; i++) state = history.restore(values[i], values[i + 1], state, true)!;
    assert.deepEqual(state, {});
    assert.equal(history.target(end, true), undefined);
  }
});

test('identical text with different authorship follows history direction and a new edit clears redo', () => {
  const history = new WritingHistory<WritingState>();
  const literal = { captured: [{ text: mention, start: 0, source: origin }] };
  const authored = { bindings: [cited] };
  const edit = { start: 0, end: mention.length, replacement: mention };
  history.record(mention, edit, literal, undefined, true);
  history.record(mention, edit, authored, undefined, true);
  assert.deepEqual(history.restore(mention, mention, literal, false), authored);
  assert.deepEqual(history.restore(mention, mention, authored, false), literal);
  assert.deepEqual(history.restore(mention, mention, literal, true), authored);
  history.record(mention, textEdit(mention, 'Different')[0], authored);
  assert.equal(history.target('Different', true), undefined);
  assert.deepEqual(history.restore('Different', mention, {}, false), authored);
});

test('an unrecognized native undo protects restored text and asks for source review', () => {
  const field = Object.assign(new EventTarget(), { value: 'A different edit', selectionStart: 0, selectionEnd: 0 });
  const warnings: string[] = [];
  const history = watchWritingHistory(field as HTMLTextAreaElement, () => ({}), (m) => warnings.push(m));
  field.value = measured;
  const event = Object.assign(new Event('input'), { inputType: 'historyUndo' });
  field.dispatchEvent(event);
  const restored = history.restored(event)!;
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /Review/);
  assert.deepEqual(writingCitations(measured, restored.captured), []);
  assert.ok(portableMarkdown(measured, restored.captured).startsWith('\\>'));
});

test('quote marks inside code or source text do not surround an authored citation', () => {
  const body = '`"` Outside ' + mention + ' `"`';
  const changes = [{ from: key, to: 'Revised' }];
  const expected = body.replace(mention, '[@Revised]');
  assert.equal(rewriteCitationBatch(body, changes).text, expected);
  assert.equal(updateDraftKeys(body, new Map([[key.toLowerCase(), 'Revised']])), expected);
  const captured = [{ start: 0, text: '`"`' }, { start: body.length - 3, text: '`"`' }];
  assert.equal(writingCitations(body, captured)[0]?.key, key);
  assert.deepEqual(writingCitations('“Use `”` ' + mention + ' in a sample.”'), []);
});

test('quoted examples stay literal in diagnostics, renames, Writer exports and DOCX XML', async () => {
  const examples = ['“Use ' + mention + ' in a sample file.”', '"Type @' + key + ' here."',
    '‘It’s **' + mention + '**.’', "'The author's example " + mention + ".'", '«' + mention + '»', '「' + mention + '」'];
  const source = examples.join(' ');
  const body = source + ' Outside ' + mention + '.';
  const changes = [{ from: key, to: 'Revised' }];
  const map = new Map([[key.toLowerCase(), 'Revised']]);
  const expected = source + ' Outside [@Revised].';
  assert.deepEqual(writingCitations(body).map((c) => c.start), [body.lastIndexOf('@')]);
  assert.equal(updateDraftKeys(body, map), expected);
  assert.equal(rewriteCitationBatch(body, changes).text, expected);
  assert.equal(analyzeDraft(source, catalog).citedIds.size, 0);
  assert.equal(analyzeDraft(body, catalog).mentions.get(first.id)?.length, 1);
  assert.deepEqual(citationClustersOf(source), []);
  assert.deepEqual(citationClustersOf(body), [[key]]);
  assert.equal((renderWritingPreview(body, catalog).toString().match(/data-rw-open=/g) ?? []).length, 1);
  assert.equal(renderRichScholarlyMarkdown(source, 'ieee', docs, []).orderedEntries.length, 0);
  const writer = { ...createDefaultState(docs).writer, bodyMarkdown: source, abstractText: '', marginComments: [], trackedChanges: [] };
  const xml = new TextDecoder().decode((await readZip(buildWriterDocx(writer, docs).bytes)).get('word/document.xml'));
  assert.ok(xml.includes(mention));
  assert.ok(!xml.includes(first.doi!));
  assert.ok(!buildWriterLatex(writer, docs).includes('\\cite{' + key + '}'));
});

for (const pageEnd of [2, 5]) test('Clipboard Stack locator retains the first page and the exact PDF, ending at ' + pageEnd, () => {
  const clip = addClip(createClipStackState(), { text: measured, sourceDocId: first.id, sourceLibraryId: libraryId,
    sourcePdfId: 'file-a', page: 2, pageEnd, citekey: key }, 1, 'clip').clip!;
  const body = formatClips([clip], 'bulleted');
  const captured = clipCaptures([clip], 'bulleted', body);
  const bindings = bindCitations(body, captured, undefined, catalog, true);
  assert.deepEqual(bindings, [{ ...cited, start: body.lastIndexOf('@') }]);
  const preview = renderWritingPreview(body, catalog, captured, bindings).toString();
  assert.match(preview, /data-rw-page="2" data-rw-pdf="file-a"/);
  const label = pageEnd === 2 ? 'p. 2' : 'pp. 2–5';
  assert.ok(preview.includes('>[@' + key + ', ' + label + ']</button>'));
  const note = draftForNotes(body, catalog, libraryId, captured, bindings);
  assert.ok(note.text.includes(mention + ' [' + label + '](folio://doc/' + first.id + '?page=2&library=default&pdf=file-a)'));
  assert.deepEqual(note.bindings, bindings);
  assert.ok(note.captures?.[0].text.includes(measured));
  const switched = writingCatalog([{ ...first, browserPdfId: 'file-b' }], libraryId);
  const later = renderWritingPreview(body, switched, captured, bindings).toString();
  assert.match(later, /Original PDF unavailable/);
  assert.doesNotMatch(later, /data-rw-open/);
  assert.equal(draftForNotes(body, switched, libraryId, captured, bindings).text, note.text);
});

test('invalid locations and captured suffixes cannot create page links', () => {
  for (const suffix of [', pp. 4–2]', ', p. 0]', ', p. 2–5]', ', p. 2 extra]', ', p. 9007199254740992]']) {
    assert.equal(citationLocator(suffix), null);
  }
  const body = mention + ' (p. 2)';
  const captured = [{ start: mention.length, text: ' (p. 2)' }];
  assert.equal(bindCitations(body, captured, undefined, catalog, true)?.[0]?.page, undefined);
  assert.equal(draftForNotes(body, catalog, libraryId, captured).text, body);
  assert.doesNotMatch(renderWritingPreview(body, catalog, captured).toString(), /data-rw-page="2"/);
});
