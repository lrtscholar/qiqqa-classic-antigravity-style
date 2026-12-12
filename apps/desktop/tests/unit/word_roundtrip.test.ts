import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DocRecord, WordDocumentModelDto } from '../../src/bridge.ts';
import { pinWordReferences, wordCitationPlan, wordMarkerCopy, wordWithList } from '../../src/word_citation_plan.ts';
import { reformatWordReferences, wordFormattingReview } from '../../src/word_citations.ts';
import { importedWordDraft } from '../../src/word_import.ts';
import { clipInputEvent, setWordText, watchWritingInput, type WritingOrigins } from '../../src/writing_ranges.ts';
import { keepClusterLabel } from '../../src/qiqqa_incite_state.ts';
import { changedParts, writingProposal } from '../../src/writing_versions.ts';

const papers = [
  { id: 'a', citekey: 'Ann', authors_display: 'Ann, P.', year: 2022 },
  { id: 'b', citekey: 'Ben', authors_display: 'Ben, Q.', year: 2023 },
] as DocRecord[];
const model = (text: string, origins?: WritingOrigins): WordDocumentModelDto =>
  ({ title: '', blocks: [{ kind: 'paragraph', text, ...origins }] });
const marker = '[@Ann]';
const source = { libraryId: 'library', docId: 'a', page: 5 };

function edited(block: WritingOrigins & { text: string }) {
  const field = Object.assign(new EventTarget(), { value: block.text, selectionStart: 0, selectionEnd: 0 });
  watchWritingInput(field as HTMLTextAreaElement);
  return (start: number, end: number, next: string, type: string | Event) => {
    field.selectionStart = start;
    field.selectionEnd = end;
    field.dispatchEvent(new Event('beforeinput'));
    field.value = next;
    const event = typeof type === 'string' ? Object.assign(new Event('input'), { inputType: type }) : type;
    field.dispatchEvent(event);
    setWordText(block, next, undefined, undefined, event);
  };
}

test('selection, undo and redo bind the right origin when the resulting text is identical', () => {
  const text = marker + ' ' + marker;
  for (const generatedStart of [0, marker.length + 1]) {
    const capturedStart = marker.length + 1 - generatedStart;
    const block = { text, captured: [{ start: capturedStart, text: marker, source }],
      formatted: [{ start: generatedStart, text: marker, keys: ['Ann'], docIds: ['a'] }] };
    const revise = edited(block);
    revise(0, marker.length + 1, marker, 'deleteContentBackward');
    assert.equal(block.formatted.length, generatedStart ? 1 : 0);
    if (!generatedStart) assert.deepEqual(block.captured, [{ start: 0, text: marker, source }]);
    revise(0, 0, text, 'historyUndo');
    assert.equal(block.formatted[0].start, generatedStart);
    assert.equal(block.captured[0].start, capturedStart);
    revise(0, 0, marker, 'historyRedo');
    assert.equal(block.formatted.length, generatedStart ? 1 : 0);
    revise(0, 0, text, 'historyUndo');
    revise(marker.length, text.length, marker, 'deleteContentForward');
    assert.equal(block.formatted.length, generatedStart ? 0 : 1);
    if (generatedStart) assert.deepEqual(block.captured, [{ start: 0, text: marker, source }]);
  }
});

test('a Clipboard Stack splice can replace a generated marker with an identical literal and retain its own source', () => {
  const block = { text: marker, formatted: [{ start: 0, text: marker, keys: ['Ann'], docIds: ['a'] }] } as WritingOrigins & { text: string };
  const revise = edited(block);
  const transfer = clipInputEvent({ start: 0, end: marker.length, replacement: marker }, [{ start: 0, text: marker, source }]);
  revise(0, marker.length, marker, transfer);
  assert.deepEqual(block.captured, [{ start: 0, text: marker, source }]);
  assert.deepEqual(block.formatted, []);
  revise(0, 0, marker, 'historyUndo');
  assert.deepEqual(block.formatted?.[0]?.docIds, ['a']);
  assert.equal(block.captured, undefined);
});

test('unmatched import scans title, prose, escaped markers, fenced examples and placeholders before editing', () => {
  const external = model('“[@Ann]” \x60@Ben\x60 \\[@Ben]\n~~~\n{Ann} {@Ben}\n~~~');
  external.title = 'Title [@Ann]';
  const result = importedWordDraft(model('Original'), external, true, false);
  assert.deepEqual(result.blocks[1].captured, [{ start: 6, text: marker }]);
  const examples = result.blocks[2];
  assert.deepEqual(examples.captured?.map((v) => v.text), ['[@Ann]', '@Ben', '[@Ben]', '{Ann}', '{@Ben}']);
  assert.ok(examples.kind === 'paragraph');
  setWordText(examples, examples.text.slice(1), [{ start: 0, end: 1, replacement: '' }]);
  assert.equal(wordCitationPlan(result, papers, true).spans.length, 0);
  assert.equal(wordCitationPlan(importedWordDraft(model('Original'), external, true, true), papers).spans.length, 1);
  assert.equal(external.blocks[0].captured, undefined);
});

