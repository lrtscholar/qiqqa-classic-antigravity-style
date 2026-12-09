import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateDataviewWhere, type DataviewRowObj } from '../../src/knowledge_dataview';
import { buildVaultGraphModel } from '../../src/knowledge_graph_model';
import type { ObsidianVaultState, VaultNote } from '../../src/knowledge_types';

const row: DataviewRowObj = {
  kind: 'note',
  id: 'n1',
  title: 'Trust repair',
  fields: { status: 'permanent', year: 2019, tags: ['trust', 'Repair'], venue: 'AMR' },
};

test('evaluateDataviewWhere handles equality, inequality and numeric comparisons', () => {
  assert.equal(evaluateDataviewWhere(row, 'status = "Permanent"'), true);
  assert.equal(evaluateDataviewWhere(row, 'status != permanent'), false);
  assert.equal(evaluateDataviewWhere(row, 'year >= 2019 AND year < 2020'), true);
  assert.equal(evaluateDataviewWhere(row, 'year > 2019'), false);
  // Numbers compare numerically, not as text ("9" > "10" as text).
  assert.equal(evaluateDataviewWhere({ ...row, fields: { n: 9 } }, 'n < 10'), true);
});

test('evaluateDataviewWhere matches list fields and contains()', () => {
  assert.equal(evaluateDataviewWhere(row, 'tags = repair'), true);
  assert.equal(evaluateDataviewWhere(row, 'contains(tags, "rus")'), true);
  assert.equal(evaluateDataviewWhere(row, 'contains(venue, "amj")'), false);
  assert.equal(evaluateDataviewWhere(row, 'not a clause'), true);
});

const note = (id: string, title: string, body: string, tags: string[] = []): VaultNote =>
  ({ id, title, body, frontmatter: { tags, aliases: [], citekey: '', docId: '' } }) as unknown as VaultNote;

const vault = (notes: VaultNote[], over: Partial<ObsidianVaultState> = {}): ObsidianVaultState =>
  ({
    notes,
    activeNoteId: notes[0]?.id ?? '',
    activeTagFilter: '',
    graphHops: 'all',
    graphShowPapers: false,
    graphShowTags: false,
    graphOrphansOnly: false,
    graphPositions: {},
    ...over,
  }) as unknown as ObsidianVaultState;

test('buildVaultGraphModel links notes through wiki links and marks orphans', () => {
  const notes = [note('a', 'Alpha', 'See [[Beta]].'), note('b', 'Beta', ''), note('c', 'Gamma', '', ['solo'])];
  const g = buildVaultGraphModel(vault(notes), []);
  assert.deepEqual(
    g.edges.map((e) => [e.source, e.target, e.kind]),
    [['note:a', 'note:b', 'wikilink']]
  );
  const orphans = g.nodes.filter((n) => n.isOrphan).map((n) => n.id);
  assert.deepEqual(orphans, ['note:c']);
  for (const n of g.nodes) {
    assert.ok(n.x >= 55 && n.x <= 765 && n.y >= 40 && n.y <= 460, `${n.id} stays inside the canvas`);
  }
});

test('buildVaultGraphModel filters to orphans or to the 1-hop neighbourhood', () => {
  const notes = [note('a', 'Alpha', '[[Beta]]'), note('b', 'Beta', '[[Gamma]]'), note('c', 'Gamma', ''), note('d', 'Delta', '')];
  const ids = (over: Partial<ObsidianVaultState>) => buildVaultGraphModel(vault(notes, over), []).nodes.map((n) => n.id).sort();
  assert.deepEqual(ids({ graphOrphansOnly: true }), ['note:d']);
  assert.deepEqual(ids({ graphHops: '1' }), ['note:a', 'note:b']);
  assert.deepEqual(ids({ graphHops: '2' }), ['note:a', 'note:b', 'note:c']);
});

test('buildVaultGraphModel keeps saved node positions', () => {
  const notes = [note('a', 'Alpha', '[[Beta]]'), note('b', 'Beta', '')];
  const g = buildVaultGraphModel(vault(notes, { graphPositions: { 'note:a': { x: 1, y: 2 } } }), []);
  const a = g.nodes.find((n) => n.id === 'note:a')!;
  assert.deepEqual([a.x, a.y], [1, 2]);
});
