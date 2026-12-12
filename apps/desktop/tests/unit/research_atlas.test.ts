import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DocRecord } from '../../src/bridge.ts';
import { atlasFlow, atlasTable, buildAtlas, DIMENSIONS, matchingPapers, readingGroup, tagCounts, yearGroups, type Dimension } from '../../src/research_atlas_core.ts';
import type { Evidence } from '../../src/research_project.ts';

function paper(n: number, year: number | null): DocRecord {
  return {
    id: `source-${n}`, year, tags: [], rating: n % 6,
    doc_kind: ['epub_reflow', 'vanilla', 'pdf', 'epub_fixed'][n % 4],
    reading_stage: ['Unread', 'Started reading', 'BrowSed', 'Cited', 'custom'][n % 5],
  } as DocRecord;
}

test('the atlas keeps unknown years apart and labels intervals by actual calendar boundaries', () => {
  const sparse = [null, 1935, 1999, 2013, 2025, 2026, 0, -1, 10_000, 2020.5].map((year, i) => paper(i, year));
  assert.deepEqual([...yearGroups(sparse).values()], ['1935', '1999', '2013', '2025', '2026', 'No year']);
  const many = Array.from({ length: 240 }, (_, i) => paper(i, i + 1801));
  const groups = yearGroups([...many, ...sparse]);
  assert.ok(new Set(groups.values()).size <= 6);
  for (const [year, label] of groups) {
    if (!year) continue;
    const [lo, hi] = label.split('–').map(Number);
    assert.ok(lo <= year && year <= hi);
  }
  assert.equal(groups.get(undefined), 'No year');
});

test('atlas axes count papers once, even with multiple mixed evidence entries and duplicate tag spellings', () => {
  const docs = [paper(0, null), paper(1, 2017), paper(2, 2017), paper(3, 2017)];
  docs[0].tags = [' Climate ', 'climate', '  ', 'METHOD'];
  docs[1].tags = ['climate', 'scale'];
  const ev = [[0, true], [0, false], [0, true], [1, false], [2, true], [20, true]]
    .map(([n, checked]) => ({ docId: `source-${n}`, checked } as Evidence));
  const atlas = buildAtlas(docs, ev, 'format', 'evidence');
  assert.deepEqual(atlas.rows.map((r) => [r.label, r.count]), [['PDF', 1], ['EPUB', 2], ['Reference', 1]]);
  assert.deepEqual(matchingPapers(atlas, 'EPUB', 'Some checked'), [docs[0]]);
  assert.deepEqual(matchingPapers(atlas, undefined, 'Unchecked'), [docs[1]]);
  assert.deepEqual(matchingPapers(atlas, 'PDF', 'All checked'), [docs[2]]);
  assert.deepEqual(matchingPapers(atlas, 'EPUB', 'No entries'), [docs[3]]);
  assert.deepEqual(matchingPapers(atlas, 'missing'), []);
  assert.deepEqual(tagCounts(docs), [{ tag: 'Climate', count: 2 }, { tag: 'METHOD', count: 1 }, { tag: 'scale', count: 1 }]);
  assert.equal(readingGroup('  Finished READING  '), 'Read or cited');
  assert.equal(readingGroup('Read again'), 'To read');
});

test('all 20 dimension pairs preserve counts, areas and source identity over 10,000 papers', () => {
  const docs = Array.from({ length: 10_000 }, (_, i) => paper(i, i % 20 === 0 ? null : 1990 + i % 37));
  const ev = docs.slice(190, 690).map((d, i) => ({ docId: d.id, checked: i % 4 === 1 } as Evidence));
  const dimensions = Object.keys(DIMENSIONS) as Dimension[];
  for (const left of dimensions) for (const right of dimensions) {
    if (left === right) continue;
    const atlas = buildAtlas(docs, ev, left, right);
    const flow = atlasFlow(atlas);
    const table = atlasTable(atlas, left, right);
    assert.equal(table.at(-1)!.at(-1), String(docs.length));
    assert.equal(flow.paths.reduce((sum, p) => sum + p.count, 0), docs.length);
    assert.equal(flow.paths.length, atlas.cells.length);
    assert.equal(new Set(atlas.cells.flatMap((cell) => cell.docs)).size, docs.length);
    for (const band of [...flow.rows, ...flow.columns]) {
      assert.ok(Math.abs(band.offset - band.start - band.size) < 1e-6);
      assert.ok(band.start >= 0 && band.offset <= flow.height && band.slot >= 38);
    }
    for (const [index, cell] of atlas.cells.entries()) {
      assert.doesNotMatch(flow.paths[index].path, /NaN|Infinity/);
      assert.deepEqual(matchingPapers(atlas, cell.row, cell.column), cell.docs);
      const row = atlas.rows.findIndex((r) => r.label === cell.row);
      const column = atlas.columns.findIndex((c) => c.label === cell.column);
      assert.equal(table[row + 1][column + 1], String(cell.docs.length));
    }
  }
});

test('the empty atlas displays no imaginary buckets or paths', () => {
  const atlas = buildAtlas([], [], 'year', 'rating');
  assert.deepEqual(atlasFlow(atlas).paths, []);
  assert.deepEqual(atlasTable(atlas, 'year', 'rating'), [['Publication year / Rating', 'Total'], ['Total', '0']]);
});
