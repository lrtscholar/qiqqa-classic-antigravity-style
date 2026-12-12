import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DocRecord, WordDocumentModelDto } from '../../src/bridge.ts';
import { pinWordReferences, wordCitationPlan, wordMarkerCopy, wordOccurrence, wordWithList } from '../../src/word_citation_plan.ts';
import { formatWordExport, projectWordEdits, reformatWordReferences, sameWordOccurrences, wordFormattingReview } from '../../src/word_citations.ts';
import { importedWordDraft } from '../../src/word_import.ts';
import { insertTextIntoWordModelAtCursor } from '../../src/office_word_pane.ts';
import { clipInputEvent, replaceWriterBody, setWordText, watchWritingInput, type WritingOrigins } from '../../src/writing_ranges.ts';
import { keepClusterLabel } from '../../src/qiqqa_incite_state.ts';
import { changedParts, writingProposal } from '../../src/writing_versions.ts';
import { reviewedWord, wordReviewContext } from '../../src/word_review.ts';
import { buildQuickWordFile } from '../../src/word_browser.ts';
import { renameWordBatch } from '../../src/research_bus_core.ts';
import { readZip } from '../../src/ooxml_zip.ts';
import { matchImportedKeys, readDocxFile } from '../../src/office_docx.ts';
import { createDefaultState } from '../../src/office_state.ts';
import { writingCatalog } from '../../src/research_writing_core.ts';
import { bindWriter } from '../../src/writing_bindings.ts';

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

test('continuous typing is one undoable operation, even when replacing a long captured passage', () => {
  for (const length of [0, 121375]) {
    const prefix = 'z'.repeat(length);
    const text = prefix + 'Example ' + marker;
    const captured = [{ start: length, text: 'Example ' + marker, source }];
    const block = { text, captured };
    const change = edited(block);
    for (let i = 0; i < 104; i++) {
      change(length + i, i ? length + i : text.length, prefix + 'x'.repeat(i + 1), 'insertText');
    }
    for (let i = 0; i < 10; i++) {
      change(0, 0, text, 'historyUndo');
      assert.deepEqual(block.captured, captured);
      assert.equal(wordCitationPlan(model(text, block), papers).cited.length, 0);
      change(0, 0, prefix + 'x'.repeat(104), 'historyRedo');
      assert.equal(block.captured, undefined);
    }
  }
});

test('a restoration outside the retained history protects markers until the author verifies their sources', () => {
  const block = { text: 'After', formatted: [] } as WritingOrigins & { text: string };
  const change = edited(block);
  change(0, 0, marker, 'historyUndo');
  assert.equal(wordCitationPlan(model(marker, block), papers).cited.length, 0);
  assert.deepEqual(block.captured, [{ start: 0, text: marker }]);
});

test('select-all replacement releases all of a source capture including a shared marker suffix', () => {
  const text = 'A literal ' + marker + '.';
  const original = [{ start: 0, text, source: { libraryId: 'library', docId: 'b' } }];
  const block = { text, captured: original };
  const change = edited(block);
  const next = 'Author ' + marker + '.';
  change(0, text.length, next, 'insertText');
  assert.equal(block.captured, undefined);
  assert.deepEqual(wordCitationPlan(model(next, block), papers).cited, [papers[0]]);
  change(next.length, next.length, text, 'historyUndo');
  assert.deepEqual(block.captured, original);
});

test('a moved literal keeps the review or import decision through undo, redo and numbered export', async () => {
  const collision = { ...papers[0], id: 'c', title: 'New owner' };
  const changed = [{ ...papers[0], citekey: 'Changed' }, papers[1], collision];
  for (const match of [true, false]) for (const spelling of [marker, '@Ann', '[@Ann, p. 4]', '{Ann}', '{@Ann}']) {
    const example = 'Use ' + spelling + ' as an example.';
    const live = 'Compare [@Ben] for details.';
    const prior = example + ' ' + live, next = live + ' ' + example;
    let doc = importedWordDraft(model(''), model(prior), false, match);
    pinWordReferences(doc, [...papers, collision]);
    if (match) {
      const plan = wordCitationPlan(doc, changed, true);
      assert.deepEqual(plan.issues, ['Ann']);
      doc = reviewedWord(doc, plan.unresolved[0], changed, 'literal', true)!;
    }
    const block = doc.blocks[0];
    assert.ok(block.kind === 'paragraph');
    const change = edited(block);
    for (const [text, type] of [[next, 'insertText'], [prior, 'historyUndo'], [next, 'historyRedo']]) {
      change(0, block.text.length, text, type);
      pinWordReferences(doc, changed);
      const plan = wordCitationPlan(doc, changed, true);
      assert.deepEqual(plan.issues, []);
      assert.deepEqual(plan.cited, match ? [papers[1]] : []);
      assert.deepEqual(block.formatted?.flatMap((ref) => ref.docIds) ?? [], match ? ['b'] : []);
      for (const span of block.captured!) assert.equal(span.start, text.indexOf(span.text));
      assert.equal(block.captured!.length, match ? 1 : 2);
      assert.equal(renameWordBatch(doc, [{ from: 'Ann', to: 'Other', docId: 'c' }]), 0);
      const zipped = await readZip(buildQuickWordFile(doc, plan, true));
      const output = new TextDecoder().decode(zipped.get('word/document.xml'));
      assert.ok(output.includes(match ? text.replace('[@Ben]', '[1]') : text));
      assert.ok(!output.includes('New owner'));
    }
  }
});

