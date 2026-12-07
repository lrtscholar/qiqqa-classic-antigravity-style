import assert from 'node:assert/strict';
import { test } from 'node:test';
import { crossrefItemToCandidate } from '../../src/crossref_core';

test('journal article maps to @article with journal field and a surname-year-word key', () => {
  const c = crossrefItemToCandidate(
    {
      title: ['Absorptive capacity: A new perspective on learning and innovation'],
      author: [{ family: 'Cohen', given: 'Wesley M.' }, { family: 'Levinthal', given: 'Daniel A.' }],
      issued: { 'date-parts': [[1990]] },
      'container-title': ['Administrative Science Quarterly'],
      type: 'journal-article',
      DOI: '10.2307/2393553',
    },
    new Set()
  );
  assert.equal(c.citekey, 'cohen1990absorptive');
  assert.match(c.bibtex, /^@article\{cohen1990absorptive,/);
  assert.match(c.bibtex, /journal = \{Administrative Science Quarterly\}/);
  assert.equal(c.authors, 'Cohen, Wesley M.; Levinthal, Daniel A.');
});

test('proceedings and books get the right entry type and venue field', () => {
  const used = new Set<string>();
  const p = crossrefItemToCandidate({ title: ['Paper'], type: 'proceedings-article', 'container-title': ['KDD'], issued: { 'date-parts': [[2022]] } }, used);
  assert.match(p.bibtex, /^@inproceedings\{/);
  assert.match(p.bibtex, /booktitle = \{KDD\}/);
  const b = crossrefItemToCandidate({ title: ['A Book Title'], type: 'book', publisher: 'MIT Press' }, used);
  assert.match(b.bibtex, /^@book\{/);
  assert.match(b.bibtex, /publisher = \{MIT Press\}/);
});

test('missing authors and venue stay empty instead of invented placeholders', () => {
  const c = crossrefItemToCandidate({ title: ['Orphan record'], type: 'journal-article' }, new Set());
  assert.equal(c.authors, '');
  assert.equal(c.venue, '');
  assert.doesNotMatch(c.bibtex, /author|journal|Unknown|Scholarly Venue/);
});

test('colliding citekeys get a, b suffixes, including against the existing library', () => {
  const used = new Set(['smith2020study']);
  const item = { title: ['Study of things'], author: [{ family: 'Smith', given: 'A.' }], issued: { 'date-parts': [[2020]] } };
  assert.equal(crossrefItemToCandidate(item, used).citekey, 'smith2020studya');
  assert.equal(crossrefItemToCandidate(item, used).citekey, 'smith2020studyb');
});
