import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DocRecord } from '../../src/bridge';
import {
  abbreviateVenue,
  formatClusterPreview,
  formatSingleAuthorShort,
  type CitationClusterItem,
} from '../../src/qiqqa_incite_state';

test('formatSingleAuthorShort gives one, two or et al. surnames', () => {
  assert.equal(formatSingleAuthorShort(''), 'Anon.');
  assert.equal(formatSingleAuthorShort('Kim, Peter'), 'Kim');
  assert.equal(formatSingleAuthorShort('Peter Kim and Kurt Dirks'), 'Kim & Dirks');
  assert.equal(formatSingleAuthorShort('Kim, P; Dirks, K; Ferrin, D'), 'Kim et al.');
});

const docs = [
  { id: 'a', authors_display: 'Kim, P; Dirks, K', year: 2009 },
  { id: 'b', authors_display: 'Morrison, E', year: 2000 },
] as DocRecord[];

const item = (docId: string, over: Partial<CitationClusterItem> = {}): CitationClusterItem => ({
  docId,
  citekey: `${docId}key`,
  locatorType: 'page',
  locatorValue: '',
  prefix: '',
  suffix: '',
  suppressAuthor: false,
  ...over,
});

test('formatClusterPreview builds APA-style author-date clusters', () => {
  assert.equal(
    formatClusterPreview([item('a', { locatorValue: '12' }), item('b', { prefix: 'see' })], docs, 'apa', false),
    '(Kim & Dirks, 2009, p. 12; see Morrison, 2000)'
  );
  assert.equal(formatClusterPreview([item('b', { suppressAuthor: true })], docs, 'apa', false), '(2000)');
  assert.equal(formatClusterPreview([item('a')], docs, 'apa', true), 'Kim & Dirks (2009)');
  assert.equal(formatClusterPreview([item('zz')], docs, 'chicago', false), '(zzkey, n.d.)');
});

test('formatClusterPreview numbers IEEE and Nature citations by library order', () => {
  assert.equal(formatClusterPreview([item('b'), item('a', { locatorValue: '3' })], docs, 'ieee', false), '[2], [1, page 3]');
  assert.match(formatClusterPreview([], docs, 'apa', false), /Select one or more papers/);
});

test('abbreviateVenue shortens common venue words', () => {
  assert.equal(abbreviateVenue('Journal of International Business Studies'), 'J. Int. Business Studies');
  assert.equal(abbreviateVenue('IEEE Transactions on Engineering Management'), 'IEEE Trans. Engineering Management');
});