test('a live twin and a literal exchange places even when the diff trims their shared opening or ending', () => {
  const changed = [{ ...papers[0], citekey: 'Changed' }, { ...papers[1], citekey: 'Ann' }];
  for (const [example, live] of [['Use [@Ann].', 'Cite [@Ann].'], ['Use [@Ann] as text.', 'Use [@Ann] as evidence.']]) {
    for (const reverse of [false, true]) for (const input of [false, true]) {
      const pair = [example + ' ' + live, live + ' ' + example];
      const [prior, next] = reverse ? pair.reverse() : pair;
      const doc = model(prior, { captured: [{ start: prior.indexOf(example) + example.indexOf(marker), text: marker }] });
      pinWordReferences(doc, papers);
      const block = doc.blocks[0];
      assert.ok(block.kind === 'paragraph');
      if (input) edited(block)(0, prior.length, next, 'insertText');
      else setWordText(block, next);
      pinWordReferences(doc, changed);
      assert.deepEqual(block.captured, [{ start: next.indexOf(example) + example.indexOf(marker), text: marker }]);
      const plan = wordCitationPlan(doc, changed);
      assert.deepEqual(plan.unresolved.map((s) => [s.start, s.owners]), [[next.indexOf(live) + live.indexOf(marker), ['a']]]);
      assert.deepEqual(plan.cited, []);
      assert.throws(() => buildQuickWordFile(doc, plan, true));
    }
  }
});

test('duplicate literal examples remain protected without hiding the unrelated live citation', () => {
  for (const next of ['New [@Ann]. New [@Ann]. See [@Ben].', 'One [@Ann]. See [@Ben].']) {
    const prior = 'Use [@Ann]. Use [@Ann]. See [@Ben].';
    const doc = model(prior, { captured: [{ start: prior.indexOf(marker), text: marker }, { start: prior.lastIndexOf(marker), text: marker }] });
    pinWordReferences(doc, papers);
    const block = doc.blocks[0];
    assert.ok(block.kind === 'paragraph');
    edited(block)(0, prior.length, next, 'insertText');
    pinWordReferences(doc, papers);
    assert.deepEqual(wordCitationPlan(doc, papers).cited, [papers[1]]);
    assert.deepEqual(block.formatted?.map((pin) => pin.docIds), [['b']]);
    edited(block)(0, next.length, 'Replaced with [@Ben].', 'insertText');
    assert.equal(block.captured, undefined);
  }
});

test('adding and removing a repeated key preserves a live citation, its literal twin and the bibliography', async () => {
  const library = [{ ...papers[0], title: 'The verified study' }, papers[1]];
  const changed = [{ ...library[0], citekey: 'Changed' }, { ...papers[1], citekey: 'Ann' }];
  for (const [example, live, extra] of [
    ['Use [@Ann] as an example.', 'Compare [@Ann] for details.', 'See [@Ann] again.'],
    ['Use [@Ann] as text.', 'Use [@Ann] for details.', 'Use [@Ann] again.'],
    ['Example [@Ann].', 'Compare [@Ann].', 'See [@Ann].'],
  ]) {
    const prior = example + ' ' + live;
    for (const next of [live + ' ' + example + ' ' + extra, extra + ' ' + prior, example + ' ' + extra + ' ' + live]) {
      const doc = importedWordDraft(model(''), model(example), false, false);
      const block = doc.blocks[0];
      assert.ok(block.kind === 'paragraph');
      const change = edited(block);
      change(example.length, example.length, prior, 'insertText');
      pinWordReferences(doc, library);
      for (const [text, type] of [[next, 'insertText'], [prior, 'historyUndo'], [next, 'historyRedo'],
        [prior, 'insertText'], [next, 'historyUndo'], [prior, 'historyRedo']]) {
        change(0, block.text.length, text, type);
        pinWordReferences(doc, library);
        const plan = wordCitationPlan(doc, library);
        const linked = text === prior ? [live] : [live, extra];
        const positions = linked.map((s) => text.indexOf(s) + s.indexOf(marker)).sort((a, b) => a - b);
        assert.deepEqual(block.captured, [{ start: text.indexOf(example) + example.indexOf(marker), text: marker }]);
        assert.deepEqual(plan.issues, []);
        assert.deepEqual(plan.spans.map((s) => s.start), positions);
        assert.deepEqual(plan.cited, [library[0]]);
        const swapped = wordCitationPlan(doc, changed);
        assert.deepEqual(swapped.unresolved.map((s) => [s.start, s.owners]), positions.map((at) => [at, ['a']]));
        assert.throws(() => buildQuickWordFile(doc, swapped, true));
        const file = await readZip(buildQuickWordFile(doc, plan, true));
        const xml = new TextDecoder().decode(file.get('word/document.xml'));
        assert.ok(xml.includes(example) && xml.includes(live.replace(marker, '[1]')) && xml.includes('The verified study'));
        assert.equal(xml.includes(extra.replace(marker, '[1]')), text === next);
      }
    }
  }
});

