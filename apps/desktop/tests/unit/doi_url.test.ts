import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { doiUrl } from '../../src/doi_url';

test('doiUrl encodes each DOI segment and strips a doi.org prefix', () => {
  assert.equal(doiUrl('10.1002/smj.3456'), 'https://doi.org/10.1002/smj.3456');
  assert.equal(doiUrl('https://doi.org/10.1/x'), 'https://doi.org/10.1/x');
  assert.equal(doiUrl('http://dx.doi.org/10.1/x'), 'https://doi.org/10.1/x');
  assert.equal(doiUrl('doi: 10.1/x'), 'https://doi.org/10.1/x');
  assert.equal(doiUrl('10.1/a?b=c#d e"f'), 'https://doi.org/10.1/a%3Fb%3Dc%23d%20e%22f');
  assert.equal(doiUrl('10.1002/(SICI)1097-0266'), 'https://doi.org/10.1002/(SICI)1097-0266');
  assert.equal(doiUrl(''), '');
  assert.equal(doiUrl(null), '');
});

test('doi.org links are built only through doiUrl', () => {
  const src = join(import.meta.dirname, '../../src');
  const bad = readdirSync(src)
    .filter((f) => f.endsWith('.ts') && f !== 'doi_url.ts')
    .filter((f) => /doi\.org\/\$\{/.test(readFileSync(join(src, f), 'utf8')));
  assert.deepEqual(bad, [], 'use doiUrl() from doi_url.ts');
});
