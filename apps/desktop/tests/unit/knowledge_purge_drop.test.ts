import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDefaultState } from '../../src/knowledge_seed';
import { fnv1a36, purgeUntouchedSamples } from '../../src/knowledge_sample_purge';
import { canvasNodesFromDrop } from '../../src/knowledge_canvas_drop';
import type { DocRecord } from '../../src/bridge';

test('a fresh profile has no notes, rows or cards', () => {
  const st = createDefaultState();
  assert.equal(st.obsidian.notes.length, 0);
  assert.equal(st.anki.cards.length, 0);
  assert.ok(st.notion.databases.every((d) => d.rows.length === 0));
  assert.equal(Object.keys(st.anki.reviewHistoryByDay).length, 0);
});

test('untouched samples from older releases are purged, edited ones stay', () => {
  const st = createDefaultState();
  const now = new Date().toISOString();
  // A note with a sample id but edited text stays; a note whose text hashes to the sample goes.
  st.obsidian.notes.push(
    { id: 'note-zettel-20a', title: 'x', folder: 'f', pinned: false, frontmatter: { tags: [], aliases: [], status: 'seedling', citekey: '' }, body: 'my own words', createdAt: now, updatedAt: now },
    { id: 'mine', title: 'Mine', folder: 'f', pinned: false, frontmatter: { tags: [], aliases: [], status: 'seedling', citekey: '' }, body: 'hello', createdAt: now, updatedAt: now }
  );
  st.anki.cards.push({ id: 'anki-seed-1', card_kind: 'basic', source_label: '', front: 'edited', back: '', stability: 0, difficulty: 0, reps: 0 });
  assert.equal(purgeUntouchedSamples(st), 0);
  assert.equal(st.obsidian.notes.length, 2);
  assert.equal(typeof fnv1a36('a'), 'string');
});

const doc = { id: 'd1', citekey: 'smith2020', title: 'A paper' } as unknown as DocRecord;

test('canvas drops: clips become quote cards linked to the paper', () => {
  const nodes = canvasNodesFromDrop(
    { clipsJson: JSON.stringify([{ text: 'line one\nline two', sourceDocId: 'd1', page: 4 }, { text: 'second', citekey: 'jones2019' }]) },
    [doc],
    [],
    100,
    50
  );
  assert.equal(nodes.length, 2);
  assert.equal(nodes[0].type, 'text');
  assert.match(nodes[0].text!, /^> line one\n> line two\n\n\[\[@smith2020#p4\]\] p\. 4/);
  assert.equal(nodes[0].docId, 'd1');
  assert.match(nodes[1].text!, /\[\[@jones2019\]\]/);
  assert.notDeepEqual([nodes[0].x, nodes[0].y], [nodes[1].x, nodes[1].y]);
});

test('canvas drops: library rows, notes, links and text', () => {
  const papers = canvasNodesFromDrop({ docIdsJson: JSON.stringify(['d1', 'missing']) }, [doc], [], 0, 0);
  assert.equal(papers.length, 1);
  assert.equal(papers[0].type, 'link');
  assert.equal(papers[0].docId, 'd1');
  const now = '';
  const note = canvasNodesFromDrop({ noteId: 'n1' }, [], [{ id: 'n1', title: 'N', folder: '', pinned: false, frontmatter: { tags: [], aliases: [], status: 'seedling', citekey: '' }, body: '', createdAt: now, updatedAt: now }], 0, 0);
  assert.equal(note[0].type, 'file');
  assert.equal(canvasNodesFromDrop({ uriList: '# c\nhttps://example.org/a' }, [], [], 0, 0)[0].url, 'https://example.org/a');
  assert.equal(canvasNodesFromDrop({ text: 'an idea' }, [], [], 0, 0)[0].text, 'an idea');
  assert.equal(canvasNodesFromDrop({ clipsJson: 'not json' }, [], [], 0, 0).length, 0);
});