const locatedForms = ['[@Ann, p. 4]', '[@Ann] (p. 4)', '[@Ann, pp. 4–6]', '[@Ann, ch. 4]', '[@Ann] (ch. 4)'];

test('formatting an authored locator leaves its imported twin untouched in both bibliography styles', async () => {
  const docs = papers.map((p, i) => ({ ...p, title: i ? 'The second study' : 'The original study' }));
  for (const token of locatedForms) for (const numeric of [true, false]) for (const another of [true, false]) {
    const literal = 'Example. See ' + token + '.';
    const body = literal + ' Evidence. See ' + token + '.' + (another ? ' Compare [@Ben].' : '');
    const doc = importedWordDraft(model(''), model(literal), false, false);
    const block = doc.blocks[0];
    assert.ok(block.kind === 'paragraph');
    edited(block)(literal.length, literal.length, body, 'insertText');
    pinWordReferences(doc, docs);
    const preview = wordCitationPlan(doc, docs);
    assert.deepEqual(preview.spans.map((s) => s.docIds), another ? [['a'], ['b']] : [['a']]);
    const copy = structuredClone(doc);
    const converted = formatWordExport(copy, docs, numeric);
    assert.ok(typeof converted !== 'string', String(converted));
    assert.equal(sameWordOccurrences(preview, converted), true);
    assert.equal(converted.spans[0].kind, 'generated');
    assert.equal(converted.spans[0].start, body.lastIndexOf(token));
    assert.deepEqual(copy.blocks[0].captured, block.captured);
    assert.equal(block.text, body);
    const xml = async (data: Uint8Array) => new TextDecoder().decode((await readZip(data)).get('word/document.xml'));
    const actual = await xml(buildQuickWordFile(copy, converted, numeric));
    assert.equal(actual, await xml(buildQuickWordFile(doc, preview, numeric)));
    assert.ok(actual.includes(literal));
    assert.ok(actual.includes('The original study'));
    assert.equal(actual.includes('The second study'), another);
    if (numeric) {
      const label = token.includes('ch.') ? 'chapter 4' : token.includes('–') ? 'page 4–6' : 'page 4';
      assert.ok(actual.includes('Evidence. See [1, ' + label + '].'));
      assert.equal(actual.includes('Compare [2].'), another);
    }
  }
});

test('parenthetical prose outside the single-page grammar is preserved beside duplicate locators', async () => {
  const prose = 'Example. See [@Ann] (pp. 4–6).';
  const draft = importedWordDraft(model(''), model(prose), false, false);
  const block = draft.blocks[0];
  assert.ok(block.kind === 'paragraph');
  const text = prose + ' Evidence. See [@Ann] (pp. 4–6). Compare [@Ann, pp. 4–6].';
  edited(block)(prose.length, prose.length, text, 'insertText');
  pinWordReferences(draft, papers);
  const plan = formatWordExport(draft, papers, true);
  assert.ok(typeof plan !== 'string');
  const xml = new TextDecoder().decode((await readZip(buildQuickWordFile(draft, plan, true))).get('word/document.xml'));
  assert.ok(xml.includes(prose + ' Evidence. See [1] (pp. 4–6). Compare [1, page 4–6].'));
});

test('locator decisions are independent of occurrence, review order, numbering and punctuation', () => {
  for (const token of locatedForms) for (const numeric of [true, false]) for (const literal of [0, 1]) {
    for (const first of [0, 1]) for (const [lead, join, tail] of [
      ['Example. See ', '. Evidence. See ', '.'], ['📚 Example — ', '… Evidence — ', '!'],
      ['Example (', '), evidence (', ').'], ['Example. See ', '.\nEvidence. See ', '.'],
    ]) {
      const example = 'Use ' + token + ' as an example.';
      const initial = example + ' Compare ' + token + ' for details.';
      const text = lead + token + join + token + tail;
      let doc = importedWordDraft(model(''), model(example), false, false);
      const block = doc.blocks[0];
      assert.ok(block.kind === 'paragraph');
      const edit = edited(block);
      edit(example.length, example.length, initial, 'insertText');
      pinWordReferences(doc, papers);
      edit(0, initial.length, text, 'insertText');
      pinWordReferences(doc, papers);
      for (const i of [first, 1 - first]) {
        const sites = wordCitationPlan(doc, papers).unresolved;
        assert.equal(sites.length, i === first ? 2 : 1, text);
        const site = sites[i === first ? i : 0];
        assert.equal(wordOccurrence(doc.blocks[0], site), 'occurrence ' + (i + 1) + ' of 2');
        const next = reviewedWord(doc, site, papers, i === literal ? 'literal' : 'current', i === first ? numeric : !numeric, site.cluster);
        assert.ok(next, text);
        doc = next;
        if (i === first) reformatWordReferences(doc, papers, numeric ? 'apa' : 'ieee', true);
      }
      const resolved = wordCitationPlan(doc, papers);
      const result = doc.blocks[0];
      assert.ok(result.kind === 'paragraph');
      assert.deepEqual(resolved.issues, []);
      assert.deepEqual(resolved.spans.map((s) => s.docIds), [['a']]);
      const actual = resolved.spans[0];
      const pair = literal ? [actual.text, token] : [token, actual.text];
      assert.equal(result.text, lead + pair.join(join) + tail);
      assert.deepEqual(result.captured, [{ start: lead.length + (literal ? pair[0].length + join.length : 0), text: token }]);
      assert.equal(actual.start, lead.length + (literal ? 0 : token.length + join.length));
      assert.equal(actual.cluster?.items[0].locatorValue, token.includes('–') ? '4–6' : '4');
      assert.notEqual(typeof formatWordExport(structuredClone(doc), papers, numeric), 'string');
    }
  }
});