test('pinned raw groups reject reassigned keys and can be renamed in a single id-checked batch', () => {
  const document = model('[@Ann; @Ben] @Ann');
  pinWordReferences(document, papers);
  const swapped = papers.map((p, i) => ({ ...p, citekey: papers[1 - i].citekey }));
  assert.deepEqual(wordCitationPlan(document, swapped).issues, ['Ann', 'Ben']);
  const block = document.blocks[0];
  assert.ok(block.kind === 'paragraph');
  setWordText(block, '[@Ben; @Ann] @Ben', [
    { start: 2, end: 5, replacement: 'Ben' }, { start: 8, end: 11, replacement: 'Ann' },
    { start: 14, end: 17, replacement: 'Ben' },
  ], [{ from: 'Ann', to: 'Ben', docId: 'a' }, { from: 'Ben', to: 'Ann', docId: 'b' }]);
  assert.deepEqual(block.formatted?.map((r) => r.keys), [['Ben', 'Ann'], ['Ben']]);
  assert.deepEqual(wordCitationPlan(document, swapped).spans.map((r) => r.docIds), [['a', 'b'], ['a']]);
});

test('structured locators, affixes and suppressed authors survive style changes and first-use renumbering', () => {
  const label = 'see [1, page 7] [9] [@Ann]';
  const items = [{ docId: 'a', citekey: 'Ann', locatorType: 'page', locatorValue: '7', prefix: 'see', suffix: ' [9]', suppressAuthor: true }];
  const cluster = keepClusterLabel(items, false);
  assert.ok(cluster);
  items[0].locatorValue = 'changed';
  const doc = model(label, { formatted: [{ start: 0, text: label, keys: ['Ann'], docIds: ['a'], keepLabel: true, cluster }] });
  doc.blocks.unshift({ kind: 'paragraph', text: '[@Ben]' });
  const block = doc.blocks[1];
  assert.ok(block.kind === 'paragraph');
  assert.equal(reformatWordReferences(doc, papers, 'ieee', true), 1);
  assert.equal(block.text, 'see [2, page 7] [9] [@Ann]');
  assert.equal(reformatWordReferences(doc, papers, 'apa', true), 1);
  assert.equal(block.text, '(see 2022, p. 7 [9]) [@Ann]');
  assert.equal(reformatWordReferences(doc, papers, 'ieee', true), 1);
  assert.equal(block.text, 'see [2, page 7] [9] [@Ann]');
  assert.equal(wordFormattingReview(wordCitationPlan(doc, papers), true), undefined);
  delete block.formatted![0].cluster;
  assert.match(wordFormattingReview(wordCitationPlan(doc, papers), false)!, /Reinsert @Ann/);
});

test('editable copies collapse only exact generated clusters and leave authored labels and revised lists intact', () => {
  const prefix = 'Rating [1]. ';
  const cluster = '[1, 2] [@Ann] [@Ben]';
  const raw = model(prefix + cluster, { formatted: [{ start: prefix.length, text: cluster, keys: ['Ann', 'Ben'], docIds: ['a', 'b'] }] });
  const withList = wordWithList(raw, ['Entry'])!;
  assert.deepEqual(wordMarkerCopy(withList), model(prefix + '[@Ann; @Ben]'));
  const standalone = wordWithList(model('No remaining markers.'), ['Keep this reference'])!;
  assert.equal(wordMarkerCopy(standalone).blocks.length, 3);
  const last = withList.blocks[2];
  assert.ok(last.kind === 'paragraph');
  last.text = 'Manually revised';
  assert.equal(wordMarkerCopy(withList).blocks.length, 3);
  assert.equal(raw.blocks[0].kind === 'paragraph' && raw.blocks[0].text, prefix + cluster);
});

test('Quick Word recovery reviews Numeric even for a style-only change and reflows the latest generated labels', () => {
  const libraryId = 'library';
  const plain = { libraryId, numeric: true, ...model('An existing paragraph.') };
  const base = JSON.stringify(plain);
  const snapshot = JSON.stringify({ ...plain, numeric: false });
  const latest = { ...plain, title: 'New saved title' };
  const changed = changedParts('word', base, snapshot);
  assert.deepEqual(changed, ['numeric']);
  for (const recorded of [changed, []]) {
    const proposal = writingProposal({ kind: 'word', libraryId, base, snapshot, changed: recorded }, JSON.stringify(latest), papers)!;
    assert.deepEqual(proposal.changes, [{ name: 'Numeric citations', saved: 'true', proposed: 'false' }]);
    assert.deepEqual(proposal.file, { ...latest, numeric: false });
  }
  const text = '[1] [@Ann]';
  const old = { libraryId, numeric: true, ...model(text, { formatted: [{ start: 0, text, keys: ['Ann'], docIds: ['a'] }] }) };
  const revised = { ...structuredClone(old), numeric: false };
  reformatWordReferences(revised, papers, 'apa', true);
  const remote = { ...structuredClone(old), title: 'New saved title' };
  remote.blocks.push({ kind: 'paragraph', text: 'New saved text.' });
  const proposal = writingProposal({ kind: 'word', libraryId, base: JSON.stringify(old), snapshot: JSON.stringify(revised),
    changed: ['numeric', 'blocks'] }, JSON.stringify(remote), papers)!;
  assert.deepEqual(proposal.file, { ...remote, numeric: false, blocks: [revised.blocks[0], remote.blocks[1]] });
});
