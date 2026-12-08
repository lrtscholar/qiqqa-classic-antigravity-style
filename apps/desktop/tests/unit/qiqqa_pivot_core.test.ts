import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DocRecord } from '../../src/bridge';
import { axisValuesForDoc, buildPivotGrid, pivotCellKey, pivotCountMatrix } from '../../src/qiqqa_pivot_core';

const doc = (id: string, over: Partial<DocRecord> = {}): DocRecord =>
  ({
    id,
    title: id,
    authors_display: 'A; B; C',
    year: 2020,
    venue: '',
    tags: [],
    auto_tags: ['t1', 't2', 't3', 't4'],
    rating: 0,
    reading_stage: '',
    doc_kind: 'pdf',
    ...over,
  }) as DocRecord;

test('axisValuesForDoc fills defaults and caps authors and auto tags', () => {
  const d = doc('a', { year: undefined as unknown as number });
  assert.deepEqual(axisValuesForDoc(d, 'ReadingStage'), ['Unread']);
  assert.deepEqual(axisValuesForDoc(d, 'Year'), ['n.d.']);
  assert.deepEqual(axisValuesForDoc(d, 'Rating'), ['Unrated']);
  assert.deepEqual(axisValuesForDoc(d, 'Tag'), ['(untagged)']);
  assert.deepEqual(axisValuesForDoc(d, 'AutoTag'), ['t1', 't2', 't3']);
  assert.deepEqual(axisValuesForDoc(d, 'Author'), ['A', 'B']);
  assert.deepEqual(axisValuesForDoc(d, 'Publication'), ['(unknown)']);
  assert.deepEqual(axisValuesForDoc(d, 'Format'), ['PDF']);
});

test('buildPivotGrid cross-tabulates multi-valued axes', () => {
  const docs = [
    doc('a', { tags: ['x', 'y'], year: 2021 }),
    doc('b', { tags: ['x'], year: 2020 }),
  ];
  const p = buildPivotGrid(docs, 'Tag', 'Year');
  assert.deepEqual(p.rowKeys, ['x', 'y']);
  assert.deepEqual(p.colKeys, ['2020', '2021']);
  assert.deepEqual(
    (p.grid.get(pivotCellKey('x', '2021')) ?? []).map((d) => d.id),
    ['a']
  );
  assert.deepEqual(pivotCountMatrix(p, 'Tag', 'Year'), [
    ['Tag\\Year', '2020', '2021'],
    ['x', '1', '1'],
    ['y', '0', '1'],
  ]);
});

test('buildPivotGrid caps the table at 24 rows and 16 columns', () => {
  const docs = Array.from({ length: 30 }, (_, i) => doc(`d${i}`, { tags: [`t${String(i).padStart(2, '0')}`], year: 1990 + i }));
  const p = buildPivotGrid(docs, 'Tag', 'Year');
  assert.equal(p.rowKeys.length, 24);
  assert.equal(p.colKeys.length, 16);
});