test('Cite inserts the same marker twice beside an imported literal without moving its boundary', async () => {
  const doc = importedWordDraft(model(''), model(marker), false, false);
  for (let i = 1; i <= 2; i++) {
    assert.ok(insertTextIntoWordModelAtCursor(doc, marker, ['Ann'], ['a']));
    const plan = formatWordExport(structuredClone(doc), papers, true);
    assert.ok(typeof plan !== 'string');
    assert.deepEqual(plan.spans.map((s) => s.start), Array.from({ length: i }, (_, j) => (j + 1) * (marker.length + 1)));
    assert.deepEqual(doc.blocks[0].captured, [{ start: 0, text: marker }]);
    const xml = new TextDecoder().decode((await readZip(buildQuickWordFile(doc, plan, true))).get('word/document.xml'));
    assert.ok(xml.includes(marker + ' [1]'.repeat(i)));
  }
});

test('exact edits preserve both sides of a protected capture and cannot cut a pin or a literal in half', () => {
  const text = '📚 ' + marker + ' ' + marker + ' ' + marker + ' [@Ben]';
  const left = text.indexOf(marker), right = text.lastIndexOf(marker);
  const captured = [{ start: left + marker.length + 1, text: marker, source }];
  const formatted = [right, left].map((start) => ({ start, text: marker, keys: ['Ann'], docIds: ['a'], markerOnly: true }));
  formatted.push({ start: text.indexOf('[@Ben]'), text: '[@Ben]', keys: ['Ben'], docIds: ['b'], markerOnly: true });
  const original = { text, captured, formatted };
  for (const [start, end] of [[left + 1, left + marker.length], [left, left + marker.length + 2], [right + 1, right + 2]]) {
    const copy = structuredClone(original);
    assert.equal(projectWordEdits(copy, [{ start, end, replacement: 'X' }]), false);
    assert.deepEqual(copy, original);
  }
  const copy = structuredClone(original);
  assert.ok(projectWordEdits(copy, [{ start: left, end: left + marker.length, replacement: 'Earlier citation' },
    { start: right, end: right + marker.length, replacement: 'Later' }]));
  assert.equal(copy.text, '📚 Earlier citation ' + marker + ' Later [@Ben]');
  assert.deepEqual(copy.captured, [{ start: copy.text.indexOf(marker), text: marker, source }]);
  assert.deepEqual(copy.formatted, [{ ...formatted[2], start: copy.text.indexOf('[@Ben]') }]);
  for (const start of [left + 1, captured[0].start + 1]) {
    const blocked = structuredClone(original);
    assert.equal(projectWordEdits(blocked, [{ start, end: start, replacement: marker }]), false);
    assert.deepEqual(blocked, original);
  }
});

test('formatting refuses an incomplete projection instead of dropping an overlapping paper silently', () => {
  const text = 'See [@Ann, p. 4].';
  const doc = model(text, { formatted: [{ start: 0, text, markerOnly: true, keys: ['Ann'], docIds: ['a'] }] });
  const before = structuredClone(doc);
  assert.deepEqual(wordCitationPlan(doc, papers).cited, [papers[0]]);
  assert.equal(typeof formatWordExport(doc, papers, true), 'string');
  assert.deepEqual(doc, before);
});

test('the export comparison rejects missing, shifted or reassigned occurrences even with the same bibliography', () => {
  const original = wordCitationPlan(model('[@Ann, p. 4] and [@Ben], also [@Ann, p. 4].'), papers);
  assert.equal(original.spans.length, 3);
  for (const alter of [
    (plan: typeof original) => plan.spans.pop(),
    (plan: typeof original) => plan.spans[2].start++,
    (plan: typeof original) => plan.spans[2].docIds[0] = 'b',
    (plan: typeof original) => plan.spans[2].block++,
    (plan: typeof original) => plan.spans[2].cluster!.items[0].locatorValue = '5',
  ]) {
    const copy = structuredClone(original);
    alter(copy);
    assert.equal(sameWordOccurrences(original, copy), false);
  }
});

