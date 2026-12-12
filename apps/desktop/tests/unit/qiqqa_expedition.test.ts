import assert from 'node:assert/strict';
import test from 'node:test';
import type { ExpeditionDto } from '../../src/bridge';
import {
  beginExpedition,
  catalogThemes,
  createDefaultQiqqaExpeditionState,
  expeditionLinks,
} from '../../src/qiqqa_expedition_core';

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
