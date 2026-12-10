import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  commentsWithNote,
  describeReceived,
  findExistingDoc,
  normalizeTarget,
  recordFromCapturedItem,
  tagDiff,
} from '../../src/connector_receiver_core';
import { describeProxyRule, normalizeProxyRules, plainPrefixFor, proxiedUrl } from '../../src/connector_proxies';

test('captured raw records are parsed with the file-import parsers', () => {
  const ris = recordFromCapturedItem({ key: 'a', title: '', format: 'ris', text: 'TY  - JOUR\nTI  - Absorptive capacity\nAU  - Cohen, Wesley\nPY  - 1990\nDO  - 10.2307/2393553\nER  - \n', sourceUrl: 'https://www.jstor.org/stable/2393553' })!;
  assert.equal(ris.title, 'Absorptive capacity');
  assert.equal(ris.doi, '10.2307/2393553');
  assert.equal(ris.url, 'https://www.jstor.org/stable/2393553', 'the page address fills a missing URL');
  const bib = recordFromCapturedItem({ key: 'b', title: '', format: 'bibtex', text: '@misc{x, title={Agents that plan}, year={2024}, url={https://arxiv.org/abs/2401.01234}}', sourceUrl: 'https://other.example/' })!;
  assert.equal(bib.url, 'https://arxiv.org/abs/2401.01234', 'a URL in the record wins');
  const csl = recordFromCapturedItem({ key: 'c', title: '', format: 'csl-json', text: JSON.stringify([{ type: 'article-journal', title: 'Routines', issued: { 'date-parts': [[2020]] } }]), sourceUrl: '' })!;
  assert.equal(csl.year, 2020);
  const nbib = recordFromCapturedItem({ key: 'd', title: '', format: 'nbib', text: 'PMID- 31234567\nTI  - Sepsis care bundles.\nDP  - 2019\n', sourceUrl: '' })!;
  assert.equal(nbib.pmid, '31234567');
  assert.equal(recordFromCapturedItem({ key: 'e', title: '', format: 'ris', text: '<html>Sign in</html>', sourceUrl: '' }), null);
  assert.equal(recordFromCapturedItem({ key: 'f', title: '', format: 'csl-json', text: '{broken', sourceUrl: '' }), null);
});

test('duplicates are found by DOI, else by title, year and first author', () => {
  const docs = [
    { id: '1', doi: '10.2307/2393553', title: 'Absorptive capacity', year: 1990, authors_display: 'Cohen, Wesley' },
    { id: '2', doi: null, title: 'The Theory of the Firm', year: 1976, authors_display: 'Jensen, Michael' },
  ];
  const base = { authors: [], venue: '', abstract_text: '' };
  assert.equal(findExistingDoc(docs, { ...base, title: 'x', year: null, doi: '10.2307/2393553' })?.id, '1');
  assert.equal(findExistingDoc(docs, { ...base, title: 'Other', year: null, doi: '10.9/other' }), null);
  assert.equal(findExistingDoc(docs, { ...base, title: 'The theory of the firm!', year: 1976, doi: '', authors: ['Jensen, M.'] })?.id, '2');
  assert.equal(findExistingDoc(docs, { ...base, title: 'The theory of the firm', year: 1977, doi: '', authors: ['Jensen, M.'] }), null);
});

test('targets, tag changes and notes', () => {
  assert.deepEqual(normalizeTarget({ tags: [' a ', 'a', '', 'b'], readingStage: ' Unread ', note: '', collectionId: 'c1', junk: 1 }), { tags: ['a', 'b'], readingStage: 'Unread', collectionId: 'c1' });
  assert.deepEqual(normalizeTarget(null), { tags: [] });
  assert.deepEqual(tagDiff({ tags: ['old', 'Keep'] }, { tags: ['keep', 'new'] }), { add: ['new'], remove: ['old'] });
  assert.deepEqual(tagDiff(null, { tags: ['x'] }), { add: ['x'], remove: [] });
  assert.equal(commentsWithNote('', 'From EBSCO'), 'From EBSCO');
  assert.equal(commentsWithNote('Mine', 'From EBSCO'), 'Mine\n\nFrom EBSCO');
  assert.equal(commentsWithNote('Mine\n\nFrom EBSCO', 'From EBSCO'), 'Mine\n\nFrom EBSCO');
  assert.equal(commentsWithNote('Mine\n\nFirst note', 'Second note', 'First note'), 'Mine\n\nSecond note');
  assert.equal(describeReceived(2, 1, 0), 'The browser extension added 2 references (1 already in your library).');
  assert.equal(describeReceived(0, 0, 1), 'The browser extension added nothing new (1 could not be read).');
});

test('learned library proxies build DOI links through the library', () => {
  const rules = normalizeProxyRules([
    { kind: 'ezproxy', proxyHost: 'ezproxy.univ.edu', hyphens: true, loginPrefix: 'https://ezproxy.univ.edu/login?url=', hosts: ['www.jstor.org'], learnedAtMs: 5 },
    { kind: 'openathens', proxyHost: 'go.openathens.net', loginPrefix: 'https://go.openathens.net/redirector/univ.edu?url=', hosts: [] },
    { kind: 'socks', proxyHost: 'x.example' },
    { kind: 'ezproxy', proxyHost: 'bad host' },
    'junk',
  ]);
  assert.equal(rules.length, 2);
  assert.equal(proxiedUrl('https://doi.org/10.1/x', rules[0]), 'https://ezproxy.univ.edu/login?url=https://doi.org/10.1/x');
  assert.equal(proxiedUrl('https://doi.org/10.1/x', rules[1]), 'https://go.openathens.net/redirector/univ.edu?url=https%3A%2F%2Fdoi.org%2F10.1%2Fx');
  assert.equal(proxiedUrl('https://doi.org/10.1/x', null), 'https://doi.org/10.1/x');
  assert.equal(plainPrefixFor(rules[0]), 'https://ezproxy.univ.edu/login?url=');
  assert.equal(plainPrefixFor(rules[1]), '');
  assert.equal(describeProxyRule(rules[0]), 'EZproxy · ezproxy.univ.edu · 1 site seen');
  assert.deepEqual(normalizeProxyRules(null), []);
});
