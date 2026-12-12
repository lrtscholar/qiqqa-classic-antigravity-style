import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DocRecord, WordBlockDto, WordDocumentModelDto } from '../../src/bridge.ts';
import { importedCitationRanges, wordCitationPlan, wordWithList, wordWithoutList } from '../../src/word_citation_plan.ts';
import { reformatWordReferences } from '../../src/word_citations.ts';

const paper = (id: string, citekey: string) => ({ id, citekey, authors_display: id, title: id, year: 2017 }) as DocRecord;
const docs = [paper('a', 'Ann'), paper('x', 'Other'), paper('b', 'Ben')];
const paragraph = (text: string): WordBlockDto => ({ kind: 'paragraph', text });
const manuscript = (...blocks: WordBlockDto[]): WordDocumentModelDto => ({ title: 'Draft', blocks });

test('a literal and an authored token survive in the same paragraph without counting the literal', () => {
  const prefix = '🔎 Literal [@Ann], ratio ≥ 2. ';
  const model = manuscript(
    { kind: 'paragraph', text: prefix + 'Compare [@Ben; @Ann] and [@Ben].', captured: [{ start: 0, text: prefix }] },
    { kind: 'quote', text: '[@Other]' }, { kind: 'table', rows: [['[@Other]']] },
    paragraph('“Quoted [@Other]” \`[@Other]\` $[@Other]$ \\[@Other]\n> [@Other]\n~~~\n[@Other]\n~~~'),
  );
  const plan = wordCitationPlan(model, docs);
  assert.deepEqual(plan.issues, []);
  assert.deepEqual(plan.cited.map((d) => d.id), ['b', 'a']);
  assert.deepEqual(plan.spans.map((s) => [s.start, s.text, s.docIds]), [
    [prefix.length + 8, '[@Ben; @Ann]', ['b', 'a']], [prefix.length + 25, '[@Ben]', ['b']],
  ]);
});

test('generated labels and markers form one span, reordered annotations retain a single number', () => {
  const label = 'see [3, page 4] [@Ben]';
  const steps = manuscript(
    { kind: 'paragraph', text: label, formatted: [{ start: 0, keys: ['Ben'], text: label, docIds: ['b'], keepLabel: true }] },
    paragraph('{Ann} and {Ben}'),
  );
  assert.equal(reformatWordReferences(steps, docs, 'ieee'), 3);
  assert.equal((steps.blocks[0] as { text: string }).text, 'see [1, page 4] [@Ben]');
  assert.equal((steps.blocks[1] as { text: string }).text, '[2] [@Ann] and [1] [@Ben]');
  for (const order of [docs, [...docs].reverse()]) {
    assert.equal(reformatWordReferences(steps, order, 'ieee'), 0);
    const plan = wordCitationPlan(steps, order);
    assert.deepEqual(plan.spans.map((s) => s.keys), [['Ben'], ['Ann'], ['Ben']]);
    assert.equal(plan.spans[0].keepLabel, 'see [1, page 4]');
    assert.deepEqual(plan.cited.map((d) => d.id), ['b', 'a']);
  }
});

test('missing, duplicated, and reused keys cannot shift an attribution', () => {
  const citation = '[1] [@Ben]';
  const model = manuscript({ kind: 'paragraph', text: citation, formatted: [{
    start: 0, keys: ['Ben'], text: citation, docIds: ['retired'],
  }] }, paragraph('[@Ann; @Gone] [@Other]'));
  const plan = wordCitationPlan(model, [...docs, paper('duplicate', 'ANN')]);
  assert.deepEqual(plan.issues, ['Ben', 'Ann', 'Gone']);
  assert.deepEqual(plan.cited.map((d) => d.id), ['x']);
  assert.equal(reformatWordReferences(model, docs, 'ieee'), 0);
  assert.equal((model.blocks[0] as { text: string }).text, citation);
});

test('reference refresh recognises only intact generated blocks, never a typed heading or manual changes', () => {
  const author = manuscript({ kind: 'heading', level: 2, text: 'References' }, paragraph('[@Ann]'));
  const once = wordWithList(author, ['An entry with a literal [@Other]'])!;
  const twice = wordWithList(once, ['Replacement'])!;
  assert.equal(twice.blocks.length, 4);
  assert.deepEqual(wordWithoutList(twice), author);
  assert.deepEqual(wordCitationPlan(once, docs).cited.map((d) => d.id), ['a']);
  const last = twice.blocks.at(-1)!;
  assert.equal(last.kind, 'paragraph');
  last.text = 'A manual revision';
  assert.equal(wordWithoutList(twice), undefined);
  assert.equal(wordWithList(twice, ['No']), undefined);
  once.blocks.pop();
  assert.equal(wordWithoutList(once), undefined);
});

test('a manually styled or structurally edited generated list requires review', () => {
  const current = wordWithList(manuscript(paragraph('[@Ann]')), ['Source'])!;
  const entry = current.blocks[2];
  if (entry.kind !== 'paragraph') throw new Error('a reference should be a paragraph');
  entry.italic = true;
  assert.equal(wordWithoutList(current), undefined);
  entry.italic = false;
  assert.ok(wordWithoutList(current));
  const title = current.blocks[1];
  if (title.kind !== 'heading') throw new Error('a bibliography should have a heading');
  title.level = 1;
  assert.equal(wordWithoutList(current), undefined);
});

test('captured Markdown fences cannot mask a later independently authored citation', () => {
  const literal = '~~~\nA source uses [@Ann].\n';
  const model = manuscript({ kind: 'paragraph', text: literal + 'Compare [@Ben].', captured: [{ start: 0, text: literal }] });
  assert.deepEqual(wordCitationPlan(model, docs).cited.map((d) => d.id), ['b']);
});

test('outside documents preserve every recognized spelling unless the user matches keys', () => {
  const block = paragraph('Use @Ann, [ @Ben ; @Other ], {Ann} and {@Other}.');
  block.captured = importedCitationRanges(block);
  assert.deepEqual(block.captured.map((s) => s.text), ['@Ann', '[ @Ben ; @Other ]', '{Ann}', '{@Other}']);
  assert.equal(wordCitationPlan(manuscript(block), docs).spans.length, 0);
  assert.equal(reformatWordReferences(manuscript(block), docs, 'ieee'), 0);
});
