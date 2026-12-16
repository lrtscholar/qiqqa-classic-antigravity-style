import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DocRecord } from '../../src/bridge.ts';
import type { Evidence } from '../../src/research_project.ts';
import {
  indexTopics, neighbourhood, overlappingIds, overlapPercent, topicKey, topicTable,
  type TopicNode,
} from '../../src/research_topics_core.ts';

function paper(id: string, tags: string[] = [], fields: Partial<DocRecord> = {}) {
  return { id, tags, title: '', authors_display: '', ...fields } as DocRecord;
}

test('each distinct source contributes only once to each pair, independent of order and spelling', async () => {
  const docs = [
    paper('one', ['  Field  work ', 'Ｔｅａｍ', 'team', 'Field work', ' ']),
    paper('two', ['TEAM', 'Field work', 'process']),
    paper('three', ['field work', 'Process']),
    paper('four', []), paper('two', ['duplicate id']),
  ];
  const index = (await indexTopics(docs, 'tags', []))!;
  assert.equal(index.byPaper.size, 4);
  assert.equal(index.represented, 3);
  assert.deepEqual(index.sorted.map((node) => node.key), ['field work', 'process', 'team']);
  const centre = index.nodes.get('team')!;
  assert.deepEqual(centre.papers, ['one', 'two']);
  const pairs = neighbourhood(index, centre);
  assert.deepEqual(pairs.map(({ node, shared }) => [node.label, shared]), [['Field work', 2], ['process', 1]]);
  assert.deepEqual(overlappingIds(index, centre), ['one', 'two']);
  assert.deepEqual(overlappingIds(index, centre, pairs[1].node), ['two']);
  assert.deepEqual(neighbourhood(index, centre, 2), [pairs[0]]);
  assert.deepEqual(neighbourhood(index, centre, 3), []);
  assert.equal(overlapPercent(centre, pairs[1]), '33.3%');
  assert.equal(topicKey('e\u0301COLE  de\nGESTION'), 'école de gestion');
});

test('a project claim can be linked only through its own paper inside the chosen scope', async () => {
  const claim = (docId: string, claim: string) => ({ docId, claim }) as Evidence;
  const rows = [
    claim('one', 'Competing explanations'), claim('one', ' COMPETING  explanations '),
    claim('one', 'Context'), claim('two', 'Competing explanations'), claim('two', ''),
    claim('three', 'Context'), claim('lost', 'Context'), claim('lost', 'Excluded'),
  ];
  const idx = (await indexTopics([paper('one'), paper('two'), paper('other')], 'claims', rows))!;
  assert.equal(idx.represented, 2);
  assert.deepEqual(idx.sorted.map((node) => node.papers), [['one', 'two'], ['one']]);
  const related = neighbourhood(idx, idx.sorted[0]);
  assert.equal(related[0].node.key, 'context');
  assert.equal(related[0].shared, 1);
  assert.equal(overlapPercent(idx.sorted[0], related[0]), '50%');
  const empty = (await indexTopics([], 'claims', rows))!;
  assert.deepEqual(empty.sorted, []);
});

test('author connections distinguish structured roles, preserve literal organizations and avoid placeholders', async () => {
  const csl = { author: [{ family: 'One', given: 'A' }, { literal: 'Example Group' }], editor: [{ family: 'Other' }] };
  const docs = [
    paper('1', [], { csl, authors_display: 'Ignored' }),
    paper('2', [], { authors_display: 'One, A; Example group; Unknown; et al.; N/A; Anonymous; Unknown author' }),
    paper('3', [], { csl: { editor: [{ family: 'One', given: 'A' }] }, authors_display: 'One, A' }),
  ];
  const index = (await indexTopics(docs, 'authors', []))!;
  assert.deepEqual(index.sorted.map((n) => n.label), ['Example Group', 'One, A']);
  assert.deepEqual(index.nodes.get('one, a')?.papers, ['1', '2']);
  assert.equal(neighbourhood(index, index.sorted[0])[0].shared, 2);
  assert.equal(index.represented, 2);
});

test('title terms combine case, ignore common English words and retain acronyms and non-English writing', async () => {
  const docs = [
    paper('a', [], { title: 'The effect of AI on Teams and teams: a study, 2022' }),
    paper('b', [], { title: 'AI, 数据 and team research in Zürich' }),
    paper('c', [], { title: 'A study of the evidence' }),
  ];
  const idx = (await indexTopics(docs, 'titles', []))!;
  assert.equal(idx.represented, 2);
  assert.deepEqual(idx.sorted.map((n) => n.key), ['ai', 'team', 'teams', 'zürich', '数据']);
  assert.deepEqual(idx.nodes.get('teams')?.papers, ['a']);
  assert.deepEqual(idx.nodes.get('team')?.papers, ['b']);
  assert.equal(idx.nodes.get('ai')?.withOther, 2);
});

test('table values preserve counts, avoid spreadsheet formulas and keep very small overlaps visible', async () => {
  const idx = (await indexTopics([paper('one', ['=A1', '\t +cmd', ' -42', '@person', '__proto__'])], 'tags', []))!;
  const centre = idx.nodes.get('=a1')!;
  const table = topicTable(centre, neighbourhood(idx, centre));
  assert.equal(table.length, 5);
  assert.deepEqual(table.slice(1).map((row) => row[1]), ["'+cmd", "'-42", "'@person", '__proto__']);
  for (const row of table.slice(1)) {
    assert.equal(row[0], "'=A1");
    assert.deepEqual(row.slice(2), ['1', '1', '1', '100%']);
  }
  const n = (size: number) => ({ papers: Array(size) } as TopicNode);
  assert.equal(overlapPercent(n(5000), { node: n(1), shared: 1 }), '<0.1%');
  assert.equal(overlapPercent(n(5000), { node: n(4999), shared: 4999 }), '>99.9%');
  assert.equal(overlapPercent(n(0), { node: n(0), shared: 0 }), '0%');
});

test('a sparse 10k-paper collection indexes occurrences and supports early cancellation', async () => {
  const docs = Array.from({ length: 10000 }, (_, i) => paper(String(i), ['common', 'unique ' + i, 'set ' + (i % 40)]));
  let turns = 0;
  assert.equal(await indexTopics(docs, 'tags', [], async () => ++turns < 2), null);
  assert.equal(turns, 2);
  const idx = (await indexTopics(docs, 'tags', []))!;
  assert.equal(idx.nodes.size, 10041);
  assert.equal(idx.represented, docs.length);
  const common = idx.sorted[0];
  const groups = neighbourhood(idx, common, 2);
  assert.equal(groups.length, 40);
  for (const { node, shared } of groups) {
    assert.equal(shared, 250);
    assert.equal(overlappingIds(idx, common, node).length, 250);
  }
  assert.equal(neighbourhood(idx, idx.nodes.get('unique 5')!).length, 2);
});