test('an abbreviated locator is part of the passage when similar citations move between sentences', () => {
  for (const suffix of [', p. 4]', '] (p. 4)']) {
    const sample = 'Use [@Ann' + suffix + ' as text.';
    const live = 'Use [@Ann' + suffix.replace('4', '7') + ' as evidence.';
    const more = 'Use [@Ann' + suffix.replace('4', '9') + ' again.';
    const doc = importedWordDraft(model(''), model(sample), false, false);
    const block = doc.blocks[0];
    assert.ok(block.kind === 'paragraph');
    setWordText(block, sample + ' ' + live);
    pinWordReferences(doc, papers);
    const revised = live + ' ' + sample + ' ' + more;
    edited(block)(0, block.text.length, revised, 'insertText');
    pinWordReferences(doc, papers);
    const plan = wordCitationPlan(doc, papers);
    assert.deepEqual(plan.issues, []);
    assert.deepEqual(plan.spans.map((s) => s.cluster?.items[0].locatorValue), ['7', '9']);
    assert.equal(block.captured?.[0].start, revised.indexOf(sample) + sample.indexOf(block.captured![0].text));
  }
});

test('indistinguishable live and literal survivors require review instead of suppressing the bibliography', () => {
  const prior = 'Use [@Ann] as an example. Cite [@Ann] for details.';
  for (const count of [1, 2, 3]) {
    const doc = model(prior, { captured: [{ start: prior.indexOf(marker), text: marker }] });
    pinWordReferences(doc, papers);
    const block = doc.blocks[0];
    assert.ok(block.kind === 'paragraph');
    const next = Array(count).fill('Revised [@Ann].').join(' ');
    edited(block)(0, prior.length, next, 'insertText');
    pinWordReferences(doc, papers);
    const plan = wordCitationPlan(doc, papers);
    assert.equal(plan.unresolved.length, count);
    assert.ok(plan.unresolved.every((s) => s.owners?.[0] === ''));
    assert.throws(() => buildQuickWordFile(doc, plan, true));
    const accepted = reviewedWord(doc, plan.unresolved[0], papers, 'current', true)!;
    const revised = wordCitationPlan(accepted, papers);
    assert.deepEqual(revised.cited, [papers[0]]);
    assert.equal(revised.unresolved.length, count - 1);
    assert.equal(revised.spans[0].start, next.indexOf(marker));
  }
});

test('Writer keeps moved DOCX markers selectable while an already matched twin keeps its paper', async () => {
  const changed = [{ ...papers[0], citekey: 'Changed' }, { ...papers[1], citekey: 'Ann' }];
  for (const match of [true, false]) for (const reverse of [true, false]) {
    for (const spelling of [marker, '[@Ann, p. 4]', '[@Ann] (p. 4)', '@Ann']) {
      const example = 'Use ' + spelling + ' as text.', live = 'Use ' + marker + ' as evidence.';
      const pair = [example + ' ' + live, live + ' ' + example];
      const [before, after] = reverse ? pair.reverse() : pair;
      const data = await readDocxFile(buildQuickWordFile(model(before)));
      const writer = { ...createDefaultState(papers).writer, bodyMarkdown: data.markdown, captured: data.captured };
      if (match) {
        const start = before.indexOf(live);
        assert.equal(matchImportedKeys(writer, papers, start, start + live.length), 1);
        bindWriter(writer, writingCatalog(papers, 'library'), true);
      }
      replaceWriterBody(writer, after);
      bindWriter(writer, writingCatalog(changed, 'library'), true);
      assert.deepEqual(writer.bindings?.map((b) => [b.start, b.docId]) ?? [], match ? [[after.indexOf(live) + live.indexOf('@'), 'a']] : []);
      assert.equal(matchImportedKeys(writer, changed, 0, after.length), match ? 1 : 2);
    }
  }
});

test('a quote typed after a provisional source requires review, and only explicit approval survives later edits', async () => {
  for (const example of [marker, '[@Ann, p. 4]', '@Ann']) for (const incremental of [true, false]) {
    const prefix = 'The instructions read "Use a 12" display ' + example + ' in Trial 2';
    const suffix = '" and cite [@Ben].';
    const doc = model('');
    const block = doc.blocks[0];
    assert.ok(block.kind === 'paragraph');
    const change = edited(block);
    for (const part of [prefix, suffix]) {
      for (const chunk of incremental ? [...part] : [part]) {
        change(block.text.length, block.text.length, block.text + chunk, 'insertText');
        pinWordReferences(doc, papers);
      }
      if (part === prefix) {
        assert.deepEqual(wordCitationPlan(doc, papers).cited, [papers[0]]);
        assert.deepEqual(block.formatted?.[0].docIds, ['a']);
        assert.equal(block.formatted?.[0].quoteApproved, undefined);
      }
    }
    const plan = wordCitationPlan(doc, papers);
    assert.deepEqual(plan.cited, [papers[1]]);
    assert.deepEqual(plan.unresolved.map((s) => [s.text, s.possibleQuote, s.owners]), [[example, true, ['a']]]);
    assert.throws(() => buildQuickWordFile(doc, plan, true));
    const changed = [{ ...papers[0], citekey: 'Changed' }, papers[1], { ...papers[0], id: 'new' }];
    assert.deepEqual(wordCitationPlan(doc, changed).unresolved[0].owners, ['a']);
    for (const choice of ['literal', 'current'] as const) {
      const site = plan.unresolved[0];
      const checked = reviewedWord(doc, site, papers, choice, true, site.cluster)!;
      const copy = structuredClone(checked);
      const revised = copy.blocks[0];
      assert.ok(revised.kind === 'paragraph');
      setWordText(revised, 'Intro. ' + revised.text);
      pinWordReferences(copy, papers);
      const result = wordCitationPlan(copy, papers);
      assert.deepEqual(result.issues, []);
      assert.deepEqual(result.cited, choice === 'current' ? papers : [papers[1]]);
      const file = await readZip(buildQuickWordFile(copy, result, true));
      const xml = new TextDecoder().decode(file.get('word/document.xml'));
      assert.ok(xml.includes(choice === 'current' ? 'and cite [2].' : 'and cite [1].'));
      assert.ok(xml.includes('display ' + (choice === 'literal' ? example : site.cluster ? '[1, page 4]' : '[1]') + ' in Trial 2'));
    }
  }
});

