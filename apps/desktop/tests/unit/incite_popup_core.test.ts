import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clampSelection, inciteHits, moveSelection, tabTarget } from '../../src/qiqqa_incite_popup_core.ts';

const doc = (title: string, authors: string, year: number | null, citekey: string) => ({
  title,
  authors_display: authors,
  year,
  citekey,
});

const docs = [
  doc('Organizational ambidexterity', "O'Reilly, Tushman", 2013, 'oreilly2013'),
  doc('Strategy at Acme', 'Roe', 2001, 'roe2001'),
  doc('Is strategy dead?', 'Kay', null, 'kay2015'),
];

test('search matches title, authors, year and citekey, case-insensitively', () => {
  assert.deepEqual(inciteHits(docs, '').length, 3);
  assert.deepEqual(inciteHits(docs, 'STRATEGY').map((d) => d.citekey), ['roe2001', 'kay2015']);
  assert.deepEqual(inciteHits(docs, 'tushman').map((d) => d.citekey), ['oreilly2013']);
  assert.deepEqual(inciteHits(docs, '2001').map((d) => d.citekey), ['roe2001']);
  assert.deepEqual(inciteHits(docs, '  kay2015 ').map((d) => d.citekey), ['kay2015']);
  assert.deepEqual(inciteHits(docs, 'nothing like this'), []);
  assert.equal(inciteHits(docs, '', 2).length, 2, 'the list is capped');
});

test('arrow keys move the highlighted row and stop at the ends', () => {
  assert.equal(moveSelection(0, 'ArrowDown', 3), 1);
  assert.equal(moveSelection(2, 'ArrowDown', 3), 2);
  assert.equal(moveSelection(1, 'ArrowUp', 3), 0);
  assert.equal(moveSelection(0, 'ArrowUp', 3), 0);
  assert.equal(moveSelection(1, 'End', 3), 2);
  assert.equal(moveSelection(2, 'Home', 3), 0);
  assert.equal(moveSelection(1, 'a', 3), null, 'typing does not move the row');
  assert.equal(moveSelection(0, 'ArrowDown', 0), 0, 'an empty list keeps row 0');
  assert.equal(clampSelection(5, 2), 1);
  assert.equal(clampSelection(-1, 2), 0);
  assert.equal(clampSelection(3, 0), 0);
});

test('Tab and Shift+Tab wrap inside the dialog, so focus never leaves it', () => {
  // Controls: close, search, checkbox, style, insert.
  assert.equal(tabTarget(5, 4, false), 0, 'Tab on the last control goes to the first');
  assert.equal(tabTarget(5, 0, true), 4, 'Shift+Tab on the first control goes to the last');
  assert.equal(tabTarget(5, 1, false), 2);
  assert.equal(tabTarget(5, 2, true), 1);
  assert.equal(tabTarget(5, -1, false), 0, 'focus outside the dialog comes back in');
  assert.equal(tabTarget(5, -1, true), 4);
  assert.equal(tabTarget(0, -1, false), -1, 'nothing to focus');
});
