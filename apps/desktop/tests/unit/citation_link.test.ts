import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkCitationLink, resolveCitationKey } from '../../src/citation_link';

const docs = [
  { id: 'a', citekey: 'smith2020', doi: '10.1000/abc', title: 'A' },
  { id: 'b', citekey: 'jones2019', doi: null, title: 'B' },
];

test('resolves citekeys with or without @, and DOIs with or without the doi.org prefix', () => {
  assert.equal(resolveCitationKey(docs, '@Smith2020')?.id, 'a');
  assert.equal(resolveCitationKey(docs, 'https://doi.org/10.1000/ABC')?.id, 'a');
  assert.equal(resolveCitationKey(docs, 'nobody1999'), null);
});

test('refuses links to records the library does not have, and self-citations', () => {
  const miss = checkCitationLink(docs, 'smith2020', 'ye2022fsrs');
  assert.equal(miss.ok, false);
  assert.match((miss as { message: string }).message, /ye2022fsrs/);
  assert.equal(checkCitationLink(docs, 'smith2020', '10.1000/abc').ok, false);
  const good = checkCitationLink(docs, 'smith2020', 'jones2019');
  assert.equal(good.ok, true);
});