test('a colon after a revised bare key preserves saved and unresolved owners through undo and redo', () => {
  const replacement = { ...papers[1], citekey: 'Ann' };
  const swapped = [{ ...papers[0], citekey: 'NewKey' }, replacement];
  for (const known of [false, true]) {
    const original = 'Compare ' + marker + '.';
    const quoted = '“' + original + '”';
    const next = 'See @Ann: a replication study.';
    const doc = importedWordDraft(model(''), model(original), false, true);
    const block = doc.blocks[0];
    assert.ok(block.kind === 'paragraph');
    pinWordReferences(doc, known ? papers : [...papers, replacement]);
    const change = edited(block);
    if (known) change(0, original.length, quoted, 'insertText');
    for (const [text, type] of [[next, 'insertText'], [known ? quoted : original, 'historyUndo'], [next, 'historyRedo']]) {
      change(0, block.text.length, text, type);
      pinWordReferences(doc, swapped);
      const plan = wordCitationPlan(doc, swapped);
      assert.deepEqual(block.formatted?.map((r) => r.docIds), [[known ? 'a' : '']]);
      assert.deepEqual(plan.cited, []);
      if (text === quoted) {
        assert.deepEqual(plan.issues, []);
        continue;
      }
      assert.deepEqual(plan.issues, ['Ann']);
      assert.throws(() => buildQuickWordFile(doc, plan, true));
      if (text === next) {
        const site = plan.unresolved[0];
        assert.equal(site.text, '@Ann');
        const fixed = reviewedWord(doc, site, swapped, known ? 'original' : 'current', true)!;
        assert.equal((fixed.blocks[0] as { text: string }).text, known ? next.replace('Ann', 'NewKey') : next);
        assert.deepEqual(wordCitationPlan(fixed, swapped).cited, [swapped[known ? 0 : 1]]);
      }
    }
  }
});

test('a live citation keeps its owner when its sentence moves past a quoted copy, through undo and redo', () => {
  const manual = 'The manual says “Use ' + marker + '.”';
  const live = 'Compare the findings ' + marker + '.';
  const collision = { ...papers[1], citekey: 'Ann' };
  const swapped = [{ ...papers[0], citekey: 'NewKey' }, collision];
  for (const known of [false, true]) for (const reverse of [false, true]) {
    const pair = [manual + ' ' + live, live + ' ' + manual];
    const [original, next] = reverse ? pair.reverse() : pair;
    const doc = importedWordDraft(model(''), model(original), false, true);
    const block = doc.blocks[0];
    assert.ok(block.kind === 'paragraph');
    pinWordReferences(doc, known ? papers : [...papers, collision]);
    const change = edited(block);
    for (const [text, type] of [[next, 'insertText'], [original, 'historyUndo'], [next, 'historyRedo']]) {
      change(0, block.text.length, text, type);
      pinWordReferences(doc, swapped);
      const plan = wordCitationPlan(doc, swapped);
      assert.deepEqual(plan.cited, []);
      assert.deepEqual(plan.unresolved.map((s) => [s.start, s.owners]), [[text.indexOf(live) + live.indexOf(marker), [known ? 'a' : '']]]);
      assert.equal(block.formatted?.length, 1);
      assert.throws(() => buildQuickWordFile(doc, plan, true));
      const fixed = reviewedWord(doc, plan.unresolved[0], swapped, known ? 'original' : 'current', true)!;
      assert.deepEqual(wordCitationPlan(fixed, swapped).cited, [swapped[known ? 0 : 1]]);
      assert.ok((fixed.blocks[0] as { text: string }).text.includes(manual));
    }
  }
});

test('moving two real occurrences with the same spelling keeps each paper and page with its sentence', () => {
  const one = 'The first result ' + marker + ' (p. 4).';
  const two = 'The second result ' + marker + ' (p. 9).';
  const original = one + ' ' + two;
  const doc = model(original, { formatted: [one, two].map((sentence, i) => ({
    start: original.indexOf(sentence) + sentence.indexOf(marker), text: marker, markerOnly: true,
    keys: ['Ann'], docIds: [papers[i].id], source: { ...source, docId: papers[i].id, page: i ? 9 : 4 },
  })) });
  const block = doc.blocks[0];
  assert.ok(block.kind === 'paragraph');
  setWordText(block, two + ' ' + one);
  pinWordReferences(doc, papers);
  const plan = wordCitationPlan(doc, papers);
  assert.deepEqual(plan.unresolved.map((s) => [s.owners, s.source?.page]), [[['b'], 9]]);
  assert.deepEqual(plan.spans.map((s) => [s.docIds, s.source?.page]), [[['a'], 4]]);
});

