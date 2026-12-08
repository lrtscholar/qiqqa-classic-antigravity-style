import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DocRecord } from '../../src/bridge';
import type { CpuAiLabPersistedState } from '../../src/cpu_lab_state';
import type { DocPassageInput } from '../../src/cpu_lab_types';
import { buildGlossarySourceText, buildSampleDraftFromCorpus } from '../../src/cpu_lab_ui_tools';

const item = (id: string, text: string): DocPassageInput => ({
  doc: { id, title: `Paper ${id}`, authors_display: 'Smith, J', year: 2020, citekey: id, tags: [], abstract_text: '' } as unknown as DocRecord,
  ocrTextByPage: { 1: text },
});

const state = (over: Partial<CpuAiLabPersistedState>): CpuAiLabPersistedState =>
  ({ glossMode: 'corpus', glossCustomText: '', glossDocId: '', ...over }) as CpuAiLabPersistedState;

test('buildGlossarySourceText prefers non-empty custom text', () => {
  assert.equal(buildGlossarySourceText(state({ glossMode: 'custom', glossCustomText: 'My text (MT)' }), []), 'My text (MT)');
});

test('buildGlossarySourceText uses only the chosen document in doc mode', () => {
  const items = [
    item('a', 'Alpha passage about Trust Repair Theory (TRT) in organisations and teams.'),
    item('b', 'Beta passage about Voice Climate Construct (VCC) in organisations and teams.'),
  ];
  const text = buildGlossarySourceText(state({ glossMode: 'doc', glossDocId: 'b' }), items);
  assert.match(text, /Beta passage/);
  assert.doesNotMatch(text, /Alpha passage/);
});

test('buildGlossarySourceText falls back to a sample with real references when the corpus is empty', () => {
  const text = buildGlossarySourceText(state({}), []);
  assert.match(text, /Reciprocal Rank Fusion \(RRF\)/);
  assert.match(text, /doi\.org\/10\.1145\/1571941\.1572114/);
});

test('buildSampleDraftFromCorpus names the first paper as the topic', () => {
  assert.match(buildSampleDraftFromCorpus([item('a', 'x')]), /that paper a eliminates/);
  assert.match(buildSampleDraftFromCorpus([]), /hybrid dense-lexical retrieval/);
});
