import assert from 'node:assert/strict';
import test from 'node:test';
import type { ExpeditionDto } from '../../src/bridge';
import {
  beginExpedition,
  catalogThemes,
  createDefaultQiqqaExpeditionState,
  expeditionLinks,
  expeditionPayload,
  expeditionTitle,
  normalizeAutoTagRules,
} from '../../src/qiqqa_expedition_core';

import { readerExpeditionSections } from '../../src/qiqqa_reader_expedition';

const papers = (...ids: string[]) => ids.map(id => ({ id }));
const run: ExpeditionDto = {
  themes: [[0, 1, 2, 3], [2, 0], [4], [3]].map((doc_indices, theme_id) => ({
    doc_indices, theme_id, label: String(theme_id), top_terms: [],
  })),
  doc_order: ['a', 'b', 'c', 'removed', 'other'],
  doc_lookup: {},
  tags_updated: 0,
};

test('a theme follows the run order across catalog refreshes and removed papers', () => {
  const docs = papers('new', 'other', 'c', 'b', 'a');
  const source = structuredClone(run);
  const themes = catalogThemes(source, docs)!;
  assert.deepEqual(themes.map(t => t.doc_indices), [[4, 3, 2], [2, 4], [1], []]);
  assert.deepEqual(themes[0].doc_indices.map(i => docs[i].id), ['a', 'b', 'c']);
  assert.deepEqual(source, run);
  assert.deepEqual(catalogThemes(source, papers('c'))!.map(t => t.doc_indices), [[0], [0], [], []]);
  assert.equal(catalogThemes(null, docs), undefined);
});

test('invalid positions, repeated members and ambiguous catalog IDs never inflate a bar or link', () => {
  const bad = structuredClone(run);
  bad.themes[0].doc_indices = [9999, 0, -1, 1, 1, 3, 0, 2.5];
  const themes = catalogThemes(bad, papers('a', 'b', 'b', 'c'))!;
  assert.deepEqual(themes[0].doc_indices, [0]);
  assert.deepEqual(expeditionLinks(themes, 1), { memberships: [], related: [] });
});

test('links are explained by actual shared themes, including after the first three', () => {
  const themes = catalogThemes(run, papers(...run.doc_order))!;
  assert.deepEqual(expeditionLinks(themes, 0), {
    memberships: [0, 1],
    related: [[2, [0, 1]], [1, [0]], [3, [0]]],
  });
  assert.deepEqual(expeditionLinks(themes, 3).memberships, [0, 3]);
  assert.deepEqual(expeditionLinks(themes, 4), { memberships: [2], related: [] });
  assert.deepEqual(expeditionLinks([], 0), { memberships: [], related: [] });
});

test('a superseded preview or a result from before a round trip between libraries cannot publish', () => {
  const owner = { activeLibraryId: 'A', expeditionState: createDefaultQiqqaExpeditionState('a') };
  const preview = beginExpedition(owner);
  assert.ok(preview());
  const refresh = beginExpedition(owner);
  assert.equal(preview(), false);
  assert.ok(refresh());
  owner.activeLibraryId = 'B';
  assert.equal(refresh(), false);
  owner.expeditionState = createDefaultQiqqaExpeditionState('b');
  owner.activeLibraryId = 'A';
  owner.expeditionState = createDefaultQiqqaExpeditionState('a');
  const fresh = beginExpedition(owner);
  assert.ok(fresh());
  assert.equal(preview(), false);
  assert.equal(refresh(), false);
});

test('the desktop payload normalizes prior exclusions before writes and previews without mutating input', () => {
  const rules = { whitelist: ['  Trust Repair ', 'trust repair', 'eSG', 'CEO', '  '], blacklist: [' ESG ', 'esg', 'ESG', '  ', 'FIGURE'] };
  const before = structuredClone(rules);
  const cleaned = { whitelist: ['Trust Repair', 'CEO'], blacklist: ['esg', 'figure'] };
  assert.deepEqual(normalizeAutoTagRules(rules), cleaned);
  for (const persistTags of [false, true]) {
    const payload = expeditionPayload('active Library', 13, rules, persistTags);
    assert.deepEqual(payload, { libraryId: 'active Library', numThemes: 13, persistTags, ...cleaned });
    assert.ok(payload.blacklist.includes('ESG'.toLowerCase()));
    assert.deepEqual(expeditionPayload('active Library', 13, cleaned, persistTags), payload);
  }
  assert.deepEqual(rules, before);
});

test('the stored theme title takes precedence over the term list, including for topic links', () => {
  const topic = { ...run.themes[0], label: 'Trust and recovery', top_terms: [['reliability', 3] as [string, number]] };
  assert.equal(expeditionTitle(topic, 2), 'Trust and recovery');
  assert.equal(expeditionTitle({ ...topic, label: ' ' }, 2), 'reliability');
  assert.equal(expeditionTitle({ ...topic, label: '', top_terms: [] }, 2), 'Theme 3');
});

test('Reader shows actual memberships beyond five themes and links only to matching papers', () => {
  const docs = Array.from({ length: 8 }, (_, i) => ({ id: `paper-${i}`, title: `Paper <${i}>`, citekey: '' }));
  const themes = docs.slice(0, 6).map((_, i) => ({
    theme_id: i, label: `Topic <${i}>`, top_terms: [], doc_indices: i === 5 ? [5, 7] : [i],
  }));
  const result = readerExpeditionSections('paper-5', docs, themes);
  assert.equal(result.themesTitle, 'Themes (1)');
  assert.match(String(result.themesBody), /Topic &lt;5&gt;/);
  assert.match(String(result.themesBody), /2 papers in the library/);
  assert.doesNotMatch(String(result.themesBody), /Topic &lt;[0-4]|<svg|%/);
  assert.match(String(result.relatedBody), /data-open-other="paper-7">Paper &lt;7&gt;/);
  assert.doesNotMatch(String(result.relatedBody), /data-open-other="paper-[0-6]"/);
  const unmatched = readerExpeditionSections('paper-6', docs, themes);
  assert.equal(unmatched.themesTitle, 'Themes (0)');
  assert.match(String(unmatched.themesBody), /No themes included/);
  assert.doesNotMatch(String(unmatched.relatedBody), /data-open-other/);
  assert.match(String(readerExpeditionSections('paper-0', docs, themes).relatedBody), /No other available papers/);
  assert.match(String(readerExpeditionSections('paper-0', docs).themesBody), /Run Expedition/);
});