test('moving delimiters and splitting a quoted group preserves the ID of each surviving token', () => {
  const doc = model('[@Ann; @Ben]');
  const block = doc.blocks[0];
  assert.ok(block.kind === 'paragraph');
  pinWordReferences(doc, papers);
  const other = [...papers.map((d) => d.id === 'a' ? { ...d, citekey: 'Changed2025' } : d),
    { ...papers[0], id: 'c' }];
  setWordText(block, '“[@Ann; @Ben]”');
  pinWordReferences(doc, other);
  assert.equal(wordCitationPlan(doc, other).spans.length, 0);
  for (const text of ['[@Ann; @Ben]”', '[ @Ann; @Ben]”', '[ @Ann, @Ben ]', '[@Ann] [@Ben]', '[@Ann] @Ben', '@Ann']) {
    setWordText(block, text);
    pinWordReferences(doc, other);
    const plan = wordCitationPlan(doc, other);
    assert.deepEqual(plan.issues, ['Ann'], text);
    assert.equal(plan.cited.some((d) => d.id === 'c'), false);
    assert.equal(block.formatted!.find((ref) => ref.keys[0] === 'Ann')!.docIds![0], 'a');
  }
});

test('InCite leaves TeX command arguments unchanged while reformatting a standalone placeholder', () => {
  const commands = '\\texttt{Ann}, \\cite{Ann}, \\cite[p. 2]{Ann}, \\textbf{{Ann}}, \\cmd* {Ann}';
  const doc = model(commands + ' and {Ann}.');
  assert.equal(reformatWordReferences(doc, papers, 'ieee'), 1);
  assert.equal((doc.blocks[0] as { text: string }).text, commands + ' and [1] [@Ann].');
});

test('identical hand-edited labels retain their review numbers and context through either decision order', () => {
  const original = 'Example. See [@Ann, p. 4]. Evidence. See [@Ann, p. 4].';
  let doc = model(original);
  pinWordReferences(doc, papers);
  for (const index of [0, 1]) {
    const site = wordCitationPlan(doc, papers).spans[index];
    doc = reviewedWord(doc, site, papers, 'original', true, site.cluster)!;
  }
  const block = doc.blocks[0];
  assert.ok(block.kind === 'paragraph');
  const edit = edited(block);
  for (const prefix of ['Example', 'Evidence']) {
    const at = block.text.indexOf('4', block.text.indexOf(prefix));
    assert.ok(at >= 0);
    edit(at, at + 1, block.text.slice(0, at) + '5' + block.text.slice(at + 1), 'insertText');
    pinWordReferences(doc, papers);
  }
  const damaged = '[1, page 5] ' + marker;
  const plan = wordCitationPlan(doc, papers);
  assert.deepEqual(plan.spans, []);
  assert.deepEqual(plan.unresolved.map((s) => s.text), [damaged, damaged]);
  for (const [i, site] of plan.unresolved.entries()) {
    assert.ok(site.damaged);
    const passage = wordReviewContext(doc, site);
    assert.equal(wordOccurrence(block, site, site.name), 'occurrence ' + (i + 1) + ' of 2');
    assert.equal(passage.occurrence, wordOccurrence(block, site, site.name));
    assert.ok(passage.before.endsWith((i ? 'Evidence' : 'Example') + '. See '));
    assert.equal(passage.before + site.text + passage.after, block.text);
  }
  for (const first of [0, 1]) {
    let copy = structuredClone(doc);
    for (const i of [first, 1 - first]) {
      const pending = wordCitationPlan(copy, papers).unresolved;
      const site = pending[pending.length === 2 ? i : 0];
      assert.equal(wordReviewContext(copy, site).occurrence, 'occurrence ' + (i + 1) + ' of 2');
      copy = reviewedWord(copy, site, papers, i ? 'original' : 'literal', true, site.cluster)!;
      assert.ok(copy);
    }
    const after = wordCitationPlan(copy, papers);
    assert.deepEqual(after.issues, []);
    assert.deepEqual(after.spans.map((s) => [s.docIds, s.keepLabel]), [[['a'], '[1, page 4]']]);
    assert.deepEqual(copy.blocks[0].captured, [{ start: 'Example. See '.length, text: damaged }]);
  }
});

test('a single damaged label shows its sentence without counting its affix as another citation', () => {
  const label = 'See @Ann [1, page 5] ' + marker;
  const text = 'Evidence. ' + label + ' in this study.';
  const doc = model(text, { formatted: [{ start: text.indexOf(label), text: label, keys: ['Ann'], docIds: ['a'], damaged: true }] });
  const plan = wordCitationPlan(doc, papers);
  assert.equal(plan.spans.length, 0);
  assert.equal(plan.unresolved.length, 1);
  assert.deepEqual(wordReviewContext(doc, plan.unresolved[0]), { occurrence: '', before: 'Evidence. ', after: ' in this study.' });
});

test('editing a generated locator or separator blocks formatting until review or literal conversion', () => {
  const cluster = { narrative: false, items: [{ locatorType: 'page', locatorValue: '7', prefix: '', suffix: '', suppressAuthor: false }] };
  const label = '[1, page 7] ' + marker;
  const prefix = 'Text. ';
  for (const edit of [label.replace('7', '8'), label.replace('] ', ']'), label.replace('page', 'section')]) {
    const doc = model(prefix + label, { formatted: [{ start: prefix.length, text: label, keys: ['Ann'], docIds: ['a'], keepLabel: true, cluster }] });
    const block = doc.blocks[0];
    assert.ok(block.kind === 'paragraph');
    setWordText(block, prefix + edit);
    pinWordReferences(doc, papers);
    const broken = wordCitationPlan(doc, papers);
    assert.deepEqual(broken.issues, ['Ann']);
    assert.equal(broken.unresolved[0].damaged, true);
    assert.equal(broken.unresolved[0].text, edit);
    assert.equal(broken.cited.length, 0);
    assert.throws(() => buildQuickWordFile(doc, broken, true), /changed citations/);
    assert.equal(reformatWordReferences(doc, papers, 'ieee', true), 0);
    const fixed = reviewedWord(doc, broken.unresolved[0], papers, 'original', true,
      { narrative: false, items: [{ ...cluster.items[0], locatorValue: '8' }] })!;
    assert.equal(fixed.blocks[0].formatted?.length, 1);
    assert.equal(fixed.blocks[0].formatted?.[0].cluster?.items[0].locatorValue, '8');
    assert.equal(wordCitationPlan(fixed, papers).spans[0]?.keepLabel, '[1, page 8]');
    const literal = reviewedWord(doc, broken.unresolved[0], papers, 'literal', true)!;
    assert.deepEqual(literal.blocks[0].captured, [{ start: prefix.length, text: edit }]);
    assert.equal(wordCitationPlan(literal, papers).cited.length, 0);
    assert.equal(wordCitationPlan(literal, papers).issues.length, 0);
    assert.equal(block.text, prefix + edit);
  }
});

test('restoring a renamed source and explicitly accepting the current key owner are distinct actions', () => {
  const doc = model('[@Ann; @Ben]');
  pinWordReferences(doc, papers);
  const other = [{ ...papers[0], citekey: 'NewKey' }, papers[1], { ...papers[0], id: 'c' }];
  const site = wordCitationPlan(doc, other).unresolved[0];
  const original = reviewedWord(doc, site, other, 'original', true)!;
  assert.equal(wordCitationPlan(original, other).spans[0].text, '[@NewKey; @Ben]');
  assert.deepEqual(wordCitationPlan(original, other).spans[0].docIds, ['a', 'b']);
  const reassigned = reviewedWord(doc, site, other, 'current', true)!;
  assert.equal(wordCitationPlan(reassigned, other).spans[0].text, '[@Ann; @Ben]');
  assert.deepEqual(wordCitationPlan(reassigned, other).spans[0].docIds, ['c', 'b']);
  assert.deepEqual(wordCitationPlan(doc, other).issues, ['Ann']);
});

test('batch renaming a live token cannot overwrite a quoted pin with the same spelling', () => {
  const label = '[1] [@Ann]';
  const doc = model(label, { formatted: [{ start: 0, text: label, keys: ['Ann'], docIds: ['a'] }] });
  const block = doc.blocks[0];
  assert.ok(block.kind === 'paragraph');
  setWordText(block, '“' + label + '” and [@Ann].');
  pinWordReferences(doc, papers);
  assert.equal(renameWordBatch(doc, [{ from: 'Ann', to: 'Other', docId: 'a' }]), 1);
  assert.equal(block.text, '“' + label + '” and [@Other].');
  assert.deepEqual(block.formatted?.map((r) => r.keys), [['Ann'], ['Other']]);
  setWordText(block, block.text.slice(1));
  const other = [{ ...papers[0], citekey: 'Other' }, { ...papers[1], citekey: 'Ann' }];
  pinWordReferences(doc, other);
  assert.deepEqual(wordCitationPlan(doc, other).issues, ['Ann']);
});

test('a bulk edit that quotes one marker while adding its duplicate cannot reassign the original', () => {
  const changed = [{ ...papers[1], citekey: 'Ann' }];
  for (const text of ['@Ann', marker, '[@Ann; @Ann]']) {
    const doc = model(text);
    const block = doc.blocks[0];
    assert.ok(block.kind === 'paragraph');
    pinWordReferences(doc, papers);
    const replacement = '“' + text + '” @Ann';
    setWordText(block, replacement, [{ start: 0, end: text.length, replacement }]);
    pinWordReferences(doc, changed);
    setWordText(block, block.text.slice(1));
    pinWordReferences(doc, changed);
    const plan = wordCitationPlan(doc, changed);
    assert.ok(plan.unresolved.some((s) => s.start === 0), text);
    assert.ok(!plan.spans.some((s) => s.start === 0), text);
  }
});
